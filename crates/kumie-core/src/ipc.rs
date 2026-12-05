//! IPC 窓口（ARC-005・ARC-012）。デスクトップアプリの UI から、コマンド名と JSON の引数で呼ばれる。
//!
//! アプリ（src-tauri）は IPC コマンド `kumie` をここへ委譲するだけにし、取り決めをここで集中して検査する。

use crate::branch::DeleteOptions;
use crate::error::{ErrorCode, KumieError, Result};
use crate::launch::App;
use crate::kumie::{Kumie, NewWorktree, TreeQuery};
use crate::project::{Project, init_project};
use crate::registry::Registry;
use crate::sparse::ApplyOptions;
use crate::types::WorktreeMeta;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// IPC の実行環境（アプリの起動時に作る）
#[derive(Debug, Clone)]
pub struct IpcContext {
    pub registry: Registry,
    /// 起動時に `--root` で指定されたプロジェクト
    pub initial_root: Option<PathBuf>,
    /// 画面に出す版の表記
    pub version: String,
    /// GitHub API によるサイズ補完を使うか
    pub use_github: bool,
}

/// UI が呼べるコマンドの一覧（未知のコマンドを拒否するため、ここに載っていないものは受け付けない）
pub const COMMANDS: &[&str] = &[
    "app.info",
    "projects.list",
    "projects.add",
    "projects.init",
    "projects.remove",
    "project.info",
    "fetch",
    "worktrees.list",
    "worktrees.add",
    "worktrees.remove",
    "worktrees.assign",
    "worktrees.context",
    "worktrees.sparse",
    "branches",
    "tree",
    "remote",
    "localBoard.list",
    "localBoard.show",
    "localBoard.post",
    "localBoard.append",
    "localBoard.open",
    "remoteBoard.list",
    "remoteBoard.show",
    "remoteBoard.post",
    "remoteBoard.append",
    "orphans.list",
    "orphans.files",
    "orphans.show",
    "branches.list",
    "branches.pull",
    "branches.delete",
    "usage.list",
    "usage.use",
    "usage.release",
    "worktrees.open",
];

fn parse<T: DeserializeOwned>(args: &Value) -> Result<T> {
    let v = if args.is_null() { json!({}) } else { args.clone() };
    serde_json::from_value(v).map_err(|e| KumieError::invalid(format!("引数が不正です: {e}")))
}

fn to_value<T: serde::Serialize>(v: T) -> Result<Value> {
    serde_json::to_value(v).map_err(KumieError::from)
}

#[derive(Deserialize)]
struct ProjectArg {
    project: usize,
}

#[derive(Deserialize)]
struct RootArg {
    root: String,
}

#[derive(Deserialize)]
struct InitArg {
    dir: String,
    #[serde(default)]
    url: Option<String>,
}

#[derive(Deserialize)]
struct NameArg {
    project: usize,
    name: String,
}

#[derive(Deserialize)]
struct AddArg {
    project: usize,
    name: String,
    #[serde(default)]
    branch: Option<String>,
    #[serde(default)]
    base: Option<String>,
    #[serde(default)]
    sparse: Vec<String>,
    #[serde(default)]
    meta: WorktreeMeta,
}

#[derive(Deserialize)]
struct RemoveArg {
    project: usize,
    name: String,
    #[serde(default)]
    force: bool,
}

#[derive(Deserialize)]
struct AssignArg {
    project: usize,
    name: String,
    meta: WorktreeMeta,
}

#[derive(Deserialize)]
struct SparseArg {
    project: usize,
    name: String,
    dirs: Vec<String>,
    #[serde(default)]
    stash: bool,
    #[serde(default)]
    force: bool,
}

#[derive(Deserialize)]
struct TreeArg {
    project: usize,
    #[serde(default, rename = "ref")]
    reference: Option<String>,
    #[serde(default)]
    worktree: Option<String>,
}

#[derive(Deserialize)]
struct FileArg {
    project: usize,
    /// リモートホワイトボードの読み書き先（省略時は `remote-board`。ローカルでは使わない）
    #[serde(default)]
    branch: Option<String>,
    file: String,
}

#[derive(Deserialize)]
struct PostArg {
    project: usize,
    /// リモートホワイトボードの読み書き先（省略時は `remote-board`。ローカルでは使わない）
    #[serde(default)]
    branch: Option<String>,
    file: String,
    text: String,
    #[serde(default)]
    overwrite: bool,
}

