//! 実行ファイル `kumie` を別プロセスで動かす。テスト仕様: doc/4.test_spec/cli-ipc.md の TC-CLI-*

#[path = "../../kumie-core/tests/common/mod.rs"]
mod common;

use common::{GIT_ENV, file_url, make_source, temp_dir};
use kumie_core::util::real_path;
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tempfile::TempDir;

const BIN: &str = env!("CARGO_BIN_EXE_kumie");

struct Run {
    code: i32,
    stdout: String,
    stderr: String,
}

struct Cli {
    _tmp: TempDir,
    base: PathBuf,
    home: PathBuf,
    root: PathBuf,
}

impl Cli {
    fn new() -> Self {
        let tmp = temp_dir();
        let base = real_path(tmp.path());
        Cli { home: base.join("home"), root: base.join("proj"), base, _tmp: tmp }
    }

    fn run_in(&self, cwd: &Path, args: &[&str], input: Option<&str>) -> Run {
        let mut cmd = Command::new(BIN);
        cmd.args(args)
            .current_dir(cwd)
            .envs(GIT_ENV.iter().copied())
            .env("KUMIE_HOME", &self.home)
            .env("KUMIE_NO_GITHUB", "1")
            .env("KUMIE_APP", self.base.join("no-such-app.exe"))
            .env_remove("KUMIE_AUTHOR")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = cmd.spawn().expect("kumie を起動できる");
        {
            let mut stdin = child.stdin.take().unwrap();
            stdin.write_all(input.unwrap_or("").as_bytes()).unwrap();
        }
        let out = child.wait_with_output().unwrap();
        Run {
            code: out.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        }
    }

    fn run(&self, cwd: &Path, args: &[&str]) -> Run {
        self.run_in(cwd, args, None)
    }

    fn json(&self, cwd: &Path, args: &[&str]) -> Value {
        let mut a = args.to_vec();
        a.push("--json");
        let r = self.run(cwd, &a);
        assert_eq!(r.code, 0, "{args:?}: {}{}", r.stderr, r.stdout);
        serde_json::from_str(&r.stdout).unwrap()
    }

    /// `init` → `add wt-a`（スパース・割り当て）までを行う
    fn with_project(self) -> Self {
        let src = make_source(&self.base);
        let r = self.run(&self.base, &["init", &file_url(&src), self.root.to_str().unwrap()]);
        assert_eq!(r.code, 0, "{}", r.stderr);
        let wt = self.json(
            &self.root,
            &["add", "wt-a", "--sparse", "apps/web,docs", "--assignee", "antigravity", "--task", "#9", "--note", "画面を作る"],
        );
        assert_eq!(wt["sparse"], serde_json::json!(["apps/web", "docs"]));
        self
    }

    fn wt(&self) -> PathBuf {
        self.root.join("worktrees").join("wt-a")
    }
}

#[test]
fn tc_cli_001_version_help_and_usage_errors() {
    let c = Cli::new();
    assert_eq!(c.run(&c.base, &["--version"]).stdout.trim(), kumie_core::version_label(env!("CARGO_PKG_VERSION"), option_env!("KUMIE_VERSION_OVERRIDE")));
    let help = c.run(&c.base, &["--help"]);
    assert_eq!(help.code, 0);
    assert!(help.stdout.contains("kumie <コマンド>"));
    assert_eq!(c.run(&c.base, &[]).code, 2);
    assert_eq!(c.run(&c.base, &["nope"]).code, 2);
    assert_eq!(c.run(&c.base, &["list", "--bogus"]).code, 2);
}

#[test]
fn tc_cli_002_init_add_list_in_json_and_table() {
    let c = Cli::new().with_project();
    let wt = c.json(&c.root, &["show", "wt-a"]);
    assert_eq!(wt["meta"]["assignee"], "antigravity");
    assert_eq!(wt["meta"]["task"], "#9");
    let list = c.json(&c.root.join("worktrees"), &["list"]);
    let names: Vec<&str> = list.as_array().unwrap().iter().map(|w| w["name"].as_str().unwrap()).collect();
    assert_eq!(names, vec!["wt-a"]);
    let text = c.run(&c.root, &["list"]).stdout;
    let row: Vec<&str> = text.lines().find(|l| l.starts_with("wt-a")).unwrap().split_whitespace().collect();
    assert_eq!(&row[..4], &["wt-a", "wt-a", "antigravity", "active"]);
}

#[test]
fn tc_cli_003_agent_reports_status_and_reads_context_from_inside() {
    let c = Cli::new().with_project();
    let inside = c.wt().join("apps").join("web");
    let r = c.run(&inside, &["status", "set", "blocked", "--note", "API 待ち"]);
    assert_eq!(r.code, 0, "{}", r.stderr);
    let me = c.json(&inside, &["status"]);
    assert_eq!(me["meta"]["status"], "blocked");
    assert_eq!(me["meta"]["note"], "API 待ち");
    let ctx = c.json(&inside, &["context"]);
    assert!(ctx["markdown"].as_str().unwrap().contains("状態: blocked"));
    assert_eq!(c.run(&inside, &["status", "set", "done"]).code, 2);
    assert_eq!(c.run(&c.root, &["status"]).code, 4, "Worktree の外では見つからない");
}

