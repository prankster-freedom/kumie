//! Kumie のデスクトップアプリ（ARC-003）。UI からの IPC コマンド `kumie` をコアの `ipc::dispatch` へ委譲するだけにする。
// リリースビルドではコンソールの窓を開かない
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use kumie_core::ipc::{IpcContext, dispatch, error_value};
use kumie_core::{Registry, find_project_root, github_enabled_by_env, version_label};
use serde_json::{Value, json};
use std::path::PathBuf;

/// UI が呼ぶ唯一の IPC コマンド。失敗は `{code, message, details}` で返す
#[tauri::command]
async fn kumie(state: tauri::State<'_, IpcContext>, cmd: String, args: Option<Value>) -> Result<Value, Value> {
    let ctx = state.inner().clone();
    let args = args.unwrap_or(Value::Null);
    // Git の呼び出しは時間がかかるため、画面のスレッドを止めない
    tauri::async_runtime::spawn_blocking(move || dispatch(&ctx, &cmd, &args).map_err(|e| error_value(&e)))
        .await
        .map_err(|e| json!({ "code": "IO_FAILED", "message": format!("内部エラー: {e}") }))?
}

/// 起動引数の `--root <dir>`（`kumie ui` が渡す）を読む
fn root_arg() -> Option<PathBuf> {
    let mut it = std::env::args_os().skip(1);
    while let Some(a) = it.next() {
        let s = a.to_string_lossy();
        if s == "--root" {
            return it.next().map(PathBuf::from);
        }
        if let Some(v) = s.strip_prefix("--root=") {
            return Some(PathBuf::from(v));
        }
    }
    None
}

fn main() {
    let registry = Registry::from_env();
    let initial_root = root_arg().and_then(|r| find_project_root(&r));
    if let Some(root) = &initial_root {
        // 起動時のプロジェクトは一覧に載せる（失敗しても画面から追加し直せる）
        let _ = registry.register(root);
    }
    let ctx = IpcContext {
        registry,
        initial_root,
        version: version_label(env!("CARGO_PKG_VERSION"), option_env!("KUMIE_VERSION_OVERRIDE")),
        use_github: github_enabled_by_env(),
    };
    tauri::Builder::default()
        .manage(ctx)
        .invoke_handler(tauri::generate_handler![kumie])
        .run(tauri::generate_context!())
        .expect("Kumie のウィンドウを開けません");
}
