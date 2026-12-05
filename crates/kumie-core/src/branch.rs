//! Worktree に紐づいていないブランチの一覧・取り込み・削除（FR-060〜062、ARC-016）。
//!
//! 一覧は画面が一定間隔で呼ぶため、ネットワークを使わず手元の参照だけで作る。

use crate::error::{ErrorCode, KumieError, Result};
use crate::git::{git, lines};
use crate::project::Project;
use crate::remote::{infer_agent, orphan_names, remote_branches};
use crate::types::{BranchWork, PullResult, RemoteBranch};
use crate::util::parse_time;
use chrono::{DateTime, Duration, Utc};
use serde_json::json;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// 最新コミットがこの日数より前の、リモートにだけあるブランチは一覧から除く（FR-060。FR-033 と同じ）
const STALE_DAYS: i64 = 90;

/// ローカルブランチ（`refs/heads`）。並びは問わない
fn local_branches(p: &Project) -> Result<Vec<RemoteBranch>> {
    let out = p.git_out([
        "for-each-ref",
        "--format=%(refname)%09%(committerdate:iso-strict)%09%(contents:subject)",
        "refs/heads",
    ])?;
    Ok(lines(&out)
        .into_iter()
        .filter_map(|l| {
            let mut parts = l.splitn(3, '\t');
            let branch = parts.next()?.strip_prefix("refs/heads/")?.to_string();
            let date = parts.next().unwrap_or("").to_string();
            let subject = parts.next().unwrap_or("").to_string();
            Some(RemoteBranch { branch, date, subject })
        })
        .collect())
}

/// `origin/<既定>` に含まれるローカルブランチの名前
fn merged_into_default(p: &Project, def: &str) -> Result<HashSet<String>> {
    let def_ref = format!("refs/remotes/origin/{def}");
    if p.git_allow(["rev-parse", "--verify", "--quiet", &def_ref])?.code != 0 {
        return Ok(HashSet::new());
    }
    let out = p.git_out(["for-each-ref", "--format=%(refname)", "--merged", &def_ref, "refs/heads"])?;
    Ok(lines(&out).into_iter().filter_map(|r| r.strip_prefix("refs/heads/")).map(String::from).collect())
}

/// ローカルが `origin/<b>` より (進み, 遅れ)
fn ahead_behind(p: &Project, branch: &str) -> Result<(u32, u32)> {
    let out = p.git_out(["rev-list", "--left-right", "--count", &format!("refs/heads/{branch}...refs/remotes/origin/{branch}")])?;
    let mut it = out.split_whitespace().map(|n| n.parse::<u32>().unwrap_or(0));
    Ok((it.next().unwrap_or(0), it.next().unwrap_or(0)))
}

/// 新しい方の (日時, 件名)
fn newer(a: &RemoteBranch, b: &RemoteBranch) -> (String, String) {
    let ta = parse_time(&a.date);
    let tb = parse_time(&b.date);
    if tb > ta { (b.date.clone(), b.subject.clone()) } else { (a.date.clone(), a.subject.clone()) }
}

