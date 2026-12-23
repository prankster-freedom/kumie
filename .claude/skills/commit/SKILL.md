---
name: commit
description: ブランチ・PR・差分確認、Conventional Commits 1.0.0 準拠のコミット分割・実行、セルフレビューを行う（push は指示時のみ）。ユーザーから git commit を明示的に指示されたときに使用。
argument-hint: "[対象パスや補足指示]"
allowed-tools: Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git branch:*)
metadata:
  version: "2.0.0"
  layer: workflow
---

# commit

ユーザーからコミットの指示があった場合にのみ、この手順を実行する。コミットの指示がコミット実施の承認を兼ねるため、本スキルに【承認】の工程はない。ユーザーの承認を待たずにコミットまで進める。ただし **push はユーザーから push の指示を受けたときのみ** 行う（`AGENTS.md` 1.2「作業結果の永続化」と `AGENTS.repo.md` の例外を除く）。

補足指示: $ARGUMENTS

## 現在の状態

- ブランチ: !`git branch --show-current`
- 変更ファイル:

!`git status --short`

## 手順

1. **ブランチ, Pull Request, GitHub Issue の確認**
   既に feature ブランチをチェックアウトしているかどうかや Pull Request が作成済みかどうか、関連する GitHub Issue が存在するかを確認する（例: `git branch -a`、`gh pr list`、`gh issue list`）。
   確認結果に応じて対応する。
   - feature ブランチ上の場合: 現在の差分がそのブランチの目的に沿うかを判断し、沿うならそのままコミットへ進む。
   - main などのデフォルトブランチ上の場合、または差分がブランチの目的と明らかに異なる場合: コミット前にブランチの作成・切り替えをユーザーに問い合わせる。
   - PR の作成は push を伴うため、ユーザーから指示があるときのみ行う。PR を作った後、または説明文を変えた後は、説明文を読み直し、AI の署名（ツールが自動で付けたものを含む）がないかを確かめる。付いていれば消す（`AGENTS.md` 1.7）。
   - ブランチを新しく作るときは、下記「ブランチ規則」に従って命名する。
2. `git status`, `git diff` で変更内容を確認する。コミットすべきでないもの（秘密情報、一時ファイル、壊れた参照など）を見つけた場合は、コミットせずにユーザーへ報告する。
3. **署名の名義の確認**: コミットする前に、`git config user.name` と `git config user.email` が、ユーザー本人の名義になっているかを確かめる（`AGENTS.md` 1.7）。
   - AI・ボットの名義（例: `Claude`、`noreply@anthropic.com`、`*[bot]`）や、作業環境の既定の名義になっている場合は、コミットしない。ユーザーに名義（名前とメールアドレス。公開してよいもの）を確かめてから、そのリポジトリに `git config user.name` / `user.email` で設定する。
   - 作業環境が新しくなったとき（クラウドの作業環境の作り直しなど）は、設定が消えていることがあるため、毎回確かめる。
   - 名義はコマンドごとの指定（`git -c user.name=… commit`）で済ませず、リポジトリの設定で固定する。`rebase`・`cherry-pick`・`commit --amend` はコミットを作り直し、そのときの設定の名義でコミッターを上書きするため、`commit` だけに指定すると後の `rebase` で既定の名義に戻る。
   - push の前に、push する範囲（例: `git log --format='%h %an <%ae> / %cn <%ce>' origin/<ブランチ>..HEAD`）の Author と Committer がすべてユーザー名義であることを確かめる。
   - 作業環境が書き込みのたびに署名を付け直し、エージェント側で消せない場合は、その PR や Issue をユーザーに報告し、ユーザーが手で消す。
4. 変更をコミット単位に分割し、下記「コミットメッセージ規約」に従って `git commit` を実行する。
5. 作成したコミットをレビューする（`git log`, `git show --stat` など）。
   - 観点: 分割単位（1 コミット 1 単位。脆弱性・重大なバグ修正が機能追加や破壊的変更と分離され、バックポート可能な粒度になっているか）、規約準拠、型と版の対応、対象ファイルの過不足、参照切れ、Author / Committer のユーザー名義
   - 問題があれば、未 push のコミットに限り `git commit --amend` や `reset` 等で修正する。push 済みのコミットは書き換えずユーザーに相談する。
