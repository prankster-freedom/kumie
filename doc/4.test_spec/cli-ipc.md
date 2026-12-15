---
title: Kumie テスト仕様 CLI と IPC
description: kumie CLI（Node.js）と、VS Code 拡張の IPC 窓口（src/core/ipc.ts）のテストケース。
tags: ["Kumie", "テスト仕様", "CLI", "IPC"]
---

# テスト仕様: CLI と IPC（CLI・IPC）

要求: [1.SRS.md](../1.SRS.md)（`FR-001`〜`053`、`NFR-004`）／設計: [2.ARCHITECTURE.md](../2.ARCHITECTURE.md)（`ARC-002`・`ARC-003`・`ARC-005`・`ARC-012`〜`014`）／自動テスト: `test/unit/cli.test.ts`、`test/unit/ipc.test.ts`

## 前提

- CLI は `src/cli/bin.ts` を Node.js の別プロセスで起動する。登録簿の場所（`KUMIE_HOME`）、git の作成者、`KUMIE_NO_GITHUB=1`、VS Code の場所（`KUMIE_CODE`。存在しないファイルを指す）は子プロセスの環境変数で渡し、拡張が統合ターミナルに渡す `KUMIE_NODE`・`KUMIE_URI_SCHEME` は引き継がない。
- IPC は `dispatch`・`dispatchSafe` を、拡張と同じ形（コマンド名と JSON の引数）で呼ぶ。開く処理（`Opener`）は差し替え、実際には開かない。

## 作業の規模の見積もり

- 規模: 20 件（自動 18 件、手動 2 件）、自動の実行 60 秒程度。難易度: 中。

## テストケース

