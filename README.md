---
title: Soratree — 人間と AI エージェントのための Git Worktree オーケストレーター
description: ベアリポジトリ・パーシャルクローン・スパースチェックアウトで軽量な Worktree を作り、人間と複数の AI エージェントの並行開発を CLI と 3 ペイン UI で一望するスタンドアロンアプリ。
tags: ["Soratree", "Git", "Worktree", "AI エージェント", "スパースチェックアウト"]
---

# Soratree（ソラツリー）

- **Version**: `0.1.0`（初期開発版）
- **Language**: 日本語 | [English](README.en.md)

> 最小のコンテキストで、人間と AI の並行開発を軽やかにする Worktree オーケストレーター。
> （Lightweight Git worktrees for humans and AI agents.）

Soratree は、中身が空っぽ（`--bare`）で軽やかな構造と、必要なディレクトリだけを切り出すスパースチェックアウトを、CLI と直感的な UI に統合します。「どの Worktree で・誰が・どのタスクを進めているか」を 1 つの視界に収めます。

<p align="center">
  <img src="doc/images/readme/dashboard.png" alt="Soratree のダッシュボード（Worktree カード、リモート作業、インスペクター）" width="90%">
</p>

## 特長

| 課題                     | Soratree の解決                                                                                       |
| :----------------------- | :---------------------------------------------------------------------------------------------------- |
| リポジトリ容量・通信量   | `soratree init` 1 回でベア＋パーシャルクローン（`--filter=blob:none`）の構成を作る                    |
| エージェントのトークン消費 | Worktree ごとにスパースチェックアウトで見せるフォルダを絞る。ファイル数・推定トークンを事前に表示   |
| スパースの再構成         | ツリーでフォルダを ON/OFF して Apply。対象外になる未コミット変更は検知して止め、退避（stash）を選べる |
| 並行作業の見える化       | 作業主体・タスク・状態・メモを Worktree に紐づけ、エージェント自身が CLI で状態を申告する             |
| 非同期コミュニケーション | Git 管理外の共有掲示板（`.shared-board/`）、Orphan ブランチの閲覧、ブランチ名からのリモート作業の推測 |

**CLI 優先**: AI エージェントは GUI を操作できないため、すべての機能を `soratree` CLI（`--json` 出力つき）で提供し、UI はその上に載せています。

## 必要なもの

- Git 2.38 以降
- Node.js 22 以降
- Windows・macOS・Linux（Windows ではシンボリックリンク・ジャンクションを作りません）

## インストール

