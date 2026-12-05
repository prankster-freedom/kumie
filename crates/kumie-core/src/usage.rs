//! ブランチの使用中の記録（FR-036、ARC-017）。
//!
//! リモートホワイトボードの既定のブランチの `.kumie/branch-usage.json` に置く。書き込みは `remote_board.rs` の
//! 書き込み（取得し直し・当て直し）を使い、読み取りは手元の `origin/remote-board` だけを見る。

use crate::error::{ErrorCode, KumieError, Result};
use crate::project::Project;
use crate::remote_board::{DEFAULT_BRANCH, RemoteBoard};
use crate::types::{UsageFile, UsageIdentity, UsageList, UsageRecord};
use crate::util::iso_now;

/// 記録のファイルのパス（リモートホワイトボードの中）
pub const USAGE_PATH: &str = ".kumie/branch-usage.json";

/// PC 名。Windows の `COMPUTERNAME`、なければ `HOSTNAME`、それもなければ `unknown`
pub fn host_name() -> String {
    ["COMPUTERNAME", "HOSTNAME"]
        .iter()
        .filter_map(|k| std::env::var(k).ok())
        .map(|v| v.trim().to_string())
        .find(|v| !v.is_empty())
        .unwrap_or_else(|| "unknown".to_string())
}

/// 自分（`user.name` と PC 名）。未設定なら `None`。
///
/// git がコミットの作成者を決めるのと同じく、環境変数 `GIT_AUTHOR_NAME` があればそれを先に使う
pub fn identity(p: &Project) -> Result<Option<UsageIdentity>> {
    let from_env = std::env::var("GIT_AUTHOR_NAME").ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let user = match from_env {
        Some(u) => u,
        None => {
            let r = p.git_allow(["config", "--get", "user.name"])?;
            let u = r.stdout.trim();
            if r.code != 0 || u.is_empty() {
                return Ok(None);
            }
            u.to_string()
        }
    };
    Ok(Some(UsageIdentity { user, host: host_name() }))
}

fn require_identity(p: &Project) -> Result<UsageIdentity> {
    identity(p)?.ok_or_else(|| {
        KumieError::invalid("Git の user.name が設定されていないため、使用中の記録を書けません（git config --global user.name \"<名前>\"）")
    })
}

fn parse(text: &str) -> Result<UsageFile> {
    serde_json::from_str(text).map_err(|e| {
        KumieError::new(ErrorCode::IoFailed, format!("使用中の記録（{USAGE_PATH}）を読めません。JSON が壊れています: {e}"))
    })
}

fn render(file: &UsageFile) -> Result<String> {
    Ok(format!("{}\n", serde_json::to_string_pretty(file)?))
}

/// 手元の `origin/remote-board` から記録を読む（ネットワークを使わない）
pub fn read_usage(p: &Project) -> Result<UsageList> {
    let me = identity(p)?;
    let tracking = format!("refs/remotes/origin/{DEFAULT_BRANCH}");
    let empty = |warnings| UsageList { exists: false, me: me.clone(), branches: Default::default(), warnings };
    let r = p.git_allow(["rev-parse", "--verify", "--quiet", &format!("{tracking}^{{commit}}")])?;
    if r.code != 0 {
        return Ok(empty(Vec::new()));
    }
    let board = RemoteBoard::new(p, None)?;
    let Some(text) = board.read(r.stdout.trim(), USAGE_PATH)? else {
        return Ok(empty(Vec::new()));
    };
    match parse(&text) {
        Ok(file) => Ok(UsageList { exists: true, me, branches: file.branches, warnings: Vec::new() }),
        Err(e) => Ok(empty(vec![e.message])),
    }
}

/// 自分の記録を加える・更新する（`Some`）か消す（`None`）。他の人の記録は変えない
pub fn write_usage(p: &Project, branch: &str, record: Option<(Option<String>, Option<String>)>) -> Result<()> {
    if branch.is_empty() || branch.starts_with('-') || p.git_allow(["check-ref-format", &format!("refs/heads/{branch}")])?.code != 0 {
        return Err(KumieError::invalid(format!("ブランチ名が不正です: {branch}")));
    }
    let me = require_identity(p)?;
    let board = RemoteBoard::new(p, None)?;
    let message = match record {
        Some(_) => format!("usage: use {branch} ({}@{})", me.user, me.host),
        None => format!("usage: release {branch} ({}@{})", me.user, me.host),
    };
    let now = iso_now();
    board.write(USAGE_PATH, &message, |cur| {
        let mut file = match cur {
            Some(text) => parse(text)?,
            None => UsageFile::default(),
        };
        let list = file.branches.entry(branch.to_string()).or_default();
        let mine = |r: &UsageRecord| r.user == me.user && r.host == me.host;
        let since = list.iter().find(|r| mine(r)).map(|r| r.since.clone());
        list.retain(|r| !mine(r));
        if let Some((worktree, assignee)) = &record {
            list.push(UsageRecord {
                user: me.user.clone(),
                host: me.host.clone(),
                worktree: worktree.clone(),
                assignee: assignee.clone(),
                since: since.unwrap_or_else(|| now.clone()),
            });
            list.sort_by(|a, b| a.since.cmp(&b.since).then_with(|| a.who().cmp(&b.who())));
        }
        if list.is_empty() {
            file.branches.remove(branch);
        }
        render(&file)
    })?;
    Ok(())
}

/// 自分以外の記録の使用者（`user@host`）
pub fn others(list: &UsageList, branch: &str) -> Vec<String> {
    list.branches
        .get(branch)
        .map(|rs| {
            rs.iter()
                .filter(|r| list.me.as_ref().is_none_or(|m| r.user != m.user || r.host != m.host))
                .map(UsageRecord::who)
                .collect()
        })
        .unwrap_or_default()
}

/// 自動の記録を止めているか（`KUMIE_NO_USAGE=1`）
pub fn auto_disabled() -> bool {
    std::env::var("KUMIE_NO_USAGE").map(|v| v == "1").unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn others_excludes_me() {
        let rec = |u: &str, h: &str| UsageRecord { user: u.into(), host: h.into(), worktree: None, assignee: None, since: "x".into() };
        let mut list = UsageList {
            exists: true,
            me: Some(UsageIdentity { user: "a".into(), host: "pc1".into() }),
            branches: Default::default(),
            warnings: Vec::new(),
        };
        list.branches.insert("b".into(), vec![rec("a", "pc1"), rec("a", "pc2"), rec("c", "pc1")]);
        assert_eq!(others(&list, "b"), vec!["a@pc2".to_string(), "c@pc1".to_string()]);
        assert!(others(&list, "none").is_empty());
    }
}
