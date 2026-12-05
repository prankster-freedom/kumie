//! プロジェクト単位の操作の入口（ARC-001）。CLI と IPC はこの型だけを使う。

use crate::board::Board;
use crate::branch::{DeleteOptions, check_delete, delete_branch, list_branches, pull_branch};
use crate::launch::{self, App, Launch};
use crate::types::{BranchWork, PullResult, UsageList};
use crate::usage::{self, read_usage, write_usage};
use crate::context::{ContextInput, WorktreeContext, render_context, write_context_file};
use crate::error::{KumieError, Result};
use crate::github::{GitHubRepo, parse_github_url, task_url};
use crate::metadata::{MetadataStore, validate_meta};
use crate::project::{Project, open_project};
use crate::remote_board::RemoteBoard;
use crate::remote::{infer_agent, list_orphans, orphan_files, orphan_show, remote_work, suggest_agent};
use crate::sparse::{ApplyOptions, get_tree, apply_sparse};
use crate::types::{CONTEXT_FILE, RemoteBranch, RemoteWork, TreeInfo, WorktreeInfo, WorktreeMeta};
use crate::util::{parse_time, path_str, real_path};
use crate::worktree::{AddOptions, GitState, add_worktree, git_state, is_managed, raw_worktrees, remove_worktree};
use chrono::{DateTime, Utc};
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::sync::OnceLock;

/// GitHub の補完を使うか（`KUMIE_NO_GITHUB=1` で使わない）
pub fn github_enabled_by_env() -> bool {
    std::env::var("KUMIE_NO_GITHUB").map(|v| v != "1").unwrap_or(true)
}

/// 新しい Worktree の作成指定（FR-011）
#[derive(Debug, Clone, Default)]
pub struct NewWorktree {
    pub name: String,
    pub branch: Option<String>,
    pub base: Option<String>,
    pub sparse: Vec<String>,
    pub meta: WorktreeMeta,
}

/// ツリーの対象（FR-020）
#[derive(Debug, Clone, Default)]
pub struct TreeQuery {
    pub reference: Option<String>,
    pub worktree: Option<String>,
}

/// プロジェクトの概要（UI の表示用）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    pub name: String,
    pub root: String,
    pub board_dir: String,
    pub default_branch: String,
    pub remote_url: Option<String>,
    pub github: Option<GitHubRepo>,
}

pub struct Kumie {
    pub project: Project,
    pub meta: MetadataStore,
    pub board: Board,
    use_github: bool,
    gh_cache: OnceLock<Option<GitHubRepo>>,
}

impl Kumie {
    pub fn new(project: Project) -> Self {
        Kumie {
            meta: MetadataStore::new(&project.meta_dir),
            board: Board::new(&project.board_dir),
            project,
            use_github: github_enabled_by_env(),
            gh_cache: OnceLock::new(),
        }
    }

    pub fn open(start: &Path) -> Result<Self> {
        Ok(Kumie::new(open_project(start)?))
    }

    /// GitHub API によるサイズ補完を使うか
    pub fn with_github(mut self, enabled: bool) -> Self {
        self.use_github = enabled;
        self
    }

    pub fn github(&self) -> Option<&GitHubRepo> {
        self.gh_cache.get_or_init(|| parse_github_url(self.project.remote_url().as_deref())).as_ref()
    }

    pub fn info(&self) -> Result<ProjectInfo> {
        Ok(ProjectInfo {
            name: self.project.name(),
            root: path_str(&self.project.root),
            board_dir: path_str(&self.project.board_dir),
            default_branch: self.project.default_branch()?,
            remote_url: self.project.remote_url(),
            github: self.github().cloned(),
        })
    }

    /// FR-010
    pub fn list(&self) -> Result<Vec<WorktreeInfo>> {
        let raws = raw_worktrees(&self.project)?;
        let meta_file = self.meta.read()?;
        // Worktree ごとの git の実行は並行して行う
        let states: Vec<Result<GitState>> = std::thread::scope(|s| {
            let handles: Vec<_> = raws
                .iter()
                .map(|w| s.spawn(move || if w.missing { Ok(GitState::default()) } else { git_state(&w.path) }))
                .collect();
            handles.into_iter().map(|h| h.join().expect("git_state thread panicked")).collect()
        });
        raws.iter()
            .zip(states)
            .map(|(w, st)| {
                let st = st?;
                let name = w.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                let meta = meta_file.worktrees.get(&name).cloned().unwrap_or_default();
                let last_updated_at = [st.last_commit_at.clone(), meta.updated_at.clone()]
                    .into_iter()
                    .flatten()
                    .filter_map(|t| parse_time(&t).map(|d| (d, t)))
                    .max_by_key(|(d, _)| *d)
                    .map(|(_, t)| t);
                Ok(WorktreeInfo {
                    managed: is_managed(&self.project, &w.path),
                    path: path_str(&w.path),
                    branch: w.branch.clone(),
                    head: w.head.clone(),
                    missing: w.missing,
                    dirty: st.dirty,
                    ahead: st.ahead,
                    behind: st.behind,
                    upstream: st.upstream,
                    sparse: st.sparse,
                    last_commit_at: st.last_commit_at,
                    last_updated_at,
                    suggested_assignee: match meta.assignee {
                        Some(_) => None,
                        None => suggest_agent(&path_str(&w.path), w.branch.as_deref()).map(String::from),
                    },
                    meta,
                    context_file: path_str(&w.path.join(CONTEXT_FILE)),
                    name,
                })
            })
            .collect()
    }

