---
name: branch-strategy
description: Canary / Official 2 段階リリースのブランチ戦略（直線履歴、canary 検証と履歴整理・ツリー一致検証、main への FF 統合、release/v* リリース）と GitHub 設定。ブランチ運用・履歴整理・リポジトリ設定変更時に使用。
argument-hint: "[確認・設定する項目 / フェーズ]"
metadata:
  version: "1.0.0"
---

# branch-strategy（ブランチ戦略）

Canary リリースおよび Official リリースの 2 段階運用を前提としたブランチ戦略の考え方、AI エージェントが遵守する 4 フェーズの標準ワークフロー、およびそれを Git ホスティングサービスの設定で実現する方法を定める。リポジトリの設定の変更は、ユーザーの指示があるときだけ行い、適用後は設定値を読み直して結果を報告する。リポジトリごとの例外は `AGENTS.repo.md` に書く。

対象: $ARGUMENTS

## 1. 基本方針（大原則）

1. **完全な直線履歴（Linear History）の維持**
   - リポジトリ全体で **マージコミット（Merge Commit）の作成を禁止** する。
   - ブランチの統合はすべて Rebase のうえ **Fast-Forward（`--ff-only`）** で行う（PR マージ時も Fast-Forward または Rebase and merge のみを使用し、マージコミットを作らない）。
2. **意味のない往復履歴（試行錯誤・Revert）の排除**
   - カナリー検証中に発生した「ボツ機能の追加と Revert」や「微修正の連続コミット」は、`main` へ昇格する直前に必ず履歴整理（Rebase / Drop / Squash）を行い、`main` には確定した論理単位の綺麗なコミットのみを残す。
3. **長期ブランチの最小化**
   - 永続的なブランチは `main` のみとする。
   - `canary` および `release/vX.Y.Z` はバージョンごとの短期（使い捨て）ブランチとして扱い、マージ完了後に削除する。
4. **公開版と Canary 版の分離・Canary 経由の厳守**
   - Canary リリースを運用するリポジトリでは、**`feature/*` / `fix/*` ブランチから `main` へ直接 PR を作成・マージすることを禁止**する。すべての変更はまず `canary` ブランチへ統合・Push して Canary リリース・検証を行い、**正式リリースのタイミングでコミット履歴を整理して `main` へマージし、続けてリリース作業（`release/vX.Y.Z`）を行う**。
   - Canary 版（Canary URL・Canary 配布物）は `canary` への Push を基準に自動リリース・デプロイする。
   - 本番公開・配布物（Official URL・正式配布物）は、`release/vX.Y.Z` からの PR が承認・`main` へマージ（またはタグ付与）されたタイミングでデプロイ・公開する。
5. **検証とテストの原則**
   - **必要なテストを迂回させない**: 必須チェックを外したり、結果が残らない形でスキップしたりしない。判定できないときはテストを実行する。
   - **不要なテストを回さない**: テストに関係しない変更ではテストを省く。同じ内容を検証する実行を重ねない。
   - **PR 作成後の完了確認**: 非同期の CI・自動マージ・デプロイ監視は `AGENTS.md` 1.2（タイマー監視徹底）に従う。

## 2. ブランチ構成とデプロイトリガー

| ブランチ名                | 役割                   | 分岐元 / マージ先         | CI/CD デプロイ先・トリガー |
| :------------------------ | :--------------------- | :------------------------ | :------------------------- |
| **`main`**                | 確定コードおよび Official リリースの基点 | 永続ブランチ（昇格元は `canary` と `release/vX.Y.Z` のみ） | `release/vX.Y.Z` からの PR が承認・マージ（またはタグ付与）されたら **Official URL** へデプロイ |
| **`canary`**              | 次期バージョンのカナリー検証・統合用 | `main` から分岐 / 正式リリース時の履歴整理後に `main` へ `--ff-only` | `canary` に Push されたら **Canary リリース / Canary URL** へ自動デプロイ |
| **`release/vX.Y.Z`**      | Official リリース準備用（ドキュメント・バージョン更新） | カナリー統合後の `main` から分岐 / PR 経由で `main` へマージ | PR 承認＆ `main` マージで **Official Release** 発動 |
| **`feature/*` / `fix/*`** | 個別機能開発・バグ修正 | 進行中の `canary`（なければ `main`） / 統合先は `canary` のみ（`main` への直接 PR 禁止） | なし（`canary` へ統合して Canary リリース） |

