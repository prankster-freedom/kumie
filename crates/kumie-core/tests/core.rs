//! テスト仕様: doc/4.test_spec/core.md（テスト名の先頭が TC ID）

mod common;

use chrono::{Local, TimeDelta, TimeZone};
use common::*;
use kumie_core::lock::with_lock;
use kumie_core::util::parse_time;
use kumie_core::{
    ApplyOptions, Board, ErrorCode, KumieError, NewWorktree, SizeSource, TreeQuery, WorktreeInfo, WorktreeMeta,
    infer_agent, init_project, normalize_dirs, outside_cone, parse_github_url, suggest_agent, task_url, GitHubRepo,
};
use serde_json::json;
use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

fn code<T: std::fmt::Debug>(r: Result<T, KumieError>) -> ErrorCode {
    r.expect_err("エラーになるはず").code
}

fn meta(assignee: Option<&str>, task: Option<&str>) -> WorktreeMeta {
    WorktreeMeta { assignee: assignee.map(String::from), task: task.map(String::from), ..Default::default() }
}

fn add(f: &Fixture, name: &str, branch: Option<&str>, base: Option<&str>, sparse: &[&str], m: WorktreeMeta) -> kumie_core::Result<WorktreeInfo> {
    f.k.add(NewWorktree {
        name: name.into(),
        branch: branch.map(String::from),
        base: base.map(String::from),
        sparse: sparse.iter().map(|s| s.to_string()).collect(),
        meta: m,
    })
}

/// `apps/web` だけを対象にした Worktree（多くのケースの前提）
fn add_web(f: &Fixture) -> WorktreeInfo {
    add(f, "wt-web", None, None, &["apps/web"], meta(Some("claude-code"), Some("#5"))).unwrap()
}

fn add_login(f: &Fixture) -> WorktreeInfo {
    add(f, "wt-login", Some("claude/fix-login"), None, &[], WorktreeMeta::default()).unwrap()
}

fn sparse_of(f: &Fixture, name: &str) -> Option<Vec<String>> {
    f.k.get(name).unwrap().sparse
}