/// FR-060。`checked_out`: Worktree でチェックアウト中のブランチ。`now`: stale の基準の時刻
pub fn list_branches(p: &Project, checked_out: &HashSet<String>, now: DateTime<Utc>) -> Result<Vec<BranchWork>> {
    let def = p.default_branch()?;
    let remotes = remote_branches(p)?;
    let orphans = orphan_names(p, &def, &remotes)?;
    let locals = local_branches(p)?;
    let merged = merged_into_default(p, &def)?;
    let cutoff = now - Duration::days(STALE_DAYS);

    let remote_map: HashMap<&str, &RemoteBranch> = remotes.iter().map(|b| (b.branch.as_str(), b)).collect();
    let local_map: HashMap<&str, &RemoteBranch> = locals.iter().map(|b| (b.branch.as_str(), b)).collect();
    let names: BTreeMap<&str, ()> = remotes.iter().chain(locals.iter()).map(|b| (b.branch.as_str(), ())).collect();

    let mut result = Vec::new();
    for name in names.keys().copied() {
        if name == def || checked_out.contains(name) || orphans.contains(name) {
            continue;
        }
        let local = local_map.get(name).copied();
        let remote = remote_map.get(name).copied();
        let (last_commit_at, subject) = match (local, remote) {
            (Some(l), Some(r)) => newer(l, r),
            (Some(b), None) | (None, Some(b)) => (b.date.clone(), b.subject.clone()),
            (None, None) => continue,
        };
        if local.is_none() && parse_time(&last_commit_at).is_some_and(|d| d < cutoff) {
            continue;
        }
        let (ahead, behind) = match (local, remote) {
            (Some(_), Some(_)) => {
                let (a, b) = ahead_behind(p, name)?;
                (Some(a), Some(b))
            }
            _ => (None, None),
        };
        // 手元にしかないコミットがなければ取り込み済み。ローカルがなければ対象外（true）
        let is_merged = local.is_none() || merged.contains(name) || ahead == Some(0);
        result.push(BranchWork {
            branch: name.to_string(),
            local: local.is_some(),
            remote: remote.is_some(),
            ahead,
            behind,
            merged: is_merged,
            agent: infer_agent(name).map(String::from),
            last_commit_at,
            subject,
            usage: Vec::new(),
        });
    }
    result.sort_by(|a, b| parse_time(&b.last_commit_at).cmp(&parse_time(&a.last_commit_at)).then_with(|| a.branch.cmp(&b.branch)));
    Ok(result)
}

fn ref_id(p: &Project, r: &str) -> Result<Option<String>> {
    let out = p.git_allow(["rev-parse", "--verify", "--quiet", &format!("{r}^{{commit}}")])?;
    Ok((out.code == 0).then(|| out.stdout.trim().to_string()))
}

fn is_ancestor(p: &Project, a: &str, b: &str) -> Result<bool> {
    Ok(p.git_allow(["merge-base", "--is-ancestor", a, b])?.code == 0)
}

/// ブランチ名の形を確かめる（`-` で始まる名前は git のオプションと取り違えるため拒否する）
fn check_name(p: &Project, branch: &str) -> Result<()> {
    if branch.is_empty() || branch.starts_with('-') || p.git_allow(["check-ref-format", &format!("refs/heads/{branch}")])?.code != 0 {
        return Err(KumieError::invalid(format!("ブランチ名が不正です: {branch}")));
    }
    Ok(())
}

/// FR-061。`worktree`: そのブランチをチェックアウト中の Worktree のパス
pub fn pull_branch(p: &Project, branch: &str, worktree: Option<&Path>) -> Result<PullResult> {
    check_name(p, branch)?;
    let local_ref = format!("refs/heads/{branch}");
    let remote_ref = format!("refs/remotes/origin/{branch}");
    p.repo_lock(|| {
        let Some(old) = ref_id(p, &local_ref)? else {
            return Err(KumieError::not_found(format!("ローカルブランチがありません: {branch}")));
        };
        let r = p.git_allow(["fetch", "--no-tags", "origin", &format!("+refs/heads/{branch}:{remote_ref}")])?;
        if r.code != 0 {
            if r.stderr.contains("couldn't find remote ref") {
                p.git_allow(["update-ref", "-d", &remote_ref])?;
                return Err(KumieError::not_found(format!("origin にブランチがありません: {branch}")));
            }
            return Err(KumieError::new(ErrorCode::GitFailed, format!("{branch} を取得できません: {}", r.stderr.trim())));
        }
        let new = ref_id(p, &remote_ref)?.ok_or_else(|| KumieError::not_found(format!("origin にブランチがありません: {branch}")))?;
        let worktree_str = worktree.map(crate::util::path_str);
        if old == new || is_ancestor(p, &new, &old)? {
            // 同じか、ローカルの方が進んでいる（取り込むものがない）
            return Ok(PullResult { branch: branch.to_string(), updated: false, worktree: worktree_str, from: old.clone(), to: old });
        }
        if !is_ancestor(p, &old, &new)? {
            return Err(KumieError::new(
                ErrorCode::NotFastForward,
                format!("{branch} はローカルとリモートが分岐しているため、取り込めません（Worktree の中で Git を使って解決してください）"),
            ));
        }
        match worktree {
            Some(dir) => {
                git(["merge", "--ff-only", "--quiet", &remote_ref], dir).map_err(|e| {
                    KumieError::new(ErrorCode::GitFailed, format!("{branch} を取り込めません（Worktree の変更とぶつかる可能性があります）: {}", e.message))
                })?;
            }
            None => {
                p.git(["update-ref", "-m", "kumie: pull (fast-forward)", &local_ref, &new, &old])?;
            }
        }
        Ok(PullResult { branch: branch.to_string(), updated: true, worktree: worktree_str, from: old, to: new })
    })
}