| ID           | 観点                 | 分類                 | 手順                                                                  | 期待結果                                                                   | 確認方法 | 対応 ID                                |
| :----------- | :------------------- | :------------------- | :-------------------------------------------------------------------- | :------------------------------------------------------------------------- | :------- | :------------------------------------- |
| `TC-CLI-001` | 版・使い方・終了コード | Boundary           | `--version`、`--help`、引数なし、不明なコマンド・オプション           | 版は `package.json` の版と一致。誤りは終了コード 2                         | 自動     | `ARC-002`                              |
| `TC-CLI-002` | 基本の流れ           | Behavior             | `clone` → `add`（スパース・割り当て）→ `list`                         | JSON と表の両方で作成結果が分かる                                          | 自動     | `FR-001`, `FR-010`, `FR-011`, `FR-034`（Issue #33） |
| `TC-CLI-003` | エージェントの申告   | Behavior             | Worktree の中で `status set`・`status`・`context`、不正な状態、Worktree の外 | 名前なしで更新・取得できる。不正は 2、外は 4                        | 自動     | `FR-031`, `FR-032`                     |
| `TC-CLI-004` | スパースの CLI       | Boundary             | `sparse tree`、変更のあるパスを外す `sparse set`、`--json`、`--stash` | 保護は終了コード 3 とパス一覧（JSON では `DIRTY_PATHS`）。`--stash` で適用 | 自動     | `FR-020`〜`023`                        |
| `TC-CLI-005` | 掲示板の CLI         | Behavior             | `local-board post`・`append`（標準入力）・`show`・`list`、外を指す名前 | 投稿者は Worktree の担当から付く。担当が未指定の Worktree では `--author` がなければ終了コード 2 で追記されず、指定すれば追記できる。外を指す名前は終了コード 2 | 自動 | `FR-040`（Issue #13・#20） |
| `TC-CLI-006` | その他のコマンド     | Integration Contract | `remote`・`orphan`・`projects`・`remove`、プロジェクトの外            | `remote` は Worktree に紐づいていないブランチを名前で絞らず出し、推測がないものは `agent` が `null`（表では `-`）。閲覧・登録簿が正しく、存在しないものは終了コード 4 | 自動 | `FR-002`, `FR-012`, `FR-033`, `FR-042` |
| `TC-CLI-007` | 版の表記             | Unit                 | 版の表記を作る関数に、ビルド時の指定あり・なしを与える                | ありは指定どおり（`X.Y.Z (build id: …)`）、なしは `X.Y.Z`                  | 自動     | `ARC-002`, `AGENTS.md` 1.9             |
| `TC-CLI-008` | `kumie ui`           | Boundary             | VS Code の実行ファイルが見つからない状態（`KUMIE_CODE` が存在しないファイル）で `kumie ui` | `UNSUPPORTED` で終了コード 1。探した場所を示す                     | 自動     | `FR-053`, `ARC-014`                    |
| `TC-CLI-009` | リモートホワイトボードと `board` | Behavior | `remote-board list`（未作成）・`append`（標準入力）・`post`（重複）・`show`・`delete`・`--branch`（既定ブランチ・Orphan でないもの）、担当が未指定の Worktree からの追記。ローカルとリモートに同じ名前を置いて `board list`・`show`、`--branch` で読めないリモートを指定、`board post`・`append`・`delete`、文脈ファイル | 未作成は「まだありません」。追記は担当の投稿者名で origin に push される。`delete` で削除して push され、存在しないものは 4。重複は 1、存在しないものは 4、既定ブランチと Orphan でないものは 2、投稿者名がなければ 2。`board` は出どころ付きで両方を出し、同じ名前は両方を表示する。リモートを読めないときはローカルの結果と警告を出して 0。`board` の書き込み・削除は 2 で `local-board`・`remote-board` を案内する。文脈ファイルに board と言われたときの読み方・書き方がある | 自動 | `FR-092`, `FR-032`, `FR-034`（Issue #21） |
| `TC-CLI-010` | ブランチ・使用中の記録・外部ツールの CLI | Behavior | 自動記録を有効にして `add` → `usage`、Worktree の中で `release`・`use`、外で `use`。`branch list`（表・JSON）、`branch pull`（遅れ・最新・ローカルにない）、`branch delete`（既定・チェックアウト中・存在しない・未取り込み・`--force`・ローカルだけ）、`remove` で解除。`open`（`--with` なし・不明なツール・見つからない VS Code） | `add` で自動記録され `usage` に使用者・PC・Worktree が出る。外の `use` は 4。一覧は `local-only` を出しチェックアウト中を出さない。Pull は取り込み・「最新」、ローカルにないものは 4。削除の不正は 2、存在しないものは 4、未取り込みは 3 と `UNMERGED_BRANCH`、`--force` でローカルとリモートから消える。`remove` で記録が消える。`open` の誤りは 2、見つからなければ `UNSUPPORTED` で 1 | 自動 | `FR-034`, `FR-036`, `FR-060`〜`062`, `FR-090` |
| `TC-CLI-011` | 配布物とウイルス対策ソフト | Behavior       | `npm run package` で作った `.vsix` を VS Code に入れ、CLI の zip を展開して `bin\kumie.cmd --version` を実行する。ウイルス対策ソフト（ウイルスバスター等）を有効にしておく | 配布物に実行ファイル（exe）がない。拡張の導入・ダッシュボードの表示・CLI の実行で、ウイルス対策ソフトの警告が出ない | 目視 | `ARC-019`, `NFR-008`（Issue #26） |
| `TC-EXT-001` | VS Code の中での動作 | Behavior             | 拡張を入れた VS Code で信頼したフォルダ（Kumie のプロジェクト）を開き、「Kumie: ダッシュボードを開く」を実行する。統合ターミナルで `kumie --version`・`kumie list`・`kumie ui` を実行する。Worktree の詳細の引き出しから VS Code・Claude で開く。Worktree のカードをダブルクリック・Shift+ダブルクリックする | ダッシュボードのタブが開き、開いたフォルダのプロジェクトが選ばれて一覧が出る（`KUMIE_IPC_LOG` でコマンドが成功していることも確かめられる）。統合ターミナルで `kumie` が VS Code に同梱の Node.js で動く。`kumie ui` でダッシュボードが前面に出る。VS Code は新しいウィンドウで開き、Claude はリンクで開く。ダブルクリックは同じウィンドウで開き（ダッシュボードのタブは閉じる）、Shift+ダブルクリックは新しいウィンドウで開く。どちらも引き出しは開かない | 目視 | `FR-053`, `FR-090`, `ARC-003`, `ARC-012`, `ARC-014` |
| `TC-IPC-001` | コマンドと引数の検査 | Boundary             | 未知のコマンド、引数の型の誤り、必須の引数なし、`app.info`            | 前 3 つは `INVALID_ARGUMENT`。`app.info` は版を返す                        | 自動     | `ARC-012`                              |
| `TC-IPC-002` | Worktree の IPC      | Behavior             | 作成・一覧・割り当て・不正な値・スパース・文脈・ツリー・重複・削除    | すべて期待どおり。不正な値は `INVALID_ARGUMENT`、重複は `ALREADY_EXISTS`   | 自動     | `FR-010`〜`032`                        |
| `TC-IPC-003` | 保護の IPC           | Boundary             | 変更のあるパスを外す適用、変更のある Worktree の削除                  | `DIRTY_PATHS` とパス一覧、`DIRTY_WORKTREE`。削除は `force` で可能          | 自動     | `FR-012`, `FR-023`                     |
| `TC-IPC-004` | 掲示板の IPC         | Boundary             | 追記・閲覧・外を指すパス                                              | 投稿者つきで追記、外は `INVALID_ARGUMENT`                                  | 自動     | `FR-040`, `ARC-013`                    |
| `TC-IPC-008` | リモートホワイトボードの IPC | Behavior     | `remoteBoard.list`（未作成）・`post`・`append`（投稿者なし）・`show`・`list`・`delete`、`branch` に別の Orphan と Orphan でないブランチ、外を指す名前・`.kumie/` | 未作成は `exists: false` の空。追記の投稿者は `human`、項目にサイズがない。origin に push され、別の Orphan を読み書き・削除できる。存在しないファイルの削除は `NOT_FOUND`、Orphan でないブランチ・外を指す名前・`.kumie/` は `INVALID_ARGUMENT` | 自動 | `FR-092`, `ARC-012`（Issue #21） |
| `TC-IPC-007` | フォルダを開く IPC   | Boundary             | `.shared-board/` がない状態で `localBoard.open`                            | `NOT_FOUND` で、フォルダは作られない                                       | 自動     | `FR-040`（Issue #18）                  |
| `TC-IPC-005` | 参照系の IPC         | Integration Contract | リモートブランチ・Orphan・ファイル内容・プロジェクト情報・ブランチ・存在しないプロジェクト | 正しい内容を返し（`remote` の対象は `TC-CLI-006` と同じ）、存在しないものは `NOT_FOUND` | 自動 | `FR-033`, `FR-042`, `FR-051`           |
| `TC-IPC-009` | ブランチ・使用中の記録・外部ツールの IPC | Behavior | `worktrees.add` → `usage.list`・`usage.release`・`usage.use`、`branches.list`・`branches.pull`・`branches.delete`、`worktrees.open`（不明なツール・存在しない Worktree・ツールの省略・`newWindow` の指定）、記録してから `worktrees.remove` | 作成で自動記録され `usageWarning` は付かない。一覧の行に `local`・`remote`・`ahead`・使用中の記録が入り、チェックアウト中は出ない。最新の Pull は `updated: false`、ローカルにないものは `NOT_FOUND`。未取り込みのリモート削除は `UNMERGED_BRANCH`（理由つき）、ローカルだけの削除は結果を返し、既定は `INVALID_ARGUMENT`。不明なツールは `INVALID_ARGUMENT`、存在しない Worktree は `NOT_FOUND`。Claude で開くと `target` に `claude://` のリンクが入り、開く処理（`Opener`）に 1 回渡る。ツールを省くと、ホストのエディタがなければ `UNSUPPORTED`、あればそのエディタの `host` で開き、`newWindow` は省略時 `true`・指定時その値。`newWindow` が真偽値でなければ `INVALID_ARGUMENT`。削除で記録が消える | 自動 | `FR-036`, `FR-060`〜`062`, `FR-090`, `ARC-012` |
| `TC-IPC-010` | 記録の後回し・変化の目印・実行の列 | Integration Contract | `deferUsage` つきの `worktrees.add`・`worktrees.remove`、各操作の前後の `dashboard.stamp`、`commandLane` | 作成・削除は記録を待たずに返し、`usagePending` にブランチが入る（記録・解除はまだしない）。目印は作成・フォルダの削除・ブランチの作成で変わり、何もしなければ変わらない。読み取りは `read`、通信を伴う変更は `net`、手元の変更は `local` で、すべてのコマンドがどれかの列に入る | 自動 | `FR-036`, `FR-050`, `ARC-012` |
| `TC-IPC-011` | リモートホワイトボードの非同期の読み取り | Integration Contract | 書き込んでから、`fetch: true` の `remoteBoard.list`・`remoteBoard.show` を非同期の窓口で呼ぶ。ないブランチを読む | 書いたファイルが一覧と内容に出る。ないブランチは `exists: false` | 自動 | `FR-092`, `ARC-012` |
| `TC-IPC-006` | Webview の CSP と拡張の構成 | Boundary      | Webview の CSP と HTML を作る関数に入力を与える。`package.json`・`.vscodeignore`・ワークフローを読む | CSP は `default-src 'none'` で、同梱ファイル以外の外部・`eval`・インラインスクリプトを許さない。HTML に CSP と基準 URL が入り、`crossorigin` が外れる。拡張の入口が `dist/extension.cjs` で、実行時の依存（`dependencies`）がない。配布物とワークフローに実行ファイル（exe）・Rust のビルドがない。Canary のワークフローは版付きタグ `kumie-canary-v<X.Y.P>` で作り、旧 Canary を消す（固定タグの `--cleanup-tag` による作り直しをしない） | 自動 | `NFR-004`, `NFR-008`, `ARC-012`, `ARC-019`, `FR-053` |

