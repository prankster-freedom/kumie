//! Kumie のコアエンジン（ARC-001）。CLI（kumie-cli）とデスクトップアプリ（src-tauri）の両方から使う唯一の実装。

pub mod board;
pub mod branch;
pub mod context;
pub mod error;
pub mod git;
pub mod github;
pub mod ipc;
mod kumie;
pub mod launch;
pub mod lock;
pub mod metadata;
pub mod project;
pub mod registry;
pub mod remote;
pub mod remote_board;
pub mod sparse;
pub mod types;
pub mod usage;
pub mod util;
pub mod worktree;

pub use board::Board;
pub use branch::DeleteOptions;
pub use launch::{App, Launch};
pub use context::WorktreeContext;
pub use error::{ErrorCode, KumieError, Result};
pub use github::{GitHubRepo, parse_github_url, task_url};
pub use kumie::{Kumie, NewWorktree, ProjectInfo, TreeQuery, github_enabled_by_env};
pub use project::{Project, find_project_root, init_project, open_project};
pub use registry::Registry;
pub use remote::{infer_agent, suggest_agent};
pub use remote_board::RemoteBoard;
pub use sparse::{ApplyOptions, normalize_dirs, outside_cone};
pub use types::*;

/// 表示用の版の表記（`AGENTS.md` 1.9）。
///
/// リリースビルドでは CI がビルド時に `KUMIE_VERSION_OVERRIDE` へ `X.Y.Z (build id: <run_id>)` を渡す。
/// 指定がない（空を含む）ときはクレートの版 `X.Y.Z`。
pub fn version_label(package_version: &str, build_override: Option<&str>) -> String {
    match build_override.map(str::trim) {
        Some(v) if !v.is_empty() => v.to_string(),
        _ => package_version.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_label_prefers_override() {
        assert_eq!(version_label("0.1.0", Some("0.1.0 (build id: 1)")), "0.1.0 (build id: 1)");
        assert_eq!(version_label("0.1.0", Some("  ")), "0.1.0");
        assert_eq!(version_label("0.1.0", None), "0.1.0");
    }
}
