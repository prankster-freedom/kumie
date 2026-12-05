//! ローカルホワイトボード（FR-040）。`.shared-board/` の外を指すパスは受け付けない（ARC-013）。
//!
//! ファイル名の検査と追記の見出しは、リモートホワイトボード（`remote_board.rs`、FR-092）と共通にする。

use crate::error::{ErrorCode, KumieError, Result};
use crate::types::BoardEntry;
use crate::util::{absolute, iso_from};
use chrono::{DateTime, Local};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Debug, Clone)]
pub struct Board {
    pub dir: PathBuf,
}

fn invalid_name(name: &str) -> KumieError {
    KumieError::invalid(format!("ホワイトボードのファイル名が不正です: {name}"))
}

/// ホワイトボードのファイル名を `/` 区切りの相対パスにする。
/// 空・絶対パス・ドライブ文字・空や `.`・`..` の区切りは拒否する（ARC-013）
pub fn normalize_name(name: &str) -> Result<String> {
    let n = name.replace('\\', "/");
    let n = n.trim();
    let b = n.as_bytes();
    let drive = b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':';
    if n.is_empty() || n.starts_with('/') || drive || n.split('/').any(|s| s.is_empty() || s == "." || s == "..") {
        return Err(invalid_name(name));
    }
    Ok(n.to_string())
}

/// 追記の見出し（日時と投稿者）
pub fn append_header(author: &str, now: DateTime<Local>) -> String {
    format!("## {} — {author}", format_local(now))
}

/// 現在の内容 `current`（なければ `None`）に、見出しと本文を足した内容
pub fn appended(current: Option<&str>, header: &str, text: &str) -> String {
    let cur = current.unwrap_or("");
    let prefix = if cur.is_empty() || cur.ends_with("\n\n") {
        ""
    } else if cur.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    format!("{cur}{prefix}{header}\n\n{}\n", text.trim_end())
}

impl Board {
    pub fn new(dir: &Path) -> Self {
        Board { dir: dir.to_path_buf() }
    }

    /// 掲示板内の相対パスを絶対パスにする。外に出るものは拒否する。
    pub fn resolve(&self, name: &str) -> Result<PathBuf> {
        let n = name.replace('\\', "/");
        let n = n.trim();
        let b = n.as_bytes();
        let drive = b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':';
        if n.is_empty() || n.starts_with('/') || drive || n.split('/').any(|s| s == "..") {
            return Err(invalid_name(name));
        }
        let base = absolute(&self.dir);
        let abs = absolute(&base.join(n));
        if abs == base || !abs.starts_with(&base) {
            return Err(invalid_name(name));
        }
        Ok(abs)
    }

    pub fn list(&self) -> Result<Vec<BoardEntry>> {
        fn walk(base: &Path, dir: &Path, out: &mut Vec<BoardEntry>) -> Result<()> {
            let entries = match fs::read_dir(dir) {
                Ok(e) => e,
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
                Err(e) => return Err(e.into()),
            };
            for e in entries {
                let e = e?;
                let file_name = e.file_name().to_string_lossy().into_owned();
                if file_name.starts_with('.') {
                    continue;
                }
                let ft = e.file_type()?;
                let abs = e.path();
                if ft.is_dir() {
                    walk(base, &abs, out)?;
                } else if ft.is_file() {
                    let m = e.metadata()?;
                    let rel = abs.strip_prefix(base).unwrap_or(&abs);
                    let name: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
                    out.push(BoardEntry {
                        name: name.join("/"),
                        size: Some(m.len()),
                        modified_at: iso_from(m.modified().unwrap_or(SystemTime::UNIX_EPOCH)),
                    });
                }
            }
            Ok(())
        }
        let mut result = Vec::new();
        walk(&self.dir, &self.dir, &mut result)?;
        result.sort_by(|a, b| b.modified_at.cmp(&a.modified_at).then_with(|| a.name.cmp(&b.name)));
        Ok(result)
    }

    /// フォルダをエクスプローラーで開く（FR-040）。フォルダがなければ作らずに知らせる。
    pub fn open_folder(&self) -> Result<()> {
        self.open_folder_with(|dir| std::process::Command::new("explorer.exe").arg(dir).spawn().map(drop))
    }

    /// 起動の方法を差し替えられる形（テスト用）。`launch` にはエクスプローラーに渡すパスが入る。
    pub fn open_folder_with(&self, launch: impl FnOnce(&str) -> std::io::Result<()>) -> Result<()> {
        if !self.dir.is_dir() {
            return Err(KumieError::not_found("ローカルホワイトボードは未作成です"));
        }
        // エクスプローラーは区切りが `/` のパスを開けず、別の場所を表示する
        let dir = absolute(&self.dir).to_string_lossy().replace('/', "\\");
        launch(&dir).map_err(|e| KumieError::new(ErrorCode::Unsupported, format!("エクスプローラーを起動できません: {e}")))
    }

    pub fn show(&self, name: &str) -> Result<String> {
        let abs = self.resolve(name)?;
        match fs::read(&abs) {
            Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
            Err(e) if e.kind() == ErrorKind::NotFound => {
                Err(KumieError::not_found(format!("ローカルホワイトボードのファイルがありません: {name}")))
            }
            Err(e) => Err(e.into()),
        }
    }

    /// 新規作成。既にあれば `overwrite` 指定時のみ上書き。
    pub fn post(&self, name: &str, text: &str, overwrite: bool) -> Result<BoardEntry> {
        let abs = self.resolve(name)?;
        if let Some(dir) = abs.parent() {
            fs::create_dir_all(dir)?;
        }
        let mut opts = OpenOptions::new();
        opts.write(true);
        if overwrite {
            opts.create(true).truncate(true);
        } else {
            opts.create_new(true);
        }
        match opts.open(&abs) {
            Ok(mut f) => f.write_all(text.as_bytes())?,
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                return Err(KumieError::new(
                    ErrorCode::AlreadyExists,
                    format!("既に存在します: {name}（追記は append）"),
                ));
            }
            Err(e) => return Err(e.into()),
        }
        self.entry(name, &abs)
    }

    /// 日時と投稿者の見出しを付けて追記する。ファイルがなければ作る。
    pub fn append(&self, name: &str, text: &str, author: &str) -> Result<BoardEntry> {
        self.append_at(name, text, author, Local::now())
    }

    pub fn append_at(&self, name: &str, text: &str, author: &str, now: DateTime<Local>) -> Result<BoardEntry> {
        let abs = self.resolve(name)?;
        if let Some(dir) = abs.parent() {
            fs::create_dir_all(dir)?;
        }
        let cur = fs::read_to_string(&abs).ok();
        // 追記分だけを書き足す（既存の内容は書き直さない）
        let all = appended(cur.as_deref(), &append_header(author, now), text);
        let added = &all[cur.as_deref().map_or(0, str::len)..];
        let mut f = OpenOptions::new().create(true).append(true).open(&abs)?;
        f.write_all(added.as_bytes())?;
        drop(f);
        self.entry(name, &abs)
    }

    fn entry(&self, name: &str, abs: &Path) -> Result<BoardEntry> {
        let m = fs::metadata(abs)?;
        Ok(BoardEntry {
            name: normalize_name(name)?,
            size: Some(m.len()),
            modified_at: iso_from(m.modified().unwrap_or(SystemTime::UNIX_EPOCH)),
        })
    }
}

/// ローカル時刻を UTC からの差つきで表す（例: 2026-12-03 18:00 +09:00）
pub fn format_local(d: DateTime<Local>) -> String {
    d.format("%Y-%m-%d %H:%M %:z").to_string()
}