#[derive(Deserialize)]
struct AppendArg {
    project: usize,
    /// リモートホワイトボードの読み書き先（省略時は `remote-board`。ローカルでは使わない）
    #[serde(default)]
    branch: Option<String>,
    file: String,
    text: String,
    #[serde(default)]
    author: Option<String>,
}

#[derive(Deserialize)]
struct BoardArg {
    project: usize,
    #[serde(default)]
    branch: Option<String>,
}

#[derive(Deserialize)]
struct BranchArg {
    project: usize,
    branch: String,
}

#[derive(Deserialize)]
struct DeleteBranchArg {
    project: usize,
    branch: String,
    #[serde(default)]
    local: bool,
    #[serde(default)]
    remote: bool,
    #[serde(default)]
    force: bool,
}

#[derive(Deserialize)]
struct OpenArg {
    project: usize,
    name: String,
    app: String,
}

#[derive(Deserialize)]
struct OrphanShowArg {
    project: usize,
    branch: String,
    path: String,
}

/// 使用中の自動の記録（FR-036）に失敗したとき、結果に `usageWarning` を加える
fn with_usage_warning(mut v: Value, warning: Option<String>) -> Result<Value> {
    if let (Some(w), Some(obj)) = (warning, v.as_object_mut()) {
        obj.insert("usageWarning".into(), Value::String(w));
    }
    Ok(v)
}

/// 画面からの追記の投稿者。指定がなければ人間とする（FR-040）
fn ui_author(author: &Option<String>) -> &str {
    author.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("human")
}

impl IpcContext {
    /// 登録簿の番号からプロジェクトを開く
    fn open(&self, id: usize) -> Result<Kumie> {
        let entry = self.registry.get(id)?;
        if !entry.exists {
            return Err(KumieError::not_found(format!("プロジェクトが見つかりません: {}", entry.root)));
        }
        Ok(Kumie::new(Project::new(Path::new(&entry.root))).with_github(self.use_github))
    }

    fn initial_project(&self) -> Option<usize> {
        let root = self.initial_root.as_deref()?;
        self.registry.find(root).map(|p| p.id)
    }
}

