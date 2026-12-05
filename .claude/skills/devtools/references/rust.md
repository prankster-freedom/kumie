# Rust（rustup・cargo）

- **版の確認**: `rustup --version`、`rustc --version`、`cargo --version`、`rustup component list --installed`
- **PATH**: 見つからない場合は `~/.cargo/bin`（Windows: `%USERPROFILE%\.cargo\bin`）の有無も確認し、PATH だけの問題か未導入かを区別する。
- **版の方針**: ツールチェーンは指定がなければ stable。`Cargo.toml` の `rust-version`、`rust-toolchain.toml` を満たすこと。
- **更新できる版**: `rustup check`
- **導入**: Windows は winget（`Rustlang.Rustup`、[winget.md](winget.md)）。MSVC ツールチェーンのリンクには MSVC Build Tools が要る（[msvc-build-tools.md](msvc-build-tools.md)）。macOS/Linux は OS のパッケージマネージャ、なければ公式サイトを案内する。ツールチェーンは `rustup toolchain install stable`、追加の構成要素は `rustup component add <名前>`（例: `clippy`）。
- **更新**: `rustup update stable`。rustup 本体は導入元のマネージャ、スタンドアロンは `rustup self update`。
