# AGENTS.repo.md

本リポジトリ（Kumie）固有の規則・例外を定める。`AGENTS.md` や `.claude/skills/` と食い違うときは本ファイルを優先する（`AGENTS.md` 4 章）。共有ファイルではないため他リポジトリへ持ち出さない。常時ロードされるため **20 KB 以下**に保つ。

## 1. リポジトリの概要

- **Kumie（クミエ）**: 「精密に組み上げ、協働を編む構造の枝」をコンセプトとする、人間と AI エージェントのための Git Worktree オーケストレーター。ベアリポジトリ（`.bare`）とパーシャルクローン（`--filter=blob:none`）、スパースチェックアウト（Cone モード）で必要最小限のコンテキストだけを切り出し、複数エージェントの並行作業を 3 ペイン UI で一望できるようにする。
- 当面は**スタンドアロンのデスクトップアプリ**として開発する。Web 版・クラウド版（リモート Worktree 連携）は将来の拡張とし、現時点では扱わない。
- 名称・コンセプトの正は [doc/0.DTP/product-name-concept.md](doc/0.DTP/product-name-concept.md)。CLI コマンドは `kumie`、アプリ名は `Kumie`、メタデータ格納先は `.kumie/`。
- **技術スタック**: Rust の共通コア（`crates/kumie-core`）＋ネイティブ CLI（`crates/kumie-cli`、`kumie.exe`）＋ Tauri v2 のデスクトップアプリ（`src-tauri`、`kumie-app.exe`）。UI は React・Vite・Tailwind CSS・shadcn/ui のライトモード（`ui/`）で、IPC 経由でコアを使う。根拠と採らなかった案は [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md) 1 章。
- 対象 OS は当面 **Windows（x64）のみ**（ユーザーの指示）。テストは開発用に Linux でも動くように書くが、保証・CI の対象は Windows。シンボリックリンク・ジャンクションは作らない（掲示板へは文脈ファイルの絶対パスと CLI で到達する）。
- 対象プロジェクトのディレクトリ構成（Kumie が管理する側）:

  ```text
  <project-root>/
  ├── .bare/          # ベアリポジトリ本体
  ├── .shared-board/  # ローカル共有掲示板（Git 管理外。Orphan ブランチとは別の手段）
  ├── .kumie/         # Kumie のメタデータ・設定
  └── worktrees/      # 各作業環境（wt-<種別>-<名前>/）
  ```

## 2. ドキュメントの格納先（`doc` スキルの例外）

プロジェクトルートはリポジトリ直下（`./`）。番号付き構成を正とし、各工程の着手時に必要な分だけ作る（`AGENTS.md` 0 章）。

| 種類                 | 本リポジトリの格納先                                             |
| :------------------- | :--------------------------------------------------------------- |
| デザイン仕様（DTP）  | `doc/0.DTP/`（名称・ブランド・配色・ロゴ。本番素材は `assets/`） |
| 要求仕様書           | `doc/1.SRS.md`, `doc/1.SRS/features/<feature名>.md`              |
| アーキテクチャ設計書 | `doc/2.ARCHITECTURE.md`                                          |
| 詳細設計書           | `doc/3.sw_design_notes/features/`（目次 `README.md`）            |
| テスト仕様書         | `doc/4.test_spec/`                                               |
| 変更要求             | GitHub Issue 管理（`cr` スキル）                                 |
| README の画像        | `doc/images/readme/`                                             |
| 運用資料             | `doc/9.運用資料_<名前>.md`（例: リリース手順）                   |

## 3. ローカル開発環境・編集と検証の規則

- **シェル経由のファイル書き込み禁止（厳守）**: ファイル作成・編集・追記・置換、コミットメッセージ・PR/Issue 本文の作成は**必ずエディタ系ツールで行う**。ヒアドキュメント、`node -e`、Python/sed 文字列埋め込みでの書き換えを禁止する（コミット・PR/Issue は一時ファイルへ書いて `git commit -F` / `--body-file` で渡す）。
- **Markdown 表整形**: `node agents-support-tools/md-table-align/align-tables.cjs <ファイル>` を使用。
- ビルド・検証のコマンド: `npm run build`（UI。Rust のビルドより先に行う）、`npm run typecheck`、`cargo test --workspace`（E2E 以外）、`cargo clippy --workspace --all-targets`、`npm run test:e2e`（Chromium の場所は `KUMIE_E2E_CHROMIUM` で指定可）。部分実行と出力先は [doc/4.test_spec/README.md](doc/4.test_spec/README.md)。Linux で `src-tauri` をビルドするには WebKitGTK 4.1 等の開発パッケージが要る。
- ソースの構成と依存の向き（`kumie-core` ← `kumie-cli`・`src-tauri`、`ui/` は IPC 経由）は [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md) 2 章を正とし、ファイルを足したら同章を更新する。
- `agents-support-tools/` 等の補助スクリプトは CommonJS（`.cjs`）。

## 4. 版番号とリリース（`AGENTS.md` 1.9・`release` スキルの例外）

