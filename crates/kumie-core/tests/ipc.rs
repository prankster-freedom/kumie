//! テスト仕様: doc/4.test_spec/cli-ipc.md の TC-IPC-*（UI と同じ形でコマンドを呼ぶ）

mod common;

use common::*;
use kumie_core::ipc::{COMMANDS, IpcContext, dispatch, error_value};
use kumie_core::{ErrorCode, KumieError};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

fn ctx(f: &Fixture) -> IpcContext {
    IpcContext { registry: f.registry.clone(), initial_root: Some(f.root.clone()), version: "9.9.9-test".into(), use_github: false }
}

fn call(c: &IpcContext, cmd: &str, args: Value) -> Value {
    dispatch(c, cmd, &args).unwrap_or_else(|e| panic!("{cmd}: {e:?}"))
}

fn fail(c: &IpcContext, cmd: &str, args: Value) -> KumieError {
    dispatch(c, cmd, &args).expect_err(cmd)
}

#[test]
fn tc_ipc_001_unknown_command_bad_types_missing_args_and_app_info() {
    let f = make_fixture();
    let c = ctx(&f);
    assert_eq!(fail(&c, "nope", json!({})).code, ErrorCode::InvalidArgument);
    assert_eq!(fail(&c, "worktrees.list", json!({ "project": "one" })).code, ErrorCode::InvalidArgument);
    assert_eq!(fail(&c, "worktrees.assign", json!({ "project": 1, "name": "x", "meta": { "status": 3 } })).code, ErrorCode::InvalidArgument);
    assert_eq!(fail(&c, "worktrees.add", json!({ "project": 1 })).code, ErrorCode::InvalidArgument);
    let info = call(&c, "app.info", Value::Null);
    assert_eq!(info, json!({ "version": "9.9.9-test", "initialProject": 1 }));
    let e = error_value(&fail(&c, "nope", json!({})));
    assert_eq!(e["code"], "INVALID_ARGUMENT");
    assert!(e["message"].as_str().unwrap().contains("nope"));
    // 一覧に載せたコマンドは、すべて振り分けがある（未知のコマンドとして拒否されない）
    for cmd in COMMANDS {
        if let Err(e) = dispatch(&c, cmd, &json!({})) {
            assert!(!e.message.contains("不明なコマンド"), "{cmd}");
        }
    }
}

#[test]
fn tc_ipc_002_worktree_flow() {
    let f = make_fixture();
    let c = ctx(&f);
    let wt = call(
        &c,
        "worktrees.add",
        json!({ "project": 1, "name": "wt-ui", "sparse": ["apps/web"], "meta": { "assignee": "antigravity", "task": "#3" } }),
    );
    assert_eq!(wt["sparse"], json!(["apps/web"]));
    assert_eq!(wt["meta"]["assignee"], "antigravity");
    assert_eq!(wt["meta"]["status"], "active");
    let list = call(&c, "worktrees.list", json!({ "project": 1 }));
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(list[0]["name"], "wt-ui");
    let assigned = call(&c, "worktrees.assign", json!({ "project": 1, "name": "wt-ui", "meta": { "status": "review", "note": "見て" } }));
    assert_eq!(assigned["meta"]["status"], "review");
    assert_eq!(assigned["meta"]["assignee"], "antigravity");
    let bad = fail(&c, "worktrees.assign", json!({ "project": 1, "name": "wt-ui", "meta": { "status": "done" } }));
    assert_eq!(bad.code, ErrorCode::InvalidArgument);
    let sp = call(&c, "worktrees.sparse", json!({ "project": 1, "name": "wt-ui", "dirs": ["apps/web", "docs"] }));
    assert_eq!(sp["sparse"], json!(["apps/web", "docs"]));
    let ctxv = call(&c, "worktrees.context", json!({ "project": 1, "name": "wt-ui" }));
    assert!(ctxv["markdown"].as_str().unwrap().contains("`docs/`"));
    assert_eq!(ctxv["meta"]["note"], "見て");
    let tree = call(&c, "tree", json!({ "project": 1, "worktree": "wt-ui" }));
    assert_eq!(tree["sizeSource"], "local");
    assert_eq!(tree["totalFiles"], MAIN_FILES.len());
    let tree_ref = call(&c, "tree", json!({ "project": 1, "ref": "origin/main" }));
    assert_eq!(tree_ref["ref"], "origin/main");
    let dup = fail(&c, "worktrees.add", json!({ "project": 1, "name": "wt-ui" }));
    assert_eq!(dup.code, ErrorCode::AlreadyExists);
    assert_eq!(call(&c, "worktrees.remove", json!({ "project": 1, "name": "wt-ui" })), json!({ "removed": "wt-ui" }));
    assert!(call(&c, "worktrees.list", json!({ "project": 1 })).as_array().unwrap().is_empty());
}

