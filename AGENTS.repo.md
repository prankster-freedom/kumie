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

- ビルド・検証のコマンド: `npm run build`（画面と、拡張・CLI のバンドル）、`npm run typecheck`、`npm test`（E2E 以外）、`npm run test:e2e`、`npm run package`（配布ファイル）。部分実行・出力先・環境ごとの注意は [doc/4.test_spec/README.md](doc/4.test_spec/README.md)。
- ソースの構成と依存の向きは [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md) 2 章を正とし、ファイルを足したら同章を更新する。

## 4. 版番号とリリース（`release` スキルの具体値）

版の規則・ワークフロー構成・VS Code 拡張公開は `release` スキル（`SKILL.md`・`standard-setup.md`・`versioning.md`・`vscode-publishing.md`）の標準に従う。本リポジトリの具体値は次のとおりで、手順は [doc/9.運用資料_リリース手順.md](doc/9.運用資料_リリース手順.md)、版の埋め込み方と配布の設計は [doc/2.ARCHITECTURE.md](doc/2.ARCHITECTURE.md) 4 章を参照する。

- 単位名は `kumie`、版注入環境変数は `KUMIE_VERSION_OVERRIDE`、Publisher ID / Namespace は `miyabitones`（拡張 ID: 正式版 `miyabitones.kumie` / Canary `miyabitones.kumie-canary`）。
- 版管理ファイルは `package.json` の `version`（`package-lock.json` も追従）とし、`README.md`・`README.en.md` の Version 表記と直近 2 版のリリースノート、`release-notes.md`・`release-notes.en.md` の全版リリースノートを合わせる。
- 配布ファイルは VS Code 拡張 `kumie-<X.Y.Z>.vsix` と CLI `kumie-cli-<X.Y.Z>.zip`（Canary は `kumie-canary-<X.Y.P>.vsix`・`kumie-canary-cli-<X.Y.P>.zip`）。実行ファイル（exe）は配布しない（ウイルス対策ソフトの誤検知を避けるため。Issue #26）。
- 公開先は GitHub Release・VS Code Marketplace・Open VSX（いずれも Trusted Publishing / OIDC）。Web 版および `deploy.yml`・npm 公開は行わない。

## 5. ブランチ運用（`branch-strategy` スキルの例外）

- 当面関係者はユーザー本人のみ。進行中の `canary`（なければ `main`）を基点に `feature/*` / `fix/*` で作業し、Canary / Official の 2 段階運用を使う（**`feature/*` / `fix/*` から `main` へ直接 PR を出さない**）。デプロイは行わない。
- **変更依頼時の自動カナリアリリース（当面の暫定運用）**: 当面の間、ユーザーから変更依頼があった場合は、作業・検証完了後に承認を待たずコミットおよび `canary` ブランチへの統合・push（カナリアリリース）まで進める（`AGENTS.md` 2 章の `commit` 指示制限の例外）。正式リリースのタイミングで履歴整理・ツリー一致検証を行い `canary` → `main` へ昇格し、続けて `release/vX.Y.Z` でリリース作業を行う（`main` への昇格・`release/vX.Y.Z` の `/self-approve` は引き続きユーザー指示・承認を待つ）。
- `canary` → `main` 昇格 PR（非 Draft）のみ CI 通過後に自動マージする（承認不要。`canary` 以外のブランチからの `main` 向け PR は自動マージしない）。`release/vX.Y.Z` の PR は `/self-approve` で承認する。詳細は [doc/9.運用資料_リリース手順.md](doc/9.運用資料_リリース手順.md)。
- ツール別ブランチ名は、Claude Code が `feature/Claude-Code-<変更内容>`、Antigravity（Gemini）が `feature/Gemini-<変更内容>`（ケバブケース）とする。
- 開発の引き継ぎに使う `agent-notes/*` ブランチと、Kumie が製品機能として扱う `.shared-board` を混同しない。

## 6. 開発ツール

本リポジトリの開発で PC に導入して使うツールは下表のとおり。npm の依存（Vite・rolldown・vsce 等）は `package.json` と `package-lock.json` で管理するため載せない。

| ツール                        | 用途                                                       | 必要な版 |
| :---------------------------- | :--------------------------------------------------------- | :------- |
| Git                           | バージョン管理と worktree 操作（製品も `git` CLI を使う）  | 2.38 以降（SRS の NFR-001） |
| Node.js・npm                  | UI のビルド、型検査、E2E、補助スクリプト                   | Node.js 26（CI と同じ）。npm は同梱版以上 |
| VS Code                       | 拡張の実行と手動確認（`--extensionDevelopmentPath`）       | 1.95 以降（`package.json` の `engines.vscode`） |
| GitHub CLI（`gh`）            | PR・Issue・リリースの操作                                  | 指定なし |
| uv                            | Python の導入と版の管理                                    | 指定なし |
| Python                        | エージェントの作業用の補助（製品のビルド・テストには不要） | 指定なし（uv で導入する） |
| Playwright（Chromium を含む） | E2E テスト                                                 | `package.json`・`package-lock.json` の版に合わせる |

## 7. 利用中の AI ツールと契約形態（`AGENTS.md` 1.2）

本リポジトリの開発では、以下の AI ツールをすべて**個人サブスク契約**で利用する。作業時は利用ツールに対応する定義ファイルのみを参照する（`cost-management` スキル）。

| ツール         | 契約形態                             | コスト・キャッシュ管理の参照先                                           |
| :------------- | :----------------------------------- | :----------------------------------------------------------------------- |
| Claude Code    | 個人サブスク（Pro / Max プラン枠内） | `.claude/skills/cost-management/references/cost-claude-code.md`          |
| Antigravity    | 個人サブスク（Pro / Ultra）          | `.claude/skills/cost-management/references/cost-antigravity.md`          |
| GitHub Copilot | 個人サブスク                         | `.claude/skills/cost-management/references/cost-github-copilot.md`       |

