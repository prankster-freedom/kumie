# uv

- **版の確認**: `uv --version`
- **導入元の判別**: スタンドアロンは `~/.local/bin`（Windows: `%USERPROFILE%\.local\bin`）。他は `pipx list` / `winget list --id astral-sh.uv --exact` / `brew list uv` 等。
- **版の方針**: 最新にする（0.x のためマイナー上げに非互換変更の可能性があり、計画・報告の注意点に書く）。
- **更新できる版**: スタンドアロンは `uv self update --dry-run`、他は各マネージャの情報。
- **導入**: Windows は winget（`astral-sh.uv`、[winget.md](winget.md)）、macOS は `brew install uv`。
- **更新**: スタンドアロン `uv self update` / pipx `pipx upgrade uv` / pip `pip install --upgrade uv` / winget / Homebrew `brew upgrade uv`。
