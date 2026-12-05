# npm

- **版の確認**: `npm -v`
- **版の方針**: 既定は同メジャー版内の最新。Node.js に同梱されるため、Node.js の後に扱う。メジャー上げは `npm view npm@<版> engines` で現在の Node.js への対応を確認する。
- **更新できる版**: 同メジャー最新 `npm view npm@<メジャー版> version`、全体最新 `npm view npm version`。
- **更新**: `npm install -g npm@<版>`
- **Windows 注意**: winget・公式インストーラー導入の Node.js では、同梱 npm が `%AppData%\npm` より PATH で優先され、反映されないことがある。更新後に `npm -v` と `Get-Command npm` で確認する。
- **版の記述の場所**: `packageManager`・`engines`。更新後は `npm install` による lockfile の意図しない差分と、CI の `npm ci` を確認する。
- **npm 12 以降**: `postinstall` 等のスクリプトは既定で無効。必要なパッケージはビルド・テストで確認し `npm install-scripts approve <パッケージ>` で許可する（リポジトリの変更になる）。