    pub fn get(&self, name: &str) -> Result<WorktreeInfo> {
        self.list()?
            .into_iter()
            .find(|w| w.name == name)
            .ok_or_else(|| KumieError::not_found(format!("Worktree が見つかりません: {name}")))
    }

    /// `dir` を含む Worktree（FR-031: エージェントが自分の Worktree を特定する）
    pub fn worktree_at(&self, dir: &Path) -> Result<WorktreeInfo> {
        let abs = real_path(dir);
        self.list()?
            .into_iter()
            .filter(|w| abs.starts_with(Path::new(&w.path)))
            .max_by_key(|w| w.path.len())
            .ok_or_else(|| KumieError::not_found(format!("Worktree の中ではありません: {}", path_str(&abs))))
    }

    /// FR-011
    pub fn add(&self, opts: NewWorktree) -> Result<WorktreeInfo> {
        // 作業主体の指定がなければ、ブランチ名から推測する（FR-033 と同じ規則）。推測できなければ未指定
        // （空文字の指定は「未指定」の指定なので、推測しない）
        let branch_or_name = opts.branch.as_deref().map(str::trim).filter(|b| !b.is_empty()).unwrap_or(&opts.name);
        let given = &opts.meta;
        let meta = WorktreeMeta {
            assignee: given.assignee.clone().or_else(|| infer_agent(branch_or_name).map(String::from)),
            environment: Some(given.environment.clone().unwrap_or_else(|| "local".into())),
            status: Some(given.status.clone().unwrap_or_else(|| "active".into())),
            task: given.task.clone(),
            note: given.note.clone(),
            updated_at: None,
        };
        validate_meta(&meta)?;
        add_worktree(
            &self.project,
            &AddOptions { name: opts.name.clone(), branch: opts.branch, base: opts.base, sparse: opts.sparse },
        )?;
        self.meta.update(&opts.name, &meta)?;
        self.refresh_context(&opts.name)?;
        self.get(&opts.name)
    }

    /// FR-012
    pub fn remove(&self, name: &str, force: bool) -> Result<()> {
        let wt = self.get(name)?;
        remove_worktree(&self.project, Path::new(&wt.path), force)?;
        self.meta.remove(name)
    }

    /// FR-030・031
    pub fn assign(&self, name: &str, patch: &WorktreeMeta) -> Result<WorktreeInfo> {
        validate_meta(patch)?;
        self.get(name)?;
        self.meta.update(name, patch)?;
        self.refresh_context(name)?;
        self.get(name)
    }

    fn context_input(&self, wt: &WorktreeInfo) -> ContextInput {
        ContextInput {
            name: wt.name.clone(),
            path: wt.path.clone(),
            branch: wt.branch.clone(),
            sparse: wt.sparse.clone(),
            meta: wt.meta.clone(),
            task_url: task_url(wt.meta.task.as_deref(), self.github()),
            board_dir: path_str(&self.project.board_dir),
            project_root: path_str(&self.project.root),
        }
    }

    /// FR-032
    pub fn context(&self, name: &str) -> Result<WorktreeContext> {
        let input = self.context_input(&self.get(name)?);
        let markdown = render_context(&input);
        Ok(WorktreeContext { input, markdown })
    }

    pub fn refresh_context(&self, name: &str) -> Result<()> {
        let wt = self.get(name)?;
        if !wt.missing && Path::new(&wt.path).exists() {
            write_context_file(&self.context_input(&wt))?;
        }
        Ok(())
    }

    /// FR-020・021: `worktree` があればその Worktree の HEAD、なければ `reference`（既定は origin の既定ブランチ）
    pub fn tree(&self, q: &TreeQuery) -> Result<TreeInfo> {
        if let Some(name) = q.worktree.as_deref().filter(|n| !n.is_empty()) {
            let wt = self.get(name)?;
            return get_tree(&self.project, &wt.head, Some(Path::new(&wt.path)), self.use_github);
        }
        let reference = match q.reference.as_deref().filter(|r| !r.is_empty()) {
            Some(r) => r.to_string(),
            None => format!("refs/remotes/origin/{}", self.project.default_branch()?),
        };
        get_tree(&self.project, &reference, None, self.use_github)
    }

    /// FR-022・023
    pub fn set_sparse<S: AsRef<str>>(&self, name: &str, dirs: &[S], opts: ApplyOptions) -> Result<WorktreeInfo> {
        let wt = self.get(name)?;
        apply_sparse(Path::new(&wt.path), dirs, opts)?;
        self.refresh_context(name)?;
        self.get(name)
    }

    /// FR-033
    pub fn remote(&self) -> Result<Vec<RemoteWork>> {
        self.remote_at(Utc::now())
    }