/// コマンドを実行して結果の JSON を返す。失敗は `KumieError`（UI へは `{code, message, details}`）。
pub fn dispatch(ctx: &IpcContext, cmd: &str, args: &Value) -> Result<Value> {
    match cmd {
        "app.info" => Ok(json!({ "version": ctx.version, "initialProject": ctx.initial_project() })),
        "projects.list" => to_value(ctx.registry.list()),
        "projects.add" => {
            let a: RootArg = parse(args)?;
            to_value(ctx.registry.register(Path::new(&a.root))?)
        }
        "projects.init" => {
            let a: InitArg = parse(args)?;
            let url = a.url.as_deref().map(str::trim).filter(|u| !u.is_empty());
            init_project(Path::new(&a.dir), url, &ctx.registry)?;
            to_value(ctx.registry.list())
        }
        "projects.remove" => {
            let a: RootArg = parse(args)?;
            to_value(ctx.registry.unregister(Path::new(&a.root))?)
        }
        "project.info" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.info()?)
        }
        "fetch" => {
            let a: ProjectArg = parse(args)?;
            ctx.open(a.project)?.project.fetch()?;
            Ok(json!({ "ok": true }))
        }
        "worktrees.list" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.list()?)
        }
        "worktrees.add" => {
            let a: AddArg = parse(args)?;
            let k = ctx.open(a.project)?;
            let (wt, warning) =
                k.add_with_usage(NewWorktree { name: a.name, branch: a.branch, base: a.base, sparse: a.sparse, meta: a.meta })?;
            with_usage_warning(to_value(wt)?, warning)
        }
        "worktrees.remove" => {
            let a: RemoveArg = parse(args)?;
            let warning = ctx.open(a.project)?.remove_with_usage(&a.name, a.force)?;
            with_usage_warning(json!({ "removed": a.name }), warning)
        }
        "worktrees.open" => {
            let a: OpenArg = parse(args)?;
            let app = App::parse(&a.app)?;
            let l = ctx.open(a.project)?.open_in(&a.name, app)?;
            Ok(json!({ "app": app, "program": l.program.to_string_lossy() }))
        }
        "branches.list" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.branches()?)
        }
        "branches.pull" => {
            let a: BranchArg = parse(args)?;
            to_value(ctx.open(a.project)?.pull(&a.branch)?)
        }
        "branches.delete" => {
            let a: DeleteBranchArg = parse(args)?;
            let opts = DeleteOptions { local: a.local, remote: a.remote, force: a.force };
            ctx.open(a.project)?.delete_branch(&a.branch, &opts)?;
            Ok(json!({ "deleted": a.branch, "local": a.local || !a.remote, "remote": a.remote }))
        }
        "usage.list" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.usage()?)
        }
        "usage.use" => {
            let a: BranchArg = parse(args)?;
            to_value(ctx.open(a.project)?.use_branch(&a.branch)?)
        }
        "usage.release" => {
            let a: BranchArg = parse(args)?;
            to_value(ctx.open(a.project)?.release_branch(&a.branch)?)
        }
        "worktrees.assign" => {
            let a: AssignArg = parse(args)?;
            to_value(ctx.open(a.project)?.assign(&a.name, &a.meta)?)
        }
        "worktrees.context" => {
            let a: NameArg = parse(args)?;
            to_value(ctx.open(a.project)?.context(&a.name)?)
        }
        "worktrees.sparse" => {
            let a: SparseArg = parse(args)?;
            let opts = ApplyOptions { stash: a.stash, force: a.force };
            to_value(ctx.open(a.project)?.set_sparse(&a.name, &a.dirs, opts)?)
        }
        "branches" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.project.branches()?)
        }
        "tree" => {
            let a: TreeArg = parse(args)?;
            to_value(ctx.open(a.project)?.tree(&TreeQuery { reference: a.reference, worktree: a.worktree })?)
        }
        "remote" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.remote()?)
        }
        "localBoard.list" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.board.list()?)
        }
        "localBoard.show" => {
            let a: FileArg = parse(args)?;
            let text = ctx.open(a.project)?.board.show(&a.file)?;
            Ok(json!({ "name": a.file, "text": text }))
        }
        "localBoard.post" => {
            let a: PostArg = parse(args)?;
            to_value(ctx.open(a.project)?.board.post(&a.file, &a.text, a.overwrite)?)
        }
        "localBoard.append" => {
            let a: AppendArg = parse(args)?;
            to_value(ctx.open(a.project)?.board.append(&a.file, &a.text, ui_author(&a.author))?)
        }
        "remoteBoard.list" => {
            let a: BoardArg = parse(args)?;
            let k = ctx.open(a.project)?;
            to_value(k.remote_board(a.branch.as_deref())?.list()?)
        }
        "remoteBoard.show" => {
            let a: FileArg = parse(args)?;
            let k = ctx.open(a.project)?;
            let board = k.remote_board(a.branch.as_deref())?;
            let text = board.show(&a.file)?;
            Ok(json!({ "branch": board.branch, "name": a.file, "text": text }))
        }
        "remoteBoard.post" => {
            let a: PostArg = parse(args)?;
            let k = ctx.open(a.project)?;
            to_value(k.remote_board(a.branch.as_deref())?.post(&a.file, &a.text, a.overwrite)?)
        }
        "remoteBoard.append" => {
            let a: AppendArg = parse(args)?;
            let k = ctx.open(a.project)?;
            to_value(k.remote_board(a.branch.as_deref())?.append(&a.file, &a.text, ui_author(&a.author))?)
        }
        "localBoard.open" => {
            let a: ProjectArg = parse(args)?;
            ctx.open(a.project)?.board.open_folder()?;
            Ok(json!({ "ok": true }))
        }
        "orphans.list" => {
            let a: ProjectArg = parse(args)?;
            to_value(ctx.open(a.project)?.orphans()?)
        }
        "orphans.files" => {
            let a: BranchArg = parse(args)?;
            to_value(ctx.open(a.project)?.orphan_files(&a.branch)?)
        }
        "orphans.show" => {
            let a: OrphanShowArg = parse(args)?;
            let text = ctx.open(a.project)?.orphan_show(&a.branch, &a.path)?;
            Ok(json!({ "branch": a.branch, "path": a.path, "text": text }))
        }
        _ => Err(KumieError::new(ErrorCode::InvalidArgument, format!("不明なコマンドです: {cmd}"))),
    }
}

/// 失敗を UI へ返す形（`{code, message, details}`）にする
pub fn error_value(e: &KumieError) -> Value {
    serde_json::to_value(e).unwrap_or_else(|_| json!({ "code": e.code.as_str(), "message": e.message }))
}
