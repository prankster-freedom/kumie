---
title: Soratree テスト仕様 CLI と API サーバー
description: soratree CLI（配布物）と、ローカル API サーバーのテストケース。
tags: ["Soratree", "テスト仕様", "CLI", "API"]
---

# テスト仕様: CLI と API サーバー（CLI・SRV）

要求: [1.SRS.md](../1.SRS.md)（`FR-001`〜`042`、`NFR-004`）／設計: [2.ARCHITECTURE.md](../2.ARCHITECTURE.md)（`ARC-002`・`ARC-003`・`ARC-012`・`ARC-013`）／自動テスト: `test/cli.test.ts`、`test/server.test.ts`

## 前提

- CLI は配布物 `dist/cli/main.js` を別プロセスで起動する。API サーバーは配布物 `dist/server/server.js` を起動する（UI の静的ファイルを含む）。

## 作業の規模の見積もり

- 規模: 15 件、実行 10 秒程度。難易度: 中。

## テストケース

| ID           | 観点                   | 分類                 | 手順                                                               | 期待結果                                                 | 確認方法 | 対応 ID                                |
| :----------- | :--------------------- | :------------------- | :----------------------------------------------------------------- | :------------------------------------------------------- | :------- | :------------------------------------- |
| `TC-CLI-001` | 版・使い方・終了コード | Boundary             | `--version`、`--help`、引数なし、不明なコマンド・オプション        | 版は `package.json` と一致。誤りは終了コード 2           | 自動     | `ARC-002`                              |
| `TC-CLI-002` | 基本の流れ             | Behavior             | `init` → `add`（スパース・割り当て）→ `list`                       | JSON と表の両方で作成結果が分かる                        | 自動     | `FR-001`, `FR-010`, `FR-011`, `FR-034` |
| `TC-CLI-003` | エージェントの申告     | Behavior             | Worktree の中で `status set`・`status`・`context`、不正な状態、Worktree の外 | 名前なしで更新・取得できる。不正は 2、外は 4   | 自動     | `FR-031`, `FR-032`                     |
| `TC-CLI-004` | スパースの CLI         | Boundary             | `sparse tree`、変更のあるパスを外す `sparse set`、`--json`、`--stash` | 保護は終了コード 3 とパス一覧（JSON では `DIRTY_PATHS`）。`--stash` で適用 | 自動 | `FR-020`〜`023`       |
| `TC-CLI-005` | 掲示板の CLI           | Behavior             | `board post`・`append`（標準入力）・`show`・`list`、外を指す名前   | 投稿者は Worktree の担当から付く。外は終了コード 2       | 自動     | `FR-040`                               |
| `TC-CLI-006` | その他のコマンド       | Integration Contract | `remote`・`orphan`・`projects`・`remove`、プロジェクトの外         | 推測・閲覧・登録簿が正しく、存在しないものは終了コード 4 | 自動     | `FR-002`, `FR-012`, `FR-033`, `FR-042` |
| `TC-CLI-007` | 版の表記の埋め込み     | Integration Contract | `dist` の写しに `SORATREE_VERSION_OVERRIDE` ありで `tools/stamp-version.cjs` を実行して `--version`、なしで再実行して `--version` | ありは `X.Y.Z (build id: …)` を表示。なしは `version.json` が消え、`package.json` の版を表示 | 自動 | `ARC-002` |
| `TC-SRV-001` | トークン               | Boundary             | トークンなし・誤り・正しいトークン                                 | 403・403・200                                            | 自動     | `NFR-004`, `ARC-012`                   |
| `TC-SRV-002` | Host の検査            | Boundary             | ループバック以外の Host、`localhost`                               | 421、200                                                 | 自動     | `NFR-004`, `ARC-012`                   |
| `TC-SRV-003` | Content-Type           | Boundary             | フォーム形式・JSON で変更系を送る                                  | 415、200                                                 | 自動     | `NFR-004`, `ARC-012`                   |
| `TC-SRV-004` | UI の配信              | Integration Contract | `/` と UI フォルダの外を指すパス                                   | HTML にトークンが入り、CSP 等のヘッダーが付く。外は配信しない | 自動 | `ARC-012`                             |
| `TC-SRV-005` | Worktree の API        | Behavior             | 作成・一覧・割り当て・不正な型・スパース・文脈・ツリー・重複・削除 | すべて期待どおり。不正な型は 400、重複は 409             | 自動     | `FR-010`〜`032`                        |
| `TC-SRV-006` | 保護の API             | Boundary             | 変更のあるパスを外す適用、変更のある Worktree の削除               | 409 と `DIRTY_PATHS`・パス一覧。削除は `force=1` で可能  | 自動     | `FR-012`, `FR-023`                     |
| `TC-SRV-007` | 掲示板の API           | Boundary             | 追記・閲覧・外を指すパス                                           | 投稿者つきで追記、外は 400                               | 自動     | `FR-040`, `ARC-013`                    |
| `TC-SRV-008` | 参照系の API           | Integration Contract | リモート作業・Orphan・ファイル内容・プロジェクト情報・存在しないプロジェクトと API | 正しい内容を返し、存在しないものは 404   | 自動     | `FR-033`, `FR-042`                     |

## 廃止・置き換えたテストケース

なし。