## 廃止・置き換えたテストケース

| ID                  | 内容                                                                | 理由 |
| :------------------ | :------------------------------------------------------------------ | :--- |
| `TC-SRV-001`〜`004` | （旧）ローカル API サーバーのトークン・Host・Content-Type・静的配信 | 待ち受けをなくしたため対象がない（`NFR-004`）。アプリの権限と CSP は `TC-IPC-006` で確かめる |
| `TC-SRV-005`〜`008` | （旧）API サーバー経由の Worktree・保護・掲示板・参照系             | IPC に置き換えた（`TC-IPC-002`〜`005`） |
| `TC-CLI-007`（旧）  | `tools/stamp-version.cjs` による `dist/version.json` の埋め込み     | 版の表記をコンパイル時に埋め込む方式にしたため。新しい `TC-CLI-007` に置き換えた |
| `TC-CLI-011`（旧）  | `kumie.exe` のバージョン情報・マニフェスト                          | 実行ファイルを配布しなくなったため（Issue #26）。配布物とウイルス対策ソフトの確認に置き換えた |
| `TC-IPC-006`（旧）  | Tauri の権限（capabilities）・CSP・`custom-protocol` のビルド       | VS Code 拡張にしたため。Webview の CSP と拡張の構成の確認に置き換えた |
