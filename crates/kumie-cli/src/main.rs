//! kumie CLI（ARC-002）。参照系は `--json` で JSON を出す（FR-034）。

mod args;
mod format;

use args::Args;
use format::{format_remote, format_tree, format_worktree, format_worktrees, table};
use kumie_core::{
    ApplyOptions, ErrorCode, Kumie, KumieError, NewWorktree, Registry, Result, STATUSES, TreeQuery, WorktreeMeta,
    find_project_root, git::git_version, init_project, util::path_str, version_label,
};
use serde::Serialize;
use serde_json::{Value, json};
use std::io::{IsTerminal, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

/// 表示用の版（`AGENTS.md` 1.9）
pub fn version() -> String {
    version_label(env!("CARGO_PKG_VERSION"), option_env!("KUMIE_VERSION_OVERRIDE"))
}

fn help() -> String {
    format!(
        "kumie — 人間と AI エージェントのための Git Worktree オーケストレーター

使い方: kumie <コマンド> [引数] [オプション]

プロジェクト
  init <url> [dir]              ベア＋パーシャルクローンしてプロジェクトを作る（url 省略で既存の .bare を取り込む）
  projects [add|remove <dir>]   登録済みプロジェクトの一覧・登録・解除
  fetch                         リモートの最新を取得する
  ui                            ダッシュボード（デスクトップアプリ）を起動する

Worktree
  list                          Worktree の一覧と状態
  add <name> [--branch B] [--base REF] [--sparse d1,d2] [--assignee A] [--task T] [--note N]
  remove <name> [--force]       Worktree を削除する（未コミット変更があれば --force が必要）
  assign <name> [--assignee A] [--env local|remote] [--task T] [--status S] [--note N]
  show <name>                   1 件の詳細

エージェント向け（Worktree の中で実行すると名前を省略できる）
  status                        自分の割り当てを表示する
  status set <{}> [--note N]
  context [name]                作業文脈（.kumie-context.md と同じ内容）

スパースチェックアウト
  sparse tree [name] [--ref REF] [--depth N]   ディレクトリとファイル数・推定トークン
  sparse list [name]
  sparse set <name> <dir...> [--stash] [--force]
  sparse disable <name>

コミュニケーション
  remote                        Worktree に紐づいていないリモートブランチ（90 日以内に更新。担当は名前からの推測）
  local-board list | show <f> | post <f> [--text T|--file F] | append <f> [--text T] [--author A]
  orphan list | orphan show <branch> [path]

共通: --json（機械可読な出力）、--root <dir>（プロジェクトの指定）、--version",
        STATUSES.join("|")
    )
}

/// コマンドの結果。`--json` なら `data`、それ以外は `text`（なければ `data` を JSON で）を出す。
struct Out {
    data: Value,
    text: Option<String>,
}

fn out<T: Serialize>(data: T, text: impl Into<String>) -> Result<Out> {
    Ok(Out { data: serde_json::to_value(data)?, text: Some(text.into()) })
}

fn cwd() -> Result<PathBuf> {
    Ok(std::env::current_dir()?)
}

fn kumie(a: &Args) -> Result<Kumie> {
    match a.get("root") {
        Some(r) => Kumie::open(Path::new(r)),
        None => Kumie::open(&cwd()?),
    }
}

fn need<'a>(args: &'a [String], i: usize, what: &str) -> Result<&'a str> {
    args.get(i)
        .map(String::as_str)
        .ok_or_else(|| KumieError::invalid(format!("{what} を指定してください（kumie --help）")))
}

fn opt(a: &Args, k: &str) -> Option<String> {
    a.get(k).map(String::from)
}

fn meta_from(a: &Args) -> WorktreeMeta {
    WorktreeMeta {
        assignee: opt(a, "assignee"),
        environment: opt(a, "env"),
        task: opt(a, "task"),
        status: opt(a, "status"),
        note: opt(a, "note"),
        updated_at: None,
    }
}

/// 名前の指定がなければカレントディレクトリの Worktree
fn name_or_here(k: &Kumie, name: Option<&String>) -> Result<String> {
    match name {
        Some(n) => Ok(n.clone()),
        None => Ok(k.worktree_at(&cwd()?)?.name),
    }
}

fn read_text(a: &Args) -> Result<String> {
    if let Some(t) = a.get("text") {
        return Ok(t.to_string());
    }
    if let Some(f) = a.get("file") {
        return Ok(std::fs::read_to_string(f)?);
    }
    let mut stdin = std::io::stdin();
    if stdin.is_terminal() {
        return Err(KumieError::invalid("--text か --file、または標準入力で本文を渡してください"));
    }
    let mut buf = String::new();
    stdin.read_to_string(&mut buf)?;
    Ok(buf)
}

