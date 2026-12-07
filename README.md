---
title: kumie — 人間と AI エージェントのための Git Worktree オーケストレーター
description: ベアリポジトリ・パーシャルクローン・スパースチェックアウトで軽量な Worktree を作り、人間と複数の AI エージェントの並行開発を CLI と VS Code 拡張のダッシュボードで精密に組み上げるツール。
tags: ["kumie", "Git", "Worktree", "AI エージェント", "スパースチェックアウト"]
---

# kumie

- **Version**: `0.2.0`（初期開発版）
- **Language**: 日本語 | [English](README.en.md)

> 精密に組み上げ、協働を編む構造の枝。
> （Git worktree orchestrator that interlocks parallel work by humans and AI agents.）

kumie（名称は日本語の「組み枝」を英語表記にしたもの）は、1 つのベアリポジトリ（`--bare`）という主幹から分岐した複数の Worktree（枝）と、必要なディレクトリだけを切り出すスパースチェックアウトを、CLI と直感的な UI に統合します。「どの Worktree で・誰が・どのタスクを進めているか」を視覚的・論理的に整理された構造として 1 つの視界に収めます。

<p align="center">
  <img src="doc/images/readme/dashboard.png" alt="kumie のダッシュボード（木の枝でつながったリモートとローカルの作業環境のカード、光の線で結んだ 2 つのホワイトボード）" width="90%">
</p>

## 特長

| 課題                     | kumie の解決                                                                                          |
| :----------------------- | :---------------------------------------------------------------------------------------------------- |
| リポジトリ容量・通信量   | `kumie clone` 1 回でベア＋パーシャルクローン（`--filter=blob:none`）の構成を作る                       |
| エージェントのトークン消費 | Worktree ごとにスパースチェックアウトで見せるフォルダを絞る。ファイル数・推定トークンを事前に表示   |
| スパースの再構成         | ツリーでフォルダを ON/OFF して Apply。対象外になる未コミット変更は検知して止め、退避（stash）を選べる |
| 並行作業の見える化       | 作業主体・タスク・状態・メモを Worktree に紐づけ、エージェント自身が CLI で状態を申告する。誰がどのブランチを使用中かをリモートホワイトボードに記録して PC 間で共有する |
| ブランチと作業の切り替え | Worktree に紐づいていないローカル・リモートのブランチを進み・遅れつきで一覧し、カード選択から直接 Worktree 作成、早送りの Pull、削除ができる。Worktree カードのダブルクリック（Shift で別ウィンドウ）や詳細から VS Code・Antigravity・Claude デスクトップで開ける |
| 非同期コミュニケーション | Git 管理外のローカルホワイトボード（`.shared-board/`）、origin の Orphan ブランチに書いて他の PC と共有するリモートホワイトボード、Orphan ブランチの閲覧、Worktree に紐づいていないリモートブランチの一覧 |

**CLI 優先**: AI エージェントは GUI を操作できないため、すべての機能を `kumie` CLI（`--json` 出力つき）で提供し、UI はその上に載せています。

## 必要なもの

- Windows 10・11（x64）
- Git 2.38 以降
- VS Code 1.95 以降（または互換のエディタ。Antigravity など）
- VS Code の外で CLI だけを使う場合は Node.js 22.18 以降

## インストール

