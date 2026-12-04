//! テスト専用のリポジトリを作る（利用者向けのサンプルには依存しない）。
//!
//! テストは並行して動くため、環境変数（作成者・改行・登録簿の場所）はプロセス全体に設定せず、
//! git の子プロセスごと・プロジェクトのベアリポジトリの設定・`Registry::new` の引数で渡す。
#![allow(dead_code)]

use kumie_core::{Kumie, Registry, init_project, util::real_path};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tempfile::TempDir;

/// ソースリポジトリの `main` の構成。ファイル数の期待値はこの定義から数える。
pub const MAIN_FILES: &[(&str, &str)] = &[
    ("README.md", "# fixture\n"),
    ("package.json", "{}\n"),
    ("apps/README.md", "apps\n"),
    ("apps/web/index.ts", "export const web = 1;\n"),
    ("apps/web/src/app.ts", "export const app = 2;\n"),
    ("apps/web/src/view.ts", "export const view = 3;\n"),
    ("apps/api/main.go", "package main\n"),
    ("apps/api/handler/h.go", "package handler\n"),
    ("packages/types/index.ts", "export type T = 1;\n"),
    ("docs/guide.md", "# guide\n"),
];

/// エージェントのブランチ（ブランチ名と追加するファイル）
pub const AGENT_BRANCHES: &[(&str, &str)] = &[
    ("claude/fix-login", "apps/web/login.ts"),
    ("copilot/add-tests", "apps/api/test.go"),
    ("feature/plain", "docs/plain.md"),
];

/// Orphan ブランチ `agent-board` のファイル
pub const ORPHAN_FILES: &[(&str, &str)] = &[("notes.md", "# Board\n\nhello from orphan\n"), ("logs/day1.txt", "log\n")];

/// テスト用の git の環境（作成者と、Windows の改行変換の無効化）
pub const GIT_ENV: &[(&str, &str)] = &[
    ("GIT_AUTHOR_NAME", "Kumie Test"),
    ("GIT_AUTHOR_EMAIL", "test@example.invalid"),
    ("GIT_COMMITTER_NAME", "Kumie Test"),
    ("GIT_COMMITTER_EMAIL", "test@example.invalid"),
    ("GIT_CONFIG_COUNT", "1"),
    ("GIT_CONFIG_KEY_0", "core.autocrlf"),
    ("GIT_CONFIG_VALUE_0", "false"),
];

pub fn sh(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git").args(args).current_dir(cwd).envs(GIT_ENV.iter().copied()).output().expect("git");
    assert!(out.status.success(), "git {} failed: {}", args.join(" "), String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

pub fn write(root: &Path, files: &[(&str, &str)]) {
    for (p, text) in files {
        let f = root.join(p);
        fs::create_dir_all(f.parent().unwrap()).unwrap();
        fs::write(f, text).unwrap();
    }
}

/// 一時ディレクトリ（実パス。git が返すパスと比べられるように）
pub fn temp_dir() -> TempDir {
    let base = std::env::var_os("KUMIE_TEST_TMP").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    fs::create_dir_all(&base).unwrap();
    tempfile::Builder::new().prefix("kumie-test-").tempdir_in(real_path(&base)).unwrap()
}

pub fn make_source(tmp: &Path) -> PathBuf {
    let src = tmp.join("src");
    fs::create_dir_all(&src).unwrap();
    sh(&src, &["init", "-q", "-b", "main"]);
    sh(&src, &["config", "uploadpack.allowFilter", "true"]);
    sh(&src, &["config", "uploadpack.allowAnySHA1InWant", "true"]);
    write(&src, MAIN_FILES);
    sh(&src, &["add", "."]);
    sh(&src, &["commit", "-qm", "init"]);
    for (b, file) in AGENT_BRANCHES {
        sh(&src, &["switch", "-q", "-c", b]);
        let body = format!("{b}\n");
        write(&src, &[(file, body.as_str())]);
        sh(&src, &["add", "."]);
        sh(&src, &["commit", "-qm", &format!("work on {b}")]);
        sh(&src, &["switch", "-q", "main"]);
    }
    sh(&src, &["switch", "-q", "--orphan", "agent-board"]);
    write(&src, ORPHAN_FILES);
    sh(&src, &["add", "notes.md", "logs/day1.txt"]);
    sh(&src, &["commit", "-qm", "board"]);
    sh(&src, &["switch", "-q", "main"]);
    src
}

/// `file://` の URL（Windows は `file:///C:/...`）
pub fn file_url(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    if s.starts_with('/') { format!("file://{s}") } else { format!("file:///{s}") }
}

pub struct Fixture {
    pub tmp: TempDir,
    pub src: PathBuf,
    pub root: PathBuf,
    pub url: String,
    pub registry: Registry,
    pub k: Kumie,
}

impl Fixture {
    pub fn wt_path(&self, name: &str) -> PathBuf {
        self.root.join("worktrees").join(name)
    }
}

/// ベアリポジトリにテスト用の設定を書く（改行変換の無効化と、`git stash` が要る作成者）
pub fn configure_bare(root: &Path) {
    let bare = root.join(".bare");
    sh(&bare, &["config", "core.autocrlf", "false"]);
    sh(&bare, &["config", "user.name", "Kumie Test"]);
    sh(&bare, &["config", "user.email", "test@example.invalid"]);
}

/// ソースを作り、プロジェクトを初期化する。登録簿もテストごとに分ける。
pub fn make_fixture() -> Fixture {
    let tmp = temp_dir();
    let base = real_path(tmp.path());
    let registry = Registry::new(base.join("home"));
    let src = make_source(&base);
    let url = file_url(&src);
    let root = base.join("proj");
    init_project(&root, Some(&url), &registry).expect("init_project");
    configure_bare(&root);
    let k = Kumie::open(&root).unwrap().with_github(false);
    Fixture { tmp, src, root: real_path(&root), url, registry, k }
}

/// ベアリポジトリで中身（Blob）が未取得のオブジェクト数（NFR-002 の確認）
pub fn missing_blobs(root: &Path) -> usize {
    sh(&root.join(".bare"), &["rev-list", "--objects", "--all", "--missing=print"])
        .lines()
        .filter(|l| l.starts_with('?'))
        .count()
}
