---
title: Soratree テスト仕様 コア
description: コアエンジン（REPO・WT・SPC・AGT・BRD・LCK）のテストケース。
tags: ["Soratree", "テスト仕様", "コア"]
---

# テスト仕様: コア（REPO・WT・SPC・AGT・BRD・LCK）

要求: [core-engine.md](../1.SRS/features/core-engine.md)、[agent-hub.md](../1.SRS/features/agent-hub.md)／設計: [2.ARCHITECTURE.md](../2.ARCHITECTURE.md)／自動テスト: `test/core.test.ts`（テスト名の先頭が TC ID）

## 前提

- テスト専用のソースリポジトリ（`main` と `claude/fix-login`・`copilot/add-tests`・`feature/plain`、Orphan ブランチ `agent-board`）を作り、`initProject` でプロジェクトを作ってから実施する。
- 「Blob を取得しない」ことは、ベアリポジトリで `git rev-list --objects --all --missing=print` が返す未取得オブジェクトの数で確かめる。

## 作業の規模の見積もり

- 規模: 28 件、実行 10 秒程度。難易度: 中（git の実挙動に依存するため、OS ごとのパス・改行の差に注意）。

## テストケース

| ID            | 観点                       | 分類                 | 手順                                                        | 期待結果                                                           | 確認方法 | 対応 ID                       |
| :------------ | :------------------------- | :------------------- | :---------------------------------------------------------- | :----------------------------------------------------------------- | :------- | :---------------------------- |
| `TC-REPO-001` | 初期化                     | Integration Contract | `init` を実行する                                           | `.bare`・`.shared-board`・`.soratree`・`worktrees`・ルートの `.git` ができ、追跡設定と除外設定が入り、登録簿に載る。ファイルの中身はすべて未取得 | 自動 | `FR-001`, `FR-002`, `NFR-002` |
| `TC-REPO-002` | 古いローカルブランチの整理 | Behavior             | 初期化後のローカルブランチを調べる                          | 既定ブランチだけが残り、`origin/<既定>` が上流                     | 自動     | `FR-001`                      |
| `TC-REPO-003` | 既存の取り込み             | Boundary             | URL なしで既存のプロジェクト・空のフォルダに `init`         | 既存は取り込める。`.bare` がなければ `INVALID_ARGUMENT`            | 自動     | `FR-001`                      |
| `TC-REPO-004` | フェッチ                   | Integration Contract | ソースにブランチを足して `fetch`                            | `origin/*` に新しいブランチが入る                                  | 自動     | `FR-003`                      |
| `TC-WT-001`   | スパース指定つき作成       | Behavior             | `apps/web` を対象に作成する                                 | 対象・ルート直下・祖先の直下のファイルだけがあり、取得した中身はその分だけ。新しいブランチに上流はない。割り当てが保存される | 自動 | `FR-011`, `FR-022`, `FR-030`, `NFR-002` |
| `TC-WT-002`   | リモートだけのブランチ     | Behavior             | `claude/fix-login` で作成                                   | 追跡ブランチになり、作業主体を `claude-code` と推測。全体がチェックアウトされる | 自動 | `FR-011`, `FR-033`   |
| `TC-WT-003`   | ベース指定・失敗時の片付け | Boundary             | 任意のベース、存在しないベースで作成                        | 前者は作られる。後者は `NOT_FOUND` で、作りかけが残らない          | 自動     | `FR-011`                      |
| `TC-WT-004`   | 入力の検証                 | Boundary             | 不正な名前・重複・不正な作業主体で作成                      | それぞれ `INVALID_ARGUMENT`・`ALREADY_EXISTS`・`INVALID_ARGUMENT`  | 自動     | `FR-011`, `FR-030`            |
| `TC-WT-005`   | 一覧の Git 状態            | Integration Contract | 変更・未追跡を作り、次にコミットする                        | 変更数が増え、コミット後は 0 になり Push 待ちが 1 になる。最終更新が入る | 自動 | `FR-010`                    |
| `TC-WT-006`   | 削除の保護                 | Boundary             | 変更のある Worktree を削除                                  | `force` なしは `DIRTY_WORKTREE` で残る。`force` で消え、メタデータも消える | 自動 | `FR-012`, `NFR-005`       |
| `TC-SPC-001`  | ツリーとファイル数         | Integration Contract | 既定ブランチのツリーを取得                                  | 各ディレクトリの数がテストデータの定義と一致し、中身を取得しない   | 自動     | `FR-020`, `FR-021`, `NFR-002` |
| `TC-SPC-002`  | チェックアウト済みの実測   | Integration Contract | Worktree のツリーを取得                                     | 取得済みのディレクトリは実サイズの合計と一致し、未取得はサイズ不明 | 自動     | `FR-021`                      |
| `TC-SPC-003`  | 未コミット変更の保護       | Boundary             | 対象外になるパスを変更して適用                              | `DIRTY_PATHS` と該当パス（祖先の直下を含む）を返し、対象を変えない | 自動     | `FR-023`, `NFR-005`           |
| `TC-SPC-004`  | 退避して適用               | Behavior             | 対象を広げ、次に `stash` で狭める                           | 広げる適用は止まらない。狭める適用は退避されて適用され、文脈ファイルも更新される | 自動 | `FR-022`, `FR-023`, `FR-032` |
| `TC-SPC-005`  | 全体に戻す                 | Behavior             | 空の指定で適用                                              | スパースが解除され、全ファイルが現れる                             | 自動     | `FR-022`                      |
| `TC-SPC-006`  | 指定の正規化               | Unit                 | 区切り・前後の空白・`..`・`-` 始まり・ドライブ文字          | 正規化され、不正な指定は拒否                                       | 自動     | `FR-022`                      |
| `TC-SPC-007`  | Cone モードの対象判定      | Unit                 | 代表的なパスを判定                                          | ルート直下・祖先の直下・配下は対象、似た名前の別ディレクトリは対象外 | 自動   | `FR-023`                      |
| `TC-AGT-001`  | 割り当ての更新             | Boundary             | 一部の属性の更新、空文字、不正値、存在しない名前、`custom:` | 指定外は保たれ、空文字で消え、不正は拒否                           | 自動     | `FR-030`                      |
| `TC-AGT-002`  | 同時更新                   | Behavior             | 12 件を同時に更新                                           | すべて残る                                                         | 自動     | `NFR-003`                     |
| `TC-AGT-003`  | 自分の Worktree の特定     | Integration Contract | Worktree 内のサブディレクトリ、プロジェクトのルートから特定 | 前者は特定でき、後者は `NOT_FOUND`                                 | 自動     | `FR-031`                      |
| `TC-AGT-004`  | 文脈ファイル               | Integration Contract | 割り当て後に文脈ファイルを読む                              | ブランチ・担当・タスク・メモ・掲示板の場所・申告コマンドを含み、Git の変更として現れない | 自動 | `FR-032`    |
| `TC-AGT-005`  | リモート作業の推測         | Unit                 | 接頭辞の表の各行、チェックアウト済みのブランチ              | 表どおりに推測し、チェックアウト済みは除く                         | 自動     | `FR-033`                      |
| `TC-AGT-006`  | GitHub の URL とタスク URL | Unit                 | https・ssh・scp 形式、GitHub 以外、番号・URL                | owner/repo を取り出し、タスク URL を組み立てる                     | 自動     | `FR-021`, `FR-030`            |
| `TC-BRD-001`  | 掲示板リンク               | Boundary             | `linkBoard` 指定で作成し、削除する                          | macOS・Linux はリンクができ Git の変更にならない。Windows では作らない。削除後も掲示板の中身は残る | 自動 | `FR-041`, `NFR-005` |
| `TC-BRD-002`  | 投稿・追記                 | Behavior             | 作成・重複作成・追記・新規への追記・一覧・存在しない閲覧    | 見出し（日時・投稿者）つきで追記され、重複は拒否、一覧は全ファイル | 自動     | `FR-040`                      |
| `TC-BRD-003`  | 掲示板の外の拒否           | Boundary             | `..`・絶対パス・ドライブ文字・空                            | すべて `INVALID_ARGUMENT`                                          | 自動     | `FR-040`, `NFR-004`           |
| `TC-BRD-004`  | Orphan ブランチ            | Integration Contract | 一覧・ファイル一覧・内容、Orphan でないブランチ             | Orphan だけを扱い、Worktree を作らない                             | 自動     | `FR-042`                      |
| `TC-LCK-001`  | 排他ロック                 | Behavior             | 5 件の同時実行、所有者のいないロック、生きているロック      | 同時実行は 1 件ずつ、古いロックは除去、生きているロックは時間切れ  | 自動     | `NFR-003`                     |

## 廃止・置き換えたテストケース

なし。
