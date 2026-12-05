# Node.js

- **版の確認**: `node -v`
- **版の方針**: 既定は同メジャー版内の最新。
- **更新できる版**: `https://nodejs.org/dist/index.json`（Windows: `Invoke-RestMethod`、macOS/Linux: `curl -s`）で確認（`-` を含むプレリリースは除外）。同メジャー最新・全体最新・最新 LTS と `lts` 状態を示す。PowerShell 5.1 は `(Invoke-RestMethod <URL>) | Where-Object ...` と括弧で囲む。
- **導入・更新**:
  - winget（[winget.md](winget.md)）: `OpenJS.NodeJS.LTS` / `OpenJS.NodeJS` は指すメジャー版が時期で変わるため、必要なメジャー版と一致する ID・版を確かめて導入する。メジャー上げの後は旧 ID の残存を `winget list` で確認し、アンインストール可否を相談する。
  - Homebrew: `brew install node` / `brew upgrade node`（または `node@<メジャー版>`）。
  - nvm / volta / fnm: 新版のインストールと既定の切替（旧版の削除は確認）。
  - 公式インストーラー: 自動更新せず公式サイトを案内する。
- **更新前**: 実行中の Node.js プロセスの停止可否を確認する。
- **更新後**: 同梱の npm の版が変わるため確認する（[npm.md](npm.md)）。
- **版の記述の場所**: CI の `node-version`、`.nvmrc` / `.node-version`、`engines`、`Dockerfile`、文書。