#[test]
fn tc_ipc_003_protection_dirty_paths_and_dirty_worktree() {
    let f = make_fixture();
    let c = ctx(&f);
    call(&c, "worktrees.add", json!({ "project": 1, "name": "wt-p", "sparse": ["apps/web", "docs"] }));
    fs::write(f.wt_path("wt-p").join("docs").join("guide.md"), "edited\n").unwrap();
    let e = fail(&c, "worktrees.sparse", json!({ "project": 1, "name": "wt-p", "dirs": ["apps/web"] }));
    assert_eq!(e.code, ErrorCode::DirtyPaths);
    assert_eq!(error_value(&e)["details"], json!({ "paths": ["docs/guide.md"] }));
    let e = fail(&c, "worktrees.remove", json!({ "project": 1, "name": "wt-p" }));
    assert_eq!(e.code, ErrorCode::DirtyWorktree);
    assert!(f.wt_path("wt-p").exists());
    call(&c, "worktrees.remove", json!({ "project": 1, "name": "wt-p", "force": true }));
    assert!(!f.wt_path("wt-p").exists());
}

#[test]
fn tc_ipc_004_board_append_show_and_outside_paths() {
    let f = make_fixture();
    let c = ctx(&f);
    call(&c, "localBoard.post", json!({ "project": 1, "file": "plan.md", "text": "# Plan\n" }));
    let e = call(&c, "localBoard.append", json!({ "project": 1, "file": "plan.md", "text": "UI から追記", "author": "human @ ui" }));
    assert_eq!(e["name"], "plan.md");
    let shown = call(&c, "localBoard.show", json!({ "project": 1, "file": "plan.md" }));
    let text = shown["text"].as_str().unwrap();
    assert!(text.starts_with("# Plan\n\n## "));
    assert!(text.contains(" — human @ ui\n\nUI から追記\n"));
    let list = call(&c, "localBoard.list", json!({ "project": 1 }));
    assert_eq!(list[0]["name"], "plan.md");
    for bad in ["../x.md", "C:/x", "/etc/passwd"] {
        assert_eq!(fail(&c, "localBoard.show", json!({ "project": 1, "file": bad })).code, ErrorCode::InvalidArgument, "{bad}");
    }
}

#[test]
fn tc_ipc_008_remote_board_post_append_list_show() {
    let f = make_fixture();
    let c = ctx(&f);
    let empty = call(&c, "remoteBoard.list", json!({ "project": 1 }));
    assert_eq!(empty, json!({ "branch": "remote-board", "exists": false, "entries": [] }));
    call(&c, "remoteBoard.post", json!({ "project": 1, "file": "plan.md", "text": "# Plan\n" }));
    let e = call(&c, "remoteBoard.append", json!({ "project": 1, "file": "plan.md", "text": "UI から追記" }));
    assert_eq!(e["name"], "plan.md");
    assert!(e.get("size").is_none(), "サイズは持たない");
    let shown = call(&c, "remoteBoard.show", json!({ "project": 1, "file": "plan.md" }));
    assert_eq!(shown["branch"], "remote-board");
    assert!(shown["text"].as_str().unwrap().contains(" — human\n\nUI から追記\n"), "投稿者の指定がなければ人間");
    let list = call(&c, "remoteBoard.list", json!({ "project": 1 }));
    assert_eq!(list["exists"], true);
    assert_eq!(list["entries"][0]["name"], "plan.md");
    assert_eq!(sh(&f.src, &["show", "remote-board:plan.md"]), shown["text"].as_str().unwrap().trim_end());
    // 別の Orphan ブランチを指定でき、Orphan でないブランチは拒否する
    let other = call(&c, "remoteBoard.show", json!({ "project": 1, "branch": "agent-board", "file": "notes.md" }));
    assert!(other["text"].as_str().unwrap().contains("hello from orphan"));
    let e = fail(&c, "remoteBoard.append", json!({ "project": 1, "branch": "feature/plain", "file": "x.md", "text": "x" }));
    assert_eq!(e.code, ErrorCode::InvalidArgument);
    assert_eq!(fail(&c, "remoteBoard.show", json!({ "project": 1, "file": "../x" })).code, ErrorCode::InvalidArgument);
}

