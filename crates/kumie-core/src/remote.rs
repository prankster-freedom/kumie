//! リモート作業の推測（FR-033）と Orphan ブランチの閲覧（FR-042）。

use crate::error::{KumieError, Result};
use crate::git::lines;
use crate::project::Project;
use crate::types::{RemoteBranch, RemoteWork};
use std::collections::HashSet;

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

fn remote_branches(p: &Project) -> Result<Vec<RemoteBranch>> {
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

/// `checked_out`: ローカルの Worktree でチェックアウト中のブランチ（除外する）
pub fn remote_work(p: &Project, checked_out: &HashSet<String>) -> Result<Vec<RemoteWork>> {
    Ok(remote_branches(p)?
        .into_iter()
        .filter_map(|b| {
            let agent = infer_agent(&b.branch)?;
            (!checked_out.contains(&b.branch)).then(|| RemoteWork {
                agent: agent.to_string(),
                last_commit_at: b.date,
                subject: b.subject,
                branch: b.branch,
            })
        })
        .collect())
}

/// 既定ブランチと共通の祖先を持たない origin のブランチ
pub fn list_orphans(p: &Project) -> Result<Vec<RemoteBranch>> {
    let def = p.default_branch()?;
    let all = remote_branches(p)?;
    if !all.iter().any(|b| b.branch == def) {
        return Ok(Vec::new());
    }
    let mut result = Vec::new();
    for b in all {
        if b.branch == def {
            continue;
        }
        let r = p.git_allow([
            "merge-base".to_string(),
            format!("refs/remotes/origin/{def}"),
            format!("refs/remotes/origin/{}", b.branch),
        ])?;
        if r.code == 1 && r.stdout.trim().is_empty() {
            result.push(b);
        }
    }
    Ok(result)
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
