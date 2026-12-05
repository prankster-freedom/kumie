# Google Cloud SDK（gcloud）

- **版の確認**: `gcloud version`
- **更新できる版**: `gcloud components list` の冒頭で確認する。リリースごとにメジャー版が上がるため、同メジャー最新は「該当なし」とし、全体最新への更新を通常の更新として扱う。
- **導入**: Windows は winget（`Google.CloudSDK`、[winget.md](winget.md)）、macOS は Homebrew、他は公式サイトを案内する。認証はユーザーに依頼する。
- **更新**: 公式インストーラー・アーカイブ展開は `gcloud components update --quiet`。パッケージマネージャ（apt / yum / Homebrew 等）導入はそのマネージャで更新する。
- **更新前**: Windows は gcloud を実行中のほかのシェルを閉じてもらう。`Program Files` 配下は管理者権限のシェルが必要。