fn cmd_init(args: &[String]) -> Result<Out> {
    let url = args.first().map(String::as_str);
    let dir = match (args.get(1), url) {
        (Some(d), _) => PathBuf::from(d),
        (None, Some(u)) => {
            let last = u.trim_end_matches('/').rsplit(['/', ':']).next().unwrap_or("project");
            PathBuf::from(last.strip_suffix(".git").unwrap_or(last))
        }
        (None, None) => PathBuf::from("."),
    };
    let (maj, min) = git_version()?;
    if maj < 2 || (maj == 2 && min < 38) {
        return Err(KumieError::new(ErrorCode::Unsupported, format!("Git 2.38 以降が必要です（現在 {maj}.{min}）")));
    }
    let p = init_project(&cwd()?.join(dir), url, &Registry::from_env())?;
    let root = path_str(&p.root);
    out(json!({ "root": root }), format!("プロジェクトを作成しました: {root}\n次: cd {root} && kumie add <name> --sparse <dir>"))
}

fn cmd_projects(args: &[String]) -> Result<Out> {
    let reg = Registry::from_env();
    let list = match args.first().map(String::as_str) {
        Some("add") => reg.register(&cwd()?.join(need(args, 1, "ディレクトリ")?))?,
        Some("remove") => reg.unregister(&cwd()?.join(need(args, 1, "ディレクトリ")?))?,
        Some(other) => return Err(KumieError::invalid(format!("不明なサブコマンド: projects {other}"))),
        None => reg.list(),
    };
    let mut rows = vec![vec!["ID".to_string(), "NAME".into(), "ROOT".into()]];
    rows.extend(list.iter().map(|p| {
        vec![p.id.to_string(), format!("{}{}", p.name, if p.exists { "" } else { " (missing)" }), p.root.clone()]
    }));
    let text = table(&rows);
    out(list, text)
}

fn cmd_status(a: &Args, args: &[String]) -> Result<Out> {
    let k = kumie(a)?;
    let here = k.worktree_at(&cwd()?)?;
    match args.first().map(String::as_str) {
        Some("set") => {
            let status = need(args, 1, "状態")?.to_string();
            let patch = WorktreeMeta { status: Some(status), note: opt(a, "note"), ..Default::default() };
            let wt = k.assign(&here.name, &patch)?;
            let note = wt.meta.note.as_deref().map(|n| format!(" — {n}")).unwrap_or_default();
            let text = format!("{}: {}{note}", wt.name, wt.meta.status.as_deref().unwrap_or("-"));
            out(wt, text)
        }
        Some(other) => Err(KumieError::invalid(format!("不明なサブコマンド: status {other}"))),
        None => {
            let text = format_worktree(&here);
            out(here, text)
        }
    }
}

fn cmd_sparse(a: &Args, args: &[String]) -> Result<Out> {
    let k = kumie(a)?;
    match args.first().map(String::as_str).unwrap_or("list") {
        "tree" => {
            let name = match args.get(1) {
                Some(n) => Some(n.clone()),
                None if a.get("ref").is_none() => k.worktree_at(&cwd()?).ok().map(|w| w.name),
                None => None,
            };
            let t = k.tree(&TreeQuery { reference: opt(a, "ref"), worktree: name })?;
            let depth = a.get("depth").and_then(|d| d.parse().ok()).unwrap_or(2);
            let text = format_tree(&t, depth);
            out(t, text)
        }
        "list" => {
            let wt = k.get(&name_or_here(&k, args.get(1))?)?;
            let text = wt.sparse.as_ref().map(|d| d.join("\n")).unwrap_or_else(|| "(all)".into());
            out(wt.sparse, text)
        }
        sub @ ("set" | "disable") => {
            let name = need(args, 1, "Worktree 名")?;
            let dirs: Vec<String> = if sub == "set" { args[2..].to_vec() } else { Vec::new() };
            if sub == "set" && dirs.is_empty() {
                return Err(KumieError::invalid(
                    "ディレクトリを 1 つ以上指定してください（全体に戻すには sparse disable）",
                ));
            }
            let wt = k.set_sparse(name, &dirs, ApplyOptions { stash: a.flag("stash"), force: a.flag("force") })?;
            let text = format!("{name}: {}", wt.sparse.as_ref().map(|d| d.join(", ")).unwrap_or_else(|| "(all)".into()));
            out(wt.sparse, text)
        }
        other => Err(KumieError::invalid(format!("不明なサブコマンド: sparse {other}"))),
    }
}

