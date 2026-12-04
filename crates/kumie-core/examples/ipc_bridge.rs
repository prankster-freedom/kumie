//! E2E 専用の中継（doc/4.test_spec/ui.md の前提）。配布物には含めない。
//!
//! ビルドした UI（ui/dist）を 127.0.0.1 で配り、`POST /ipc` で受けた `{cmd, args}` を
//! デスクトップアプリと同じ `kumie_core::ipc::dispatch` へ渡す。結果は常に 200 で
//! `{ok: true, value}` または `{ok: false, error}` を返す（失敗を HTTP のエラーにしないのは、
//! アプリの IPC と同じく「呼び出しの結果」として UI に渡すため）。
//!
//! 使い方: `ipc_bridge [--root <dir>] [--ui <dir>] [--port <n>]`。登録簿は KUMIE_HOME。
//! 起動すると 1 行目に `listening http://127.0.0.1:<port>` を出す。

use kumie_core::ipc::{IpcContext, dispatch, error_value};
use kumie_core::{Registry, find_project_root, github_enabled_by_env, version_label};
use serde_json::{Value, json};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use tiny_http::{Header, Method, Request, Response, Server};

struct Opts {
    root: Option<PathBuf>,
    ui: PathBuf,
    port: u16,
}

fn opts() -> Opts {
    let mut o = Opts { root: None, ui: Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/dist"), port: 0 };
    let mut it = std::env::args().skip(1);
    while let Some(a) = it.next() {
        let v = it.next().unwrap_or_else(|| panic!("{a} に値がありません"));
        match a.as_str() {
            "--root" => o.root = Some(PathBuf::from(v)),
            "--ui" => o.ui = PathBuf::from(v),
            "--port" => o.port = v.parse().expect("--port は数値"),
            _ => panic!("不明な引数: {a}"),
        }
    }
    o
}

fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k.as_bytes(), v.as_bytes()).expect("ヘッダー")
}

fn content_type(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "json" => "application/json",
        _ => "application/octet-stream",
    }
}

fn serve_static(ui: &Path, url: &str) -> Response<std::io::Cursor<Vec<u8>>> {
    let path = url.split(['?', '#']).next().unwrap_or("/").trim_start_matches('/');
    let rel = Path::new(if path.is_empty() { "index.html" } else { path });
    // UI のフォルダの外は読ませない
    if rel.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Response::from_string("bad path").with_status_code(400);
    }
    let file = ui.join(rel);
    match std::fs::read(&file) {
        Ok(bytes) => Response::from_data(bytes).with_header(header("Content-Type", content_type(&file))),
        Err(_) => Response::from_string("not found").with_status_code(404),
    }
}

fn handle_ipc(ctx: &IpcContext, req: &mut Request) -> Value {
    let mut body = String::new();
    if let Err(e) = req.as_reader().read_to_string(&mut body) {
        return json!({ "ok": false, "error": { "code": "IO_FAILED", "message": e.to_string() } });
    }
    let v: Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(e) => return json!({ "ok": false, "error": { "code": "INVALID_ARGUMENT", "message": e.to_string() } }),
    };
    let cmd = v["cmd"].as_str().unwrap_or("");
    match dispatch(ctx, cmd, &v["args"]) {
        Ok(value) => json!({ "ok": true, "value": value }),
        Err(e) => json!({ "ok": false, "error": error_value(&e) }),
    }
}

fn main() {
    let o = opts();
    let registry = Registry::from_env();
    let initial_root = o.root.as_deref().and_then(find_project_root);
    if let Some(root) = &initial_root {
        registry.register(root).expect("プロジェクトを登録できる");
    }
    let ctx = Arc::new(IpcContext {
        registry,
        initial_root,
        version: version_label(env!("CARGO_PKG_VERSION"), option_env!("KUMIE_VERSION_OVERRIDE")),
        use_github: github_enabled_by_env(),
    });
    let server = Arc::new(Server::http(("127.0.0.1", o.port)).expect("待ち受けを開始できる"));
    let port = server.server_addr().to_ip().expect("TCP").port();
    println!("listening http://127.0.0.1:{port}");
    std::io::stdout().flush().ok();
    let ui = Arc::new(o.ui);
    // 画面は一覧の再読み込みと操作を並行して呼ぶため、複数のスレッドで受ける
    let workers: Vec<_> = (0..4)
        .map(|_| {
            let (server, ctx, ui) = (server.clone(), ctx.clone(), ui.clone());
            std::thread::spawn(move || {
                while let Ok(mut req) = server.recv() {
                    let res = if req.method() == &Method::Post && req.url() == "/ipc" {
                        let out = handle_ipc(&ctx, &mut req);
                        Response::from_string(out.to_string()).with_header(header("Content-Type", "application/json"))
                    } else if req.method() == &Method::Get {
                        serve_static(&ui, req.url())
                    } else {
                        Response::from_string("method not allowed").with_status_code(405)
                    };
                    let _ = req.respond(res);
                }
            })
        })
        .collect();
    for w in workers {
        let _ = w.join();
    }
}
