//! リモートホワイトボード（FR-092、ARC-015）。Orphan ブランチのファイルを、Worktree を作らずに読み書きする。
//!
//! 書き込みは、ベアリポジトリの中で一時インデックスを使ってコミットを作り、強制せずに origin へ push する。
//! push が拒否されたら取得し直して当て直す。

use crate::board::{append_header, appended, normalize_name};
use crate::error::{ErrorCode, KumieError, Result};
use crate::git::{GitIo, git_io, lines};
use crate::project::Project;
use crate::remote::shares_history;
use crate::types::{BoardEntry, RemoteBoardList};
use crate::util::parse_time;
use chrono::{DateTime, Local, SecondsFormat};
use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs;

/// 既定の書き込み先のブランチ（FR-092）
pub const DEFAULT_BRANCH: &str = "remote-board";

/// push が拒否されたときのやり直しの回数（FR-092）
const PUSH_RETRIES: u32 = 3;

#[derive(Debug, Clone)]
pub struct RemoteBoard<'a> {
    project: &'a Project,
    pub branch: String,
}

/// push が先行する書き込みで拒否されたことを示す標準エラーの形（`LC_ALL=C`）
fn is_rejected(stderr: &str) -> bool {
    // 取得と push の間に別の書き込みがあると、origin 側で `incorrect old value provided` になる
    ["[rejected]", "non-fast-forward", "fetch first", "cannot lock ref", "incorrect old value"]
        .iter()
        .any(|s| stderr.contains(s))
}

/// Kumie が使う場所（使用中の記録、FR-036・ARC-017）。一覧に出さず、読み書きさせない
pub const RESERVED_DIR: &str = ".kumie/";

fn is_reserved(path: &str) -> bool {
    path.starts_with(RESERVED_DIR)
}

/// ホワイトボードとして扱うファイル名（Kumie が使う場所を除く）
fn board_name(name: &str) -> Result<String> {
    let path = normalize_name(name)?;
    if is_reserved(&path) {
        return Err(KumieError::invalid(format!("{RESERVED_DIR} は Kumie が使う場所のため、ホワイトボードとしては読み書きできません: {path}")));
    }
    Ok(path)
}

/// git の日時（`%cI`）を、ローカルホワイトボードと同じ UTC の形にする
fn iso(date: &str) -> String {
    parse_time(date.trim()).map(|d| d.to_rfc3339_opts(SecondsFormat::Millis, true)).unwrap_or_else(|| date.trim().to_string())
}

impl<'a> RemoteBoard<'a> {
    /// `branch` が空か `None` なら既定のブランチ。名前の形と、既定ブランチでないことを確かめる
    pub fn new(project: &'a Project, branch: Option<&str>) -> Result<Self> {
        let branch = branch.map(str::trim).filter(|b| !b.is_empty()).unwrap_or(DEFAULT_BRANCH).to_string();
        let full = format!("refs/heads/{branch}");
        if branch.starts_with('-') || project.git_allow(["check-ref-format", &full])?.code != 0 {
            return Err(KumieError::invalid(format!("ブランチ名が不正です: {branch}")));
        }
        if branch == project.default_branch()? {
            return Err(KumieError::invalid(format!(
                "既定ブランチ {branch} はリモートホワイトボードに使えません（Orphan ブランチを指定してください）"
            )));
        }
        Ok(RemoteBoard { project, branch })
    }

    fn tracking(&self) -> String {
        format!("refs/remotes/origin/{}", self.branch)
    }

    /// origin からブランチを取得し直し、その先頭のコミットを返す。origin になければ `None`
    fn fetch(&self) -> Result<Option<String>> {
        let b = &self.branch;
        let r = self.project.git_allow(["fetch", "--no-tags", "origin", &format!("+refs/heads/{b}:{}", self.tracking())])?;
        if r.code != 0 {
            if r.stderr.contains("couldn't find remote ref") {
                // origin で消されたブランチの追跡用の参照を残さない
                self.project.git_allow(["update-ref", "-d", &self.tracking()])?;
                return Ok(None);
            }
            return Err(KumieError::new(
                ErrorCode::GitFailed,
                format!("リモートホワイトボード（{b}）を取得できません: {}", r.stderr.trim()),
            ));
        }
        if shares_history(self.project, &self.project.default_branch()?, b)? {
            return Err(KumieError::invalid(format!(
                "{b} は既定ブランチと履歴を共有しているため、リモートホワイトボードには使えません（Orphan ブランチを指定してください）"
            )));
        }
        Ok(Some(self.project.git_out(["rev-parse", "--verify", &format!("{}^{{commit}}", self.tracking())])?))
    }