/// ローカルホワイトボードの投稿者名（FR-040）。担当が未指定の Worktree の中では、指定がなければ引数の誤りにする
fn default_author(k: &Kumie, a: &Args) -> Result<String> {
    if let Some(au) = a.get("author").map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(au.to_string());
    }
    if let Ok(au) = std::env::var("KUMIE_AUTHOR") {
        if !au.trim().is_empty() {
            return Ok(au);
        }
    }
    match cwd().and_then(|d| k.worktree_at(&d)) {
        Ok(wt) => match wt.meta.assignee.as_deref() {
            Some(assignee) => Ok(format!("{assignee} @ {}", wt.name)),
            None => Err(KumieError::invalid(format!(
                "担当が未指定の Worktree です。--author（または KUMIE_AUTHOR）で投稿者名を指定するか、kumie assign {} --assignee で担当を設定してください",
                wt.name
            ))),
        },
        Err(_) => Ok("human".into()),
    }
}

fn cmd_board(a: &Args, args: &[String]) -> Result<Out> {
    let k = kumie(a)?;
    match args.first().map(String::as_str).unwrap_or("list") {
        "list" => {
            let list = k.board.list()?;
            let text = if list.is_empty() {
                format!("ローカルホワイトボードは空です: {}", path_str(&k.board.dir))
            } else {
                let mut rows = vec![vec!["FILE".to_string(), "SIZE".into(), "MODIFIED".into()]];
                rows.extend(list.iter().map(|e| vec![e.name.clone(), e.size.to_string(), e.modified_at.clone()]));
                table(&rows)
            };
            out(list, text)
        }
        "show" => {
            let name = need(args, 1, "ファイル名")?;
            let text = k.board.show(name)?;
            out(json!({ "name": name, "text": text }), text)
        }
        sub @ ("post" | "append") => {
            let name = need(args, 1, "ファイル名")?;
            let text = read_text(a)?;
            let (e, verb) = if sub == "post" {
                (k.board.post(name, &text, a.flag("overwrite"))?, "作成")
            } else {
                (k.board.append(name, &text, &default_author(&k, a)?)?, "追記")
            };
            let msg = format!("{verb}しました: {}", path_str(&k.board.dir.join(&e.name)));
            out(e, msg)
        }
        other => Err(KumieError::invalid(format!("不明なサブコマンド: local-board {other}"))),
    }
}

fn cmd_orphan(a: &Args, args: &[String]) -> Result<Out> {
    let k = kumie(a)?;
    match args.first().map(String::as_str).unwrap_or("list") {
        "list" => {
            let list = k.orphans()?;
            let text = if list.is_empty() {
                "Orphan ブランチはありません。".to_string()
            } else {
                let mut rows = vec![vec!["BRANCH".to_string(), "LAST COMMIT".into(), "SUBJECT".into()]];
                rows.extend(list.iter().map(|b| vec![b.branch.clone(), b.date.clone(), b.subject.clone()]));
                table(&rows)
            };
            out(list, text)
        }
        "show" => {
            let branch = need(args, 1, "ブランチ")?;
            match args.get(2) {
                Some(path) => {
                    let text = k.orphan_show(branch, path)?;
                    out(json!({ "branch": branch, "path": path, "text": text }), text)
                }
                None => {
                    let files = k.orphan_files(branch)?;
                    let text = files.join("\n");
                    out(files, text)
                }
            }
        }
        other => Err(KumieError::invalid(format!("不明なサブコマンド: orphan {other}"))),
    }
}