[GitHub Releases の最新版](https://github.com/prankster-freedom/soratree/releases/latest)から `soratree-<版>.tgz` をダウンロードし、npm でインストールします（`<版>` はダウンロードしたファイルの版に読み替えてください）。

PowerShell（Windows）:

```powershell
npm install -g .\soratree-<版>.tgz
```

macOS・Linux:

```bash
npm install -g ./soratree-<版>.tgz
```

`soratree --version` で `<版> (build id: <番号>)` と表示されれば完了です。

> [!NOTE]
> `npm install -g github:prankster-freedom/soratree` のように Git や URL を直接指定する方法は、npm 12 以降では既定で拒否されます（`EALLOWGIT`・`EALLOWREMOTE`）。ダウンロードしたファイルから入れてください。

開発中のチェックアウトから使う場合:

```bash
npm install && npm run build && npm link
```

## クイックスタート

```bash
soratree init https://github.com/<owner>/<repo>.git my-project
```

```bash
cd my-project && soratree add wt-web --sparse apps/web,packages/types --assignee claude-code --task "#12"
```

```bash
soratree ui --open
```

作成されるプロジェクトの構成:

```text
my-project/
├── .bare/          # ベアリポジトリ本体（パーシャルクローン）
├── .shared-board/  # ローカル共有掲示板（Git 管理外）
├── .soratree/      # メタデータ（metadata.json）・キャッシュ
└── worktrees/
    └── wt-web/     # スパースチェックアウト済みの作業場所
        └── .soratree-context.md  # エージェント向けの作業文脈（Git 管理外）
```

## エージェントに渡すとき

Worktree を作ると、そのルートに `.soratree-context.md`（担当・タスク・見えている範囲・掲示板の場所・申告コマンド）ができます。エージェントへの指示は次の一言で足ります。

> 作業を始める前に `.soratree-context.md` を読み、その内容に従ってください。

エージェントは Worktree の中から、名前を指定せずに次のコマンドを使えます。

| 目的           | コマンド                                                   |
| :------------- | :--------------------------------------------------------- |
| 自分の割り当て | `soratree status --json`                                   |
| 状態の申告     | `soratree status set review --note "PR を出しました"`      |
| 作業文脈       | `soratree context`                                         |
| 掲示板を読む   | `soratree board list` / `soratree board show handoff.md`   |
| 掲示板に書く   | `soratree board append handoff.md --text "API の型を更新"` |

## コマンド一覧

`soratree --help` で全体を表示します。

| コマンド                                                                                | 内容                  |
| :-------------------------------------------------------------------------------------- | :-------------------- |
| `init <url> [dir]`                                                                      | ベア＋パーシャルクローンしてプロジェクトを作る（URL 省略で既存の `.bare` を取り込む） |
| `projects [add\|remove <dir>]`                                                          | 登録済みプロジェクト（UI の左ペイン）の一覧・登録・解除 |
| `fetch`                                                                                 | リモートの最新を取得  |
| `list` / `show <name>`                                                                  | Worktree の一覧（変更数・Push 待ち・スパース対象・割り当て）／詳細 |
| `add <name> [--branch B] [--base REF] [--sparse d1,d2] [--assignee A] [--task T] [--note N] [--link-board]` | Worktree を作成（`--link-board` は macOS・Linux のみ） |
| `remove <name> [--force]`                                                               | Worktree を削除（未コミット変更があれば `--force` が必要） |
| `assign <name> [--assignee A] [--env local\|remote] [--task T] [--status S] [--note N]` | 割り当てを更新        |
| `sparse tree [name] [--ref REF]` / `sparse set <name> <dir...> [--stash\|--force]` / `sparse disable <name>` | スパースチェックアウト |
| `remote`                                                                                | エージェントのリモートブランチ（`claude/*`・`copilot/*` 等）を推測表示 |
| `board list\|show\|post\|append`                                                        | 共有掲示板            |
| `orphan list` / `orphan show <branch> [path]`                                           | Orphan ブランチの閲覧 |
| `ui [--port N] [--open]`                                                                | ダッシュボードを起動（`127.0.0.1` のみで待ち受け） |

作業主体は `human`・`claude-code`・`antigravity`・`copilot`・`cursor`・`custom:<名前>`、状態は `active`・`review`・`blocked`・`idle` です。終了コードは、引数の誤り 2、未コミット変更による停止 3、見つからない 4 です。

## 開発

| 目的               | コマンド                                                  |
| :----------------- | :-------------------------------------------------------- |
| ビルド             | `npm run build`                                           |
| 型検査             | `npm run typecheck`                                       |
| テスト（E2E 以外） | `npm test`                                                |
| E2E                | `npx playwright install chromium` の後 `npm run test:e2e` |
| UI の開発サーバー  | `npm run dev:ui`（API は `soratree ui` を別に起動）       |

仕様・設計は [doc/](doc/) にあります: [要求仕様](doc/1.SRS.md)、[アーキテクチャ](doc/2.ARCHITECTURE.md)、[テスト仕様](doc/4.test_spec/README.md)、[名称とコンセプト](doc/0.DTP/product-name-concept.md)。AI エージェントで作業する場合は、まず [AGENTS.md](AGENTS.md) と [AGENTS.repo.md](AGENTS.repo.md) を読んでください。

## 既知の課題（MVP の対象外）

エディタ・ターミナルの起動、`gh` による Issue/PR の状態バッジ、Orphan ブランチへのコミット、マージ済み Worktree の一括削除、スパースのプリセット、デスクトップアプリ化は後のフェーズで扱います（[要求仕様 5.1](doc/1.SRS.md)）。

## リリースノート

最新の 2 版を記載しています。全版は [release-notes.md](release-notes.md) を参照してください。

### 0.1.0（2026-12-04）

- feat: Git Worktree 管理 CLI（`soratree`）とローカル Web UI の初期開発版を公開しました（ベアリポジトリ・パーシャルクローン・スパースチェックアウト・共有掲示板に対応）
- feat: GitHub Release の配布ファイルからインストールし、`soratree --version` でビルド番号を確認できるようにしました

## ライセンス

[MIT License](LICENSE)

## セキュリティ

脆弱性の報告方法は [SECURITY.md](SECURITY.md) を参照してください。
