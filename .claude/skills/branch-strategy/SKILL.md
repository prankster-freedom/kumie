---
name: branch-strategy
description: Canary / Official 2 段階リリースのブランチ戦略（直線履歴、canary 検証と履歴整理・ツリー一致検証、main への FF 統合、release/v* リリース）と GitHub 設定。ブランチ運用・履歴整理・リポジトリ設定変更時に使用。
argument-hint: "[確認・設定する項目 / フェーズ]"
metadata:
  version: "1.0.0"
---

# branch-strategy（ブランチ戦略）

Canary リリースおよび Official リリースの 2 段階運用を前提としたブランチ戦略の考え方、AI エージェントが遵守する 4 フェーズの標準ワークフロー、およびそれを Git ホスティングサービスの設定で実現する方法を定める。リポジトリの設定の変更は、ユーザーの指示があるときだけ行い、適用後は設定値を読み直して結果を報告する。リポジトリごとの例外は `AGENTS.repo.md` に書く。

本スキルはブランチと履歴の操作だけを扱う。版番号・リリースノート・配布物の作り方は扱わない（それらを扱う手順から本スキルを参照する）。

対象: $ARGUMENTS

## 参照ファイル（必要時のみ開く）

| ファイル                                                                             | 内容                         |
| :----------------------------------------------------------------------------------- | :--------------------------- |
| [references/history-cleanup.md](references/history-cleanup.md)                       | Phase 2 の詳細（履歴整理、非対話実行パターン、ツリー完全一致検証、`main` 昇格前の総合チェック） |
| [github.md](github.md)                                                               | GitHub の設定と手順          |
| [canary-auto-merge.yml](canary-auto-merge.yml)・[self-approve.yml](self-approve.yml) | マージ用ワークフローのひな形 |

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
   - **PR 作成後の完了確認**: 非同期の CI・自動マージ・デプロイ監視は `AGENTS.md` 1.2（非同期処理の監視）に従う。

## 2. ブランチ構成とデプロイトリガー

| ブランチ名   | 役割 | 分岐元 / マージ先                                            | CI/CD デプロイ先・トリガー |
| :----------- | :--- | :----------------------------------------------------------- | :------------------------- |
| **`main`**   | 確定コードおよび Official リリースの基点 | 永続ブランチ（昇格元は `canary` と `release/vX.Y.Z` のみ） | `release/vX.Y.Z` からの PR が承認・マージ（またはタグ付与）されたら **Official URL** へデプロイ |
| **`canary`** | 次期バージョンのカナリー検証・統合用 | `main` から分岐 / 正式リリース時の履歴整理後に `main` へ `--ff-only` | `canary` に Push されたら **Canary リリース / Canary URL** へ自動デプロイ |
| **`release/vX.Y.Z`** | Official リリース準備用（ドキュメント・バージョン更新） | カナリー統合後の `main` から分岐 / PR 経由で `main` へマージ | PR 承認＆ `main` マージで **Official Release** 発動 |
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

ユーザーから正式リリース（または `main` 昇格）の指示を受け、Official リリースに進む機能が確定したら、[references/history-cleanup.md](references/history-cleanup.md) の手順で `canary` の履歴を整理する。要点は次のとおり。

1. 整理前に `ORIG_TREE`・`ORIG_HEAD` を記録する。
2. 非対話パターン（一時ブランチ＋`cherry-pick` を推奨）で Drop / Squash する。素の `git rebase -i` は使わない。
3. **【絶対ガードレール】** `git diff "$ORIG_TREE" canary --exit-code` が `0` であることを確かめる。差分が出たら `ORIG_HEAD` へ戻してやり直す。
4. `main` 昇格前の総合チェック（履歴品質、Issue / PR の起票・対応・紐付け漏れ、AI 署名・言及の非混入）をすべて通す。

### Phase 3: `main` への Fast-Forward 統合

履歴整理・差分ゼロ検証・「`main` 昇格前の総合チェック」が完了した `canary` を、マージコミットを作らずに `main` へそのまま反映する。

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

2. **オフィシャルバージョン向けの更新**: 版定義・`README.md`・リリースノートを Official バージョン（`vX.Y.Z`）に更新し（更新内容は本スキルの範囲外。対象ファイルは `AGENTS.repo.md` に従う）、1 つのクリーンなコミット（例: `chore(release): <単位名> vX.Y.Z`）として `origin` へ Push する。

   ```bash
   git commit -F <メッセージファイル>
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