#[test]
fn tc_ipc_007_board_open_without_folder_does_not_create_it() {
    let f = make_fixture();
    let c = ctx(&f);
    let dir = f.root.join(".shared-board");
    std::fs::remove_dir_all(&dir).unwrap();
    let e = fail(&c, "localBoard.open", json!({ "project": 1 }));
    assert_eq!(e.code, ErrorCode::NotFound);
    assert!(e.message.contains("未作成"), "{}", e.message);
    assert!(!dir.exists());
}

#[test]
fn tc_ipc_005_reference_commands_and_missing_project() {
    let f = make_fixture();
    let c = ctx(&f);
    let remote = call(&c, "remote", json!({ "project": 1 }));
    let mut pairs: Vec<(String, Value)> =
        remote.as_array().unwrap().iter().map(|r| (r["branch"].as_str().unwrap().to_string(), r["agent"].clone())).collect();
    pairs.sort_by(|a, b| a.0.cmp(&b.0));
    let expected = [("claude/fix-login", json!("claude-code")), ("copilot/add-tests", json!("copilot")), ("feature/plain", Value::Null)];
    assert_eq!(pairs, expected.map(|(b, a)| (b.to_string(), a)).to_vec());
    assert_eq!(call(&c, "orphans.list", json!({ "project": 1 }))[0]["branch"], "agent-board");
    let mut files: Vec<Value> = call(&c, "orphans.files", json!({ "project": 1, "branch": "agent-board" })).as_array().unwrap().clone();
    files.sort_by_key(|v| v.as_str().unwrap().to_string());
    assert_eq!(files, vec![json!("logs/day1.txt"), json!("notes.md")]);
    let shown = call(&c, "orphans.show", json!({ "project": 1, "branch": "agent-board", "path": "notes.md" }));
    assert!(shown["text"].as_str().unwrap().contains("hello from orphan"));
    let info = call(&c, "project.info", json!({ "project": 1 }));
    assert_eq!(Path::new(info["root"].as_str().unwrap()), f.root);
    assert_eq!(info["defaultBranch"], "main");
    assert_eq!(Path::new(info["boardDir"].as_str().unwrap()), f.root.join(".shared-board"));
    let branches = call(&c, "branches", json!({ "project": 1 }));
    assert!(branches["remote"].as_array().unwrap().contains(&json!("claude/fix-login")));
    assert_eq!(call(&c, "projects.list", json!({})).as_array().unwrap().len(), 1);
    assert_eq!(fail(&c, "worktrees.list", json!({ "project": 9 })).code, ErrorCode::NotFound);
    assert_eq!(fail(&c, "orphans.files", json!({ "project": 1, "branch": "feature/plain" })).code, ErrorCode::NotFound);
    assert_eq!(fail(&c, "worktrees.context", json!({ "project": 1, "name": "nope" })).code, ErrorCode::NotFound);
}

