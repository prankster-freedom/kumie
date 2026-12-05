# Python

- **版の確認**: `python --version`、`uv python list --only-installed`、`uv python find`
- **版の方針**: uv（[uv.md](uv.md)）で管理する。OS やほかのアプリが持つ Python は変更しない。同じマイナー版（`3.x`）内の更新を既定とし、マイナー版の変更はメジャー版の更新と同じ扱いにする。
- **更新できる版**: `uv python list`
- **導入**: `uv python install <3.x>`（`python` コマンドとして使う版は `--default` を付ける）。
- **更新**: `uv python upgrade <3.x>`
- **パッケージ**: グローバルには入れず、`uv run --with <パッケージ>` やプロジェクトの仮想環境を使う。
- **版の記述の場所**: `.python-version`、`pyproject.toml` の `requires-python`、CI。
