# Playwright

- **対象判別**: `package.json` の `@playwright/test` または `playwright`（以下 `<パッケージ>`）。
- **版の確認**: `npx --no-install playwright --version`
- **版の方針**: 版は `package.json`・lockfile が正。更新は既定で同メジャー版内の最新（マイナー上げに非互換があるため、リリースノートの確認を注意点に書く）。
- **更新できる版**: 同メジャー最新 `npm view <パッケージ>@<メジャー版> version`、全体最新 `npm view <パッケージ> version`。
- **使用ブラウザー確認**: `%LOCALAPPDATA%\ms-playwright`（macOS `~/Library/Caches/ms-playwright`、Linux `~/.cache/ms-playwright`、`PLAYWRIGHT_BROWSERS_PATH`）と、`playwright.config.*` の `projects` やテストコード・CI で確認する。
- **導入**（リポジトリの版は変えない）: `npm ci` の後、`npx playwright install <使用ブラウザー>`。
- **更新**（`package.json`・lockfile の変更になる）:
  1. `npm install --save-dev --save-exact <パッケージ>@<版>`（版の書き方はリポジトリの既存の指定に合わせ、`dependencies` なら `--save-dev` を外す）
  2. `npx playwright install <使用ブラウザー>`（Linux で `--with-deps` が必要なら `sudo` の実行をユーザーへ依頼する）。旧ブラウザーは自動削除されるため手動で削除しない。
- **更新前**: `package.json` / `package-lock.json` に未コミットの差分があれば注意点に書く。
- **結果確認**: 版の確認に加え、Playwright のテストが実行できるかを確かめて報告する。
