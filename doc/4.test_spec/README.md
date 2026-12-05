---
title: Kumie テスト仕様 目次
description: Kumie のテスト仕様一覧と、自動テストの実行方法・部分実行・出力先。
tags: ["Kumie", "テスト仕様", "E2E", "単体テスト"]
---

# テスト仕様 目次

テストケースには分類（`Unit` / `Integration Contract` / `Boundary` / `Behavior`）と、上流の ID（`FR-*` / `NFR-*` / `ARC-*`）を紐付ける。期待結果は要求に基づく条件で書き、件数などの固定値はテスト専用の入力データ（`crates/kumie-core/tests/common/mod.rs`）の定義から数える。

| 範囲                                 | テスト仕様               | 主なテストコード                  |
| :----------------------------------- | :----------------------- | :-------------------------------- |
| コア（REPO・WT・SPC・BR・AGT・BRD・LCK） | [core.md](core.md)       | `crates/kumie-core/tests/core.rs` |
| CLI と IPC（CLI・IPC）               | [cli-ipc.md](cli-ipc.md) | `crates/kumie-cli/tests/cli.rs`, `crates/kumie-core/tests/ipc.rs` |
| 画面（UI）                           | [ui.md](ui.md)           | `test/e2e/ui.test.ts`             |

## 実行方法

| 目的             | コマンド                                                                                   |
| :--------------- | :----------------------------------------------------------------------------------------- |
| 初期設定         | `npm install` と `npx playwright install chromium`（Rust は stable を `rustup` で入れる）  |
| UI のビルド      | `npm run build`（`src-tauri` のビルドとテストの前に必要。UI を実行ファイルに埋め込むため） |
| 全体（E2E 以外） | `cargo test --workspace`                                                                   |
| E2E              | `npm run test:e2e`（`ipc_bridge` をビルドして使う。別の場所の Chromium を使うときは `KUMIE_E2E_CHROMIUM=<実行ファイル>`） |
| 部分実行         | `cargo test -p kumie-core --test core tc_spc_00`（テスト名の先頭の TC ID で絞る）          |
| 型検査・静的検査 | `npm run typecheck`、`cargo clippy --workspace --all-targets`                              |

- テスト名は TC ID を小文字・下線区切りにしたもので始める（例: `TC-SPC-003` → `tc_spc_003_…`）。
- テストはテスト専用の Git リポジトリを OS の一時ディレクトリ（`KUMIE_TEST_TMP` で変更可）に作り、`file://` でパーシャル・ベアクローンする。ネットワークと GitHub には接続しない（`KUMIE_NO_GITHUB=1` 相当）。
- コアのテストは並行して動くため、登録簿の場所（`KUMIE_HOME` 相当）や GitHub の使用有無を環境変数ではなく引数で渡す。CLI のテストは子プロセスの環境変数で渡す。
- E2E の画面写真は `work/test/ui/`（git 管理外）に出す。
- テストは開発用に Linux でも動くように書く（保証と CI の対象は Windows）。Linux で `src-tauri` をビルドするには WebKitGTK 4.1 等の開発パッケージが要る。
- CI（`.github/workflows/ci.yml`）では、必須チェック `test` が Windows で型検査・UI のビルド・全体・E2E を実行する（対象 OS が Windows のみのため。SRS 1.2）。

## 分類の意味

| 分類                 | 意味                                                                      |
| :------------------- | :------------------------------------------------------------------------ |
| Unit                 | 関数単位の入出力                                                          |
| Integration Contract | 構成要素の間（コアと git、CLI とコア、UI と IPC）の取り決めが守られること |
| Boundary             | 不正な入力・境界値・安全装置（拒否・保護）                                |
| Behavior             | 利用者から見た一連の振る舞い                                              |
