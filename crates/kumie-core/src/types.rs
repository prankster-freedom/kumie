//! コア全体で共有する型と定数（ARC-001）。UI は同じ形の JSON を IPC から受け取る。

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const ASSIGNEES: &[&str] = &["human", "claude-code", "antigravity", "copilot", "cursor"];
pub const STATUSES: &[&str] = &["active", "review", "blocked", "idle"];
pub const ENVIRONMENTS: &[&str] = &["local", "remote"];

pub const CONTEXT_FILE: &str = ".kumie-context.md";
pub const BOARD_DIR: &str = ".shared-board";
pub const META_DIR: &str = ".kumie";
pub const WORKTREES_DIR: &str = "worktrees";
pub const BARE_DIR: &str = ".bare";

/// Worktree に紐づく運用メタデータ（FR-030、ARC-010）。
///
/// 更新（パッチ）にも使い、`None` は「変えない」、空文字は「消す」を表す。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeMeta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assignee: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetadataFile {
    pub version: u32,
    #[serde(default)]
    pub worktrees: BTreeMap<String, WorktreeMeta>,
}

impl Default for MetadataFile {
    fn default() -> Self {
        MetadataFile { version: 1, worktrees: BTreeMap::new() }
    }
}

/// Worktree 一覧の 1 件（FR-010）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    pub name: String,
    pub path: String,
    pub branch: Option<String>,
    pub head: String,
    /// Kumie の worktrees/ 配下にあるか
    pub managed: bool,
    /// ディレクトリが存在しない（prunable）場合 true
    pub missing: bool,
    pub dirty: u32,
    /// 上流がなければ null
    pub ahead: Option<u32>,
    pub behind: Option<u32>,
    pub upstream: Option<String>,
    /// スパースでなければ null（＝全体）
    pub sparse: Option<Vec<String>>,
    pub last_commit_at: Option<String>,
    pub last_updated_at: Option<String>,
    pub meta: WorktreeMeta,
    /// 担当が未指定のときに提案する作業主体（FR-035）。保存はしない。担当があるか推測できなければ null
    pub suggested_assignee: Option<String>,
    /// 文脈ファイル（FR-032）のパス
    pub context_file: String,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TreeDirStat {
    pub path: String,
    /// 配下（再帰）のファイル数
    pub files: u64,
    /// 配下のサイズ合計。不明な分は含まない
    pub bytes: u64,
    /// 配下のうちサイズが分かったファイル数
    pub sized_files: u64,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SizeSource {
    /// GitHub API
    Github,
    /// チェックアウト済みのファイルだけ実測
    Local,
    /// サイズ不明
    None,
}

/// ディレクトリツリーと集計（FR-020・021）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeInfo {
    #[serde(rename = "ref")]
    pub reference: String,
    pub commit: String,
    pub size_source: SizeSource,
    pub root_files: TreeDirStat,
    pub dirs: Vec<TreeDirStat>,
    pub total_files: u64,
}

/// Worktree に紐づいていないリモートブランチの 1 件（FR-033）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteWork {
    pub branch: String,
    /// ブランチ名から推測した作業主体。推測できなければ null
    pub agent: Option<String>,
    pub last_commit_at: String,
    pub subject: String,
}

/// Worktree に紐づいていないブランチの 1 件（FR-060）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchWork {
    pub branch: String,
    /// ローカルにあるか
    pub local: bool,
    /// origin にあるか
    pub remote: bool,
    /// ローカルが origin より進んでいる数。片方にしかなければ null
    pub ahead: Option<u32>,
    /// ローカルが origin より遅れている数。片方にしかなければ null
    pub behind: Option<u32>,
    /// ローカルのコミットがすべて origin（既定ブランチか同名のブランチ）に含まれるか。ローカルがなければ true
    pub merged: bool,
    /// ブランチ名から推測した作業主体。推測できなければ null
    pub agent: Option<String>,
    pub last_commit_at: String,
    pub subject: String,
    /// リモートの使用中の記録（FR-036）
    pub usage: Vec<UsageRecord>,
}

/// 取り込み（FR-061）の結果
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullResult {
    pub branch: String,
    /// 取り込んだか（最新なら false）
    pub updated: bool,
    /// チェックアウト中の Worktree のパス。なければ null
    pub worktree: Option<String>,
    pub from: String,
    pub to: String,
}

/// ブランチの使用中の記録の 1 件（FR-036、ARC-017）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageRecord {
    pub user: String,
    pub host: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assignee: Option<String>,
    pub since: String,
}

impl UsageRecord {
    /// 画面と CLI に出す使用者の表記（`user@host`）
    pub fn who(&self) -> String {
        format!("{}@{}", self.user, self.host)
    }
}

/// 使用中の記録のファイル（`.kumie/branch-usage.json`、FR-036）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsageFile {
    pub version: u32,
    #[serde(default)]
    pub branches: BTreeMap<String, Vec<UsageRecord>>,
}

impl Default for UsageFile {
    fn default() -> Self {
        UsageFile { version: 1, branches: BTreeMap::new() }
    }
}

/// 自分（使用者の組、FR-036）
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UsageIdentity {
    pub user: String,
    pub host: String,
}

/// 使用中の記録の一覧（FR-036）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageList {
    /// 記録のファイルが手元の origin/remote-board にあるか
    pub exists: bool,
    /// 自分。`user.name` が未設定なら null
    pub me: Option<UsageIdentity>,
    pub branches: BTreeMap<String, Vec<UsageRecord>>,
    /// 読めなかったときの理由（壊れた JSON など）
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
}

/// origin のブランチ（Orphan ブランチの一覧に使う）
#[derive(Debug, Clone, Serialize)]
pub struct RemoteBranch {
    pub branch: String,
    pub date: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardEntry {
    pub name: String,
    /// バイト数。リモートホワイトボードでは中身を取得しないため持たない（FR-092）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    pub modified_at: String,
}

/// ホワイトボードの出どころ（FR-092 の `kumie board`）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BoardSource {
    Local,
    Remote,
}

impl BoardSource {
    pub fn as_str(self) -> &'static str {
        match self {
            BoardSource::Local => "local",
            BoardSource::Remote => "remote",
        }
    }
}

/// リモートホワイトボードの一覧（FR-092）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteBoardList {
    pub branch: String,
    /// origin にブランチがあるか（なければ一覧は空）
    pub exists: bool,
    pub entries: Vec<BoardEntry>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectEntry {
    pub id: usize,
    pub name: String,
    pub root: String,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Branches {
    pub local: Vec<String>,
    pub remote: Vec<String>,
}

/// トークン数の目安（FR-021）: バイト数 ÷ 4
pub fn estimate_tokens(bytes: u64) -> u64 {
    (bytes as f64 / 4.0).round() as u64
}