    fn files(&self, commit: &str) -> Result<Vec<String>> {
        let out = self.project.git(["ls-tree", "-r", "-z", "--name-only", commit])?.stdout;
        Ok(out.split('\0').filter(|s| !s.is_empty()).map(String::from).collect())
    }

    /// コミット `commit` の `path` の内容。ファイルがなければ `None`（中身はこのファイルだけを取得する）
    pub(crate) fn read(&self, commit: &str, path: &str) -> Result<Option<String>> {
        let out = self.project.git(["ls-tree", "-z", commit, "--", path])?.stdout;
        // 形: `<mode> <type> <id>\t<path>`
        let blob = out.split('\0').find_map(|e| {
            let (head, name) = e.split_once('\t')?;
            let mut parts = head.split(' ');
            let (_mode, kind, id) = (parts.next()?, parts.next()?, parts.next()?);
            (name == path && kind == "blob").then(|| id.to_string())
        });
        match blob {
            Some(id) => {
                let bytes = self.project.git(["cat-file", "blob", &id])?.stdout;
                Ok(Some(bytes))
            }
            None => Ok(None),
        }
    }

    /// ファイルの一覧。更新日時は、そのファイルを最後に変えたコミットの日時（中身は取得しない）
    pub fn list(&self) -> Result<RemoteBoardList> {
        let Some(commit) = self.fetch()? else {
            return Ok(RemoteBoardList { branch: self.branch.clone(), exists: false, entries: Vec::new() });
        };
        let files: Vec<String> = self.files(&commit)?.into_iter().filter(|f| !is_reserved(f)).collect();
        let log = self
            .project
            .git_out(["-c", "core.quotepath=false", "log", "--no-renames", "--format=%x01%cI", "--name-only", &commit])?;
        let mut dates: HashMap<&str, &str> = HashMap::new();
        let mut current = "";
        for l in lines(&log) {
            match l.strip_prefix('\u{1}') {
                Some(d) => current = d,
                None => {
                    dates.entry(l).or_insert(current);
                }
            }
        }
        let mut entries: Vec<BoardEntry> = files
            .into_iter()
            .map(|name| BoardEntry { modified_at: iso(dates.get(name.as_str()).copied().unwrap_or("")), name, size: None })
            .collect();
        entries.sort_by(|a, b| b.modified_at.cmp(&a.modified_at).then_with(|| a.name.cmp(&b.name)));
        Ok(RemoteBoardList { branch: self.branch.clone(), exists: true, entries })
    }

    pub fn show(&self, name: &str) -> Result<String> {
        let path = board_name(name)?;
        let not_found =
            || KumieError::not_found(format!("リモートホワイトボード（{}）のファイルがありません: {path}", self.branch));
        let Some(commit) = self.fetch()? else { return Err(not_found()) };
        self.read(&commit, &path)?.ok_or_else(not_found)
    }

    /// 新規作成。既にあれば `overwrite` 指定時のみ上書き
    pub fn post(&self, name: &str, text: &str, overwrite: bool) -> Result<BoardEntry> {
        let path = board_name(name)?;
        self.write(&path, &format!("board: post {path}"), |cur| match cur {
            Some(_) if !overwrite => Err(KumieError::new(
                ErrorCode::AlreadyExists,
                format!("既に存在します: {path}（追記は append）"),
            )),
            _ => Ok(text.to_string()),
        })
    }

    /// 日時と投稿者の見出しを付けて追記する。ファイルがなければ作る
    pub fn append(&self, name: &str, text: &str, author: &str) -> Result<BoardEntry> {
        self.append_at(name, text, author, Local::now())
    }

    pub fn append_at(&self, name: &str, text: &str, author: &str, now: DateTime<Local>) -> Result<BoardEntry> {
        let path = board_name(name)?;
        let header = append_header(author, now);
        self.write(&path, &format!("board: append {path}"), |cur| Ok(appended(cur, &header, text)))
    }

