//! GitHub 連携（FR-021 のサイズ補完、FR-030 のタスク URL）。
//!
//! `gh` CLI がない・未認証なら `None` を返して黙って退く。

use crate::git::hide_window;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GitHubRepo {
    pub owner: String,
    pub repo: String,
}

fn strip_suffix_ci<'a>(s: &'a str, suffix: &str) -> &'a str {
    if s.len() >= suffix.len() && s[s.len() - suffix.len()..].eq_ignore_ascii_case(suffix) {
        &s[..s.len() - suffix.len()]
    } else {
        s
    }
}

/// https / ssh / scp 形式の github.com の URL から owner/repo を取り出す
pub fn parse_github_url(url: Option<&str>) -> Option<GitHubRepo> {
    let s = url?.trim();
    let pos = s.to_ascii_lowercase().find("github.com")?;
    let rest = &s[pos + "github.com".len()..];
    let rest = rest.strip_prefix('/').or_else(|| rest.strip_prefix(':'))?;
    let rest = rest.strip_suffix('/').unwrap_or(rest);
    let (owner, repo) = rest.split_once('/')?;
    let repo = strip_suffix_ci(repo, ".git");
    if owner.is_empty() || repo.is_empty() || repo.contains('/') {
        return None;
    }
    Some(GitHubRepo { owner: owner.to_string(), repo: repo.to_string() })
}

/// タスク表記（#12、12、URL）を URL にする。GitHub 以外で番号だけなら `None`。
pub fn task_url(task: Option<&str>, gh: Option<&GitHubRepo>) -> Option<String> {
    let task = task?;
    let lower = task.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return Some(task.to_string());
    }
    let t = task.trim();
    let num = t.strip_prefix('#').unwrap_or(t);
    if !num.is_empty() && num.chars().all(|c| c.is_ascii_digit()) {
        if let Some(gh) = gh {
            return Some(format!("https://github.com/{}/{}/issues/{num}", gh.owner, gh.repo));
        }
    }
    None
}

fn run_gh(args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("gh");
    cmd.args(args)
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    hide_window(&mut cmd);
    let out = cmd.output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

#[derive(Deserialize)]
struct GhTree {
    #[serde(default)]
    truncated: bool,
    #[serde(default)]
    tree: Vec<GhTreeEntry>,
}

#[derive(Deserialize)]
struct GhTreeEntry {
    path: String,
    #[serde(rename = "type")]
    kind: String,
    size: Option<u64>,
}

/// ツリーの全ファイルのサイズを GitHub API から得る（パス → バイト数）。
///
/// ツリー ID はローカルとリモートで同じため、ツリー ID 単位でキャッシュする。
pub fn github_tree_sizes(gh: &GitHubRepo, tree_sha: &str, cache_dir: &Path) -> Option<HashMap<String, u64>> {
    let cache_file = cache_dir.join(format!("sizes-{tree_sha}.json"));
    if let Some(cached) = fs::read_to_string(&cache_file).ok().and_then(|t| serde_json::from_str(&t).ok()) {
        return Some(cached);
    }
    let path = format!("repos/{}/{}/git/trees/{tree_sha}?recursive=1", gh.owner, gh.repo);
    let out = run_gh(&["api", &path])?;
    let data: GhTree = serde_json::from_str(&out).ok()?;
    let sizes: HashMap<String, u64> = data
        .tree
        .into_iter()
        .filter(|e| e.kind == "blob")
        .filter_map(|e| e.size.map(|s| (e.path, s)))
        .collect();
    // 切り詰められた結果は不完全なのでキャッシュしない
    if !data.truncated && fs::create_dir_all(cache_dir).is_ok() {
        if let Ok(text) = serde_json::to_string(&sizes) {
            let _ = fs::write(&cache_file, text);
        }
    }
    Some(sizes)
}
