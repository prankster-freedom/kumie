# 作業計画: Soratree v0.1.0 の GitHub Release 配布

- 対象リポジトリ: https://github.com/prankster-freedom/soratree
- 最終更新: 2026-12-04 02:10 JST
- 進め方の正: リポジトリの `AGENTS.md`・`AGENTS.repo.md`（作業前に必ず読む）、`.claude/skills/release/SKILL.md`、`doc/9.運用資料_リリース手順.md`

## 目的

npm 12 では `npm install -g github:prankster-freedom/soratree` が既定で拒否される（`EALLOWGIT`。URL 指定も `EALLOWREMOTE`）。このため、GitHub Release に配布ファイル `soratree-<版>.tgz` を付けて配布する。利用者はダウンロードしたファイルを `npm install -g` で入れる。最初の配布として `0.1.0` を公開する。

## ユーザーの確定方針

- 版は当面 `0.y.z` に保つ。`1.0.0`（正式リリース）にはしない。文書でも「正式リリース」と書かない。
- GitHub の **Immutable releases は有効にしない**。リポジトリの設定は変えない。
- 進め方は Lucivo（`prankster-freedom/Lucivo` の `.github/workflows/release.yml`、`doc/9.運用資料_リリース手順.md`）に倣う。
- コミットの名義は `prankster-freedom`。AI の署名やツール名への言及は入れない（`AGENTS.md` 1.13）。

## 完了したこと

- PR #3（`main` にマージ済み）で、次を入れた。
  - `release.yml`: `Self Approve` の完了、`main` の `package.json` の変更、手動実行で起動し、タグ `soratree-v<版>` がなければ次を行う。
    1. build id を埋め込んでビルドする。
    2. `.tgz` を作り、試しにインストールして版の表記を確かめる。
    3. 注釈付きタグを付ける。
    4. GitHub Release を公開する。
  - `tools/stamp-version.cjs`: `SORATREE_VERSION_OVERRIDE` の値を `dist/version.json` に書く。`soratree --version` がこれを表示する。
  - `tools/release-body.cjs`: Release の本文を作る。`release-notes.md` に該当版の節がなければ失敗する。
  - `prepare` スクリプトの削除: `npm pack` が埋め込みを消してしまうため。
  - Windows のロック取得の不具合の修正: 削除中のロックファイルを開くと `EPERM` になる問題。
  - 文書: README のインストール手順、`doc/9.運用資料_リリース手順.md`、`release-notes.md`・`release-notes.en.md`（見出しだけ）、`AGENTS.repo.md` 4 章。
- PR #4（`canary` → `main`。2026-12-04 02:04 JST 時点では CI 実行中）: `release.yml` の YAML の誤りを直すもの。`build id: …` を含む値を引用符で囲んでいなかった。CI が通れば `canary-auto-merge.yml` が自動で FF マージし、`canary` を削除する。

## 残作業

1. **PR #4 のマージを確認する**: https://github.com/prankster-freedom/soratree/pull/4
   - CI（`lint`・`test`・`test-windows`）が通ると、自動でマージされる。
   - マージ後、`main` への push で `.github/workflows/release.yml` の失敗の実行記録が新たに作られていないことを確かめる。
   - CI が失敗した場合は原因を直す。テストを外したり、スキップしたりしない。
2. **【承認】版とリリースノート案**: ユーザーの承認はまだ。下の「リリースノート案」をユーザーに示し、承認を得る。
3. **`release/v0.1.0` の PR を作る**: `main` から分岐し、コミット `chore(release): soratree v0.1.0` を 1 つ作る。変更するのは次のファイルだけ。
   - `package.json`・`package-lock.json`: 版は `0.1.0` のままなので、変更は不要の見込み。
   - `README.md`・`README.en.md`:
     - Version 表記を「`0.1.0`（初期開発版）」/「`0.1.0` (early development)」にする。
     - 「リリースノート」/「Release notes」の節を新たに作る。置き場所は「ライセンス」の前を想定。`release-notes.md` からのリンク先の見出し（`#リリースノート`・`#release-notes`）と一致させる。
     - その節に `### 0.1.0（2026-12-04）` を入れる。
   - `release-notes.md`・`release-notes.en.md`: `## 0.1.0（2026-12-04）` / `## 0.1.0 (2026-12-04)` の節を追加する。
   - Markdown の表を変えた場合は `node agents-support-tools/md-table-align/align-tables.cjs <ファイル>` で整える。
   - PR は `release/v0.1.0` から `main` へ出す。
4. **ユーザーが `/self-approve` とコメントする**: `main` へ FF マージされ、`Self Approve` の完了を受けて `release.yml` が動く。
5. **公開後の確認**（`doc/9.運用資料_リリース手順.md` 手順 4）:
   - Release の本文: インストール方法と、日英のリリースノートが載っている。
   - 配布ファイル: `soratree-0.1.0.tgz` の 1 つだけが付いている。
   - インストール: ダウンロードして `npm install -g ./soratree-0.1.0.tgz` を実行すると、`soratree --version` が `0.1.0 (build id: <run_id>)` を表示する。
6. **報告**: ユーザー（Windows 環境）に、PowerShell でのインストール手順を伝える。

## リリースノート案（日本語・未承認）

```markdown
## 0.1.0（2026-12-04）

- feat: `soratree init` 1 回で、ベアリポジトリとパーシャルクローンを組み合わせた軽量な作業環境を作れるようにしました
- feat: Worktree ごとに見せるフォルダをスパースチェックアウトで絞れるようにしました。ファイル数と推定トークン数を事前に確認でき、対象外になる未コミット変更は検知して止めます（退避も選べます）
- feat: 作業主体（Claude Code・Antigravity・Copilot など）、タスク、状態、メモを Worktree に紐づけ、エージェント自身が CLI で状態を申告できるようにしました
- feat: Git 管理外の共有掲示板、Orphan ブランチの閲覧、ブランチ名からのリモート作業の推測で、エージェント間の非同期のやり取りを支えるようにしました
- feat: 3 ペインのローカル Web UI（`soratree ui`）で、Worktree 一覧・作業状況・詳細を一望できるようにしました
- feat: GitHub Release の配布ファイルからインストールできるようにし、`soratree --version` にビルド番号を表示するようにしました
- fix: Windows でコマンドを同時に実行したときに、ロックの取得が失敗することがある不具合を修正しました
```

英語版は同じ内容を訳す。

## 注意点

- **自動マージで動くもの・動かないもの**: `self-approve.yml`・`canary-auto-merge.yml` は Actions のトークンで `main` を更新する。この更新では push を起点にしたワークフローは起動しない。リリースは `Self Approve` の完了だけを起点にしている。`Canary Auto Merge` ではリリースしない。
- **`main` の `0.1.0` にはまだタグがない**: `main` の `package.json` を人が直接 push すると、`release.yml` が動く。その場合も `release-notes.md` に `0.1.0` の節がなければ、タグを作る前に失敗する（安全側）。
- **ファイルの書き方**: 作成・編集はエディタ系ツールで行う。コミットメッセージと PR 本文はファイルに書いて渡す（`AGENTS.repo.md` 3 章）。
- **E2E の実行**: Chromium の場所は環境変数 `SORATREE_E2E_CHROMIUM` で指定できる。
- **残っているブランチ**: `feature/Claude-Code-soratree-mvp`・`claude/awesome-newton-zyzhws`・`feature/Claude-Code-release-workflow` が残っている。削除はユーザーが GitHub の画面で行う予定。前の環境ではエージェントによる削除が拒否された。