6. 結果（コミット ID・メッセージ・対象ファイル・レビューで直した点）を報告する。push は指示時のみ行う。

## ブランチ規則

- **main への反映は必ず PR 承認を経る。** 手元から `main` へ直接 commit・push・マージしない。マージコミットと Squash merge は禁止。
- **Canary・メンテナンスブランチの運用は `branch-strategy` スキルに従う**（Canary 運用時は `feature/*` / `fix/*` を `canary` へ統合し `main` 直接 PR 禁止。既存サポート系列へのバックポートは `maintenance/vX.Y` へ `cherry-pick -x`）。
- タグは反映後の `main`（または `maintenance/vX.Y`）上のコミットに付ける。
- feature ブランチは `feature/<変更内容>`（ケバブケース。フィーチャー単位は `feature/<feature名>/<CR番号または変更内容>`）。例外は `AGENTS.repo.md` に従う。
- **feature ブランチの履歴書き換えと集約**: 関係者と整合が取れていれば feature ブランチ上で履歴を書き換えてよい。PR 発行時（Canary 運用時は `canary` → `main` 昇格前）に試行錯誤や微修正を適切に集約してよい。

## コミットメッセージ規約

例は [references/examples.md](references/examples.md)、脆弱性・重大なバグ修正の分離とバックポート用チェリーピック規約は [references/backport-commit.md](references/backport-commit.md)。

- **Conventional Commits 1.0.0 に従うこと（必須）**
- 形式: `[<チケット番号>] <型>[任意のスコープ]: <タイトル>`。必要なら空行のあと本文・フッター（チケットがない場合は番号を付けない）
- Markdown ファイルの変更は例外として型を常に `doc` にする（`doc` は版を上げない、`AGENTS.md` 1.10。リリースコミット `chore(release): …` は対象外）。Markdown 以外は下表の型を使う
- リポジトリ固有の例外は `AGENTS.repo.md` を優先する
- 型はリリース時の版の上げ方（`AGENTS.md` 1.10）に合わせて選ぶ

  | 型                                                  | 使う変更                                                                             | 版    |
  | :-------------------------------------------------- | :----------------------------------------------------------------------------------- | :---- |
  | `feat`                                              | 機能・手順・節・内容の追加                                                           | MINOR |
  | `fix`                                               | 誤り・誤字・リンク切れの修正                                                         | PATCH |
  | `feat!` / `fix!`、またはフッター `BREAKING CHANGE:` | 従来の使い方・手順と互換がなくなる変更（手順・禁止事項の変更、ファイルや節の削除等） | MAJOR |
  | `docs` / `style` / `refactor` / `chore` / `test` / `ci` / `build` / `perf` | 単位の内容に影響しない変更（単位外 README 一覧更新、書式整理等） | 上げない |

- スコープは変更した単位名（例: `swe1`, `sample-app`）。単位に属さない変更は短い名詞（例: `claude`, `gitignore`）
- 原則 1 コミット 1 単位。型が異なる変更（例: `feat` と `fix`）は可能な限り分割する
- **脆弱性・重大なバグ修正の分離**: 次期メジャーアップグレードや機能追加・破壊的変更と同じコミットに混ぜず、既存サポート系列へそのままチェリーピックできる独立した `fix` コミットにする。やむを得ず破壊的変更を伴う場合は `fix!` / `BREAKING CHANGE:` を使い、理由と影響範囲を本文・フッターに明記する（[references/backport-commit.md](references/backport-commit.md)）
- **共有ファイルの変更は独立したコミットにする**: 共有ファイル（`AGENTS.md` 4 章）の変更は、`AGENTS.repo.md` を含む他ファイルと混ぜない（他リポジトリへ cherry-pick しやすくするため）
- 版番号はコミットでは変えない（リリース時に上げる）
- タイトル・本文は日本語。タイトルはリリースノートに載る短い要約とし、末尾に句点「。」や実装詳細の羅列・全角括弧の補足を詰め込まない（詳細・経緯・根拠は本文へ）
- 署名・名義・AI 言及禁止は `AGENTS.md` 1.7、PR 本文の `Closes #<Issue番号>` は `modern-dev-style` スキル 5 章に従う
