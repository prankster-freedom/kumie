//! Worktree に紐づいていないリモートブランチの一覧（FR-033）と Orphan ブランチの閲覧（FR-042）。

use crate::error::{KumieError, Result};
use crate::git::lines;
use crate::project::Project;
use crate::types::{RemoteBranch, RemoteWork};
use crate::util::parse_time;
use chrono::{DateTime, Duration, Utc};
use std::collections::HashSet;

/// 最新コミットがこの日数より前のブランチは stale とみなして一覧から除く（FR-033。固定）
const STALE_DAYS: i64 = 90;

/// ブランチ名の接頭辞（小文字で比べる）と推測する作業主体（SRS agent-hub FR-033 の表）
const AGENT_PREFIXES: &[(&[&str], &str)] = &[
    (&["claude/", "feature/claude-code-"], "claude-code"),
    (&["antigravity/", "gemini/", "feature/gemini-"], "antigravity"),
    (&["copilot/"], "copilot"),
    (&["cursor/"], "cursor"),
];

pub fn infer_agent(branch: &str) -> Option<&'static str> {
    let b = branch.to_lowercase();
    AGENT_PREFIXES
        .iter()
        .find(|(prefixes, _)| prefixes.iter().any(|p| b.starts_with(p)))
        .map(|(_, agent)| *agent)
}

/// Antigravity が Worktree を作る場所（`/` 区切り・小文字）。公式に保証された場所ではない（FR-035 の背景）
const ANTIGRAVITY_WORKTREES: &str = "/.gemini/antigravity/worktrees/";

/// 担当が未指定の Worktree に提案する作業主体。作成場所を先に見て、次にブランチ名の接頭辞を見る（FR-035）
pub fn suggest_agent(path: &str, branch: Option<&str>) -> Option<&'static str> {
    if path.replace('\\', "/").to_lowercase().contains(ANTIGRAVITY_WORKTREES) {
        return Some("antigravity");
    }
    branch.and_then(infer_agent)
}

pub(crate) fn remote_branches(p: &Project) -> Result<Vec<RemoteBranch>> {
    let out = p.git_out([
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname)%09%(committerdate:iso-strict)%09%(contents:subject)",
        "refs/remotes/origin",
    ])?;
    Ok(lines(&out)
        .into_iter()
        .filter_map(|l| {
            let mut parts = l.splitn(3, '\t');
            let r = parts.next()?;
            let date = parts.next().unwrap_or("").to_string();
            let subject = parts.next().unwrap_or("").to_string();
            let branch = r.strip_prefix("refs/remotes/origin/")?.to_string();
            (branch != "HEAD").then_some(RemoteBranch { branch, date, subject })
        })
        .collect())
}

/// Worktree に紐づいていないリモートブランチ（FR-033）。既定ブランチ・Orphan・stale は除く。
///
/// `checked_out`: ローカルの Worktree でチェックアウト中のブランチ（除外する）。`now`: stale の基準の時刻
pub fn remote_work(p: &Project, checked_out: &HashSet<String>, now: DateTime<Utc>) -> Result<Vec<RemoteWork>> {
    let def = p.default_branch()?;
    let all = remote_branches(p)?;
    let orphans = orphan_names(p, &def, &all)?;
    let cutoff = now - Duration::days(STALE_DAYS);
    Ok(all
        .into_iter()
        .filter(|b| b.branch != def && !checked_out.contains(&b.branch) && !orphans.contains(&b.branch))
        // 日時が読めないブランチは、隠さずに表示する
        .filter(|b| parse_time(&b.date).is_none_or(|d| d >= cutoff))
        .map(|b| RemoteWork {
            agent: infer_agent(&b.branch).map(String::from),
            last_commit_at: b.date,
            subject: b.subject,
            branch: b.branch,
        })
        .collect())
}

/// `all` のうち、既定ブランチと共通の祖先を持たないブランチの名前。既定ブランチが origin になければ空。
///
/// 共通の祖先があるブランチは、既定ブランチの根のコミット（親のないコミット）のどれかを含む。
/// 画面が一定間隔で呼ぶため、ブランチごとに `merge-base` を実行せず、git の実行は 2 回にする。
pub(crate) fn orphan_names(p: &Project, def: &str, all: &[RemoteBranch]) -> Result<HashSet<String>> {
    if !all.iter().any(|b| b.branch == def) {
        return Ok(HashSet::new());
    }
    let roots = p.git_out(["rev-list".to_string(), "--max-parents=0".into(), format!("refs/remotes/origin/{def}")])?;
    let mut args: Vec<String> = vec!["for-each-ref".into(), "--format=%(refname)".into()];
    for root in lines(&roots) {
        args.push("--contains".into());
        args.push(root.to_string());
    }
    args.push("refs/remotes/origin".into());
    let out = p.git_out(args)?;
    let related: HashSet<&str> = lines(&out).into_iter().filter_map(|r| r.strip_prefix("refs/remotes/origin/")).collect();
    Ok(all.iter().filter(|b| !related.contains(b.branch.as_str())).map(|b| b.branch.clone()).collect())
}

/// origin の `branch` が既定ブランチ `def` と共通の祖先を持つか（`orphan_names` と同じ判定）。
/// 既定ブランチが origin になければ false
pub(crate) fn shares_history(p: &Project, def: &str, branch: &str) -> Result<bool> {
    let def_ref = format!("refs/remotes/origin/{def}");
    if p.git_allow(["rev-parse", "--verify", "--quiet", &def_ref])?.code != 0 {
        return Ok(false);
    }
    let target = format!("refs/remotes/origin/{branch}");
    let roots = p.git_out(["rev-list", "--max-parents=0", &def_ref])?;
    let mut args: Vec<String> = vec!["for-each-ref".into(), "--format=%(refname)".into()];
    for root in lines(&roots) {
        args.push("--contains".into());
        args.push(root.to_string());
    }
    args.push(target.clone());
    let out = p.git_out(args)?;
    Ok(lines(&out).contains(&target.as_str()))
}

/// 既定ブランチと共通の祖先を持たない origin のブランチ
pub fn list_orphans(p: &Project) -> Result<Vec<RemoteBranch>> {
    let def = p.default_branch()?;
    let all = remote_branches(p)?;
    let orphans = orphan_names(p, &def, &all)?;
    Ok(all.into_iter().filter(|b| orphans.contains(&b.branch)).collect())
}

fn assert_orphan(p: &Project, branch: &str) -> Result<()> {
    if list_orphans(p)?.iter().any(|b| b.branch == branch) {
        Ok(())
    } else {
        Err(KumieError::not_found(format!("Orphan ブランチが見つかりません: {branch}")))
    }
}

pub fn orphan_files(p: &Project, branch: &str) -> Result<Vec<String>> {
    assert_orphan(p, branch)?;
    let out = p.git(["ls-tree", "-r", "-z", "--name-only", &format!("refs/remotes/origin/{branch}")])?.stdout;
    Ok(out.split('\0').filter(|s| !s.is_empty()).map(String::from).collect())
}

/// ファイルの内容（パーシャルクローンではこのファイルの中身だけが取得される）
pub fn orphan_show(p: &Project, branch: &str, path: &str) -> Result<String> {
    if !orphan_files(p, branch)?.iter().any(|f| f == path) {
        return Err(KumieError::not_found(format!("ファイルが見つかりません: {branch}:{path}")));
    }
    Ok(p.git(["show", &format!("refs/remotes/origin/{branch}:{path}")])?.stdout)
}
