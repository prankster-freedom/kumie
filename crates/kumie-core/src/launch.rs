//! 外部ツールで Worktree を開く（FR-090、ARC-018）。
//!
//! 起動の方法は差し替えられる形にし、テストでは実際に起動せずに、渡すプログラムと引数を確かめる。

use crate::error::{ErrorCode, KumieError, Result};
use crate::git::hide_window;
use serde::Serialize;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// 開くツール
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum App {
    Vscode,
    Antigravity,
    Claude,
}

impl App {
    pub const ALL: [App; 3] = [App::Vscode, App::Antigravity, App::Claude];

    pub fn as_str(self) -> &'static str {
        match self {
            App::Vscode => "vscode",
            App::Antigravity => "antigravity",
            App::Claude => "claude",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            App::Vscode => "VS Code",
            App::Antigravity => "Antigravity",
            App::Claude => "Claude",
        }
    }

    pub fn parse(s: &str) -> Result<App> {
        App::ALL.into_iter().find(|a| a.as_str() == s.trim()).ok_or_else(|| {
            KumieError::invalid(format!("開くツールが不正です: {s}（vscode・antigravity・claude のどれか）"))
        })
    }

    /// `PATH` で探すコマンド名（Claude はリンクで開くため持たない）
    fn command(self) -> Option<&'static str> {
        match self {
            App::Vscode => Some("code"),
            App::Antigravity => Some("antigravity"),
            App::Claude => None,
        }
    }
}

/// 起動するプログラムと引数
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    pub program: PathBuf,
    pub args: Vec<OsString>,
}

/// `PATH` の各フォルダから `<name>.cmd`、なければ `<name>.exe` を探す
pub fn find_in_path(name: &str, path_var: Option<OsString>) -> Option<PathBuf> {
    let dirs: Vec<PathBuf> = path_var.map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    for ext in ["cmd", "exe"] {
        for d in &dirs {
            let f = d.join(format!("{name}.{ext}"));
            if f.is_file() {
                return Some(f);
            }
        }
    }
    None
}

/// URL のクエリ値として使えるようにパーセントエンコードする（英数字と `-._~` 以外）
pub fn percent_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Claude デスクトップアプリで開くリンク（公式サポート記事「Open Claude Desktop with a link」の形）
pub fn claude_link(folder: &str) -> String {
    format!("claude://code/new?folder={}", percent_encode(folder))
}

/// レジストリに `claude://` の関連付けがあるか
fn claude_registered() -> bool {
    let mut cmd = Command::new("reg");
    cmd.args(["query", r"HKEY_CLASSES_ROOT\claude"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    hide_window(&mut cmd);
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

/// 起動の内容を決める。`path_var`: 環境変数 `PATH`、`claude_ok`: `claude://` を開けるか
pub fn plan(app: App, folder: &Path, path_var: Option<OsString>, claude_ok: bool) -> Result<Launch> {
    // エクスプローラーと Claude は区切りが `/` のパスを正しく扱わない場合がある
    let folder = folder.to_string_lossy().replace('/', "\\");
    match app.command() {
        Some(name) => {
            let program = find_in_path(name, path_var).ok_or_else(|| {
                KumieError::new(
                    ErrorCode::Unsupported,
                    format!("{} を開けません。`{name}` コマンドが PATH にありません（{} を入れ、PATH に追加してください）", app.label(), app.label()),
                )
            })?;
            Ok(Launch { program, args: vec![OsString::from(folder)] })
        }
        None => {
            if !claude_ok {
                return Err(KumieError::new(
                    ErrorCode::Unsupported,
                    "Claude を開けません。claude:// のリンクを扱うアプリがありません（Claude デスクトップアプリを入れてください）",
                ));
            }
            Ok(Launch { program: PathBuf::from("explorer.exe"), args: vec![OsString::from(claude_link(&folder))] })
        }
    }
}

/// 実際に起動する（終了を待たない）
pub fn spawn(l: &Launch) -> std::io::Result<()> {
    let mut cmd = Command::new(&l.program);
    cmd.args(&l.args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    hide_window(&mut cmd);
    cmd.spawn().map(drop)
}

/// フォルダをツールで開く。`launch` で起動の方法を差し替えられる（テスト用）
pub fn open_with(app: App, folder: &Path, launch: impl FnOnce(&Launch) -> std::io::Result<()>) -> Result<Launch> {
    if !folder.is_dir() {
        return Err(KumieError::not_found(format!("フォルダがありません: {}", folder.display())));
    }
    let claude_ok = app == App::Claude && claude_registered();
    let l = plan(app, folder, std::env::var_os("PATH"), claude_ok)?;
    launch(&l).map_err(|e| KumieError::new(ErrorCode::Unsupported, format!("{} を起動できません: {e}", app.label())))?;
    Ok(l)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_folder_in_link() {
        assert_eq!(claude_link(r"C:\a b\日"), "claude://code/new?folder=C%3A%5Ca%20b%5C%E6%97%A5");
    }

    #[test]
    fn parses_app_names() {
        assert_eq!(App::parse("vscode").unwrap(), App::Vscode);
        assert!(App::parse("emacs").is_err());
    }
}
