//! Worktree の一覧・作成・削除（FR-010〜012）。メタデータと文脈ファイルは呼び出し側（kumie.rs）が扱う。

use crate::error::{ErrorCode, KumieError, Result};
use crate::git::{git, git_allow, lines};
use crate::project::Project;
use crate::sparse::{list_sparse, normalize_dirs};
use crate::types::CONTEXT_FILE;
use crate::util::{absolute, path_str, real_path};
use serde_json::json;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawWorktree {
    pub path: PathBuf,
    pub head: String,
    pub branch: Option<String>,
    pub missing: bool,
}

/// `git worktree list --porcelain` を解析する（ベアリポジトリ自身は除く）
pub fn parse_worktree_list(text: &str) -> Vec<RawWorktree> {
    let normalized = text.replace("\r\n", "\n");
    let mut result = Vec::new();
    for block in normalized.split("\n\n") {
        let ls = lines(block);
        if ls.is_empty() || ls.contains(&"bare") {
            continue;
        }
        let mut wt = RawWorktree { path: PathBuf::new(), head: String::new(), branch: None, missing: false };
        for l in ls {
            if let Some(p) = l.strip_prefix("worktree ") {
                wt.path = absolute(Path::new(p));
            } else if let Some(h) = l.strip_prefix("HEAD ") {
                wt.head = h.to_string();
            } else if let Some(b) = l.strip_prefix("branch ") {
                wt.branch = Some(b.strip_prefix("refs/heads/").unwrap_or(b).to_string());
            } else if l.starts_with("prunable") {
                wt.missing = true;
            }
        }
        if !wt.path.as_os_str().is_empty() {
            result.push(wt);
        }
    }
    result
}

pub fn raw_worktrees(p: &Project) -> Result<Vec<RawWorktree>> {
    let out = p.git(["worktree", "list", "--porcelain"])?.stdout;
    Ok(parse_worktree_list(&out)
        .into_iter()
        .map(|w| {
            let exists = w.path.exists();
            RawWorktree { path: real_path(&w.path), missing: w.missing || !exists, ..w }
        })
        .collect())
}

pub fn is_managed(p: &Project, path: &Path) -> bool {
    path != p.worktrees_dir && path.starts_with(&p.worktrees_dir)
}

#[derive(Debug, Clone, Default)]
pub struct GitState {
    pub dirty: u32,
    pub ahead: Option<u32>,
    pub behind: Option<u32>,
    pub upstream: Option<String>,
    pub sparse: Option<Vec<String>>,
    pub last_commit_at: Option<String>,
}

/// 1 つの Worktree の Git 状態（FR-010）
pub fn git_state(path: &Path) -> Result<GitState> {
    let st = git(["status", "--porcelain=v2", "--branch", "--untracked-files=all"], path)?;
    let mut s = GitState::default();
    for l in lines(&st.stdout) {
        if let Some(u) = l.strip_prefix("# branch.upstream ") {
            s.upstream = Some(u.to_string());
        } else if let Some(ab) = l.strip_prefix("# branch.ab ") {
            let mut it = ab.split_whitespace();
            let a = it.next().and_then(|x| x.strip_prefix('+')).and_then(|x| x.parse().ok());
            let b = it.next().and_then(|x| x.strip_prefix('-')).and_then(|x| x.parse().ok());
            if let (Some(a), Some(b)) = (a, b) {
                s.ahead = Some(a);
                s.behind = Some(b);
            }
        } else if !l.starts_with('#') {
            s.dirty += 1;
        }
    }
    let log = git_allow(["log", "-1", "--format=%cI"], path)?;
    let t = log.stdout.trim();
    s.last_commit_at = (log.code == 0 && !t.is_empty()).then(|| t.to_string());
    s.sparse = list_sparse(path)?;
    Ok(s)
}

/// Windows の予約されたデバイス名（ディレクトリ名に使えない）
fn is_reserved_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.len() == 4
            && stem.as_bytes()[3].is_ascii_digit()
            && stem.as_bytes()[3] != b'0')
}

pub fn validate_name(name: &str) -> Result<()> {
    let b = name.as_bytes();
    let ok = !b.is_empty()
        && b.len() <= 100
        && b[0].is_ascii_alphanumeric()
        && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
        && !name.ends_with(".lock")
        && !name.ends_with('.')
        && !is_reserved_name(name);
    if ok {
        Ok(())
    } else {
        Err(KumieError::invalid(format!("Worktree 名が不正です: {name}（英数字・. _ - のみ）")))
    }
}

#[derive(Debug, Clone, Default)]
pub struct AddOptions {
    pub name: String,
    pub branch: Option<String>,
    pub base: Option<String>,
    pub sparse: Vec<String>,
}

fn ref_exists(p: &Project, r: &str) -> Result<bool> {
    Ok(p.git_allow(["rev-parse", "--verify", "--quiet", &format!("{r}^{{commit}}")])?.code == 0)
}

