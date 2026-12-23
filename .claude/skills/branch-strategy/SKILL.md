---
name: branch-strategy
description: Canary / Official 2 段階リリースのブランチ戦略（直線履歴、canary 検証と履歴整理・ツリー一致検証、main への FF 統合、release/v* リリース）と GitHub 設定。ブランチ運用・履歴整理・リポジトリ設定変更時に使用。
argument-hint: "[確認・設定する項目 / フェーズ]"
metadata:
  version: "1.0.0"
  layer: workflow
---

# branch-strategy（ブランチ戦略）

Canary リリースおよび Official リリースの 2 段階運用を前提としたブランチ戦略の考え方、AI エージェントが遵守する 4 フェーズの標準ワークフロー、およびそれを Git ホスティングサービスの設定で実現する方法を定める。リポジトリの設定の変更は、ユーザーの指示があるときだけ行い、適用後は設定値を読み直して結果を報告する。リポジトリごとの例外は `AGENTS.repo.md` に書く。

本スキルはブランチと履歴の操作だけを扱う。版番号・リリースノート・配布物の作り方は扱わない（それらを扱う手順から本スキルを参照する）。

対象: $ARGUMENTS

## 参照ファイル（必要時のみ開く）

| ファイル                                                             | 内容                         |
| :------------------------------------------------------------------- | :--------------------------- |
| [references/history-cleanup.md](references/history-cleanup.md)       | Phase 2 の詳細（履歴整理、非対話実行、ツリー完全一致検証、`main` 昇格前チェック） |
| [references/official-release.md](references/official-release.md)     | Phase 4 の詳細（リリースブランチ作成、Official 版更新、PR とマージ） |
| [references/maintenance-branch.md](references/maintenance-branch.md) | 既存サポート系列向けメンテナンスブランチ（`maintenance/vX.Y`）の時限運用 |
| [github.md](github.md)                                               | GitHub の設定と手順          |
| [canary-auto-merge.yml](canary-auto-merge.yml)・[self-approve.yml](self-approve.yml) | マージ用ワークフローのひな形 |

## 1. 基本方針（大原則）

1. **完全な直線履歴（Linear History）の維持**
   - リポジトリ全体で **マージコミット（Merge Commit）の作成を禁止** する。
   - ブランチの統合はすべて Rebase のうえ **Fast-Forward（`--ff-only`）** で行う（PR マージ時も Fast-Forward または Rebase and merge のみ）。
2. **意味のない往復履歴（試行錯誤・Revert）の排除**
   - カナリー検証中の「ボツ機能の追加と Revert」や「微修正の連続コミット」は、`main` 昇格前に必ず履歴整理（Rebase / Drop / Squash）を行い、`main` には確定した論理単位のコミットのみを残す。
3. **長期ブランチの最小化**
   - 永続的なブランチは `main` のみとする。
   - `canary` および `release/vX.Y.Z` は短期（使い捨て）ブランチとして扱い、マージ後に削除する。
   - 既存サポート系列へのパッチ提供が必要なときだけ、該当タグから時限の `maintenance/vX.Y` を作成し、サポート終了後に削除する（[references/maintenance-branch.md](references/maintenance-branch.md)）。
4. **公開版と Canary 版の分離・Canary 経由の厳守**
   - Canary 運用リポジトリでは、**`feature/*` / `fix/*` から `main` へ直接 PR を作成・マージすることを禁止**する。変更はまず `canary` へ統合・Push して検証し、正式リリース時に履歴整理して `main` へ統合後、`release/vX.Y.Z` でリリースする。
   - Canary 版は `canary` への Push で自動リリース・デプロイし、本番公開は `release/vX.Y.Z` の PR 承認・マージ（またはタグ付与）で発動する。
5. **検証とテストの原則**
   - **必要なテストを迂回させない**: 必須チェックを外したり結果が残らない形でスキップしたりしない。判定できないときは実行する。
   - **不要なテストを回さない**: 無関係な変更では省き、同じ内容の重複実行を避ける。
   - **PR 作成後の完了確認**: 非同期の CI・自動マージ・デプロイ監視は `AGENTS.md` 1.2 に従う。

## 2. ブランチ構成とデプロイトリガー

