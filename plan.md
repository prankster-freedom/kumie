# 作業計画: Tauri v2 ＋ Rust 共通コアへの作り直し（カナリー検証）

- 対象リポジトリ: https://github.com/prankster-freedom/kumie
- 作業ブランチ: `feature/Gemini-tauri-v2-redesign`（`main` の 18ea26e から分岐）
- カナリー検証の PR（すべて `feature/Gemini-tauri-v2-redesign` → `canary`、Windows CI 通過後に FF で統合済み）:
  - https://github.com/prankster-freedom/kumie/pull/7 （作り直し本体）
  - https://github.com/prankster-freedom/kumie/pull/8 （`canary-release.yml` の追加）
  - https://github.com/prankster-freedom/kumie/pull/9 （配布用ビルドに `custom-protocol` を付ける修正）
- Canary のプレリリース: https://github.com/prankster-freedom/kumie/releases/tag/kumie-canary の `kumie-0.1.0-canary-windows-x64.zip`（`kumie.exe`・`kumie-app.exe`・`LICENSE`）。bf9a83b から作り直し済み（版の表記 `0.1.0-canary (build id: 47394283113)`。`kumie-app.exe` に UI の資産名が埋め込まれていることを確認）
- `canary`: bf9a83b（作業ブランチと同じ）。`main` は 18ea26e のまま（ユーザーの指示で `main` には入れない）
- 最終更新: 2026-12-05 03:10 JST
- 進め方の正: `AGENTS.md`・`AGENTS.repo.md`・`doc/1.SRS.md`・`doc/2.ARCHITECTURE.md`・`doc/4.test_spec/`

## ユーザーの確定方針

- 対象 OS は当面 Windows（x64）のみ。Linux でもテストは動くように書くが、保証・CI の対象は Windows。
- カナリーリリース（`canary` への PR で CI を通す）までは承認不要で進めてよい。`main` への昇格・リリースは承認が要る。
- 画面は shadcn/ui のライトモード。配布は GitHub Release の `kumie-<版>-windows-x64.zip`。

## 完了したこと

1. Phase 1: 設計書の改訂（6677523）。Antigravity 側の未コミットの Phase 1 は参照できなかったため、この環境で作り直した。手元に未コミットの変更が残っていれば、本ブランチと比べて不要なら破棄する。
2. Phase 2: `crates/kumie-core`・`crates/kumie-cli`（f1fbbc4）。
3. Phase 3: `src-tauri`・`ui/` の刷新・E2E（e9bbdb6、d4677f0）。
4. Phase 4: `ci.yml`・`release.yml`・README・リリース手順（30fcdb1、ffb2fba）。
5. Linux での確認: `npm run typecheck`・`npm run build`・`cargo clippy --workspace --all-targets`（警告なし）・`cargo test --workspace`・`npm run test:e2e`（9 件）・`cargo build -p kumie-app`。
6. 不具合の修正（bb3416e、bf9a83b）: 最初の Canary の `kumie-app.exe` が `localhost:5173`（devUrl）を読みに行き、接続を拒否される画面になっていた（ユーザーの実機で発覚）。原因は、`cargo build` を直接使うと `tauri/custom-protocol` が付かず開発モードになること。`src-tauri` に機能 `custom-protocol` を設け、`release.yml`・`canary-release.yml` で `--features kumie-app/custom-protocol` を付けた。TC-IPC-006 で再発を検出する。Linux のリリースビルドで UI の表示を確認した。

## 残作業

1. （完了）PR #7 の Windows CI（`lint`・`test`）は修正なしで通過し、`canary` へ FF で統合した。
2. Windows の実機での目視確認（下の 5）。作り直した Canary の zip をユーザーに入れ直してもらう。
3. **【承認】`main` への昇格（ユーザーの指示があるまで行わない）**: `canary` の履歴を整理（`branch-strategy` スキル Phase 2）し、`canary` → `main` の PR を出す（オーナー作成・Draft でない PR は CI 通過後に自動 FF マージされる）。
4. **【承認】`release/v0.1.0`**: 0.1.0 は未リリース。`release-notes.md`・`release-notes.en.md`・README のリリースノートが旧構成（`soratree`、npm、Web UI）の記述のままなので、リリース時に書き直す。
5. Windows の実機での目視確認: `kumie ui` でアプリが開くこと、`npm run tauri dev`。

## 注意

- `ui/dist` を先にビルドしないと `src-tauri` のビルド（`generate_context!`）が通らない。
- Linux で `src-tauri` をビルドするには WebKitGTK 4.1 の開発パッケージが要る。
- E2E は `ipc_bridge`（`crates/kumie-core/examples/`）を相手にし、Chromium の場所は `KUMIE_E2E_CHROMIUM` で指定できる。
