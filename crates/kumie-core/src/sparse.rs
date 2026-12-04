//! スパースチェックアウト（FR-020〜023）。ツリー取得・集計では Blob を取得しない（NFR-002）。

use crate::error::{ErrorCode, KumieError, Result};
use crate::git::{git, git_allow};
use crate::github::{github_tree_sizes, parse_github_url};
use crate::project::Project;
use crate::types::{SizeSource, TreeDirStat, TreeInfo};
use serde_json::json;
use std::collections::HashMap;
use std::fs;
use std::path::Path;

fn split_z(text: &str) -> Vec<&str> {
    text.split('\0').filter(|s| !s.is_empty()).collect()
}

/// 対象ディレクトリの指定を正規化して検証する（Cone モードはディレクトリ単位）
pub fn normalize_dirs<S: AsRef<str>>(dirs: &[S]) -> Result<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for raw in dirs {
        let raw = raw.as_ref();
        let mut d = raw.trim().replace('\\', "/");
        if let Some(s) = d.strip_prefix("./") {
            d = s.to_string();
        }
        let d = d.trim_matches('/').to_string();
        if d.is_empty() {
            continue;
        }
        let drive = d.len() >= 2 && d.as_bytes()[0].is_ascii_alphabetic() && d.as_bytes()[1] == b':';
        if d.starts_with('-') || d.split('/').any(|s| s == ".." || s == ".") || drive {
            return Err(KumieError::invalid(format!("ディレクトリの指定が不正です: {raw}")));
        }
        if !out.contains(&d) {
            out.push(d);
        }
    }
    out.sort();
    Ok(out)
}

fn sizes_for(
    p: &Project,
    tree_sha: &str,
    files: &[&str],
    worktree: Option<&Path>,
    use_github: bool,
) -> (SizeSource, HashMap<String, u64>) {
    if use_github {
        if let Some(gh) = parse_github_url(p.remote_url().as_deref()) {
            if let Some(sizes) = github_tree_sizes(&gh, tree_sha, &p.meta_dir.join("cache")) {
                return (SizeSource::Github, sizes);
            }
        }
    }
    let mut sizes = HashMap::new();
    if let Some(wt) = worktree {
        for f in files {
            // チェックアウトされていないファイルは測らない
            if let Ok(m) = fs::metadata(wt.join(f)) {
                if m.is_file() {
                    sizes.insert((*f).to_string(), m.len());
                }
            }
        }
    }
    let source = if sizes.is_empty() { SizeSource::None } else { SizeSource::Local };
    (source, sizes)
}

/// FR-020・021: ディレクトリ一覧と各ディレクトリ配下のファイル数・サイズ
pub fn get_tree(p: &Project, reference: &str, worktree: Option<&Path>, use_github: bool) -> Result<TreeInfo> {
    let r = p.git_allow(["rev-parse", "--verify", "--quiet", &format!("{reference}^{{commit}}")])?;
    let commit = r.stdout.trim().to_string();
    if r.code != 0 || commit.is_empty() {
        return Err(KumieError::not_found(format!("参照が見つかりません: {reference}")));
    }
    let tree_sha = p.git_out(["rev-parse", &format!("{commit}^{{tree}}")])?;
    let dirs_out = p.git(["ls-tree", "-d", "-r", "-z", "--name-only", &commit])?.stdout;
    let files_out = p.git(["ls-tree", "-r", "-z", "--name-only", &commit])?.stdout;
    let dirs = split_z(&dirs_out);
    let files = split_z(&files_out);
    let (source, sizes) = sizes_for(p, &tree_sha, &files, worktree, use_github);

    let mut stats: Vec<TreeDirStat> =
        dirs.iter().map(|d| TreeDirStat { path: (*d).to_string(), ..Default::default() }).collect();
    let index: HashMap<String, usize> = dirs.iter().enumerate().map(|(i, d)| ((*d).to_string(), i)).collect();
    let mut root = TreeDirStat::default();
    for f in &files {
        let size = sizes.get(*f).copied();
        let parts: Vec<&str> = f.split('/').collect();
        let add = |t: &mut TreeDirStat| {
            t.files += 1;
            if let Some(s) = size {
                t.bytes += s;
                t.sized_files += 1;
            }
        };
        if parts.len() == 1 {
            add(&mut root);
        }
        for i in 1..parts.len() {
            if let Some(&ix) = index.get(&parts[..i].join("/")) {
                add(&mut stats[ix]);
            }
        }
    }
    Ok(TreeInfo {
        reference: reference.to_string(),
        commit,
        size_source: source,
        root_files: root,
        dirs: stats,
        total_files: files.len() as u64,
    })
}

