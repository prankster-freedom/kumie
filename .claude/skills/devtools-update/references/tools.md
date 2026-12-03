# 開発ツール別 更新リファレンス（devtools-update）

`devtools-update` スキルで対象ツールを確認・更新する際に参照するツール別詳細。

## winget 共通ルール

- 更新可能な版は `winget list --id <ID> --exact` の「利用可能」列で確認（`winget upgrade --id <ID>` は更新を実行するため確認に使わない）。
- 非対話更新コマンド:
  ```text
  winget upgrade --id <ID> --exact --silent --accept-source-agreements --accept-package-agreements
  ```
- マシン全体導入パッケージは UAC 確認が出るため事前告知する。

## Node.js

- **版の方針**: 既定は同メジャー版内の最新。メジャー上げはユーザー指定時のみ（プロジェクトの `engines` / `.nvmrc` / `.node-version` / `Dockerfile` との整合を確認）。
- **更新できる版**: `https://nodejs.org/dist/index.json`（Windows: `Invoke-RestMethod`、macOS/Linux: `curl -s`）で確認（`-` を含むプレリリースは除外）。同メジャー最新・全体最新・最新 LTS と `lts` 状態を示す。PowerShell 5.1 は `(Invoke-RestMethod <URL>) | Where-Object ...` と括弧で囲む。winget の `OpenJS.NodeJS.LTS` / `OpenJS.NodeJS` はメジャーが上がる場合があるため注意。
- **更新前**: 実行中の Node.js プロセス停止可否を確認。
- **更新方法**:
  - winget: 同メジャーは `winget upgrade --id <ID> ...`。メジャー上げは `winget search --id OpenJS.NodeJS` で新メジャー ID（なければ `OpenJS.NodeJS.LTS`）を `winget install` し、旧 ID 残存を `winget list` で確認してアンインストール可否を相談。
  - Homebrew: `brew upgrade node`（または `node@<メジャー版>`）。
  - nvm / volta / fnm: 新版インストール・既定切替（旧版削除は確認）。
  - 公式インストーラー: 自動更新せず公式サイトを案内。

## npm

- **版の方針**: 既定は同メジャー版内の最新。メジャー上げは `npm view npm@<版> engines` で現 Node.js 対応を確認。
- **更新できる版**: 同メジャー最新 `npm view npm@<メジャー版> version`、全体最新 `npm view npm version`。Node.js 更新後は同梱 npm が変わるため再確認する。
- **更新方法**: `npm install -g npm@<版>`。
- **Windows 注意**: winget・公式インストーラー導入 Node.js では同梱 npm が `%AppData%\npm` より PATH 優先され反映されないことがある。更新後に `npm -v` と `Get-Command npm` で確認する。

## Google Cloud SDK

- **更新できる版**: `gcloud components list` 冒頭で確認。リリースごとにメジャーが上がるため同メジャー最新は「該当なし」とし全体最新へ更新。
- **更新方法**: 公式インストーラー/アーカイブ展開は `gcloud components update --quiet`。パッケージマネージャ（apt/yum/Homebrew 等）は該当マネージャで更新。
- **更新前**: Windows は gcloud 実行中の他シェルを閉じてもらう。`Program Files` 配下は管理者権限シェルが必要。

## GitHub CLI

- **版の方針**: 既定は同メジャー版内の最新。メジャー上げはユーザー指定時のみ。
- **更新できる版**: `gh --version`、パッケージマネージャ情報（`winget list --id GitHub.cli --exact` / `brew outdated gh`）、全体最新 `gh release view -R cli/cli --json tagName -q .tagName`。
- **更新方法**: 導入元マネージャ（winget / Homebrew 等）。公式インストーラーは公式サイト案内。

## uv

- **判別**: スタンドアロンは `~/.local/bin`（Windows: `%USERPROFILE%\.local\bin`）。他は `pipx list` / `winget list --id astral-sh.uv --exact` / `brew list uv` 等。
- **版の方針**: 最新にする（0.x のためマイナー上げで非互換変更の可能性あり→計画注意点に明記）。
- **更新できる版**: スタンドアロンは `uv self update --dry-run`、他は各マネージャ情報。
- **更新方法**: スタンドアロン `uv self update` / pipx `pipx upgrade uv` / pip `pip install --upgrade uv` / winget / Homebrew `brew upgrade uv`。

## Playwright

- **対象判別**: `package.json` の `@playwright/test` または `playwright`（なければ対象なし）。
- **版の方針**: 既定は同メジャー版内の最新（マイナー上げで非互換あり→計画注意点にリリースノート確認を記載）。
- **更新できる版**: 現在 `npx --no-install playwright --version`、同メジャー最新 `npm view @playwright/test@<メジャー版> version`、全体最新 `npm view @playwright/test version`。
- **使用ブラウザー確認**: `%LOCALAPPDATA%\ms-playwright`（macOS `~/Library/Caches/ms-playwright`、Linux `~/.cache/ms-playwright`、`PLAYWRIGHT_BROWSERS_PATH`）と `playwright.config.*` の `projects` で確認。
- **更新前**: `package.json` / `package-lock.json` に未コミット差分があれば注意点に記載。
- **更新方法**:
  1. `npm install --save-dev @playwright/test@<版>`（`dependencies` なら `--save-dev` 不要）
  2. `npx playwright install <使用ブラウザー>`（Linux で `--with-deps` が必要なら `sudo` 実行をユーザーへ依頼）。旧ブラウザーは自動削除されるため手動削除しない。
- **結果確認**: 版確認に加え、Playwright テスト実行の可否を確認して実施・報告。
