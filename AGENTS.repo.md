# AGENTS.repo.md

本リポジトリ（Kumie）固有の規則・例外を定める。`AGENTS.md` や `.claude/skills/` と食い違うときは本ファイルを優先する（`AGENTS.md` 4 章）。共有ファイルではないため他リポジトリへ持ち出さない。常時ロードされるため **20 KB 以下**に保つ。

## 1. リポジトリの概要

**Kumie（クミエ）**は、人間と AI エージェントのための Git Worktree オーケストレーターで、当面は Windows（x64）向けのスタンドアロンのデスクトップアプリとして開発する。

| 知りたいこと                           | 正とする文書                                                           |
| :------------------------------------- | :--------------------------------------------------------------------- |
| 名称・コンセプト・配色                 | [doc/0.DTP/product-name-concept.md](doc/0.DTP/product-name-concept.md) |
| 要求、基本方針、対象 OS                | [doc/1.SRS.md](doc/1.SRS.md)                                           |
| 管理対象プロジェクトのディレクトリ構成 | [doc/1.SRS/features/core-engine.md](doc/1.SRS/features/core-engine.md) |
| 技術スタック、構成、設計判断           | [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md)                         |

## 2. ドキュメントの格納先（`doc` スキルの例外）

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

## 3. ローカル開発環境と検証

- ビルド・検証のコマンド: `npm run build`（UI。Rust のビルドより先に行う）、`npm run typecheck`、`cargo test --workspace`（E2E 以外）、`cargo clippy --workspace --all-targets`、`npm run test:e2e`。部分実行・出力先・環境ごとの注意は [doc/4.test_spec/README.md](doc/4.test_spec/README.md)。
- ソースの構成と依存の向きは [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md) 2 章を正とし、ファイルを足したら同章を更新する。

## 4. 版番号とリリース（`release` スキルの具体値）

配布形式・ワークフロー構成・必須チェック名は `release` スキルの「リリースの標準構成」に従う。本リポジトリの具体値は次のとおりで、手順は [doc/9.運用資料_リリース手順.md](doc/9.運用資料_リリース手順.md)、版の埋め込み方と配布の設計は [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md) 4 章を参照する。

- 単位名は `kumie`。版管理ファイルは `Cargo.toml` の `[workspace.package] version`（`Cargo.lock` も追従）とし、`README.md`・`README.en.md` の Version 表記を合わせる。`package.json` は版を持たない。`release/*` ブランチではこれらと `release-notes.md`・`release-notes.en.md` のみを更新する。
- 配布ファイルは `kumie-<版>-windows-x64.zip`（Canary は `kumie-<版>-canary-windows-x64.zip`）。GitHub Release 以外（GitHub Pages・npm・crates.io 等）へは公開しない。

## 5. ブランチ運用（`branch-strategy` スキルの例外）

- 当面関係者はユーザー本人のみ。`main` を基点に `feature/*` / `fix/*` で作業し、Canary / Official の 2 段階運用を使う。デプロイは行わない。
- `canary` 昇格 PR は CI 通過後に自動マージする（承認不要）。`release/vX.Y.Z` の PR は `/self-approve` で承認する。詳細は [doc/9.運用資料_リリース手順.md](doc/9.運用資料_リリース手順.md)。
- ツール別ブランチ名は、Claude Code が `feature/Claude-Code-<変更内容>`、Antigravity（Gemini）が `feature/Gemini-<変更内容>`（ケバブケース）とする。
- 開発の引き継ぎに使う `agent-notes/*` ブランチと、Kumie が製品機能として扱う `.shared-board` を混同しない。

## 6. 開発ツール

本リポジトリの開発で PC に導入して使うツールは下表のとおり。npm の依存（Vite・Tauri CLI 等）は `package.json` と `package-lock.json` で管理するため載せない。

| ツール                        | 用途                                                       | 必要な版 |
| :---------------------------- | :--------------------------------------------------------- | :------- |
| Git                           | バージョン管理と worktree 操作（製品も `git` CLI を使う）  | 2.38 以降（SRS の NFR-001） |
| Node.js・npm                  | UI のビルド、型検査、E2E、補助スクリプト                   | Node.js 26（CI と同じ）。npm は同梱版以上 |
| Rust（rustup・cargo・clippy） | コア・CLI・デスクトップアプリのビルドとテスト              | stable（`Cargo.toml` の `rust-version` 以上） |
| MSVC Build Tools・Windows SDK | Windows での Rust のリンク                                 | 指定なし |
| WebView2 Runtime              | デスクトップアプリ（Tauri）の実行                          | 指定なし |
| GitHub CLI（`gh`）            | PR・Issue・リリースの操作                                  | 指定なし |
| uv                            | Python の導入と版の管理                                    | 指定なし |
| Python                        | エージェントの作業用の補助（製品のビルド・テストには不要） | 指定なし（uv で導入する） |
| Playwright（Chromium を含む） | E2E テスト                                                 | `package.json`・`package-lock.json` の版に合わせる |