#[test]
fn tc_ipc_009_branches_usage_and_open() {
    let f = make_fixture();
    let c = ctx(&f);
    let bare = f.root.join(".bare");
    // 作成で使用中を記録する（失敗していなければ usageWarning はない）
    let wt = call(&c, "worktrees.add", json!({ "project": 1, "name": "wt-login", "branch": "claude/fix-login" }));
    assert!(wt.get("usageWarning").is_none(), "{wt}");
    let usage = call(&c, "usage.list", json!({ "project": 1 }));
    assert_eq!(usage["exists"], true);
    assert_eq!(usage["me"]["user"], "Kumie Test");
    assert_eq!(usage["branches"]["claude/fix-login"][0]["worktree"], "wt-login");
    let released = call(&c, "usage.release", json!({ "project": 1, "branch": "claude/fix-login" }));
    assert!(released["branches"].get("claude/fix-login").is_none());
    let used = call(&c, "usage.use", json!({ "project": 1, "branch": "feature/plain" }));
    assert_eq!(used["branches"]["feature/plain"][0]["user"], "Kumie Test");
    // 一覧は使用中の記録を含む
    sh(&bare, &["branch", "feature/plain", "refs/remotes/origin/feature/plain"]);
    let list = call(&c, "branches.list", json!({ "project": 1 }));
    let plain = list.as_array().unwrap().iter().find(|b| b["branch"] == "feature/plain").unwrap().clone();
    assert_eq!((plain["local"].clone(), plain["remote"].clone(), plain["ahead"].clone()), (json!(true), json!(true), json!(0)));
    assert_eq!(plain["usage"][0]["user"], "Kumie Test");
    assert!(!list.as_array().unwrap().iter().any(|b| b["branch"] == "claude/fix-login"), "チェックアウト中");
    // pull と delete
    let pulled = call(&c, "branches.pull", json!({ "project": 1, "branch": "feature/plain" }));
    assert_eq!(pulled["updated"], false);
    assert_eq!(fail(&c, "branches.pull", json!({ "project": 1, "branch": "copilot/add-tests" })).code, ErrorCode::NotFound);
    let e = fail(&c, "branches.delete", json!({ "project": 1, "branch": "feature/plain", "remote": true }));
    assert_eq!(e.code, ErrorCode::UnmergedBranch);
    assert!(e.details.unwrap()["reasons"].as_array().unwrap().len() == 1);
    let deleted = call(&c, "branches.delete", json!({ "project": 1, "branch": "feature/plain", "local": true }));
    assert_eq!(deleted, json!({ "deleted": "feature/plain", "local": true, "remote": false }));
    assert_eq!(fail(&c, "branches.delete", json!({ "project": 1, "branch": "main" })).code, ErrorCode::InvalidArgument);
    // open: 不正なツールは INVALID_ARGUMENT、存在しない Worktree は NOT_FOUND
    assert_eq!(fail(&c, "worktrees.open", json!({ "project": 1, "name": "wt-login", "app": "emacs" })).code, ErrorCode::InvalidArgument);
    assert_eq!(fail(&c, "worktrees.open", json!({ "project": 1, "name": "nope", "app": "vscode" })).code, ErrorCode::NotFound);
    // 削除で自分の記録を消す
    call(&c, "usage.use", json!({ "project": 1, "branch": "claude/fix-login" }));
    let removed = call(&c, "worktrees.remove", json!({ "project": 1, "name": "wt-login" }));
    assert!(removed.get("usageWarning").is_none(), "{removed}");
    assert!(call(&c, "usage.list", json!({ "project": 1 }))["branches"].get("claude/fix-login").is_none());
}

fn src_tauri() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src-tauri")
}

#[test]
fn tc_ipc_006_app_capabilities_and_csp() {
    let dir = src_tauri();
    let cap: Value = serde_json::from_str(&fs::read_to_string(dir.join("capabilities/default.json")).unwrap()).unwrap();
    let perms: Vec<&str> = cap["permissions"].as_array().unwrap().iter().map(|p| p.as_str().unwrap()).collect();
    assert_eq!(perms, vec!["allow-kumie"], "許す IPC は kumie だけ（プラグインの権限なし）");
    assert_eq!(cap["windows"], json!(["main"]));
    let perm_file = fs::read_to_string(dir.join("permissions/kumie.toml")).unwrap();
    assert!(perm_file.contains("identifier = \"allow-kumie\""));
    assert!(perm_file.contains("commands.allow = [\"kumie\"]"));
    let conf: Value = serde_json::from_str(&fs::read_to_string(dir.join("tauri.conf.json")).unwrap()).unwrap();
    let csp = conf["app"]["security"]["csp"].as_str().expect("CSP を設定する");
    for d in ["default-src 'self'", "script-src 'self'", "object-src 'none'"] {
        assert!(csp.contains(d), "{d}");
    }
    // IPC の窓口（Windows の WebView2 では http://ipc.localhost）以外の外部と eval を許さない
    let rest = csp.replace("http://ipc.localhost", "");
    assert!(!rest.contains("http:") && !rest.contains("https:") && !rest.contains("unsafe-eval"), "外部・eval を許さない: {csp}");
    assert!(conf.get("version").is_none(), "版は Cargo.toml を正とする");
    assert_eq!(conf["app"]["withGlobalTauri"], json!(false));
    // 配布用のビルドは UI を埋め込む（custom-protocol なしだと開発サーバーを読みに行き、画面が出ない）
    let manifest = fs::read_to_string(dir.join("Cargo.toml")).unwrap();
    assert!(manifest.contains("custom-protocol = [\"tauri/custom-protocol\"]"));
    let workflows = dir.join("../.github/workflows");
    for wf in ["release.yml", "canary-release.yml"] {
        let text = fs::read_to_string(workflows.join(wf)).unwrap();
        let builds: Vec<&str> = text.lines().filter(|l| l.contains("cargo build") && l.contains("kumie-app")).collect();
        assert!(!builds.is_empty(), "{wf} がアプリをビルドする");
        for line in builds {
            assert!(line.contains("--features kumie-app/custom-protocol"), "{wf}: {line}");
        }
    }
}
