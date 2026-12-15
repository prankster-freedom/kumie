---
name: devtools
description: 開発ツール（PC に導入するツール）の一覧管理と、確認・導入・更新の手順。リポジトリのツールを使う前の確認、ツールの未導入・版不足、一覧にないツールを導入したいときに参照する。
metadata:
  version: "1.0.0"
  layer: knowledge
---

# devtools（開発ツールの管理と導入・更新手順）

開発ツールの扱いの共通ルールと、ツール別の手順を定める。一覧のツールをまとめて更新する操作は本スキルの範囲外とし、手動呼び出し専用の手順で行う（その手順が本スキルを参照する）。

## ツール別の手順

確認・導入・更新コマンドと OS 別の注意点はツールごとのファイルに分ける。**対象ツールのファイルだけを読む**（コンテキストとトークンを節約するため）。各ファイルから参照される共通事項（[winget.md](references/winget.md) 等）は、その操作をするときに読む。

| ツール                        | 手順                                                             |
| :---------------------------- | :--------------------------------------------------------------- |
| Git                           | [references/git.md](references/git.md)                           |
| Node.js                       | [references/nodejs.md](references/nodejs.md)                     |
| npm                           | [references/npm.md](references/npm.md)                           |
| Rust（rustup・cargo）         | [references/rust.md](references/rust.md)                         |
| MSVC Build Tools・Windows SDK | [references/msvc-build-tools.md](references/msvc-build-tools.md) |
| WebView2 Runtime              | [references/webview2.md](references/webview2.md)                 |
| GitHub CLI                    | [references/github-cli.md](references/github-cli.md)             |
| uv                            | [references/uv.md](references/uv.md)                             |
| Python                        | [references/python.md](references/python.md)                     |
| Google Cloud SDK              | [references/gcloud.md](references/gcloud.md)                     |
| Playwright                    | [references/playwright.md](references/playwright.md)             |

## ツール一覧

- 使うツールはリポジトリごとに異なるため、`AGENTS.repo.md` の「開発ツール」の表、またはそこから参照するサブドキュメントで管理する。本スキルと、本スキルを使う手順には、リポジトリ固有の対象や版を書かない（`AGENTS.md` 4 章）。
- 表の列は「ツール・用途・必要な版」とする。
- パッケージマネージャの定義ファイル（`package.json`・`Cargo.toml` 等）で管理するプロジェクトの依存は、表に載せない。ブラウザー本体などを PC に別途導入するもの（Playwright 等）は載せる。
- 一覧がないリポジトリでは、使っているツールを調べて表の案を示し、**【承認】** を得て作成する。

## 作業中にツールを使うとき

一覧のツールが**未導入、または必要な版を満たさない**場合は、そのツールの手順で導入・更新してから使う。必要な版を満たしていれば、新しい版があるだけでは更新しない。

次に当たる操作は、実行前に内容を示して **【承認】** を得る。それ以外は承認なしで実行し、実行内容と前後の版を報告する。

- メジャー版の更新（導入済みの版から上げる場合。ツール別手順で扱いを定めているものはそれに従う）
- 管理者権限（UAC・`sudo`）が必要な操作
- 実行中のプロセスの停止、旧版の削除・アンインストール
- リポジトリのファイル（`package.json`・lockfile・CI の定義等）を変える操作
- 一覧にないツールの導入（次節）

## 一覧にないツールを導入したいとき

1. ツール名と使用目的を示し、次の 3 点をまとめて実施してよいか **【承認】** を得る。
   - ツール一覧への追記
   - 確認・導入・更新手順の追加（手順がまだない場合。`references/<ツール名>.md` を作り、上の表に行を足す）
   - 導入
2. 承認後、先に一覧と手順を更新し、以降は一覧のツールとして扱う。
3. 手順は共有ファイルのため、どのリポジトリでも使える内容で書く。コミットは共有ファイル以外の変更と分ける（`AGENTS.md` 4 章）。

承認が得られなければ導入せず、代替手段を相談する。

## 共通の安全ルール

- 確認には、版の表示や一覧の取得など環境を変えないコマンドだけを使う。名前が確認に見えても更新を実行するもの（`winget upgrade --id <ID>` 等）は使わない。
- 導入元を判別してから更新する。判別できなければ推測で更新せず、ユーザーに確認する。
- 取得したスクリプトをそのままシェルへ流し込む導入（`curl ... | sh`、`irm ... | iex`）はしない。パッケージマネージャを使い、使えなければ公式サイトを案内する。
- 認証情報の入力はユーザーに依頼する。
- 導入・更新後は新しいシェルで版を確認する（PATH の反映のため）。失敗したら止めて、原因の見立てを報告し判断を仰ぐ。

## 導入元の判別

| 判別の手がかり                                            | 導入元                               |
| :-------------------------------------------------------- | :----------------------------------- |
| `winget list --id <ID>` に表示され、版が `Unknown` でない | winget                               |
| `brew list <名前>` に表示される                           | Homebrew                             |
| パスに `nvm`・`volta`・`fnm`・`.nvm` を含む（Node.js）    | 版管理ツール                         |
| パスが uv の管理フォルダ（`uv python dir`）にある         | uv                                   |
| 上記に当たらない                                          | 公式インストーラー・アーカイブの展開 |

実行ファイルのパスは Windows では `Get-Command`、macOS / Linux では `command -v` で調べる。
