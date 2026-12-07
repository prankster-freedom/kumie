---
title: Kumie テスト仕様 コア
description: コアエンジン（REPO・WT・SPC・AGT・BRD・LCK）のテストケース。
tags: ["Kumie", "テスト仕様", "コア"]
---

# テスト仕様: コア（REPO・WT・SPC・AGT・BRD・LCK）

要求: [core-engine.md](../1.SRS/features/core-engine.md)、[agent-hub.md](../1.SRS/features/agent-hub.md)／設計: [2.ARCHITECTURE.md](../2.ARCHITECTURE.md)／自動テスト: `test/unit/core.test.ts`（テスト名の先頭が TC ID）

## 前提

- テスト専用のソースリポジトリ（`main` と `claude/fix-login`・`copilot/add-tests`・`feature/plain`、Orphan ブランチ `agent-board`）を作り、`initProject` でプロジェクトを作ってから実施する。テストごとに別のプロジェクトと登録簿を使う。並行の確かめは子プロセス（`test/unit/child.ts`）を並べて行う。
- ベアリポジトリの設定に `core.autocrlf=false` とテスト用のコミット作成者を書く（Windows の改行変換でサイズの期待値がずれるのを防ぎ、`git stash` が作者を要するため）。
- 「Blob を取得しない」ことは、ベアリポジトリで `git rev-list --objects --all --missing=print` が返す未取得オブジェクトの数で確かめる。

## 作業の規模の見積もり

- 規模: 42 件、実行 30 秒程度。難易度: 中（git の実挙動に依存するため、OS ごとのパス・改行の差に注意）。

## テストケース