PowerShell で [GitHub Releases の最新版](https://github.com/prankster-freedom/kumie/releases/latest) からダウンロードしてインストールします。

**VS Code 拡張**（ダッシュボードと、統合ターミナルの `kumie`）:

```powershell
$asset = (Invoke-RestMethod "https://api.github.com/repos/prankster-freedom/kumie/releases/latest").assets | Where-Object { $_.name -like "kumie-*.vsix" } | Select-Object -First 1
Invoke-WebRequest $asset.browser_download_url -OutFile $asset.name
code --install-extension .\$($asset.name)
```

拡張を入れると、VS Code の統合ターミナルで `kumie` コマンドが使えます（VS Code に同梱の実行環境で動くため Node.js は要りません）。

**CLI だけ**（VS Code の外の端末から使う場合）:

```powershell
$asset = (Invoke-RestMethod "https://api.github.com/repos/prankster-freedom/kumie/releases/latest").assets | Where-Object { $_.name -like "kumie-cli-*.zip" } | Select-Object -First 1
Invoke-WebRequest $asset.browser_download_url -OutFile $asset.name
Expand-Archive .\$($asset.name) -DestinationPath "$env:LOCALAPPDATA\Programs\Kumie" -Force
[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:LOCALAPPDATA\Programs\Kumie\bin", 'User')
```

新しいターミナルを開き、`kumie --version` で `<版> (build id: <番号>)` と表示されれば完了です。

## クイックスタート

```powershell
kumie clone https://github.com/<owner>/<repo>.git my-project
```

```powershell
cd my-project; kumie add wt-web --sparse apps/web,packages/types --assignee claude-code --task "#12"
```

```powershell
kumie ui
```

`kumie ui` は VS Code にダッシュボードを開きます（コマンドパレットの「Kumie: ダッシュボードを開く」と同じ）。ネットワークでは待ち受けません。

作成されるプロジェクトの構成:

```text
my-project/
├── .bare/          # ベアリポジトリ本体（パーシャルクローン）
├── .shared-board/  # ローカルホワイトボード（Git 管理外）
├── .kumie/         # メタデータ（metadata.json）・キャッシュ
└── worktrees/
    └── wt-web/     # スパースチェックアウト済みの作業場所
        └── .kumie-context.md  # エージェント向けの作業文脈（Git 管理外）
```

## エージェントに渡すとき

Worktree を作ると、そのルートに `.kumie-context.md`（担当・タスク・見えている範囲・ホワイトボードの場所と使い方・申告コマンド）ができます。エージェントへの指示は次の一言で足ります。

> 作業を始める前に `.kumie-context.md` を読み、その内容に従ってください。

エージェントは Worktree の中から、名前を指定せずに次のコマンドを使えます。

| 目的           | コマンド                                                |
| :------------- | :------------------------------------------------------ |
| 自分の割り当て | `kumie status --json`                                   |
| 状態の申告     | `kumie status set review --note "PR を出しました"`      |
| 作業文脈       | `kumie context`                                         |
| ボードを読む（ローカルとリモートの両方） | `kumie board list` / `kumie board show handoff.md` |
| ローカルに書く（この PC だけ） | `kumie local-board append handoff.md --text "API の型を更新"` |
| リモートに書く（origin に push） | `kumie remote-board append handoff.md --text "API の型を更新"` |

`kumie board` は読むだけです。書くときは、どちらに書くかを決めて `local-board` か `remote-board` を使います。

## コマンド一覧

`kumie --help` で全体を表示します。

| コマンド                                      | 内容                                                               |
| :-------------------------------------------- | :----------------------------------------------------------------- |
| `clone <url> [dir]`                           | ベア＋パーシャルクローンしてプロジェクトを作る（`--existing [dir]` で既存の `.bare` を取り込む） |
| `projects [add\|remove <dir>]`                | 登録済みプロジェクト（UI の上部の切り替え）の一覧・登録・解除      |
| `fetch`                                       | リモートの最新を取得                                               |
| `list` / `show <name>`                        | Worktree の一覧（変更数・Push 待ち・スパース対象・割り当て）／詳細 |
| `open [name] --with vscode\|antigravity\|claude` | Worktree を外部ツールで開く（`claude` は Claude デスクトップアプリ） |
| `branch list` / `branch pull <branch>` / `branch delete <branch> [--local] [--remote] [--force]` | Worktree に紐づいていないローカル・リモートのブランチの一覧（進み・遅れ・使用中の記録）、早送りの Pull、削除（指定なしはローカルだけ） |
| `use [branch]` / `release [branch]` / `usage` | ブランチを使用中として記録・解除・一覧（リモートホワイトボードの `.kumie/branch-usage.json`。Worktree の作成・削除で自動に記録・解除し、`KUMIE_NO_USAGE=1` で止める） |
| `add <name> [--branch B] [--base REF] [--sparse d1,d2] [--assignee A] [--task T] [--note N]` | Worktree を作成     |
| `remove <name> [--force]`                     | Worktree を削除（未コミット変更があれば `--force` が必要）         |
| `assign <name> [--assignee A] [--env local\|remote] [--task T] [--status S] [--note N]` | 割り当てを更新           |
| `sparse tree [name] [--ref REF]` / `sparse set <name> <dir...> [--stash\|--force]` / `sparse disable <name>` | スパースチェックアウト |
| `remote`                                      | Worktree に紐づいていないリモートブランチ（90 日以内に更新があるもの）。`claude/*`・`copilot/*` 等は作業主体の推測を併記 |
| `board list\|show [--branch B]`               | ローカルとリモートのホワイトボードを両方読む（出どころを表示）     |
| `local-board list\|show\|post\|append`        | ローカルホワイトボード                                             |
| `remote-board list\|show\|post\|append [--branch B]` | リモートホワイトボード（既定は Orphan ブランチ `remote-board`。書くたびにコミットして push。強制 push はしない） |
| `orphan list` / `orphan show <branch> [path]` | Orphan ブランチの閲覧                                              |
| `ui [--root DIR]`                             | ダッシュボード（VS Code 拡張）を開く                               |

作業主体は `human`・`claude-code`・`antigravity`・`copilot`・`cursor`・`custom:<名前>`（指定がなくブランチ名からも推測できなければ未指定。未指定の Worktree から CLI でホワイトボードに追記するときは `--author` で投稿者名を指定します）、状態は `active`・`review`・`blocked`・`idle` です。担当が未指定の Worktree で、作成場所（Antigravity の Worktree の保存先）やブランチ名から推測できるものは、画面のカードに提案が出てボタンで割り当てられます（`--json` では `suggestedAssignee`）。終了コードは、引数の誤り 2、未コミット変更・未取り込み・他者の使用中による停止 3、見つからない 4 です。

## 開発

| 目的                | コマンド                                                      |
| :------------------ | :------------------------------------------------------------ |
| 準備                | Node.js 26 を入れて `npm ci`                                  |
| ビルド              | `npm run build`（画面と、拡張・CLI のバンドル）               |
| 型検査              | `npm run typecheck`                                           |
| テスト（E2E 以外）  | `npm test`                                                    |
| E2E                 | `npx playwright install chromium` の後 `npm run test:e2e`     |
| 配布ファイル        | `npm run package`（`.vsix` と CLI の zip）                    |
| 拡張の開発起動      | VS Code で `code --extensionDevelopmentPath=<このフォルダ>`   |

構成は TypeScript の共通コア（`src/core`）、CLI（`src/cli`）、VS Code 拡張（`src/extension`）、React と shadcn/ui の画面（`ui/`）です。仕様・設計は [doc/](doc/) にあります: [要求仕様](doc/1.SRS.md)、[アーキテクチャ](doc/2.ARCHITECTURE.md)、[テスト仕様](doc/4.test_spec/README.md)、[名称とコンセプト](doc/0.DTP/product-name-concept.md)。AI エージェントで作業する場合は、まず [AGENTS.md](AGENTS.md) と [AGENTS.repo.md](AGENTS.repo.md) を読んでください。

## 既知の課題（MVP の対象外）

エディタ・ターミナルの起動、`gh` による Issue/PR の状態バッジ、マージ済み Worktree の一括削除、スパースのプリセット、Windows 以外の OS への対応は後のフェーズで扱います（[要求仕様 5.1](doc/1.SRS.md)）。

## リリースノート

最新の 2 版を記載しています。全版は [release-notes.md](release-notes.md) を参照してください。

### 0.2.0（2026-12-08）

- feat: ダッシュボードの Worktree カードをダブルクリックで同じウィンドウ、Shift+ダブルクリックで新しいウィンドウのエディタに開けるようにしました
- feat: リモートの作業環境のブランチカードを選択し、そのまま「Worktree 作成」ボタンから New Worktree を開けるようにしました
- feat: リモートの作業環境に既定ブランチ（`main` 等）も表示し、状態の確認や Worktree 作成をしやすくしました
- feat: New Worktree を開いたときに手元のブランチ一覧をすぐ表示し、初期状態から選択中のベース名を新しいブランチ名の候補として提案するようにしました
- feat: 「リポジトリを追加」ダイアログで、追加後に続けて New Worktree を開くかどうかを選べるようにしました
- feat: ダッシュボード上部に操作・通信ログを確認できる「ログ」ボタンを追加し、Git 操作が応答待ちのまま固まらないようタイムアウトを設けました
- feat: CLI のリポジトリ初期化コマンドを `kumie clone`（既存リポジトリの取り込みは `--existing`）に一本化しました
- fix: ホワイトボードの光のアニメーションを、ボードにファイルがあるときだけ表示し、線の途中で途切れないよう見直しました

### 0.1.0（2026-12-06）

- feat: 人間と AI エージェントのための Git Worktree オーケストレーター kumie の初期開発版を公開しました。VS Code 拡張（`kumie-0.1.0.vsix`）と、VS Code の外で使う CLI（`kumie-cli-0.1.0.zip`）で配布します
- feat: ベアリポジトリ・パーシャルクローン・スパースチェックアウトで軽い Worktree を作り、見えるフォルダを後から変えられるようにしました
- feat: ダッシュボードで、リモートとローカルの作業環境を木の枝でつながったカードとして見渡せるようにしました。カードから詳細（スパース・担当・外部ツールで開く・削除）を開けます
- feat: Worktree ごとに担当（Claude Code・Antigravity・GitHub Copilot・人間など）と状態を記録でき、担当が決まっていない Worktree にはブランチ名などから推測した担当を提案するようにしました
- feat: この PC で共有するローカルホワイトボードと、origin の Orphan ブランチで他の PC とも共有するリモートホワイトボードで、人とエージェントが引き継ぎメモをやり取りできるようにしました
- feat: ブランチの使用中の記録を他の PC と共有し、Worktree のないブランチの Pull・削除を画面から行えるようにしました
- feat: Worktree を VS Code・Antigravity・Claude で開けるようにしました
- feat: New Worktree でベースのブランチを自動で選び、ブランチ名と Worktree 名を Tab で補完できるようにしました
- feat: `kumie --version` と画面で、版とビルド番号を確かめられるようにしました

## ライセンス

[MIT License](LICENSE)

## セキュリティ

脆弱性の報告方法は [SECURITY.md](SECURITY.md) を参照してください。
