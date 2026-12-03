---
title: Soratree 要求仕様 エージェント管理とコミュニケーション・ハブ（AGT・BRD）
description: Worktree の割り当てメタデータ、エージェントからの状態申告と文脈取得、リモート作業の推測、共有掲示板と Orphan ブランチの機能要求。
tags: ["Soratree", "SRS", "AGT", "BRD"]
---

# 要求仕様: エージェント管理とコミュニケーション・ハブ（AGT・BRD）

全体は [1.SRS.md](../../1.SRS.md) を参照。

## 1. AGT: エージェント・メタデータ

### FR-030 割り当てメタデータ

Worktree ごとに次を保存する（`.soratree/metadata.json`、NFR-006）。

| 属性        | 値                                                                                         |
| :---------- | :----------------------------------------------------------------------------------------- |
| assignee    | `human`・`claude-code`・`antigravity`・`copilot`・`cursor`・`custom:<名前>`                |
| environment | `local`・`remote`                                                                          |
| task        | Issue/PR 番号（`#12`）または URL。GitHub のリポジトリなら番号から URL を組み立てて表示する |
| status      | `active`・`review`（確認待ち）・`blocked`・`idle`                                          |
| note        | 指示概要・引き継ぎメモ（自由文）                                                           |
| updatedAt   | 最終更新日時（自動）                                                                       |

- `soratree assign <name> [--assignee ..] [--env ..] [--task ..] [--status ..] [--note ..]` で更新する。

### FR-031 エージェントからの状態申告

- Worktree の中で `soratree status set <status> [--note ..]` を実行すると、カレントディレクトリから自分の Worktree を特定して更新する（名前の指定は不要）。
- `soratree status` で自分の割り当てを表示する。
- **背景・根拠**: エージェントは GUI を操作できない。人間が手で状態を入力する運用では情報がすぐ古くなり、可視化（PP-004）が成り立たない。

### FR-032 作業文脈の提供

- Worktree 作成時と、割り当て・スパース対象の変更時に、Worktree のルートへ文脈ファイル `.soratree-context.md` を生成する。内容は次のとおり。
  - Worktree 名・ブランチ・担当・タスク（URL）・状態・メモ
  - 見えているディレクトリ（スパース対象）と、それ以外は意図的に除外されていること
  - 共有掲示板の絶対パスと、状態申告・掲示板の CLI コマンド例
- 文脈ファイルは `.bare/info/exclude` に登録し、コミットされないようにする。
- `soratree context [name] [--json]` で同じ内容を出力する。
- **背景・根拠**: エージェントに渡す前提情報を毎回人間が書くと、漏れや食い違いが起きる。ファイルにしておけば、エージェントへの指示は「`.soratree-context.md` を読んでから作業して」の一言で済む。

### FR-033 リモート作業の推測表示

- `origin` のリモートブランチのうち、ローカルの Worktree でチェックアウトされていないものについて、ブランチ名の接頭辞から作業主体を推測して「Remote Worktrees」として表示する（`soratree remote`）。

| 接頭辞（大文字小文字を区別しない）           | 推測する作業主体 |
| :------------------------------------------- | :--------------- |
| `claude/`、`feature/claude-code-`            | claude-code      |
| `antigravity/`、`gemini/`、`feature/gemini-` | antigravity      |
| `copilot/`                                   | copilot          |
| `cursor/`                                    | cursor           |

- 表示項目: ブランチ名、推測した作業主体、最新コミットの日時と件名。

### FR-034 機械可読な出力

- 参照系のコマンド（`list`・`status`・`context`・`remote`・`sparse tree`・`board list`・`projects` 等）は `--json` で JSON を出力する。エラーも `--json` 時は `{"error": {...}}` で返す。

## 2. BRD: コミュニケーション・ハブ

### FR-040 共有掲示板の閲覧・投稿

- `.shared-board/` 配下の Markdown・テキストファイルを一覧（更新日時順）・閲覧・新規作成・追記できる（`soratree board list|show|post|append`）。
- 追記時は日時と投稿者（担当名）の見出しを自動で付ける。
- `.shared-board/` は Git 管理外のローカルフォルダとする。Orphan ブランチ（FR-042）とは別の手段として扱い、相互の同期は後のフェーズとする。
- **背景・根拠**: オリジナルの要求では、Issue/PR、リモートの Orphan ブランチ、ローカルの共有フォルダ（Git 管理外）を別々のチャネルとして挙げている。ローカルの即時性と、リモートの共有範囲は性質が異なるため、ひとつにまとめない。

### FR-041 掲示板への到達手段

- 既定では、文脈ファイル（FR-032）に掲示板の絶対パスを書き、`soratree board` コマンドで読み書きする。リンクは作らない。
- macOS・Linux で `--link-board` を指定したときだけ、Worktree のルートに `.shared-board` へのシンボリックリンクを作る（`.bare/info/exclude` に登録済みのため、コミットされない）。
- Windows ではシンボリックリンク・ジャンクションを作らない。`--link-board` は警告して無視する。
- **背景・根拠**: Windows のシンボリックリンクは開発者モードか管理者権限が必要で、ジャンクションは削除やツールの扱いで事故が起きやすく、利用者が望まない。リンクがなくても、絶対パスと CLI で同じ情報に到達できる。

### FR-042 Orphan ブランチの閲覧

- `origin` のブランチのうち、既定ブランチと共通の祖先を持たないものを Orphan ブランチとして一覧する（`soratree orphan list`）。
- `soratree orphan show <branch> [path]` で、ファイル一覧または内容を `git show` で表示する。Worktree は作らない。
- 閲覧したファイルの中身だけが取得される（パーシャルクローンの遅延取得）。