    /// 時刻を指定した `remote`（stale の基準。テスト用にも使う）
    pub fn remote_at(&self, now: DateTime<Utc>) -> Result<Vec<RemoteWork>> {
        let checked_out: HashSet<String> = self.list()?.into_iter().filter_map(|w| w.branch).collect();
        remote_work(&self.project, &checked_out, now)
    }

    /// リモートホワイトボード（FR-092）。`branch` が `None` なら既定の `remote-board`
    pub fn remote_board(&self, branch: Option<&str>) -> Result<RemoteBoard<'_>> {
        RemoteBoard::new(&self.project, branch)
    }

    pub fn orphans(&self) -> Result<Vec<RemoteBranch>> {
        list_orphans(&self.project)
    }

    pub fn orphan_files(&self, branch: &str) -> Result<Vec<String>> {
        orphan_files(&self.project, branch)
    }

    pub fn orphan_show(&self, branch: &str, path: &str) -> Result<String> {
        orphan_show(&self.project, branch, path)
    }

    fn checked_out(&self) -> Result<HashSet<String>> {
        Ok(raw_worktrees(&self.project)?.into_iter().filter_map(|w| w.branch).collect())
    }

    /// FR-060（使用中の記録 FR-036 を合わせる）
    pub fn branches(&self) -> Result<Vec<BranchWork>> {
        self.branches_at(Utc::now())
    }

    /// 時刻を指定した `branches`（stale の基準。テスト用にも使う）
    pub fn branches_at(&self, now: DateTime<Utc>) -> Result<Vec<BranchWork>> {
        let mut list = list_branches(&self.project, &self.checked_out()?, now)?;
        let usage = read_usage(&self.project)?;
        for b in &mut list {
            b.usage = usage.branches.get(&b.branch).cloned().unwrap_or_default();
        }
        Ok(list)
    }

    /// FR-061
    pub fn pull(&self, branch: &str) -> Result<PullResult> {
        let wt = raw_worktrees(&self.project)?.into_iter().find(|w| w.branch.as_deref() == Some(branch) && !w.missing);
        pull_branch(&self.project, branch, wt.as_ref().map(|w| w.path.as_path()))
    }

    /// FR-062
    pub fn delete_branch(&self, branch: &str, opts: &DeleteOptions) -> Result<()> {
        let mut opts = opts.clone();
        if !opts.local && !opts.remote {
            opts.local = true;
        }
        let usage = read_usage(&self.project)?;
        check_delete(&self.project, branch, &self.checked_out()?, &usage::others(&usage, branch), &opts)?;
        delete_branch(&self.project, branch, &opts)
    }

    /// FR-036
    pub fn usage(&self) -> Result<UsageList> {
        read_usage(&self.project)
    }

    /// FR-036: 自分を使用中として記録する。この PC でそのブランチを使う Worktree があれば、名前と担当も記録する
    pub fn use_branch(&self, branch: &str) -> Result<UsageList> {
        let wt = self.list()?.into_iter().find(|w| w.branch.as_deref() == Some(branch));
        let record = (wt.as_ref().map(|w| w.name.clone()), wt.and_then(|w| w.meta.assignee));
        write_usage(&self.project, branch, Some(record))?;
        self.usage()
    }

    /// FR-036: 自分の記録を消す
    pub fn release_branch(&self, branch: &str) -> Result<UsageList> {
        write_usage(&self.project, branch, None)?;
        self.usage()
    }

    /// FR-011・036: 作成して、そのブランチを使用中として記録する。記録の失敗は警告として返す
    pub fn add_with_usage(&self, opts: NewWorktree) -> Result<(WorktreeInfo, Option<String>)> {
        let wt = self.add(opts)?;
        let warning = match (&wt.branch, usage::auto_disabled()) {
            (Some(b), false) => self.use_branch(b).err().map(|e| format!("使用中の記録ができませんでした: {}", e.message)),
            _ => None,
        };
        Ok((wt, warning))
    }

    /// FR-012・036: 削除して、自分の記録を消す。記録の失敗は警告として返す
    pub fn remove_with_usage(&self, name: &str, force: bool) -> Result<Option<String>> {
        let branch = self.get(name)?.branch;
        self.remove(name, force)?;
        Ok(match (branch, usage::auto_disabled()) {
            (Some(b), false) => self.release_branch(&b).err().map(|e| format!("使用中の記録を解除できませんでした: {}", e.message)),
            _ => None,
        })
    }

    /// FR-090
    pub fn open_in(&self, name: &str, app: App) -> Result<Launch> {
        self.open_in_with(name, app, launch::spawn)
    }

    /// 起動の方法を差し替えられる `open_in`（テスト用）
    pub fn open_in_with(&self, name: &str, app: App, run: impl FnOnce(&Launch) -> std::io::Result<()>) -> Result<Launch> {
        let wt = self.get(name)?;
        if wt.missing {
            return Err(KumieError::not_found(format!("Worktree のフォルダがありません: {}", wt.path)));
        }
        launch::open_with(app, Path::new(&wt.path), run)
    }
}