## 3. 4 フェーズの標準ワークフロー

AI エージェントは以下の 4 フェーズとガードレールに従って作業を実行する。

### Phase 1: カナリー開発・検証フェーズ（`feature/*` → `canary` リリース）

1. リモートに既存の `canary` があればそれを取得して基点とし、なければ最新の `main` から `canary` を作成して Push する。

   ```bash
   git switch main && git pull --ff-only
   git switch -c canary
   git push -u origin canary
   ```

2. 個別の機能開発・バグ修正は `feature/*` / `fix/*` ブランチ（進行中の `canary` があれば `canary` 基点、なければ `main` 基点）で行い、検証完了後に **`canary` へ統合・Push して Canary リリースを行う**（`canary` への Push ごとに Canary 配布物・Canary URL が自動更新される）。不採用機能のキャンセル（`git revert` 等）や細かな追従修正も `canary` 上に積んでよい。
   - **禁止**: `feature/*` / `fix/*` から `main` へ直接 PR を作成しない（PR を経由して確認したい場合でも、マージ先は `canary` にする）。
3. ユーザーから正式リリース（または `main` 昇格）の指示があるまで、履歴整理や `main` 向け PR の作成・昇格へ進まない。

### Phase 2: カナリー履歴の再構成（正式リリース時の `main` 昇格前クリーンアップ）

ユーザーから正式リリース（または `main` 昇格）の指示を受け、Official リリースに進む機能が確定したら、まず以下の手順で `canary` の履歴を整理する。

1. **整理前のツリー状態と HEAD を記録（必須）**

   ```bash
   ORIG_TREE=$(git rev-parse canary^{tree})
   ORIG_HEAD=$(git rev-parse canary)
   ```

2. **コミット履歴の整理（Rebase）**

   `main` から `canary` までのコミットを対象に履歴を再構成する（非対話環境では後述の「非対話シェルでの自律実行パターン」を使用すること）。

   - **Drop（除外）**: カナリー検証の結果キャンセル（ボツ）になった機能コミットと、それを取り消した `Revert` コミットのペアを両方とも履歴から完全に削除する。
   - **Squash / Fixup（統合）**: レビュー指摘修正やタイポ修正などの細かいコミットを、元の機能コミットに統合し、意味のある論理単位のコミットにまとめる。

3. **【絶対ガードレール】ツリー完全一致の機械的検証**

   履歴整理の前後でソースコード（ファイルツリー）に 1 バイトの差異もないことを必ず検証する。

   ```bash
   git diff "$ORIG_TREE" canary --exit-code
   ```

   - 終了コードが `0`（差分ゼロ）であることを確認してから次へ進むこと。
   - 差分が出た場合はリベースミスとみなし、`git rebase --abort` または `git reset --hard "$ORIG_HEAD"` で元のコミットへ戻してからやり直すこと。

#### 非対話シェル（CLI）での自律実行パターンと注意事項

AI エージェントが実行する非対話シェルでは、対話的エディタを開く素の `git rebase -i` は入力待ちでハングする。Phase 2 は必ず以下のいずれかの非対話パターンで実行する。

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

