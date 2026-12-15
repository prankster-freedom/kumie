# Phase 2: カナリー履歴の再構成（正式リリース時の `main` 昇格前クリーンアップ）

[SKILL.md](../SKILL.md) 3 章 Phase 2 の詳細手順。ユーザーから正式リリース（または `main` 昇格）の指示を受け、Official リリースに進む機能が確定したら、以下の手順で `canary` の履歴を整理する。

## 1. 整理前のツリー状態と HEAD を記録（必須）

```bash
ORIG_TREE=$(git rev-parse canary^{tree})
ORIG_HEAD=$(git rev-parse canary)
```

## 2. コミット履歴の整理（Rebase）

`main` から `canary` までのコミットを対象に履歴を再構成する（非対話環境では 3 章のパターンを使用すること）。

- **Drop（除外）**: カナリー検証の結果キャンセル（ボツ）になった機能コミットと、それを取り消した `Revert` コミットのペアを両方とも履歴から完全に削除する。
- **Squash / Fixup（統合）**: レビュー指摘修正やタイポ修正などの細かいコミットを、元の機能コミットに統合し、意味のある論理単位のコミットにまとめる。

## 3. 非対話シェル（CLI）での自律実行パターンと注意事項

AI エージェントが実行する非対話シェルでは、対話的エディタを開く素の `git rebase -i` は入力待ちでハングする。必ず以下のいずれかの非対話パターンで実行する。

- **パターン A: 一時ブランチ ＋ `cherry-pick` / `reset --soft`（推奨・最も安全）**
  コンフリクト制御やコミットメッセージの再構成が確実に行える。

  ```bash
  # 1. 整理前の状態を記録
  ORIG_TREE=$(git rev-parse canary^{tree})
  ORIG_HEAD=$(git rev-parse canary)

  # 2. 最新の main から一時ブランチを作成
  git switch -c tmp/clean-canary main

  # 3. 残す論理単位ごとに cherry-pick（または -n で複数コミットをまとめて再コミット）
  git cherry-pick <残すコミットSHA>
  # 複数コミットを 1 つにまとめる場合:
  git cherry-pick --no-commit <機能コミットSHA> <修正コミットSHA>
  git commit -F <メッセージファイル>

  # 4. ツリー完全一致の機械的検証（終了コード 0 を必須確認）
  git diff "$ORIG_TREE" tmp/clean-canary --exit-code

  # 5. 検証通過後、canary ブランチを一時ブランチへ付け替えて後始末
  git branch -f canary tmp/clean-canary
  git switch canary
  git branch -D tmp/clean-canary
  ```

- **パターン B: `GIT_SEQUENCE_EDITOR` による非対話リベース**
  Drop や Fixup が単純でコンフリクトの恐れが少ない場合に用いる。事前にファイル編集ツールでリベース指示書（`pick` / `fixup` / `drop` を列挙した todo ファイル）を作成したうえで実行する。

  ```bash
  ORIG_TREE=$(git rev-parse canary^{tree})
  ORIG_HEAD=$(git rev-parse canary)

  git switch canary
  GIT_SEQUENCE_EDITOR="cp /path/to/rebase-todo.txt" GIT_EDITOR=true git rebase -i main

  # ツリー完全一致の機械的検証（終了コード 0 を必須確認）
  git diff "$ORIG_TREE" canary --exit-code
  ```

- **非対話実行時の注意事項**
  - `GIT_SEQUENCE_EDITOR` / `GIT_EDITOR` を指定せずに `git rebase -i` を実行しない。
  - 履歴整理を開始する前に、必ず `ORIG_TREE` と `ORIG_HEAD` を記録し、失敗時に即座に復元できる状態を確保する。
  - 履歴整理中にコンフリクトが発生した場合、無理な手修正で意図しない差分が混入しやすいため、解消後は必ず `git diff "$ORIG_TREE" <整理後ブランチ> --exit-code` で検算する。コンフリクトが多発する場合はパターン A に切り替え、論理単位ごとに再構成する。
  - 複数行のコミットメッセージや特殊文字を含むメッセージは、シェルのヒアドキュメントで渡さず、ファイルに保存して `git commit -F <ファイル>` で指定する。
  - 再構成後の各コミットの Author / Committer がユーザー本人の名義になっていることを確認する（`AGENTS.md` 1.7）。

## 4. 【絶対ガードレール】ツリー完全一致の機械的検証

履歴整理の前後でソースコード（ファイルツリー）に 1 バイトの差異もないことを必ず検証する。

```bash
git diff "$ORIG_TREE" canary --exit-code
```

- 終了コードが `0`（差分ゼロ）であることを確認してから次へ進むこと。
- 差分が出た場合はリベースミスとみなし、`git rebase --abort` または `git reset --hard "$ORIG_HEAD"` で元のコミットへ戻してからやり直すこと。

## 5. `main` 昇格前の総合チェック（必須）

`canary` を `main` へ昇格（PR 作成・マージ）する前に、以下の 5 項目をすべて確認し、不備があれば解消してから Phase 3 へ進むこと。

- **コミット粒度と履歴品質**: 試行錯誤や Revert が除去され、論理単位・Conventional Commits 1.0.0・共有ファイル独立コミット（`AGENTS.md` 4 章）に沿った粒度であり、ツリー完全一致検証（4 章）を通過していること。
- **Issue / PR の起票漏れ**: 昇格する変更に対応する Issue が起票されているか（必要なら不足分を起票し、マイルストーン設定漏れも確認する）。
- **Issue / PR の対応漏れ**: 対象 Issue の受け入れ条件・関連ドキュメント・テスト・クローズ漏れに未対応が残っていないこと。
- **コミット・PR・Issue 間の紐付け漏れ**: 昇格 PR 本文に完了対象 Issue の `Closes #<番号>` が記載されていること（`modern-dev-style` スキル 5 章）、および必要に応じてコミットメッセージや文書からも関連 Issue 番号が追跡できること。
- **AI 署名・AI 言及の非混入（`AGENTS.md` 1.7）**: 対象コミット（Author / Committer / タイトル・本文）、PR（タイトル・本文・コメント）、関連 Issue（タイトル・本文・コメント）の**すべて**に AI 署名（`Generated with …`、AI の `Co-Authored-By:` 等）や AI ツール名への言及が混入していないこと（自動付与されたものがあれば削除してから進む）。