| ブランチ名                | 役割                   | 分岐元 / マージ先                                                                    | CI/CD デプロイ先・トリガー |
| :------------------------ | :--------------------- | :----------------------------------------------------------------------------------- | :------------------------- |
| **`main`**                | 確定コードおよび Official リリースの基点 | 永続ブランチ（昇格元は `canary` と `release/vX.Y.Z` のみ）         | `release/vX.Y.Z` 統合（またはタグ付与）で **Official Release** |
| **`canary`**              | 次期バージョンのカナリー検証・統合用 | `main` から分岐 / 履歴整理後に `main` へ `--ff-only`                   | Push で **Canary リリース / Canary URL** へ自動デプロイ |
| **`release/vX.Y.Z`**      | Official / パッチリリース準備用（版・文書更新） | 統合後の `main`（または `maintenance/vX.Y`）から分岐 / 元のブランチへ PR 統合 | PR 承認＆統合で **Release** 発動 |
| **`maintenance/vX.Y`**    | 既存サポート系列のパッチ提供用（時限） | 該当系列タグから必要時に分岐 / 修正を `cherry-pick -x`（サポート終了で削除） | `release/vX.Y.Z` 統合で **パッチ Release** 発動 |
| **`feature/*` / `fix/*`** | 個別機能開発・バグ修正 | 進行中の `canary`（なければ `main`） / 統合先は `canary` のみ（`main` 直接 PR 禁止） | なし（`canary` へ統合）    |

## 3. 4 フェーズの標準ワークフロー

AI エージェントは以下の 4 フェーズとガードレールに従って作業を実行する。

### Phase 1: カナリー開発・検証フェーズ（`feature/*` → `canary` リリース）

1. リモートに既存の `canary` があればそれを取得して基点とし、なければ最新の `main` から `canary` を作成して Push する。

   ```bash
   git switch main && git pull --ff-only
   git switch -c canary
   git push -u origin canary
   ```

2. 個別の機能開発・バグ修正は `feature/*` / `fix/*`（進行中の `canary` があれば `canary` 基点、なければ `main` 基点）で行い、検証後に **`canary` へ統合・Push して Canary リリースを行う**。不採用機能のキャンセル（`git revert` 等）や細かな追従修正も `canary` 上に積んでよい。
   - **禁止**: `feature/*` / `fix/*` から `main` へ直接 PR を作成しない（PR を経由する場合もマージ先は `canary`）。
3. ユーザーから正式リリース（または `main` 昇格）の指示があるまで、履歴整理や `main` 向け PR 作成・昇格へ進まない。

### Phase 2: カナリー履歴の再構成（正式リリース時の `main` 昇格前クリーンアップ）

ユーザーから正式リリース（または `main` 昇格）の指示を受けたら、[references/history-cleanup.md](references/history-cleanup.md) の手順で `canary` の履歴を整理する。

1. 整理前に `ORIG_TREE`・`ORIG_HEAD` を記録する。
2. 非対話パターン（一時ブランチ＋`cherry-pick` を推奨）で Drop / Squash する。素の `git rebase -i` は使わない。
3. **【絶対ガードレール】** `git diff "$ORIG_TREE" canary --exit-code` が `0` であることを確かめる。差分が出たら `ORIG_HEAD` へ戻してやり直す。
4. `main` 昇格前の総合チェック（履歴品質、Issue / PR の起票・対応・紐付け漏れ、AI 署名・言及の非混入）をすべて通す。

### Phase 3: `main` への Fast-Forward 統合

Phase 2 が完了した `canary` を、マージコミットを作らず `main` へ反映する。

```bash
git switch main && git pull --ff-only
git merge --ff-only canary && git push origin main
git push origin --delete canary && git branch -d canary
```

- **ブランチ保護（PR 必須）が有効な場合**: 整理済みの `canary` を `git push --force-with-lease origin canary` し、`canary` → `main` の PR を Fast-Forward 方式（[github.md](github.md)）で統合後に `canary` を削除する。
- **次期バージョンへの先送り**: 次期版へ先送りする機能は、Phase 2 の前に別ブランチへ退避するか、新しい `canary` へ `cherry-pick` する。

### Phase 4: Official リリース準備と PR 作成

`canary` 統合後の `main` から `release/vX.Y.Z` を作成し、版定義・`README.md`・リリースノートを 1 コミットで Official 版へ更新して push する。`main` 向け PR を作成し、承認後に **Rebase and merge / Fast-Forward** で統合してから `release/vX.Y.Z` を削除する。詳細は [references/official-release.md](references/official-release.md)。

## 4. ホスティングサービスごとの設定

| サービス | 設定と手順             |
| :------- | :--------------------- |
| GitHub   | [github.md](github.md) |

他のサービスを使うときは、上の考え方を満たす設定を検討し、同じ形でファイルを追加する。