fn strs(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

// ---- REPO ----

#[test]
fn tc_repo_001_init_creates_layout_tracking_excludes_registry_without_blobs() {
    let f = make_fixture();
    for d in [".bare", ".shared-board", ".kumie", "worktrees"] {
        assert!(f.root.join(d).exists(), "{d}");
    }
    assert!(fs::read_to_string(f.root.join(".git")).unwrap().contains("gitdir: ./.bare"));
    let bare = f.root.join(".bare");
    assert_eq!(sh(&bare, &["config", "remote.origin.fetch"]), "+refs/heads/*:refs/remotes/origin/*");
    assert!(!sh(&bare, &["rev-parse", "--verify", "refs/remotes/origin/claude/fix-login"]).is_empty());
    let exclude = fs::read_to_string(bare.join("info").join("exclude")).unwrap();
    assert!(exclude.contains("/.kumie-context.md"));
    assert!(exclude.contains("/.shared-board"));
    let blobs = MAIN_FILES.len() + AGENT_BRANCHES.len() + ORPHAN_FILES.len();
    assert_eq!(missing_blobs(&f.root), blobs, "すべての Blob が未取得");
    let projects = f.registry.list();
    assert_eq!(projects.len(), 1);
    assert_eq!(Path::new(&projects[0].root), f.root);
}

#[test]
fn tc_repo_002_init_keeps_only_default_branch_with_upstream() {
    let f = make_fixture();
    let bare = f.root.join(".bare");
    assert_eq!(sh(&bare, &["for-each-ref", "--format=%(refname:short)", "refs/heads"]), "main");
    assert_eq!(sh(&bare, &["rev-parse", "--abbrev-ref", "main@{upstream}"]), "origin/main");
}

#[test]
fn tc_repo_003_init_without_url_imports_existing_and_rejects_empty() {
    let f = make_fixture();
    assert!(init_project(&f.root, None, &f.registry).is_ok());
    let empty = temp_dir();
    assert_eq!(code(init_project(empty.path(), None, &f.registry)), ErrorCode::InvalidArgument);
}

#[test]
fn tc_repo_004_fetch_brings_new_remote_branches() {
    let f = make_fixture();
    sh(&f.src, &["branch", "antigravity/new-ui"]);
    f.k.project.fetch().unwrap();
    assert!(f.k.project.branches().unwrap().remote.contains(&"antigravity/new-ui".to_string()));
}

// ---- WT ----

#[test]
fn tc_wt_001_sparse_add_writes_only_cone_and_fetches_only_those_blobs() {
    let f = make_fixture();
    let before = missing_blobs(&f.root);
    let wt = add_web(&f);
    let p = Path::new(&wt.path);
    assert!(p.join("apps/web/src/app.ts").exists());
    assert!(p.join("README.md").exists(), "ルート直下は常に対象");
    assert!(p.join("apps/README.md").exists(), "祖先ディレクトリ直下は対象");
    assert!(!p.join("apps/api").exists());
    assert!(!p.join("packages").exists());
    assert_eq!(wt.sparse, Some(strs(&["apps/web"])));
    assert_eq!(wt.branch.as_deref(), Some("wt-web"));
    assert_eq!(wt.upstream, None, "新しいブランチには上流を付けない");
    assert_eq!(wt.meta.assignee.as_deref(), Some("claude-code"));
    assert_eq!(wt.meta.status.as_deref(), Some("active"));
    let checked_out = ["README.md", "package.json", "apps/README.md", "apps/web/index.ts", "apps/web/src/app.ts", "apps/web/src/view.ts"];
    assert_eq!(before - missing_blobs(&f.root), checked_out.len(), "取得した Blob はチェックアウトした分だけ");
}

#[test]
fn tc_wt_002_remote_only_branch_is_tracked_and_assignee_inferred() {
    let f = make_fixture();
    let wt = add_login(&f);
    assert_eq!(wt.branch.as_deref(), Some("claude/fix-login"));
    assert_eq!(wt.upstream.as_deref(), Some("origin/claude/fix-login"));
    assert_eq!(wt.ahead, Some(0));
    assert_eq!(wt.meta.assignee.as_deref(), Some("claude-code"));
    assert_eq!(wt.sparse, None);
    assert!(Path::new(&wt.path).join("apps/web/login.ts").exists());
}

#[test]
fn tc_wt_002_remote_branch_is_tracked_even_when_base_is_given() {
    let f = make_fixture();
    let wt = add(&f, "wt-login-base", Some("claude/fix-login"), Some("origin/feature/plain"), &[], WorktreeMeta::default()).unwrap();
    assert_eq!(wt.upstream.as_deref(), Some("origin/claude/fix-login"));
    assert_eq!(wt.ahead, Some(0));
    assert!(Path::new(&wt.path).join("apps/web/login.ts").exists(), "ベースではなくリモートのブランチの内容");
}

#[test]
fn tc_wt_003_base_option_and_cleanup_on_missing_base() {
    let f = make_fixture();
    let wt = add(&f, "wt-base", Some("feat/x"), Some("origin/feature/plain"), &[], WorktreeMeta::default()).unwrap();
    assert!(Path::new(&wt.path).join("docs/plain.md").exists());
    assert_eq!(code(add(&f, "wt-bad", None, Some("origin/nope"), &[], WorktreeMeta::default())), ErrorCode::NotFound);
    assert!(!f.wt_path("wt-bad").exists(), "失敗時は作りかけを残さない");
}

#[test]
fn tc_wt_007_assignee_stays_unspecified_without_hint() {
    let f = make_fixture();
    let plain = add(&f, "wt-plain", None, None, &["docs"], WorktreeMeta::default()).unwrap();
    assert_eq!(plain.meta.assignee, None, "推測できなければ未指定");
    let ctx = fs::read_to_string(&plain.context_file).unwrap();
    assert!(ctx.contains("担当: （未指定）") && ctx.contains("--author"), "{ctx}");
    let cleared = add(&f, "wt-login", Some("claude/fix-login"), None, &[], meta(Some(""), None)).unwrap();
    assert_eq!(cleared.meta.assignee, None, "空文字の指定は未指定で、推測しない");
}

#[test]
fn tc_wt_004_rejects_bad_name_duplicate_and_bad_assignee() {
    let f = make_fixture();
    add_web(&f);
    let none = WorktreeMeta::default;
    assert_eq!(code(add(&f, "../evil", None, None, &[], none())), ErrorCode::InvalidArgument);
    assert_eq!(code(add(&f, "wt-web", None, None, &[], none())), ErrorCode::AlreadyExists);
    assert_eq!(code(add(&f, "wt-z", None, None, &[], meta(Some("robot"), None))), ErrorCode::InvalidArgument);
    assert!(!f.wt_path("wt-z").exists());
}

#[test]
fn tc_wt_005_list_shows_changes_push_count_and_last_update() {
    let f = make_fixture();
    add_web(&f);
    add_login(&f);
    let path = f.wt_path("wt-login");
    fs::write(path.join("apps/web/login.ts"), "changed\n").unwrap();
    fs::write(path.join("new.txt"), "x\n").unwrap();
    let list = f.k.list().unwrap();
    assert_eq!(list.iter().find(|w| w.name == "wt-login").unwrap().dirty, 2);
    assert!(list.iter().all(|w| w.managed));
    sh(&path, &["add", "."]);
    sh(&path, &["commit", "-qm", "local"]);
    let after = f.k.get("wt-login").unwrap();
    assert_eq!(after.dirty, 0);
    assert_eq!(after.ahead, Some(1));
    assert!(after.last_updated_at.as_deref().and_then(kumie_core::util::parse_time).is_some());
}

#[test]
fn tc_wt_006_dirty_worktree_needs_force_and_metadata_is_removed() {
    let f = make_fixture();
    add_web(&f);
    let path = f.wt_path("wt-web");
    fs::write(path.join("dirty.txt"), "x\n").unwrap();
    assert_eq!(code(f.k.remove("wt-web", false)), ErrorCode::DirtyWorktree);
    assert!(path.exists());
    f.k.remove("wt-web", true).unwrap();
    assert!(!path.exists());
    assert!(!f.k.meta.read().unwrap().worktrees.contains_key("wt-web"));
    assert!(!f.k.list().unwrap().iter().any(|w| w.name == "wt-web"));
}

// ---- SPC ----

#[test]
fn tc_spc_001_tree_counts_without_fetching_blobs() {
    let f = make_fixture();
    let before = missing_blobs(&f.root);
    let t = f.k.tree(&TreeQuery { reference: Some("origin/main".into()), worktree: None }).unwrap();
    assert_eq!(missing_blobs(&f.root), before);
    let files: Vec<&str> = MAIN_FILES.iter().map(|(p, _)| *p).collect();
    let count = |dir: &str| files.iter().filter(|p| p.starts_with(&format!("{dir}/"))).count() as u64;
    assert_eq!(t.total_files, files.len() as u64);
    assert_eq!(t.root_files.files, files.iter().filter(|p| !p.contains('/')).count() as u64);
    for d in ["apps", "apps/web", "apps/web/src", "apps/api", "apps/api/handler", "packages/types", "docs"] {
        assert_eq!(t.dirs.iter().find(|x| x.path == d).unwrap().files, count(d), "{d}");
    }
    assert_eq!(t.size_source, SizeSource::None);
}

#[test]
fn tc_spc_002_worktree_tree_measures_only_checked_out_files() {
    let f = make_fixture();
    add_web(&f);
    let t = f.k.tree(&TreeQuery { reference: None, worktree: Some("wt-web".into()) }).unwrap();
    assert_eq!(t.size_source, SizeSource::Local);
    let web = t.dirs.iter().find(|d| d.path == "apps/web").unwrap();
    let bytes: u64 = MAIN_FILES.iter().filter(|(p, _)| p.starts_with("apps/web/")).map(|(_, c)| c.len() as u64).sum();
    assert_eq!(web.bytes, bytes);
    assert_eq!(web.sized_files, web.files);
    assert_eq!(t.dirs.iter().find(|d| d.path == "apps/api").unwrap().sized_files, 0, "未取得部分はサイズ不明");
}

#[test]
fn tc_spc_003_dirty_paths_outside_new_cone_stop_apply() {
    let f = make_fixture();
    add_web(&f);
    let path = f.wt_path("wt-web");
    fs::write(path.join("apps/web/src/app.ts"), "edited\n").unwrap();
    fs::write(path.join("apps/README.md"), "edited\n").unwrap();
    let e = f.k.set_sparse("wt-web", &["packages/types"], ApplyOptions::default()).unwrap_err();
    assert_eq!(e.code, ErrorCode::DirtyPaths);
    assert_eq!(e.details, Some(json!({ "paths": ["apps/README.md", "apps/web/src/app.ts"] })));
    assert_eq!(sparse_of(&f, "wt-web"), Some(strs(&["apps/web"])), "止めたときは変更しない");
}

#[test]
fn tc_spc_004_widening_does_not_stop_and_stash_allows_narrowing() {
    let f = make_fixture();
    add_web(&f);
    let path = f.wt_path("wt-web");
    fs::write(path.join("apps/web/src/app.ts"), "edited\n").unwrap();
    let wt = f.k.set_sparse("wt-web", &["apps/web", "packages/types"], ApplyOptions::default()).unwrap();
    assert_eq!(wt.sparse, Some(strs(&["apps/web", "packages/types"])));
    assert!(path.join("packages/types/index.ts").exists());
    let after = f.k.set_sparse("wt-web", &["packages/types"], ApplyOptions { stash: true, force: false }).unwrap();
    assert_eq!(after.sparse, Some(strs(&["packages/types"])));
    assert!(!path.join("apps/web").exists());
    assert!(sh(&path, &["stash", "list"]).contains("kumie: sparse apply"));
    let ctx = fs::read_to_string(path.join(".kumie-context.md")).unwrap();
    assert!(ctx.contains("`packages/types/`"), "文脈ファイルも更新");
}

#[test]
fn tc_spc_005_empty_dirs_restore_full_checkout() {
    let f = make_fixture();
    add_web(&f);
    let empty: [&str; 0] = [];
    let wt = f.k.set_sparse("wt-web", &empty, ApplyOptions::default()).unwrap();
    assert_eq!(wt.sparse, None);
    assert!(Path::new(&wt.path).join("apps/api/main.go").exists());
}

#[test]
fn tc_spc_006_normalizes_dirs_and_rejects_bad_ones() {
    assert_eq!(normalize_dirs(&["./apps/web/", "apps\\web", " docs ", ""]).unwrap(), strs(&["apps/web", "docs"]));
    for bad in ["../x", "a/../b", "-rf", "C:/x"] {
        assert_eq!(code(normalize_dirs(&[bad])), ErrorCode::InvalidArgument, "{bad}");
    }
}

#[test]
fn tc_spc_007_cone_mode_membership() {
    let paths = ["a.txt", "apps/x.ts", "apps/web/y.ts", "apps/api/z.go", "docs/d.md", "apps/webx/q.ts"];
    assert_eq!(outside_cone(&paths, &["apps/web"]), strs(&["apps/api/z.go", "docs/d.md", "apps/webx/q.ts"]));
    let none: [&str; 0] = [];
    assert!(outside_cone(&paths, &none).is_empty());
}

// ---- AGT ----

#[test]
fn tc_agt_001_assign_updates_partially_clears_and_validates() {
    let f = make_fixture();
    add_web(&f);
    let patch = WorktreeMeta {
        status: Some("review".into()),
        note: Some("確認して".into()),
        task: Some("https://example.com/t/1".into()),
        ..Default::default()
    };
    let wt = f.k.assign("wt-web", &patch).unwrap();
    assert_eq!(wt.meta.status.as_deref(), Some("review"));
    assert_eq!(wt.meta.assignee.as_deref(), Some("claude-code"), "指定しない属性は保つ");
    let cleared = f.k.assign("wt-web", &WorktreeMeta { note: Some(String::new()), ..Default::default() }).unwrap();
    assert_eq!(cleared.meta.note, None);
    let bad = WorktreeMeta { status: Some("done".into()), ..Default::default() };
    assert_eq!(code(f.k.assign("wt-web", &bad)), ErrorCode::InvalidArgument);
    let idle = WorktreeMeta { status: Some("idle".into()), ..Default::default() };
    assert_eq!(code(f.k.assign("nope", &idle)), ErrorCode::NotFound);
    let custom = f.k.assign("wt-web", &meta(Some("custom:my-bot"), None)).unwrap();
    assert_eq!(custom.meta.assignee.as_deref(), Some("custom:my-bot"));
}

#[test]
fn tc_agt_002_concurrent_updates_are_not_lost() {
    let f = make_fixture();
    std::thread::scope(|s| {
        for i in 0..12 {
            let k = &f.k;
            s.spawn(move || {
                k.meta.update(&format!("concurrent-{i}"), &WorktreeMeta { note: Some(i.to_string()), ..Default::default() }).unwrap();
            });
        }
    });
    let data = f.k.meta.read().unwrap();
    for i in 0..12 {
        assert_eq!(data.worktrees[&format!("concurrent-{i}")].note.as_deref(), Some(i.to_string().as_str()));
    }
}

#[test]
fn tc_agt_003_finds_own_worktree_from_subdirectory() {
    let f = make_fixture();
    add_web(&f);
    let wt = f.k.worktree_at(&f.wt_path("wt-web").join("apps").join("web")).unwrap();
    assert_eq!(wt.name, "wt-web");
    assert_eq!(code(f.k.worktree_at(&f.root)), ErrorCode::NotFound);
}

#[test]
fn tc_agt_004_context_file_content_and_not_a_git_change() {
    let f = make_fixture();
    add_login(&f);
    f.k.assign("wt-login", &WorktreeMeta { task: Some("#42".into()), note: Some("ログイン修正".into()), ..Default::default() })
        .unwrap();
    let ctx = f.k.context("wt-login").unwrap();
    let file = fs::read_to_string(f.wt_path("wt-login").join(".kumie-context.md")).unwrap();
    assert_eq!(file, ctx.markdown);
    let board = f.k.project.board_dir.to_string_lossy().into_owned();
    for s in ["claude/fix-login", "claude-code", "#42", "ログイン修正", board.as_str(), "リポジトリ全体", "kumie status set"] {
        assert!(file.contains(s), "{s}");
    }
    assert_eq!(f.k.get("wt-login").unwrap().dirty, 0);
}

#[test]
fn tc_agt_005_remote_work_follows_prefix_table_and_skips_checked_out() {
    assert_eq!(infer_agent("claude/x"), Some("claude-code"));
    assert_eq!(infer_agent("feature/Claude-Code-mvp"), Some("claude-code"));
    assert_eq!(infer_agent("Gemini/x"), Some("antigravity"));
    assert_eq!(infer_agent("antigravity/x"), Some("antigravity"));
    assert_eq!(infer_agent("feature/gemini-y"), Some("antigravity"));
    assert_eq!(infer_agent("copilot/z"), Some("copilot"));
    assert_eq!(infer_agent("cursor/z"), Some("cursor"));
    assert_eq!(infer_agent("feature/plain"), None);
    let f = make_fixture();
    add_login(&f);
    let remote = f.k.remote().unwrap();
    // チェックアウト済み（claude/fix-login）・既定ブランチ（main）・Orphan（agent-board）は出ない
    let mut pairs: Vec<(&str, Option<&str>)> = remote.iter().map(|r| (r.branch.as_str(), r.agent.as_deref())).collect();
    pairs.sort();
    assert_eq!(pairs, vec![("copilot/add-tests", Some("copilot")), ("feature/plain", None)]);
    for r in &remote {
        assert_eq!(r.subject, format!("work on {}", r.branch));
    }
}

#[test]
fn tc_agt_007_stale_branches_are_excluded_after_90_days() {
    let f = make_fixture();
    let all = f.k.remote().unwrap();
    for branch in ["claude/fix-login", "feature/plain"] {
        let date = &all.iter().find(|r| r.branch == branch).unwrap().last_commit_at;
        let committed = parse_time(date).unwrap();
        let shown = |now| f.k.remote_at(now).unwrap().iter().any(|r| r.branch == branch);
        assert!(shown(committed + TimeDelta::days(90)), "{branch}: 90 日ちょうどは表示する");
        assert!(!shown(committed + TimeDelta::days(90) + TimeDelta::seconds(1)), "{branch}: 90 日を超えたら除く");
    }
}

#[test]
fn tc_agt_008_suggests_assignee_from_location_then_branch() {
    // 場所が先。区切り文字と大文字小文字は区別しない
    let ag = "C:/Users/u/.gemini/antigravity/worktrees/Repo/plain_name";
    assert_eq!(suggest_agent(ag, Some("plain_name")), Some("antigravity"));
    assert_eq!(suggest_agent(r"C:\Users\u\.Gemini\Antigravity\Worktrees\Repo\x", None), Some("antigravity"));
    assert_eq!(suggest_agent(ag, Some("claude/x")), Some("antigravity"));
    assert_eq!(suggest_agent("C:/p/worktrees/wt-a", Some("claude/x")), Some("claude-code"));
    assert_eq!(suggest_agent("C:/p/worktrees/wt-a", Some("plain")), None);
    assert_eq!(suggest_agent("C:/u/.gemini/antigravity-cli/worktrees/x", None), None);

    // Kumie の外で作った Worktree: 提案だけを返し、保存はしない。割り当てると提案は消える
    let f = make_fixture();
    let outside = temp_dir();
    let dir = outside.path().join(".gemini/antigravity/worktrees/repo/plain_name");
    sh(&f.root.join(".bare"), &["worktree", "add", "-b", "plain_name", &dir.to_string_lossy(), "main"]);
    let wt = f.k.get("plain_name").unwrap();
    assert_eq!(wt.meta.assignee, None);
    assert_eq!(wt.suggested_assignee.as_deref(), Some("antigravity"));
    let assigned = f.k.assign("plain_name", &meta(Some("antigravity"), None)).unwrap();
    assert_eq!(assigned.meta.assignee.as_deref(), Some("antigravity"));
    assert_eq!(assigned.suggested_assignee, None);
    assert_eq!(assigned.dirty, 0, "文脈ファイルは Git の管理対象外");
}

#[test]
fn tc_agt_006_github_url_parsing_and_task_url() {
    let gh = GitHubRepo { owner: "o".into(), repo: "r".into() };
    for u in ["https://github.com/o/r.git", "git@github.com:o/r.git", "ssh://git@github.com/o/r", "https://github.com/o/r/"] {
        assert_eq!(parse_github_url(Some(u)), Some(gh.clone()), "{u}");
    }
    assert_eq!(parse_github_url(Some("https://gitlab.com/o/r.git")), None);
    assert_eq!(task_url(Some("#12"), Some(&gh)).as_deref(), Some("https://github.com/o/r/issues/12"));
    assert_eq!(task_url(Some("12"), Some(&gh)).as_deref(), Some("https://github.com/o/r/issues/12"));
    assert_eq!(task_url(Some("#12"), None), None);
    assert_eq!(task_url(Some("https://x.test/1"), None).as_deref(), Some("https://x.test/1"));
}

// ---- BRD ----

#[test]
fn tc_brd_001_board_reached_by_absolute_path_without_links() {
    let f = make_fixture();
    fs::write(f.root.join(".shared-board").join("keep.md"), "keep\n").unwrap();
    let wt = add(&f, "wt-link", None, None, &["docs"], WorktreeMeta::default()).unwrap();
    assert!(!Path::new(&wt.path).join(".shared-board").exists(), "Worktree にリンクを作らない");
    let ctx = fs::read_to_string(&wt.context_file).unwrap();
    assert!(ctx.contains(&f.k.project.board_dir.to_string_lossy().into_owned()), "掲示板の絶対パス");
    f.k.remove("wt-link", false).unwrap();
    assert!(f.root.join(".shared-board").join("keep.md").exists());
}

#[test]
fn tc_brd_002_post_append_list_show() {
    let f = make_fixture();
    let b = &f.k.board;
    b.post("handoff.md", "# Handoff\n", false).unwrap();
    assert_eq!(code(b.post("handoff.md", "x", false)), ErrorCode::AlreadyExists);
    let at = Local.with_ymd_and_hms(2026, 12, 3, 9, 5, 0).unwrap();
    b.append_at("handoff.md", "最初のメモ", "claude-code @ wt-a", at).unwrap();
    b.append("notes/day.md", "新規ファイルへの追記", "human").unwrap();
    let text = b.show("handoff.md").unwrap();
    let offset = at.format("%:z").to_string();
    assert_eq!(text, format!("# Handoff\n\n## 2026-12-03 09:05 {offset} — claude-code @ wt-a\n\n最初のメモ\n"));
    let mut names: Vec<String> = b.list().unwrap().into_iter().map(|e| e.name).collect();
    names.sort();
    assert_eq!(names, strs(&["handoff.md", "notes/day.md"]));
    assert_eq!(code(b.show("none.md")), ErrorCode::NotFound);
}

#[test]
fn tc_brd_003_rejects_names_outside_board() {
    let f = make_fixture();
    let b = Board::new(&f.root.join(".shared-board"));
    for bad in ["../x.md", "..\\x.md", "/etc/passwd", "C:/x", "a/../../x", ""] {
        assert_eq!(code(b.show(bad)), ErrorCode::InvalidArgument, "{bad}");
        assert_eq!(code(b.post(bad, "x", false)), ErrorCode::InvalidArgument, "{bad}");
    }
}

#[test]
fn tc_brd_005_opens_board_folder_only_when_it_exists() {
    let f = make_fixture();
    let dir = f.root.join(".shared-board");
    let b = Board::new(&dir);
    let mut opened = None;
    b.open_folder_with(|p| {
        opened = Some(p.to_string());
        Ok(())
    })
    .unwrap();
    let opened = opened.unwrap();
    assert!(opened.ends_with("\\.shared-board") && !opened.contains('/'), "{opened}");
    fs::remove_dir_all(&dir).unwrap();
    assert_eq!(code(b.open_folder_with(|_| panic!("起動しない"))), ErrorCode::NotFound);
    assert!(!dir.exists(), "作成しない");
}

#[test]
fn tc_brd_004_orphan_branches_list_files_and_show() {
    let f = make_fixture();
    let orphans: Vec<String> = f.k.orphans().unwrap().into_iter().map(|o| o.branch).collect();
    assert_eq!(orphans, strs(&["agent-board"]));
    let mut files = f.k.orphan_files("agent-board").unwrap();
    files.sort();
    assert_eq!(files, strs(&["logs/day1.txt", "notes.md"]));
    assert!(f.k.orphan_show("agent-board", "notes.md").unwrap().contains("hello from orphan"));
    assert_eq!(code(f.k.orphan_files("feature/plain")), ErrorCode::NotFound);
    assert_eq!(code(f.k.orphan_show("agent-board", "../x")), ErrorCode::NotFound);
    assert!(f.k.list().unwrap().is_empty(), "Worktree を作らない");
}

#[test]
fn tc_brd_006_remote_board_creates_orphan_and_appends_with_push() {
    let f = make_fixture();
    let rb = f.k.remote_board(None).unwrap();
    assert_eq!(rb.branch, "remote-board");
    let empty = rb.list().unwrap();
    assert!(!empty.exists && empty.entries.is_empty(), "まだなければ空として扱う");
    assert_eq!(code(rb.show("handoff.md")), ErrorCode::NotFound);
    rb.post("handoff.md", "# Handoff\n", false).unwrap();
    assert_eq!(code(rb.post("handoff.md", "x", false)), ErrorCode::AlreadyExists);
    let at = Local.with_ymd_and_hms(2026, 12, 3, 9, 5, 0).unwrap();
    rb.append_at("handoff.md", "最初のメモ", "claude-code @ wt-a", at).unwrap();
    rb.append("notes/日本語.md", "新規ファイルへの追記", "human").unwrap();
    let offset = at.format("%:z").to_string();
    assert_eq!(rb.show("handoff.md").unwrap(), format!("# Handoff\n\n## 2026-12-03 09:05 {offset} — claude-code @ wt-a\n\n最初のメモ\n"));
    let list = rb.list().unwrap();
    assert!(list.exists);
    let mut names: Vec<String> = list.entries.iter().map(|e| e.name.clone()).collect();
    names.sort();
    assert_eq!(names, strs(&["handoff.md", "notes/日本語.md"]));
    assert!(list.entries.iter().all(|e| e.size.is_none() && parse_time(&e.modified_at).is_some()));
    // origin に push され、作成者は利用者の git の設定。既定ブランチと履歴を共有しない
    let log = sh(&f.src, &["log", "--format=%an|%s", "remote-board"]);
    assert_eq!(log.lines().count(), 3, "{log}");
    assert!(log.lines().all(|l| l.starts_with("Kumie Test|board: ")), "{log}");
    let mb = std::process::Command::new("git").args(["merge-base", "main", "remote-board"]).current_dir(&f.src).output().unwrap();
    assert_eq!(mb.status.code(), Some(1), "共通の祖先がない");
    assert!(f.k.orphans().unwrap().iter().any(|o| o.branch == "remote-board"), "Orphan ブランチとして閲覧できる");
    assert!(f.k.list().unwrap().is_empty(), "Worktree を作らない");
    // 既存の Orphan ブランチも --branch で指定できる
    let ab = f.k.remote_board(Some("agent-board")).unwrap();
    ab.append("notes.md", "追記した", "human").unwrap();
    let notes = sh(&f.src, &["show", "agent-board:notes.md"]);
    assert!(notes.starts_with("# Board\n\nhello from orphan") && notes.contains("— human\n\n追記した"), "{notes}");
}

#[test]
fn tc_brd_007_remote_board_rejects_non_orphan_branches_and_bad_names() {
    let f = make_fixture();
    assert_eq!(code(f.k.remote_board(Some("main"))), ErrorCode::InvalidArgument, "既定ブランチ");
    assert_eq!(code(f.k.remote_board(Some("a..b"))), ErrorCode::InvalidArgument, "ブランチ名の形");
    let before = sh(&f.src, &["rev-parse", "feature/plain"]);
    let plain = f.k.remote_board(Some("feature/plain")).unwrap();
    assert_eq!(code(plain.list()), ErrorCode::InvalidArgument);
    assert_eq!(code(plain.append("x.md", "x", "human")), ErrorCode::InvalidArgument);
    assert_eq!(sh(&f.src, &["rev-parse", "feature/plain"]), before, "書き込まない");
    let rb = f.k.remote_board(None).unwrap();
    for bad in ["../x.md", "..\\x.md", "/etc/passwd", "C:/x", "a/../../x", "a//b", ""] {
        assert_eq!(code(rb.show(bad)), ErrorCode::InvalidArgument, "{bad}");
        assert_eq!(code(rb.post(bad, "x", false)), ErrorCode::InvalidArgument, "{bad}");
    }
}

#[test]
fn tc_brd_008_remote_board_retries_when_push_is_rejected_without_force() {
    let f = make_fixture();
    let rb = f.k.remote_board(None).unwrap();
    rb.post("a.md", "# A\n", false).unwrap();
    // 別の作業者の書き込み（まだ push していない）を用意し、Kumie の push の直前に push させる
    let other = f.tmp.path().join("other");
    sh(f.tmp.path(), &["clone", "-q", "-b", "remote-board", &f.url, other.to_str().unwrap()]);
    write(&other, &[("b.md", "# B\n")]);
    sh(&other, &["add", "b.md"]);
    sh(&other, &["commit", "-qm", "other writer"]);
    let marker = f.tmp.path().join("hook-ran");
    let hook = format!(
        "#!/bin/sh\n[ -f '{m}' ] && exit 0\ntouch '{m}'\nunset GIT_DIR\ngit -C '{o}' push -q origin HEAD:remote-board\nexit 0\n",
        m = marker.to_string_lossy().replace('\\', "/"),
        o = other.to_string_lossy().replace('\\', "/"),
    );
    fs::write(f.root.join(".bare").join("hooks").join("pre-push"), hook).unwrap();
    rb.append("a.md", "割り込まれた追記", "human").unwrap();
    assert!(marker.exists(), "割り込みが起きた");
    // 相手の書き込みを消さずに、その上に当て直している（強制 push しない）
    let log = sh(&f.src, &["log", "--format=%s", "remote-board"]);
    assert_eq!(log.lines().collect::<Vec<_>>(), vec!["board: append a.md", "other writer", "board: post a.md"]);
    assert_eq!(sh(&f.src, &["show", "remote-board:b.md"]), "# B");
    assert!(rb.show("a.md").unwrap().contains("割り込まれた追記"));
}

#[test]
fn tc_brd_009_remote_board_list_does_not_fetch_file_contents() {
    let f = make_fixture();
    f.k.remote_board(None).unwrap().post("big.md", "# 中身\n", false).unwrap();
    // 別の PC に相当するプロジェクトから読む
    let root2 = f.tmp.path().join("proj2");
    init_project(&root2, Some(&f.url), &f.registry).unwrap();
    configure_bare(&root2);
    let k2 = kumie_core::Kumie::open(&root2).unwrap().with_github(false);
    let rb2 = k2.remote_board(None).unwrap();
    let before = missing_blobs(&root2);
    assert_eq!(rb2.list().unwrap().entries[0].name, "big.md");
    let listed = missing_blobs(&root2);
    assert_eq!(listed, before, "一覧ではファイルの中身を取得しない");
    assert!(listed > 0);
    assert_eq!(rb2.show("big.md").unwrap(), "# 中身\n");
    assert_eq!(missing_blobs(&root2), listed - 1, "閲覧したファイルだけを取得する");
}

// ---- LCK ----

#[test]
fn tc_lck_001_lock_serializes_and_removes_stale_locks() {
    let dir = temp_dir();
    let lock = dir.path().join("x.lock");
    let running = Arc::new(AtomicUsize::new(0));
    let max = Arc::new(AtomicUsize::new(0));
    std::thread::scope(|s| {
        for _ in 0..5 {
            let (running, max, lock) = (running.clone(), max.clone(), lock.clone());
            s.spawn(move || {
                with_lock(&lock, Duration::from_secs(30), || {
                    let n = running.fetch_add(1, Ordering::SeqCst) + 1;
                    max.fetch_max(n, Ordering::SeqCst);
                    std::thread::sleep(Duration::from_millis(20));
                    running.fetch_sub(1, Ordering::SeqCst);
                    Ok(())
                })
                .unwrap();
            });
        }
    });
    assert_eq!(max.load(Ordering::SeqCst), 1);
    assert!(!lock.exists(), "使い終わったロックは消える");

    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64;
    fs::write(&lock, json!({ "pid": (1u64 << 22) + 12345, "at": now }).to_string()).unwrap();
    assert_eq!(with_lock(&lock, Duration::from_secs(3), || Ok("ok")).unwrap(), "ok", "所有者のいないロックは取り除く");

    fs::write(&lock, json!({ "pid": std::process::id(), "at": now }).to_string()).unwrap();
    assert_eq!(code(with_lock(&lock, Duration::from_millis(300), || Ok("x"))), ErrorCode::LockTimeout);
}
