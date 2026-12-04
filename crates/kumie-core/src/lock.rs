//! プロセス間の排他ロック（ARC-011）。ロックファイルに PID と取得時刻を書く。
//!
//! 新規作成だけを許す開き方で作るため、同じプロセス内の別スレッドとも直列化される。

use crate::error::{ErrorCode, KumieError, Result};
use crate::util::path_str;
use serde_json::{Value, json};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::Path;
use std::thread::sleep;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const STALE_MS: u128 = 10 * 60 * 1000;
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(60);

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

/// プロセスが存在するか
pub fn is_alive(pid: u32) -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, GetLastError, STILL_ACTIVE};
        use windows_sys::Win32::System::Threading::{
            GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        };
        // SAFETY: Win32 API をドキュメントどおりに呼び、取得したハンドルは必ず閉じる
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                // 存在するが権限がない場合はアクセス拒否になる
                return GetLastError() == ERROR_ACCESS_DENIED;
            }
            let mut code: u32 = 0;
            let ok = GetExitCodeProcess(h, &mut code);
            CloseHandle(h);
            ok != 0 && code == STILL_ACTIVE as u32
        }
    }
    #[cfg(not(windows))]
    {
        let Ok(pid) = libc::pid_t::try_from(pid) else { return false };
        // SAFETY: シグナル 0 は送信せず存在だけを確かめる
        let r = unsafe { libc::kill(pid, 0) };
        r == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
    }
}

fn is_stale(path: &Path) -> bool {
    let Ok(text) = fs::read_to_string(path) else {
        // 消された直後は取り直せばよい。読めないだけでは古いとみなさない
        return false;
    };
    let Ok(info) = serde_json::from_str::<Value>(&text) else {
        // 書き込み途中の可能性があるため、読めないだけでは古いとみなさない
        return false;
    };
    let (Some(pid), Some(at)) = (info["pid"].as_u64(), info["at"].as_u64()) else {
        return true;
    };
    if now_ms().saturating_sub(at as u128) > STALE_MS {
        return true;
    }
    match u32::try_from(pid) {
        Ok(pid) => !is_alive(pid),
        Err(_) => true,
    }
}

fn try_acquire(path: &Path) -> Result<bool> {
    match OpenOptions::new().write(true).create_new(true).open(path) {
        Ok(mut f) => {
            let body = json!({ "pid": std::process::id(), "at": now_ms() as u64 });
            f.write_all(body.to_string().as_bytes())?;
            Ok(true)
        }
        Err(e) if e.kind() == ErrorKind::AlreadyExists => Ok(false),
        // Windows では、他の保持者が削除中（削除待ち）のロックファイルを開くとアクセス拒否になる。
        // 使用中と同じに扱って待つ（本当に権限がない場合は LOCK_TIMEOUT になる）
        Err(e) if cfg!(windows) && e.kind() == ErrorKind::PermissionDenied => Ok(false),
        Err(e) => Err(e.into()),
    }
}

struct Guard<'a>(&'a Path);

impl Drop for Guard<'_> {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.0);
    }
}

/// ロックを取って `f` を実行する。`timeout` を過ぎても取れなければ `LOCK_TIMEOUT`。
pub fn with_lock<T>(path: &Path, timeout: Duration, f: impl FnOnce() -> Result<T>) -> Result<T> {
    let deadline = Instant::now() + timeout;
    let mut wait = Duration::from_millis(25);
    while !try_acquire(path)? {
        if is_stale(path) {
            let _ = fs::remove_file(path);
            continue;
        }
        if Instant::now() > deadline {
            return Err(KumieError::new(
                ErrorCode::LockTimeout,
                format!("ロックを取得できません: {}", path_str(path)),
            )
            .with_details(json!({ "path": path_str(path) })));
        }
        sleep(wait);
        wait = (wait * 2).min(Duration::from_millis(500));
    }
    let _guard = Guard(path);
    f()
}