4. **`main` 昇格前の総合チェック（必須）**

   `canary` を `main` へ昇格（PR 作成・マージ）する前に、以下の 5 項目をすべて確認し、不備があれば解消してから Phase 3 へ進むこと。

   - **コミット粒度と履歴品質**: 試行錯誤や Revert が除去され、論理単位・Conventional Commits 1.0.0・共有ファイル独立コミット（`AGENTS.md` 4 章）に沿った粒度であり、ツリー完全一致検証（上記 3）を通過していること。
   - **Issue / PR の起票漏れ**: 昇格する変更に対応する Issue が起票されているか（必要なら不足分を起票し、マイルストーン設定漏れも確認する）。
   - **Issue / PR の対応漏れ**: 対象 Issue の受け入れ条件・関連ドキュメント・テスト・クローズ漏れに未対応が残っていないこと。
   - **コミット・PR・Issue 間の紐付け漏れ**: 昇格 PR 本文に完了対象 Issue の `Closes #<番号>` が記載されていること（`modern-dev-style` スキル 5 章）、および必要に応じてコミットメッセージや文書からも関連 Issue 番号が追跡できること。
   - **AI 署名・AI 言及の非混入（`AGENTS.md` 1.7）**: 対象コミット（Author / Committer / タイトル・本文）、PR（タイトル・本文・コメント）、関連 Issue（タイトル・本文・コメント）の**すべて**に AI 署名（`Generated with …`、AI の `Co-Authored-By:` 等）や AI ツール名への言及が混入していないこと（自動付与されたものがあれば削除してから進む）。

### Phase 3: `main` への Fast-Forward 統合

履歴整理・差分ゼロ検証・上記「`main` 昇格前の総合チェック」が完了した `canary` を、マージコミットを作らずに `main` へそのまま反映する。

```bash
git switch main
git pull --ff-only
git merge --ff-only canary
git push origin main

# 役目を終えた canary ブランチを削除
git push origin --delete canary
git branch -d canary
```

- **ブランチ保護（PR 必須）が有効なリポジトリの場合**: `main` への直接 Push が禁止されている場合は、整理済みの `canary` をリモートへ `git push --force-with-lease origin canary` したうえで `canary` → `main` の PR を作成し、マージコミットを作らない Fast-Forward 方式（[github.md](github.md) 参照）で統合した後に `canary` を削除する。
- **次期バージョンへの先送り**: 次期バージョン（`vX.Y+1.0`）へ先送りする機能がある場合は、Phase 2 の前に別ブランチへ退避しておくか、新しく切った `canary` へ `cherry-pick` する。

### Phase 4: Official リリース準備と PR 作成

`canary` が統合された `main` からリリースブランチを作成し、オフィシャル化のためのメタデータ更新を行って PR を作成する。

1. **リリースブランチの作成**

   ```bash
   git switch main
   git pull --ff-only
   git switch -c release/vX.Y.Z
   ```

2. **オフィシャルバージョン向けの更新**
   - `README.md`、リリースノート（`CHANGELOG.md` 等）、バージョン定義ファイルを Official バージョン（`vX.Y.Z`）に更新する（対象ファイルや表記形式の詳細は `release` スキルおよび `AGENTS.repo.md` に従う）。
   - 変更を 1 つのクリーンなコミット（例: `chore(release): prepare official release vX.Y.Z`）としてコミットし、`origin` へ Push する。

   ```bash
   git add .
   git commit -m "chore(release): prepare official release vX.Y.Z"
   git push -u origin release/vX.Y.Z
   ```

3. **Pull Request の作成とリリース**
   - `release/vX.Y.Z` から `main` 向けの Pull Request を作成する（`gh pr create --base main --head release/vX.Y.Z`）。
   - レビュー・承認後、**マージコミットを作らない方式（Rebase and merge / Fast-Forward）** で `main` にマージされることで Official URL へのデプロイ（およびタグ・GitHub Release 作成）が実行される。
   - マージ後、`release/vX.Y.Z` ブランチをリモートおよびローカルから削除する。

## 4. ホスティングサービスごとの設定

| サービス | 設定と手順             |
| :------- | :--------------------- |
| GitHub   | [github.md](github.md) |

他のサービスを使うときは、上の考え方を満たす設定を検討し、同じ形でファイルを追加する。