#[test]
fn tc_cli_004_sparse_tree_set_and_dirty_exit_code() {
    let c = Cli::new().with_project();
    let wt = c.wt();
    let tree = c.json(&wt, &["sparse", "tree"]);
    assert!(tree["totalFiles"].as_u64().unwrap() > 0);
    assert!(tree["dirs"].as_array().unwrap().iter().any(|d| d["path"] == "apps/api"));
    fs::write(wt.join("docs").join("guide.md"), "edited\n").unwrap();
    let r = c.run(&c.root, &["sparse", "set", "wt-a", "apps/web"]);
    assert_eq!(r.code, 3);
    assert!(r.stderr.contains("docs/guide.md"), "{}", r.stderr);
    let j = c.run(&c.root, &["sparse", "set", "wt-a", "apps/web", "--json"]);
    assert_eq!(j.code, 3);
    let v: Value = serde_json::from_str(&j.stdout).unwrap();
    assert_eq!(v["error"]["code"], "DIRTY_PATHS");
    assert_eq!(c.json(&c.root, &["sparse", "set", "wt-a", "apps/web", "--stash"]), serde_json::json!(["apps/web"]));
    assert!(!wt.join("docs").exists());
}

#[test]
fn tc_cli_005_board_post_append_from_stdin_show_list() {
    let c = Cli::new().with_project();
    assert_eq!(c.run(&c.root, &["local-board", "post", "plan.md", "--text", "# Plan"]).code, 0);
    let r = c.run_in(&c.wt(), &["local-board", "append", "plan.md"], Some("標準入力からの追記\n"));
    assert_eq!(r.code, 0, "{}", r.stderr);
    let shown = c.run(&c.root, &["local-board", "show", "plan.md"]).stdout;
    assert!(shown.contains("antigravity @ wt-a\n\n標準入力からの追記"), "{shown}");
    let list = c.json(&c.root, &["local-board", "list"]);
    assert_eq!(list[0]["name"], "plan.md");
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(c.run(&c.root, &["local-board", "show", "../x"]).code, 2);
    // 担当が未指定の Worktree からは、投稿者名の指定がないと追記できない
    assert_eq!(c.run(&c.root, &["add", "wt-b"]).code, 0);
    let wt_b = c.root.join("worktrees").join("wt-b");
    let r = c.run(&wt_b, &["local-board", "append", "plan.md", "--text", "指定なし"]);
    assert_eq!(r.code, 2, "{}", r.stdout);
    assert!(r.stderr.contains("--author"), "{}", r.stderr);
    assert_eq!(c.run(&wt_b, &["local-board", "append", "plan.md", "--text", "指定あり", "--author", "taro @ wt-b"]).code, 0);
    let shown = c.run(&c.root, &["local-board", "show", "plan.md"]).stdout;
    assert!(shown.contains("taro @ wt-b\n\n指定あり") && !shown.contains("指定なし"), "{shown}");
    // 廃止した board は実行せず、置き換え先を案内する
    let r = c.run(&c.root, &["board", "list"]);
    assert_eq!(r.code, 2, "{}", r.stdout);
    assert!(r.stderr.contains("local-board"), "{}", r.stderr);
}

#[test]
fn tc_cli_006_remote_orphan_projects_remove() {
    let c = Cli::new().with_project();
    let remote = c.json(&c.root, &["remote"]);
    let mut pairs: Vec<(&str, Option<&str>)> =
        remote.as_array().unwrap().iter().map(|r| (r["branch"].as_str().unwrap(), r["agent"].as_str())).collect();
    pairs.sort();
    assert_eq!(pairs, vec![("claude/fix-login", Some("claude-code")), ("copilot/add-tests", Some("copilot")), ("feature/plain", None)]);
    let text = c.run(&c.root, &["remote"]).stdout;
    let row: Vec<&str> = text.lines().find(|l| l.starts_with("feature/plain")).unwrap().split_whitespace().collect();
    assert_eq!(row[1], "-", "推測がないブランチ");
    assert_eq!(c.json(&c.root, &["orphan", "list"])[0]["branch"], "agent-board");
    assert!(c.run(&c.root, &["orphan", "show", "agent-board", "notes.md"]).stdout.contains("hello from orphan"));
    let projects = c.json(&c.base, &["projects"]);
    assert_eq!(projects.as_array().unwrap().len(), 1);
    assert_eq!(Path::new(projects[0]["root"].as_str().unwrap()), real_path(&c.root));
    assert_eq!(c.run(&c.root, &["remove", "wt-a"]).code, 0);
    assert_eq!(c.run(&c.root, &["remove", "wt-a"]).code, 4);
    assert_eq!(c.run(&c.base, &["list"]).code, 4, "プロジェクトの外");
}

#[test]
fn tc_cli_007_version_label_with_and_without_build_override() {
    let v = env!("CARGO_PKG_VERSION");
    assert_eq!(kumie_core::version_label(v, Some(&format!("{v} (build id: 12345)"))), format!("{v} (build id: 12345)"));
    assert_eq!(kumie_core::version_label(v, None), v);
    assert_eq!(kumie_core::version_label(v, Some("")), v);
}

#[test]
fn tc_cli_008_ui_fails_when_app_is_missing() {
    let c = Cli::new();
    let r = c.run(&c.base, &["ui"]);
    assert_eq!(r.code, 1);
    assert!(r.stderr.contains("no-such-app.exe"), "{}", r.stderr);
    let j = c.run(&c.base, &["ui", "--json"]);
    let v: Value = serde_json::from_str(&j.stdout).unwrap();
    assert_eq!(v["error"]["code"], "UNSUPPORTED");
}
