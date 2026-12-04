//! パスと日時の補助。

use chrono::{DateTime, SecondsFormat, Utc};
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

/// 絶対パスにし、`.`・`..` を畳み、区切り文字を OS の形にそろえる（存在しないパスにも使える）。
pub fn absolute(p: &Path) -> PathBuf {
    let abs = std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf());
    let mut out = PathBuf::new();
    for c in abs.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// 存在するパスは実パス（シンボリックリンク・Windows の短い名前を解決した形）にする。
///
/// git が返すパスと比べるため（Windows の `RUNNER~1` など）。Windows の `\\?\` 形式にはしない（dunce）。
pub fn real_path(p: &Path) -> PathBuf {
    let abs = absolute(p);
    dunce::canonicalize(&abs).unwrap_or(abs)
}

/// 表示・JSON 用の文字列
pub fn path_str(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// `child` が `parent` 自身またはその配下か（どちらも実パスで渡す）
pub fn is_within(parent: &Path, child: &Path) -> bool {
    child.starts_with(parent)
}

/// `2026-12-03T00:00:00.000Z` の形の現在時刻
pub fn iso_now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn iso_from(t: SystemTime) -> String {
    DateTime::<Utc>::from(t).to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// 日時の文字列を比べられる値にする（読めなければ None）
pub fn parse_time(s: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s).ok().map(|d| d.with_timezone(&Utc))
}
