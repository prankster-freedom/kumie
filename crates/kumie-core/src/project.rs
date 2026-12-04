//! Kumie が管理するプロジェクト（ルートのディレクトリ構成は SRS core-engine 1 章）。

use crate::error::{ErrorCode, KumieError, Result};
use crate::git::{GitOutput, git, git_allow, git_out, lines};
use crate::lock::{DEFAULT_TIMEOUT, with_lock};
use crate::registry::Registry;
use crate::types::{BARE_DIR, BOARD_DIR, Branches, CONTEXT_FILE, META_DIR, WORKTREES_DIR};
use crate::util::{path_str, real_path};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct Project {
    pub root: PathBuf,
    pub bare: PathBuf,
    pub meta_dir: PathBuf,
    pub board_dir: PathBuf,
    pub worktrees_dir: PathBuf,
}

impl Project {
    pub fn new(root: &Path) -> Self {
        let root = real_path(root);
        Project {
            bare: root.join(BARE_DIR),
            meta_dir: root.join(META_DIR),
            board_dir: root.join(BOARD_DIR),
            worktrees_dir: root.join(WORKTREES_DIR),
            root,
        }
    }

    pub fn name(&self) -> String {
        self.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
    }

    /// ベアリポジトリで git を実行する
    pub fn git<I, S>(&self, args: I) -> Result<GitOutput>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        git(args, &self.bare)
    }

    pub fn git_allow<I, S>(&self, args: I) -> Result<GitOutput>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        git_allow(args, &self.bare)
    }

    pub fn git_out<I, S>(&self, args: I) -> Result<String>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        git_out(args, &self.bare)
    }

    /// リポジトリ単位の操作を直列化する（ARC-011）
    pub fn repo_lock<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        fs::create_dir_all(&self.meta_dir)?;
        with_lock(&self.meta_dir.join("repo.lock"), DEFAULT_TIMEOUT, f)
    }

    /// リモートの既定ブランチ名（例: main）
    pub fn default_branch(&self) -> Result<String> {
        let r = self.git_allow(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])?;
        let s = r.stdout.trim();
        if r.code == 0 && !s.is_empty() {
            return Ok(s.strip_prefix("origin/").unwrap_or(s).to_string());
        }
        let head = self.git_allow(["symbolic-ref", "--short", "HEAD"])?;
        let s = head.stdout.trim();
        if head.code == 0 && !s.is_empty() {
            return Ok(s.to_string());
        }
        Ok("main".to_string())
    }

    /// FR-003
    pub fn fetch(&self) -> Result<()> {
        self.repo_lock(|| self.git(["fetch", "--prune", "origin"]).map(|_| ()))
    }

    pub fn remote_url(&self) -> Option<String> {
        let r = self.git_allow(["config", "--get", "remote.origin.url"]).ok()?;
        (r.code == 0).then(|| r.stdout.trim().to_string())
    }

    /// ローカルブランチと origin のブランチの一覧（FR-051）
    pub fn branches(&self) -> Result<Branches> {
        let out = self.git_out(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"])?;
        let mut local = Vec::new();
        let mut remote = Vec::new();
        for r in lines(&out) {
            if let Some(b) = r.strip_prefix("refs/heads/") {
                local.push(b.to_string());
            } else if r != "refs/remotes/origin/HEAD" {
                if let Some(b) = r.strip_prefix("refs/remotes/origin/") {
                    remote.push(b.to_string());
                }
            }
        }
        Ok(Branches { local, remote })
    }
}

/// `start` から上位へたどって `.bare` を持つディレクトリを探す
pub fn find_project_root(start: &Path) -> Option<PathBuf> {
    let mut dir = real_path(start);
    loop {
        if dir.join(BARE_DIR).is_dir() {
            return Some(dir);
        }
        if !dir.pop() {
            return None;
        }
    }
}

pub fn open_project(start: &Path) -> Result<Project> {
    match find_project_root(start) {
        Some(root) => Ok(Project::new(&root)),
        None => Err(KumieError::new(
            ErrorCode::NotAProject,
            format!("Kumie のプロジェクトが見つかりません: {}", path_str(&real_path(start))),
        )),
    }
}

/// Worktree の中で Git 管理外にするパス（FR-032・041）。`.bare/info/exclude` に書く。
fn ensure_excludes(bare: &Path) -> Result<()> {
    let excludes = [format!("/{CONTEXT_FILE}"), format!("/{BOARD_DIR}")];
    let file = bare.join("info").join("exclude");
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let current = fs::read_to_string(&file).unwrap_or_default();
    let have: Vec<&str> = current.lines().collect();
    let add: Vec<&String> = excludes.iter().filter(|e| !have.contains(&e.as_str())).collect();
    if add.is_empty() {
        return Ok(());
    }
    let sep = if current.is_empty() || current.ends_with('\n') { "" } else { "\n" };
    let body: Vec<&str> = add.iter().map(|s| s.as_str()).collect();
    fs::write(&file, format!("{current}{sep}# Kumie\n{}\n", body.join("\n")))?;
    Ok(())
}

/// ベアクローン直後の古いローカルブランチを整理し、既定ブランチに上流を設定する
fn tidy_branches(p: &Project) -> Result<()> {
    let def = p.default_branch()?;
    let Branches { local, remote } = p.branches()?;
    for b in &local {
        if *b != def && remote.contains(b) {
            p.git_allow(["branch", "-D", b])?;
        }
    }
    if remote.contains(&def) {
        p.git_allow(["branch".to_string(), format!("--set-upstream-to=origin/{def}"), def.clone()])?;
    }
    Ok(())
}

/// FR-001: `url` があればクローンし、なければ既存の `.bare` を取り込む
pub fn init_project(dir: &Path, url: Option<&str>, registry: &Registry) -> Result<Project> {
    let root = real_path(dir);
    let bare = root.join(BARE_DIR);
    match url {
        Some(url) => {
            if bare.exists() {
                return Err(KumieError::new(
                    ErrorCode::AlreadyExists,
                    format!("既に存在します: {}", path_str(&bare)),
                ));
            }
            fs::create_dir_all(&root)?;
            git(
                [OsStr::new("clone"), OsStr::new("--bare"), OsStr::new("--filter=blob:none"), OsStr::new(url), bare.as_os_str()],
                &root,
            )?;
        }
        None if !bare.exists() => {
            return Err(KumieError::invalid(format!(
                "URL の指定がなく、既存の {BARE_DIR} もありません: {}",
                path_str(&root)
            )));
        }
        None => {}
    }
    let p = Project::new(&root);
    p.git(["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"])?;
    p.git(["fetch", "--prune", "origin"])?;
    p.git_allow(["remote", "set-head", "origin", "--auto"])?;
    tidy_branches(&p)?;
    for d in [&p.meta_dir, &p.board_dir, &p.worktrees_dir] {
        fs::create_dir_all(d)?;
    }
    let dot_git = p.root.join(".git");
    if !dot_git.exists() {
        fs::write(&dot_git, format!("gitdir: ./{BARE_DIR}\n"))?;
    }
    ensure_excludes(&p.bare)?;
    registry.register(&p.root)?;
    Ok(p)
}