- 製品の版番号は当面 `0.y.z` に保ち、`1.0.0`（正式リリース）にはしない。版管理ファイルは `Cargo.toml` の `[workspace.package] version`（`Cargo.lock` も追従）とし、`README.md`・`README.en.md` の Version 表記を合わせる。`package.json` は UI の開発用で版を持たない。`release/*` ブランチではこれらと `release-notes.md`・`release-notes.en.md` のみを更新する。
- `kumie --version` とアプリの画面は、開発中のビルドで `X.Y.Z`、リリースビルドで `X.Y.Z (build id: <run_id>)`、Canary ビルドで `X.Y.Z-canary (build id: <run_id>)` を表示する（CI が `KUMIE_VERSION_OVERRIDE` をビルド時に渡し、`build.rs` が埋め込む）。
- 配布は **GitHub Release に付けた `kumie-<版>-windows-x64.zip`**（`kumie.exe`・`kumie-app.exe` を含む。展開して `PATH` に加える）のみ。検証用に、`canary` の最新ビルドをプレリリース「Kumie Canary」（タグ `kumie-canary`。push のたびに作り直す）に `kumie-<版>-canary-windows-x64.zip` として置く（ユーザーの指示）。GitHub Pages・Web デプロイ（`deploy.yml`）・npm・crates.io への公開は行わない。
- ワークフローは CI（`ci.yml`）、Canary 運用の自動マージ（`canary-auto-merge.yml`・`self-approve.yml`）、リリース（`release.yml`）、Canary のプレリリース（`canary-release.yml`。`canary` への push で起動）を導入済み。`release/vX.Y.Z` の PR を `/self-approve` で `main` へ進めると `release.yml` がタグ `kumie-vX.Y.Z`・GitHub Release を作る。手順は [doc/9.運用資料_リリース手順.md](doc/9.運用資料_リリース手順.md)。
- GitHub の **Immutable releases は有効にしない**（ユーザーの指示）。
- `ci.yml` の必須チェックは `lint`（BOM・ゼロ幅文字・制御文字の検出）と `test`（Windows で型検査・UI のビルド・`cargo clippy`・`cargo test --workspace`・E2E・アプリのビルド）。`canary-auto-merge.yml`・`self-approve.yml` はこの 2 つのチェック名を参照するため、名前は変えない。

## 5. ブランチ運用（`branch-strategy` スキルの例外）

- 当面関係者はユーザー本人のみ。`main` を基点に `feature/*` / `fix/*` で作業し、`branch-strategy` スキルの Canary / Official の 2 段階運用を使う。デプロイがないため、Canary 検証は「`canary` への PR で CI を通し、`canary` へ FF で統合する」ことを指し、テスト用 URL へのデプロイは行わない。統合（push）すると `canary-release.yml` が Canary のプレリリースを作り直す。
- `canary` 昇格 PR（`main` 向け・オーナー作成・Draft でない）は CI 通過後に `canary-auto-merge.yml` が自動で FF マージして `canary` を削除する。`release/vX.Y.Z` の PR はオーナーが `/self-approve` とコメントして FF マージする。
- ツール別ブランチ名は、Claude Code が `feature/Claude-Code-<変更内容>`、Antigravity（Gemini）が `feature/Gemini-<変更内容>`（ケバブケース）とする。
- エージェント間の引き継ぎは `agent-notes/<対象>` の Orphan ブランチ（`AGENTS.md` 3 章）を使う。これは Kumie が製品として扱う `.shared-board` の発想と同じ（実装上の混同に注意: 本ブランチは開発用、`.shared-board` は製品機能）。

## 6. 設計上の前提（製品仕様の確定までの指針）

- Git 操作は原則 `git` CLI（`worktree`・`sparse-checkout`・`clone --filter=blob:none --bare`）をラップする。同一 Worktree への Git ロック競合を避ける（Worktree 単位で作業を分離する）ことを設計の前提とする。
- UI は 3 ペイン（Worktree 一覧 / 作業状況・エージェント / 詳細）を基本とする。見た目は shadcn/ui のライトモードで、ディープスカイ（藍）とクリアシアンをアクセントに使う（詳細は DTP）。
- 要求・設計の ID 体系は `doc` スキルに従う。製品固有の機能略称は `SRS` 作成時に定義し、本ファイルへは追記しない。

## 7. モデルの区分の対応（`AGENTS.md` 1.11）

モデルの切り替えを伝えるときは下表の名前・推論の強さ（Effort）で伝える。

| 区分 | Claude Code        | Antigravity                                               |
| :--- | :----------------- | :-------------------------------------------------------- |
| 軽量 | Haiku 5.5・Medium  | Gemini 4 Hydrogen・Medium（高速・低コストの定型作業向け） |
| 標準 | Sonnet 5.5・Medium | Gemini 4 Neon・Medium（複雑なコーディング・分析の標準）   |
| 上位 | Opus 5.5・High（デザイン・試作往復は Fable 5.2・High も可） | Gemini 4 Carbon・High（最難関設計・セキュリティ向け。コーディング中心は Neon・High も可） |

- 軽量は手順確定・機械検証可能な作業に使い、完了前に差分確認を行う。
- Antigravity は Gemini 枠を使う（Claude/GPT は別枠）。ツール選定はその時点の使用量残りで決める（`AGENTS.md` 1.11）。