    /// 取得し直して内容を作り、コミットして push する。拒否されたらやり直す（ARC-015）
    ///
    /// 作った内容が親の内容と同じなら、コミットも push もしない（ARC-015）
    pub(crate) fn write(&self, path: &str, message: &str, make: impl Fn(Option<&str>) -> Result<String>) -> Result<BoardEntry> {
        self.project.repo_lock(|| {
            let mut last = String::new();
            for _ in 0..=PUSH_RETRIES {
                let parent = self.fetch()?;
                let current = match parent.as_deref() {
                    Some(c) => self.read(c, path)?,
                    None => None,
                };
                let content = make(current.as_deref())?;
                if let (Some(p), Some(cur)) = (parent.as_deref(), current.as_deref()) {
                    if cur == content {
                        let date = self.project.git_out(["show", "-s", "--format=%cI", p])?;
                        return Ok(BoardEntry { name: path.to_string(), size: None, modified_at: iso(&date) });
                    }
                }
                let commit = self.commit(parent.as_deref(), path, &content, message)?;
                let r = self.project.git_allow(["push", "origin", &format!("{commit}:refs/heads/{}", self.branch)])?;
                if r.code == 0 {
                    self.project.git(["update-ref", &self.tracking(), &commit])?;
                    let date = self.project.git_out(["show", "-s", "--format=%cI", &commit])?;
                    return Ok(BoardEntry { name: path.to_string(), size: None, modified_at: iso(&date) });
                }
                if !is_rejected(&r.stderr) {
                    return Err(KumieError::new(
                        ErrorCode::GitFailed,
                        format!("リモートホワイトボード（{}）へ push できません: {}", self.branch, r.stderr.trim()),
                    ));
                }
                last = r.stderr;
            }
            Err(KumieError::new(
                ErrorCode::GitFailed,
                format!(
                    "リモートホワイトボード（{}）への push が {} 回拒否されました。時間をおいてやり直してください: {}",
                    self.branch,
                    PUSH_RETRIES + 1,
                    last.trim()
                ),
            ))
        })
    }

    /// `parent` のツリーの `path` を `content` に差し替えたコミットを作る（一時インデックスを使う）
    fn commit(&self, parent: Option<&str>, path: &str, content: &str, message: &str) -> Result<String> {
        let bare = &self.project.bare;
        let blob = git_io(
            ["hash-object", "-w", "--stdin", "--no-filters"],
            bare,
            GitIo { input: Some(content.as_bytes()), envs: &[] },
        )?
        .stdout
        .trim()
        .to_string();
        fs::create_dir_all(&self.project.meta_dir)?;
        // 書き込みは repo.lock で直列化しているため、プロセスごとの名前で足りる
        let index = self.project.meta_dir.join(format!("remote-board-{}.index", std::process::id()));
        let _ = fs::remove_file(&index);
        let envs: [(&str, &OsStr); 1] = [("GIT_INDEX_FILE", index.as_os_str())];
        let io = GitIo { input: None, envs: &envs };
        let result = (|| {
            match parent {
                Some(p) => git_io(["read-tree", p], bare, io)?,
                None => git_io(["read-tree", "--empty"], bare, io)?,
            };
            git_io(["update-index", "--add", "--cacheinfo", &format!("100644,{blob},{path}")], bare, io)?;
            let tree = git_io(["write-tree", "--missing-ok"], bare, io)?.stdout.trim().to_string();
            let mut args = vec!["commit-tree".to_string(), tree];
            if let Some(p) = parent {
                args.extend(["-p".to_string(), p.to_string()]);
            }
            args.extend(["-m".to_string(), message.to_string()]);
            Ok(self.project.git(args)?.stdout.trim().to_string())
        })();
        let _ = fs::remove_file(&index);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejected_patterns() {
        assert!(is_rejected(" ! [rejected]        abc -> remote-board (fetch first)"));
        assert!(is_rejected("error: failed to push some refs\nhint: non-fast-forward"));
        assert!(!is_rejected("fatal: could not read from remote repository"));
    }

    #[test]
    fn iso_normalizes_to_utc() {
        assert_eq!(iso("2026-12-05T10:00:00+09:00"), "2026-12-05T01:00:00.000Z");
        assert_eq!(iso(""), "");
    }
}
