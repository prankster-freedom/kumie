//! git の実行（ADS 1.2）。シェルを介さず引数を配列で渡し、ロック競合は待って再試行する（ARC-011）。

use crate::error::{ErrorCode, KumieError, Result};
use serde_json::json;
use std::ffi::{OsStr, OsString};
use std::path::Path;
use std::io::Write;
use std::process::{Command, Stdio};
use std::thread::sleep;
use std::time::Duration;

const LOCK_RETRIES: u32 = 5;

#[derive(Debug, Clone)]
pub struct GitOutput {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

/// Windows で子プロセスのコンソールの窓を開かない（アプリから呼ぶため）
pub(crate) fn hide_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

fn to_args<I, S>(args: I) -> Vec<OsString>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    args.into_iter().map(|a| a.as_ref().to_os_string()).collect()
}

/// git に渡す標準入力と追加の環境変数
#[derive(Debug, Clone, Copy, Default)]
pub struct GitIo<'a> {
    pub input: Option<&'a [u8]>,
    pub envs: &'a [(&'a str, &'a OsStr)],
}

/// git を 1 回実行する
fn spawn_git(args: &[OsString], cwd: &Path, io: GitIo) -> Result<GitOutput> {
    let fail = |e: std::io::Error| KumieError::new(ErrorCode::GitFailed, format!("git を起動できません: {e}"));
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .stdin(if io.input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (k, v) in io.envs {
        cmd.env(k, v);
    }
    hide_window(&mut cmd);
    let mut child = cmd.spawn().map_err(fail)?;
    if let (Some(input), Some(mut stdin)) = (io.input, child.stdin.take()) {
        stdin.write_all(input).map_err(fail)?;
    }
    let out = child.wait_with_output().map_err(fail)?;
    Ok(GitOutput {
        code: out.status.code().unwrap_or(1),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

/// git がロックファイルの競合で失敗したことを示す標準エラーの形
fn is_lock_error(stderr: &str) -> bool {
    let s = stderr.to_lowercase();
    s.contains(".lock': file exists")
        || s.contains(".lock\": file exists")
        || s.contains(".lock: file exists")
        || (s.contains("unable to create '") && s.contains(".lock'"))
        || s.contains("another git process seems to be running")
}

/// git を実行する。ロック競合は待って再試行する。終了コードが 0 以外でもエラーにしない。
pub fn git_allow<I, S>(args: I, cwd: &Path) -> Result<GitOutput>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    git_allow_io(args, cwd, GitIo::default())
}

/// 標準入力・環境変数を渡せる `git_allow`
pub fn git_allow_io<I, S>(args: I, cwd: &Path, io: GitIo) -> Result<GitOutput>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let args = to_args(args);
    let mut result = spawn_git(&args, cwd, io)?;
    for attempt in 0..LOCK_RETRIES {
        if result.code == 0 || !is_lock_error(&result.stderr) {
            break;
        }
        sleep(Duration::from_millis(200 * 2u64.pow(attempt)));
        result = spawn_git(&args, cwd, io)?;
    }
    Ok(result)
}

/// git を実行し、失敗は `GIT_FAILED` にする
pub fn git<I, S>(args: I, cwd: &Path) -> Result<GitOutput>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    git_io(args, cwd, GitIo::default())
}

/// 標準入力・環境変数を渡せる `git`
pub fn git_io<I, S>(args: I, cwd: &Path, io: GitIo) -> Result<GitOutput>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let args = to_args(args);
    let r = git_allow_io(&args, cwd, io)?;
    if r.code != 0 {
        let first = args.first().map(|a| a.to_string_lossy().into_owned()).unwrap_or_default();
        let list: Vec<String> = args.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        return Err(KumieError::new(
            ErrorCode::GitFailed,
            format!("git {first} に失敗しました: {}", r.stderr.trim()),
        )
        .with_details(json!({ "args": list, "stderr": r.stderr })));
    }
    Ok(r)
}

/// git を実行して標準出力（末尾の空白を除く）を返す
pub fn git_out<I, S>(args: I, cwd: &Path) -> Result<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    Ok(git(args, cwd)?.stdout.trim_end().to_string())
}

/// 空でない行
pub fn lines(text: &str) -> Vec<&str> {
    text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).filter(|l| !l.is_empty()).collect()
}

/// `git version` から (major, minor) を返す。NFR-001 の確認に使う。
pub fn git_version() -> Result<(u32, u32)> {
    let out = git_out(["version"], &std::env::current_dir()?)?;
    let digits: String = out.chars().skip_while(|c| !c.is_ascii_digit()).collect();
    let mut it = digits.split(|c: char| !c.is_ascii_digit()).filter(|s| !s.is_empty());
    match (it.next().and_then(|s| s.parse().ok()), it.next().and_then(|s| s.parse().ok())) {
        (Some(a), Some(b)) => Ok((a, b)),
        _ => Err(KumieError::new(ErrorCode::GitFailed, format!("git の版を読み取れません: {out}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lock_error_patterns() {
        assert!(is_lock_error("fatal: Unable to create '/x/.git/index.lock': File exists."));
        assert!(is_lock_error("Another git process seems to be running in this repository"));
        assert!(!is_lock_error("fatal: not a git repository"));
    }

    #[test]
    fn lines_skips_empty_and_cr() {
        assert_eq!(lines("a\r\n\nb\n"), vec!["a", "b"]);
    }
}
