//! コアが返すエラー（ARC-001）。`code` は CLI の終了コードと IPC の結果の判断に使う。

use serde::Serialize;
use serde_json::Value;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    NotAProject,
    NotFound,
    AlreadyExists,
    InvalidArgument,
    DirtyPaths,
    DirtyWorktree,
    GitFailed,
    LockTimeout,
    Unsupported,
    IoFailed,
    /// 早送りで取り込めない（FR-061）
    NotFastForward,
    /// 取り込まれていないコミットがあるブランチの削除（FR-062）
    UnmergedBranch,
    /// 他の人が使用中として記録しているブランチの削除（FR-062・036）
    BranchInUse,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ErrorCode::NotAProject => "NOT_A_PROJECT",
            ErrorCode::NotFound => "NOT_FOUND",
            ErrorCode::AlreadyExists => "ALREADY_EXISTS",
            ErrorCode::InvalidArgument => "INVALID_ARGUMENT",
            ErrorCode::DirtyPaths => "DIRTY_PATHS",
            ErrorCode::DirtyWorktree => "DIRTY_WORKTREE",
            ErrorCode::GitFailed => "GIT_FAILED",
            ErrorCode::LockTimeout => "LOCK_TIMEOUT",
            ErrorCode::Unsupported => "UNSUPPORTED",
            ErrorCode::IoFailed => "IO_FAILED",
            ErrorCode::NotFastForward => "NOT_FAST_FORWARD",
            ErrorCode::UnmergedBranch => "UNMERGED_BRANCH",
            ErrorCode::BranchInUse => "BRANCH_IN_USE",
        }
    }
}

/// コード・メッセージ・詳細をもつエラー。JSON では `{ "code", "message", "details" }`。
#[derive(Debug, Clone, Serialize)]
pub struct KumieError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
}

impl KumieError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        KumieError { code, message: message.into(), details: None }
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        KumieError::new(ErrorCode::InvalidArgument, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        KumieError::new(ErrorCode::NotFound, message)
    }
}

impl fmt::Display for KumieError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for KumieError {}

impl From<std::io::Error> for KumieError {
    fn from(e: std::io::Error) -> Self {
        KumieError::new(ErrorCode::IoFailed, format!("ファイルの操作に失敗しました: {e}"))
    }
}

impl From<serde_json::Error> for KumieError {
    fn from(e: serde_json::Error) -> Self {
        KumieError::new(ErrorCode::IoFailed, format!("JSON を扱えません: {e}"))
    }
}

pub type Result<T> = std::result::Result<T, KumieError>;