/// ブランチの決め方（FR-011）に従って `git worktree add` の引数を組み立てる。戻り値の bool はブランチを新しく作るか。
fn worktree_add_args(p: &Project, path: &Path, branch: &str, base: Option<&str>) -> Result<(Vec<String>, bool)> {
    let path = path_str(path);
    if ref_exists(p, &format!("refs/heads/{branch}"))? {
        // 使われていないローカルブランチが origin より遅れていれば早送りする
        if ref_exists(p, &format!("refs/remotes/origin/{branch}"))? {
            let ff = p.git_allow([
                "merge-base".to_string(),
                "--is-ancestor".to_string(),
                format!("refs/heads/{branch}"),
                format!("refs/remotes/origin/{branch}"),
            ])?;
            if ff.code == 0 {
                p.git_allow(["branch".to_string(), "-f".to_string(), branch.to_string(), format!("refs/remotes/origin/{branch}")])?;
            }
        }
        let args = ["worktree", "add", "--no-checkout", &path, branch];
        return Ok((args.iter().map(|s| s.to_string()).collect(), false));
    }
    // リモートに同名のブランチがあるときは、ベースの指定にかかわらずそれを追跡する（別のコミットに同名ブランチを作らない）
    if ref_exists(p, &format!("refs/remotes/origin/{branch}"))? {
        let remote = format!("refs/remotes/origin/{branch}");
        let args = ["worktree", "add", "--no-checkout", "--track", "-b", branch, &path, &remote];
        return Ok((args.iter().map(|s| s.to_string()).collect(), true));
    }
    let from = match base {
        Some(b) => b.to_string(),
        None => format!("origin/{}", p.default_branch()?),
    };
    if !ref_exists(p, &from)? {
        return Err(KumieError::not_found(format!("ベースが見つかりません: {from}")));
    }
    // 新しいブランチの上流をベースにすると Push 待ち数が誤解を招くため、上流は付けない
    let args = ["worktree", "add", "--no-checkout", "--no-track", "-b", branch, &path, &from];
    Ok((args.iter().map(|s| s.to_string()).collect(), true))
}

/// FR-011: `--no-checkout` → `sparse-checkout set` → `checkout`。失敗時は作りかけを片付ける。
pub fn add_worktree(p: &Project, opts: &AddOptions) -> Result<PathBuf> {
    validate_name(&opts.name)?;
    let branch = opts.branch.as_deref().map(str::trim).filter(|b| !b.is_empty()).unwrap_or(&opts.name).to_string();
    let base = opts.base.as_deref().map(str::trim).filter(|b| !b.is_empty());
    let dirs = normalize_dirs(&opts.sparse)?;
    let path = p.worktrees_dir.join(&opts.name);
    if path.exists() {
        return Err(KumieError::new(ErrorCode::AlreadyExists, format!("既に存在します: {}", path_str(&path))));
    }
    fs::create_dir_all(&p.worktrees_dir)?;

    let created = p.repo_lock(|| {
        let (args, created) = worktree_add_args(p, &path, &branch, base)?;
        p.git(&args)?;
        Ok(created)
    })?;
    let finish = || -> Result<()> {
        if !dirs.is_empty() {
            let mut args = vec!["sparse-checkout", "set", "--cone"];
            args.extend(dirs.iter().map(|s| s.as_str()));
            git(args, &path)?;
        }
        git(["checkout"], &path)?;
        Ok(())
    };
    if let Err(e) = finish() {
        let _ = p.repo_lock(|| {
            p.git_allow([OsStr::new("worktree"), OsStr::new("remove"), OsStr::new("--force"), path.as_os_str()])?;
            let _ = fs::remove_dir_all(&path);
            p.git_allow(["worktree", "prune"])?;
            if created {
                p.git_allow(["branch", "-D", &branch])?;
            }
            Ok(())
        });
        return Err(e);
    }
    Ok(real_path(&path))
}

/// FR-012
pub fn remove_worktree(p: &Project, path: &Path, force: bool) -> Result<()> {
    if path.exists() {
        let st = git_state(path)?;
        if st.dirty > 0 && !force {
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            return Err(KumieError::new(
                ErrorCode::DirtyWorktree,
                format!("未コミットの変更があります（{} 件）: {name}", st.dirty),
            )
            .with_details(json!({ "dirty": st.dirty })));
        }
        // Kumie が置いたファイルは先に消す
        let _ = fs::remove_file(path.join(CONTEXT_FILE));
    }
    p.repo_lock(|| {
        let mut args = vec![OsStr::new("worktree"), OsStr::new("remove")];
        if force {
            args.push(OsStr::new("--force"));
        }
        args.push(path.as_os_str());
        let r = p.git_allow(args)?;
        if r.code != 0 && path.exists() {
            return Err(KumieError::new(
                ErrorCode::GitFailed,
                format!("Worktree を削除できません: {}", r.stderr.trim()),
            ));
        }
        p.git_allow(["worktree", "prune"])?;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_porcelain_list() {
        let text = "worktree /p/.bare\nbare\n\nworktree /p/worktrees/a\nHEAD abc\nbranch refs/heads/feat/x\n\nworktree /p/worktrees/b\nHEAD def\ndetached\nprunable gitdir file points to non-existent location\n";
        let list = parse_worktree_list(text);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].branch.as_deref(), Some("feat/x"));
        assert_eq!(list[0].head, "abc");
        assert!(list[1].missing);
        assert_eq!(list[1].branch, None);
    }

    #[test]
    fn rejects_reserved_and_bad_names() {
        for bad in ["../evil", "-x", "a b", "x.lock", "CON", "nul.txt", "com1", "a.", ""] {
            assert!(validate_name(bad).is_err(), "{bad}");
        }
        for good in ["wt-web", "a.b_c-1", "com0", "console"] {
            assert!(validate_name(good).is_ok(), "{good}");
        }
    }
}
