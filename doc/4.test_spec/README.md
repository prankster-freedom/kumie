---
title: Kumie テスト仕様 目次
description: Kumie のテスト仕様一覧と、自動テストの実行方法・部分実行・出力先。
tags: ["Kumie", "テスト仕様", "E2E", "単体テスト"]
---

# テスト仕様 目次

テストケースには分類（`Unit` / `Integration Contract` / `Boundary` / `Behavior`）と、上流の ID（`FR-*` / `NFR-*` / `ARC-*`）を紐付ける。期待結果は要求に基づく条件で書き、件数などの固定値はテスト専用の入力データ（`test/unit/common.ts`）の定義から数える。

| 範囲                                 | テスト仕様               | 主なテストコード                  |
| :----------------------------------- | :----------------------- | :-------------------------------- |
| コア（REPO・WT・SPC・BR・AGT・BRD・LCK） | [core.md](core.md)       | `test/unit/core.test.ts`、`test/unit/modules.test.ts` |
| CLI と IPC（CLI・IPC）               | [cli-ipc.md](cli-ipc.md) | `test/unit/cli.test.ts`、`test/unit/ipc.test.ts` |
| 画面（UI）                           | [ui.md](ui.md)           | `test/e2e/ui.test.ts`             |

## 実行方法

| 目的             | コマンド                                                                                   |
| :--------------- | :----------------------------------------------------------------------------------------- |
| 初期設定         | `npm install` と `npx playwright install chromium`                                         |
| ビルド           | `npm run build`（画面 `ui/dist` と、拡張・ワーカー・CLI のバンドル `dist/`）               |
| 全体（E2E 以外） | `npm test`（TypeScript のソースを Node.js でそのまま動かす。ビルドは要らない）             |
| E2E              | `npm run test:e2e`（前段で画面をビルドし、中継 `test/e2e/bridge.ts` を使う。別の場所の Chromium を使うときは `KUMIE_E2E_CHROMIUM=<実行ファイル>`） |
| 部分実行         | `node --test --test-name-pattern "TC-SPC-00" test/unit/core.test.ts`（テスト名の先頭の TC ID で絞る） |
| 型検査           | `npm run typecheck`                                                                        |
| 配布ファイル     | `npm run package`（`kumie-<版>.vsix` と `kumie-cli-<版>.zip`）                             |

- テスト名は TC ID で始める（例: `TC-SPC-003 新しいコーンの外の…`）。
- テストはテスト専用の Git リポジトリを OS の一時ディレクトリ（`KUMIE_TEST_TMP` で変更可）に作り、`file://` でパーシャル・ベアクローンする。ネットワークと GitHub には接続しない（`KUMIE_NO_GITHUB=1` 相当）。
- コアのテストは登録簿の場所（`KUMIE_HOME` 相当）や GitHub の使用有無を環境変数ではなく引数で渡す。CLI のテストは子プロセスの環境変数で渡す。並行の確かめ（`TC-AGT-002`・`TC-LCK-001`）は子プロセス（`test/unit/child.ts`）を並べて行う（コアが同期処理のため）。
- E2E の画面写真は `work/test/ui/`（git 管理外）に出す。一時フォルダのパス（PC のユーザー名を含みうる）が写るため、README には流用しない。
- README の画面写真（`doc/images/readme/dashboard.png`）は `npm run shot:readme`（`tools/readme-shot.ts`）で撮り直す。E2E と同じ中継でデモ用のプロジェクトを作り、カード 6 枚とホワイトボードのファイルを入れ、パスを隠してトーストが消えてから撮る。画面の見た目を変えたら撮り直し、README・README.en の alt が画面と合っているかも確かめる。
- テストは開発用に Linux でも動くように書く（保証と CI の対象は Windows）。
- CI（`.github/workflows/ci.yml`）では、必須チェック `test` が Windows で型検査・ビルド・全体・E2E・配布ファイルの作成を実行する（対象 OS が Windows のみのため。SRS 1.2）。
- VS Code の中での動作（拡張の起動、Webview からの IPC、統合ターミナルの `kumie`）は自動テストの対象外とし、`TC-EXT-001`（[cli-ipc.md](cli-ipc.md)）として手で確かめる。

## 分類の意味

| 分類                 | 意味                                                                      |
| :------------------- | :------------------------------------------------------------------------ |
| Unit                 | 関数単位の入出力                                                          |
| Integration Contract | 構成要素の間（コアと git、CLI とコア、UI と IPC）の取り決めが守られること |
| Boundary             | 不正な入力・境界値・安全装置（拒否・保護）                                |
| Behavior             | 利用者から見た一連の振る舞い                                              |
