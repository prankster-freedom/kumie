# Phase 4: Official リリース準備と PR 作成（詳細）

`branch-strategy` スキル Phase 4 の詳細手順。`canary` が統合された `main` からリリースブランチを作成し、オフィシャル化のためのメタデータ更新を行って PR を作成する。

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
