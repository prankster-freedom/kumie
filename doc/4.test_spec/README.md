---
title: Soratree テスト仕様 目次
description: Soratree のテスト仕様一覧と、自動テストの実行方法・部分実行・出力先。
tags: ["Soratree", "テスト仕様", "E2E", "単体テスト"]
---

# テスト仕様 目次

テストケースには分類（`Unit` / `Integration Contract` / `Boundary` / `Behavior`）と、上流の ID（`FR-*` / `NFR-*` / `ARC-*`）を紐付ける。期待結果は要求に基づく条件で書き、件数などの固定値はテスト専用の入力データ（`test/helpers.ts`）の定義から数える。

| 範囲                                 | テスト仕様                     | 主なテストコード                          |
| :----------------------------------- | :----------------------------- | :---------------------------------------- |
| コア（REPO・WT・SPC・AGT・BRD・LCK） | [core.md](core.md)             | `test/core.test.ts`                       |
| CLI と API サーバー（CLI・SRV）      | [cli-server.md](cli-server.md) | `test/cli.test.ts`, `test/server.test.ts` |
| 画面（UI）                           | [ui.md](ui.md)                 | `test/e2e/ui.test.ts`                     |

## 実行方法

| 目的             | コマンド                                                          |
| :--------------- | :---------------------------------------------------------------- |
| 初期設定         | `npm install` と `npx playwright install chromium`                |
| 全体（E2E 以外） | `npm test`（前処理 `pretest` でビルドとテストのコンパイルを行う） |
| E2E              | `npm run test:e2e`（`npm test` の後に実行する。別の場所の Chromium を使うときは `SORATREE_E2E_CHROMIUM=<実行ファイル>`） |
| 部分実行         | `node --test --test-name-pattern="TC-SPC-00[34]" "build-test/test/*.test.js"`（TC ID の正規表現で絞る） |
| 型検査           | `npm run typecheck`                                               |

- テストはテスト専用の Git リポジトリを OS の一時ディレクトリ（`SORATREE_TEST_TMP` で変更可）に作り、`file://` でパーシャル・ベアクローンする。ネットワークと GitHub には接続しない（`SORATREE_NO_GITHUB=1`）。
- E2E の画面写真は `work/test/ui/`（git 管理外）に出す。
- CI（`.github/workflows/ci.yml`）では、必須チェック `test` が Linux で型検査・全体・E2E を、`test-windows` が Windows で全体（E2E 以外）を実行する。

## 分類の意味

| 分類                 | 意味                                                                      |
| :------------------- | :------------------------------------------------------------------------ |
| Unit                 | 関数単位の入出力                                                          |
| Integration Contract | 構成要素の間（コアと git、CLI とコア、UI と API）の取り決めが守られること |
| Boundary             | 不正な入力・境界値・安全装置（拒否・保護）                                |
| Behavior             | 利用者から見た一連の振る舞い                                              |