| ID            | 観点                       | 分類                 | 手順                                                        | 期待結果                                                           | 確認方法 | 対応 ID                       |
| :------------ | :------------------------- | :------------------- | :---------------------------------------------------------- | :----------------------------------------------------------------- | :------- | :---------------------------- |
| `TC-REPO-001` | 初期化                     | Integration Contract | `clone` を実行する                                          | `.bare`・`.shared-board`・`.kumie`・`worktrees`・ルートの `.git` ができ、追跡設定と除外設定が入り、登録簿に載る。ファイルの中身はすべて未取得 | 自動 | `FR-001`, `FR-002`, `NFR-002` |
| `TC-REPO-002` | 古いローカルブランチの整理 | Behavior             | 初期化後のローカルブランチを調べる                          | 既定ブランチだけが残り、`origin/<既定>` が上流                     | 自動     | `FR-001`                      |
| `TC-REPO-003` | 既存の取り込み             | Boundary             | 既存のプロジェクト・空のフォルダに `clone --existing`       | 既存は取り込める。`.bare` がなければ `INVALID_ARGUMENT`            | 自動     | `FR-001`（Issue #33）         |
| `TC-REPO-004` | フェッチ                   | Integration Contract | ソースにブランチを足して `fetch`                            | `origin/*` に新しいブランチが入る                                  | 自動     | `FR-003`                      |
| `TC-WT-001`   | スパース指定つき作成       | Behavior             | `apps/web` を対象に作成する                                 | 対象・ルート直下・祖先の直下のファイルだけがあり、取得した中身はその分だけ。新しいブランチに上流はない。割り当てが保存される | 自動 | `FR-011`, `FR-022`, `FR-030`, `NFR-002` |
| `TC-WT-002`   | リモートだけのブランチ     | Behavior             | `claude/fix-login` で作成（ベース指定なし・ありの両方）     | どちらも追跡ブランチになり（ベースは無視）、作業主体を `claude-code` と推測。全体がチェックアウトされる | 自動 | `FR-011`, `FR-033` |
| `TC-WT-003`   | ベース指定・失敗時の片付け | Boundary             | 任意のベース、存在しないベースで作成                        | 前者は作られる。後者は `NOT_FOUND` で、作りかけが残らない          | 自動     | `FR-011`                      |
| `TC-WT-004`   | 入力の検証                 | Boundary             | 不正な名前・重複・不正な作業主体で作成                      | それぞれ `INVALID_ARGUMENT`・`ALREADY_EXISTS`・`INVALID_ARGUMENT`  | 自動     | `FR-011`, `FR-030`            |
| `TC-WT-005`   | 一覧の Git 状態            | Integration Contract | 変更・未追跡を作り、次にコミットする                        | 変更数が増え、コミット後は 0 になり Push 待ちが 1 になる。最終更新が入る | 自動 | `FR-010`                    |
| `TC-WT-006`   | 削除の保護                 | Boundary             | 変更のある Worktree を削除                                  | `force` なしは `DIRTY_WORKTREE` で残る。`force` で消え、メタデータも消える | 自動 | `FR-012`, `NFR-005`       |
| `TC-WT-007`   | 担当の未指定               | Boundary             | 接頭辞に一致しない名前で担当を指定せずに作成、空文字を指定して `claude/fix-login` で作成 | どちらも担当は未指定（保存しない。`human` にしない） | 自動 | `FR-011`, `FR-030`（Issue #13） |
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
| `TC-AGT-004`  | 文脈ファイル               | Integration Contract | 割り当て後に文脈ファイルを読む                              | ブランチ・担当・タスク・メモ・掲示板の場所・申告コマンド（ローカル・リモートのホワイトボードを含む）を含み、Git の変更として現れない | 自動 | `FR-032`    |
| `TC-AGT-005`  | 紐づいていないリモートブランチと推測 | Unit       | 接頭辞の表の各行。チェックアウト済みのブランチがある状態で一覧する | 表どおりに推測する。一覧は接頭辞のないブランチも含み（推測なし）、チェックアウト済み・既定ブランチ・Orphan ブランチは除く | 自動 | `FR-033`（Issue #13） |
| `TC-AGT-006`  | GitHub の URL とタスク URL | Unit                 | https・ssh・scp 形式、GitHub 以外、番号・URL                | owner/repo を取り出し、タスク URL を組み立てる                     | 自動     | `FR-021`, `FR-030`            |
| `TC-AGT-007`  | stale ブランチの境界       | Boundary             | 現在時刻を、あるブランチの最新コミットのちょうど 90 日後と、その 1 秒後にして一覧する | 90 日ちょうどは表示し、超えると除く。接頭辞が一致するブランチも同じ | 自動 | `FR-033`（Issue #13） |
| `TC-AGT-008`  | 担当の推測と提案           | Behavior             | 作成場所（区切り文字・大文字小文字の違い、似た名前の別の場所）とブランチ名の組み合わせで推測する。Kumie の外で Antigravity の場所に Worktree を作り、割り当てる | 場所、ブランチ名の順で推測し、どちらにも一致しなければ推測しない。担当は割り当てるまで保存せず、割り当てると提案が消える | 自動 | `FR-035`（Issue #15） |
| `TC-BRD-001`  | 掲示板への到達手段         | Boundary             | 作成して文脈ファイルを読み、削除する                        | Worktree に `.shared-board` を作らず、文脈ファイルに掲示板の絶対パスがある。削除後も掲示板の中身は残る | 自動 | `FR-041`, `NFR-005` |
| `TC-BRD-002`  | 投稿・追記                 | Behavior             | 作成・重複作成・追記・新規への追記・一覧・存在しない閲覧    | 見出し（日時・投稿者）つきで追記され、重複は拒否、一覧は全ファイル | 自動     | `FR-040`                      |
| `TC-BRD-003`  | 掲示板の外の拒否           | Boundary             | `..`・絶対パス・ドライブ文字・空                            | すべて `INVALID_ARGUMENT`                                          | 自動     | `FR-040`, `NFR-004`           |
| `TC-BRD-005`  | フォルダを開く             | Boundary             | フォルダがある場合とない場合に開く（起動は差し替える）      | あれば掲示板の絶対パス（区切りは `\`）で起動し、なければ `NOT_FOUND` で起動も作成もしない | 自動 | `FR-040`（Issue #18） |
| `TC-BRD-004`  | Orphan ブランチ            | Integration Contract | 一覧・ファイル一覧・内容、Orphan でないブランチ             | Orphan だけを扱い、Worktree を作らない                             | 自動     | `FR-042`                      |
| `TC-BRD-006`  | リモートホワイトボードの書き込み | Behavior        | 未作成の一覧・閲覧、作成・重複作成・追記・新規への追記（日本語のパス）・一覧、ソースの履歴、既存の Orphan（`agent-board`）への追記 | 未作成は空で `NOT_FOUND`。最初の書き込みで既定ブランチと共通の祖先のない `remote-board` ができ、書くたびに 1 コミットが push される（作成者は git の設定）。見出しはローカルと同じ。一覧にサイズはなく、日時が読める。Worktree を作らない。既存の内容を残して追記される | 自動 | `FR-092`（Issue #21） |
| `TC-BRD-007`  | 書けないブランチと名前     | Boundary             | 既定ブランチ、不正なブランチ名、Orphan でないブランチへの一覧・追記、掲示板の外を指す名前 | すべて `INVALID_ARGUMENT` で、ソースのブランチは変わらない | 自動 | `FR-092`, `NFR-004` |
| `TC-BRD-008`  | push の拒否とやり直し      | Behavior             | Kumie の push の直前に、別の作業者の書き込みが push されるようにして追記する（pre-push フック） | 強制 push せず、取得し直して相手の書き込みの上に当て直す。両方の内容が残り、履歴が一直線 | 自動 | `FR-092`, `ARC-015` |
| `TC-BRD-009`  | 一覧で中身を取得しない     | Integration Contract | 別のプロジェクト（別の PC 相当）から一覧し、次に閲覧する    | 一覧の前後で未取得の数が変わらず、閲覧したファイルだけが取得される | 自動     | `FR-092`, `NFR-002`           |
| `TC-WT-008`   | 外部ツールで開く           | Boundary             | `PATH` に VS Code 型の `code.cmd`（`"%~dp0..\Code.exe"` を呼ぶ）と本体、本体を割り出せない `antigravity.cmd` と `antigravity.exe` を置いて開く対象を作る（開く処理は差し替える）。Claude の関連付けがない失敗（`ERROR_NO_ASSOCIATION`）を返す。存在しない Worktree を開く | VS Code はバッチではなく本体の `Code.exe` に Worktree の絶対パスを渡し、Antigravity は `antigravity.exe` を使う。Claude はパーセントエンコードした `claude://code/new?folder=` を URL として開く。見つからなければ `UNSUPPORTED`、関連付けがなければ `UNSUPPORTED` と Claude デスクトップアプリを入れる案内、存在しない Worktree は `NOT_FOUND`。開く側（VS Code 拡張）が自分のエディタの開き方を返すときは、それ（`host`）を使う。`host` は既定で新しいウィンドウ、`newWindow: false` を指定すると同じウィンドウの印を持つ | 自動 | `FR-090`, `ARC-018`, `ARC-019`, `NFR-008` |
| `TC-BR-001`   | ブランチの一覧             | Integration Contract | ローカルだけ・リモートだけ・両方にあるブランチ、先行・遅れのあるブランチを作って一覧する | ローカルとリモートを突き合わせて 1 行にし、先行・遅れ・取り込み済みが分かる。既定・Orphan・チェックアウト中は出ない | 自動 | `FR-060` |
| `TC-BR-002`   | Pull                       | Behavior             | リモートが進んだブランチを Worktree あり・なしで Pull し、分岐したブランチを Pull する | 早送りされ、前後のコミットを返す。分岐は `NOT_FAST_FORWARD` で変わらない | 自動 | `FR-061` |
| `TC-BR-003`   | ブランチの削除             | Boundary             | 既定・チェックアウト中・Orphan、未取り込み、他者の使用中の記録があるブランチを削除し、`force` でも削除する。ローカルだけ・リモートだけを指定する | 前 3 つは `INVALID_ARGUMENT`、未取り込みは `UNMERGED_BRANCH`、他者の記録は `BRANCH_IN_USE`。`force` で消え、指定した側だけが消える | 自動 | `FR-062` |
| `TC-AGT-009`  | ブランチの使用中の記録     | Behavior             | `use` で記録し、もう一度記録する。別の PC 相当のプロジェクトで Fetch して読む。`release` する。`.kumie/` を名前にしてリモートホワイトボードに書く | `remote-board` の `.kumie/branch-usage.json` に使用者・PC・Worktree・担当が入り、再記録で開始日時は変わらずコミットもしない。別の PC から Fetch 後に見える。解除で自分の記録だけが消える。`.kumie/` は `INVALID_ARGUMENT` で一覧にも出ない | 自動 | `FR-036`, `ARC-015`, `ARC-017` |
| `TC-AGT-010`  | 使用者名がない             | Boundary             | `user.name` も `GIT_AUTHOR_NAME` もない状態で記録する（グローバル設定がある環境では省く） | `INVALID_ARGUMENT` で記録しない | 自動 | `FR-036` |
| `TC-LCK-001`  | 排他ロック                 | Behavior             | 5 件の同時実行、所有者のいないロック、生きているロック      | 同時実行は 1 件ずつ、古いロックは除去、生きているロックは時間切れ  | 自動     | `NFR-003`                     |

## 廃止・置き換えたテストケース

| ID           | 内容                                         | 理由                                           |
| :----------- | :------------------------------------------- | :--------------------------------------------- |
| `TC-BRD-001` | （旧）macOS・Linux での掲示板リンクの作成    | 対象 OS を Windows のみにし、リンク作成（`--link-board`）を廃止したため。到達手段の確認に置き換えた |
| 全件         | （旧）`crates/kumie-core/tests/core.rs`（Rust）での実施 | 実行ファイルをやめ、コアを TypeScript（`src/core/`）に戻したため（Issue #26）。観点と期待結果は同じ |
