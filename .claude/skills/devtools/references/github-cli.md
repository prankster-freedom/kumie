# GitHub CLI（gh）

- **版の確認**: `gh --version`
- **版の方針**: 既定は同メジャー版内の最新。
- **更新できる版**: `winget list --id GitHub.cli --exact`（[winget.md](winget.md)）/ `brew outdated gh`、全体最新 `gh release view -R cli/cli --json tagName -q .tagName`。
- **導入・更新**: winget（`GitHub.cli`）/ Homebrew（`gh`）などの導入元マネージャ。公式インストーラーは公式サイトを案内する。認証（`gh auth login`）はユーザーに依頼する。