/// アプリの実行ファイル（ARC-014）。`KUMIE_APP` で差し替えられる（テスト用）
fn app_path() -> PathBuf {
    if let Some(p) = std::env::var_os("KUMIE_APP").filter(|p| !p.is_empty()) {
        return PathBuf::from(p);
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
    dir.join(format!("kumie-app{}", std::env::consts::EXE_SUFFIX))
}

fn cmd_ui(a: &Args) -> Result<Out> {
    let root = match a.get("root") {
        Some(r) => find_project_root(Path::new(r)),
        None => find_project_root(&cwd()?),
    };
    let app = app_path();
    if !app.is_file() {
        return Err(KumieError::new(
            ErrorCode::Unsupported,
            format!("デスクトップアプリが見つかりません: {}（kumie.exe と同じフォルダに kumie-app.exe を置いてください）", path_str(&app)),
        )
        .with_details(json!({ "app": path_str(&app) })));
    }
    let mut cmd = Command::new(&app);
    if let Some(r) = &root {
        cmd.arg("--root").arg(r);
    }
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    cmd.spawn().map_err(|e| {
        KumieError::new(ErrorCode::Unsupported, format!("デスクトップアプリを起動できません: {e}"))
    })?;
    let root_s = root.as_deref().map(path_str);
    out(json!({ "app": path_str(&app), "root": root_s }), format!("Kumie を起動しました: {}", path_str(&app)))
}

fn run(a: &Args) -> Result<Out> {
    let (cmd, args) = a.positionals.split_first().expect("呼び出し側で確認済み");
    match cmd.as_str() {
        "init" => cmd_init(args),
        "projects" => cmd_projects(args),
        "fetch" => {
            kumie(a)?.project.fetch()?;
            out(json!({ "ok": true }), "フェッチしました。")
        }
        "list" => {
            let list = kumie(a)?.list()?;
            let text = format_worktrees(&list);
            out(list, text)
        }
        "show" => {
            let k = kumie(a)?;
            let wt = k.get(&name_or_here(&k, args.first())?)?;
            let text = format_worktree(&wt);
            out(wt, text)
        }
        "add" => {
            let name = need(args, 0, "Worktree 名")?.to_string();
            let sparse = a.get("sparse").map(|s| s.split(',').map(String::from).collect()).unwrap_or_default();
            let wt = kumie(a)?.add(NewWorktree {
                name,
                branch: opt(a, "branch"),
                base: opt(a, "base"),
                sparse,
                meta: meta_from(a),
            })?;
            let text = format!("Worktree を作成しました: {}\n文脈ファイル: {}", wt.path, wt.context_file);
            out(wt, text)
        }
        "remove" => {
            let name = need(args, 0, "Worktree 名")?;
            kumie(a)?.remove(name, a.flag("force"))?;
            out(json!({ "removed": name }), format!("削除しました: {name}"))
        }
        "assign" => {
            let wt = kumie(a)?.assign(need(args, 0, "Worktree 名")?, &meta_from(a))?;
            let text = format_worktree(&wt);
            out(wt, text)
        }
        "status" => cmd_status(a, args),
        "context" => {
            let k = kumie(a)?;
            let c = k.context(&name_or_here(&k, args.first())?)?;
            let text = c.markdown.clone();
            out(c, text)
        }
        "sparse" => cmd_sparse(a, args),
        "remote" => {
            let list = kumie(a)?.remote()?;
            let text = format_remote(&list);
            out(list, text)
        }
        "local-board" => cmd_board(a, args),
        // 旧コマンドは残さない。古い文脈ファイルから実行されても書き先が分かるように案内する
        "board" => Err(KumieError::invalid("kumie board は廃止しました。kumie local-board を使ってください")),
        "orphan" => cmd_orphan(a, args),
        "ui" => cmd_ui(a),
        other => Err(KumieError::invalid(format!("不明なコマンド: {other}（kumie --help）"))),
    }
}

fn exit_code(code: ErrorCode) -> u8 {
    match code {
        ErrorCode::InvalidArgument => 2,
        ErrorCode::DirtyPaths | ErrorCode::DirtyWorktree => 3,
        ErrorCode::NotFound | ErrorCode::NotAProject => 4,
        _ => 1,
    }
}

fn print(s: &str) {
    let mut o = std::io::stdout().lock();
    let _ = writeln!(o, "{s}");
}

fn pretty(v: &Value) -> String {
    serde_json::to_string_pretty(v).unwrap_or_default()
}

fn main() -> ExitCode {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let a = match args::parse(&argv) {
        Ok(a) => a,
        Err(msg) => {
            eprintln!("{msg}");
            return ExitCode::from(2);
        }
    };
    if a.flag("version") {
        print(&version());
        return ExitCode::SUCCESS;
    }
    if a.flag("help") || a.positionals.is_empty() {
        print(&help());
        return if a.flag("help") { ExitCode::SUCCESS } else { ExitCode::from(2) };
    }
    let json = a.flag("json");
    match run(&a) {
        Ok(o) => {
            match (&o.text, json) {
                (Some(t), false) => print(t),
                _ => print(&pretty(&o.data)),
            }
            ExitCode::SUCCESS
        }
        Err(e) => {
            if json {
                print(&pretty(&json!({ "error": e })));
            } else {
                eprintln!("エラー: {}", e.message);
                if let Some(paths) = e.details.as_ref().and_then(|d| d.get("paths")).and_then(Value::as_array) {
                    for p in paths {
                        eprintln!("  {}", p.as_str().unwrap_or_default());
                    }
                    eprintln!("--stash で退避して適用、--force で強制適用できます。");
                }
            }
            ExitCode::from(exit_code(e.code))
        }
    }
}