/// 削除の指定（FR-062）
#[derive(Debug, Clone, Default)]
pub struct DeleteOptions {
    pub local: bool,
    pub remote: bool,
    pub force: bool,
}

/// 削除できるか確かめる（保護に当たれば失敗）。`others_using`: 自分以外の使用中の記録（`user@host`）
pub fn check_delete(
    p: &Project,
    branch: &str,
    checked_out: &HashSet<String>,
    others_using: &[String],
    opts: &DeleteOptions,
) -> Result<()> {
    check_name(p, branch)?;
    let def = p.default_branch()?;
    if branch == def {
        return Err(KumieError::invalid(format!("既定ブランチ {branch} は削除できません")));
    }
    if checked_out.contains(branch) {
        return Err(KumieError::invalid(format!("{branch} は Worktree でチェックアウト中のため削除できません（先に Worktree を削除してください）")));
    }
    let local_ref = format!("refs/heads/{branch}");
    let remote_ref = format!("refs/remotes/origin/{branch}");
    let local = ref_id(p, &local_ref)?;
    let remote = ref_id(p, &remote_ref)?;
    if opts.local && local.is_none() {
        return Err(KumieError::not_found(format!("ローカルブランチがありません: {branch}")));
    }
    if opts.remote {
        if remote.is_none() {
            return Err(KumieError::not_found(format!("origin にブランチがありません: {branch}")));
        }
        let remotes = remote_branches(p)?;
        if orphan_names(p, &def, &remotes)?.contains(branch) {
            return Err(KumieError::invalid(format!("{branch} は Orphan ブランチのため削除できません（リモートホワイトボードを失わないため）")));
        }
    }
    if opts.force {
        return Ok(());
    }
    let def_ref = format!("refs/remotes/origin/{def}");
    let has_def = ref_id(p, &def_ref)?.is_some();
    let contained = |r: &str, others: &[&str]| -> Result<bool> {
        if has_def && is_ancestor(p, r, &def_ref)? {
            return Ok(true);
        }
        for o in others {
            if is_ancestor(p, r, o)? {
                return Ok(true);
            }
        }
        Ok(false)
    };
    let mut reasons = Vec::new();
    let same_remote: Vec<&str> = if remote.is_some() { vec![remote_ref.as_str()] } else { Vec::new() };
    if opts.local && !contained(&local_ref, &same_remote)? {
        reasons.push(format!("ローカルの {branch} に、既定ブランチにもリモートにもないコミットがあります"));
    }
    if opts.remote && !contained(&remote_ref, &[])? {
        reasons.push(format!("origin の {branch} に、既定ブランチに取り込まれていないコミットがあります"));
    }
    if !reasons.is_empty() {
        return Err(KumieError::new(ErrorCode::UnmergedBranch, format!("{}（削除するには --force）", reasons.join("。")))
            .with_details(json!({ "reasons": reasons })));
    }
    if !others_using.is_empty() {
        return Err(KumieError::new(
            ErrorCode::BranchInUse,
            format!("{branch} は {} が使用中として記録しています（削除するには --force）", others_using.join("、")),
        )
        .with_details(json!({ "users": others_using })));
    }
    Ok(())
}

/// 削除を行う（`check_delete` の後に呼ぶ）。リモートを先に消し、成功したらローカルを消す
pub fn delete_branch(p: &Project, branch: &str, opts: &DeleteOptions) -> Result<()> {
    p.repo_lock(|| {
        if opts.remote {
            let r = p.git_allow(["push", "origin", "--delete", branch])?;
            if r.code != 0 {
                return Err(KumieError::new(ErrorCode::GitFailed, format!("origin の {branch} を削除できません: {}", r.stderr.trim())));
            }
            p.git_allow(["update-ref", "-d", &format!("refs/remotes/origin/{branch}")])?;
        }
        if opts.local {
            p.git(["branch", "-D", branch])?;
        }
        Ok(())
    })
}