/// 現在のスパース対象。スパースでなければ `None`（＝全体）
pub fn list_sparse(worktree: &Path) -> Result<Option<Vec<String>>> {
    let enabled = git_allow(["config", "--get", "core.sparseCheckout"], worktree)?;
    if enabled.stdout.trim() != "true" {
        return Ok(None);
    }
    let r = git_allow(["sparse-checkout", "list"], worktree)?;
    if r.code != 0 {
        return Ok(None);
    }
    Ok(Some(crate::git::lines(&r.stdout).into_iter().map(String::from).collect()))
}

/// 変更・未追跡のパス（git status -z）。リネームは新旧両方を返す。
pub fn changed_paths(worktree: &Path) -> Result<Vec<String>> {
    let out = git(["status", "--porcelain=v1", "-z", "--untracked-files=all"], worktree)?.stdout;
    let tokens: Vec<&str> = out.split('\0').collect();
    let mut paths = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        let t = tokens[i];
        if t.len() >= 4 {
            paths.push(t[3..].to_string());
            let x = t.as_bytes()[0];
            if (x == b'R' || x == b'C') && i + 1 < tokens.len() {
                i += 1;
                paths.push(tokens[i].to_string());
            }
        }
        i += 1;
    }
    Ok(paths)
}

/// Cone モードで `dirs` を対象にしたとき、外に出るパス。
///
/// Cone モードの対象は「ルート直下のファイル」「対象ディレクトリの祖先の直下のファイル」「対象ディレクトリ配下の全て」。
pub fn outside_cone<S: AsRef<str>, D: AsRef<str>>(paths: &[S], dirs: &[D]) -> Vec<String> {
    if dirs.is_empty() {
        return Vec::new();
    }
    paths
        .iter()
        .map(|p| p.as_ref())
        .filter(|f| {
            let Some(slash) = f.rfind('/') else { return false };
            let parent = &f[..slash];
            !dirs.iter().map(|d| d.as_ref()).any(|d| {
                f.starts_with(&format!("{d}/")) || d == parent || d.starts_with(&format!("{parent}/"))
            })
        })
        .map(String::from)
        .collect()
}

#[derive(Debug, Clone, Copy, Default)]
pub struct ApplyOptions {
    pub stash: bool,
    pub force: bool,
}

/// FR-022・023: `dirs` が空なら全体に戻す
pub fn apply_sparse<S: AsRef<str>>(worktree: &Path, dirs_in: &[S], opts: ApplyOptions) -> Result<Option<Vec<String>>> {
    let dirs = normalize_dirs(dirs_in)?;
    let outside = outside_cone(&changed_paths(worktree)?, &dirs);
    if !outside.is_empty() && !opts.force {
        if !opts.stash {
            return Err(KumieError::new(ErrorCode::DirtyPaths, "対象外になるパスに未コミットの変更があります")
                .with_details(json!({ "paths": outside })));
        }
        let mut args = vec!["stash", "push", "--include-untracked", "-m", "kumie: sparse apply", "--"];
        args.extend(outside.iter().map(|s| s.as_str()));
        git(args, worktree)?;
    }
    if dirs.is_empty() {
        git(["sparse-checkout", "disable"], worktree)?;
    } else {
        let mut args = vec!["sparse-checkout", "set", "--cone"];
        args.extend(dirs.iter().map(|s| s.as_str()));
        git(args, worktree)?;
    }
    list_sparse(worktree)
}
