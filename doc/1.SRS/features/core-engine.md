---
title: Soratree 要求仕様 コアエンジン（REPO・WT・SPC）
description: リポジトリ初期化、Worktree 管理、スパースチェックアウトの詳細な機能要求と背景・根拠。
tags: ["Soratree", "SRS", "REPO", "WT", "SPC"]
---

# 要求仕様: コアエンジン（REPO・WT・SPC）

全体は [1.SRS.md](../../1.SRS.md) を参照。

## 1. プロジェクトのディレクトリ構成

```text
<project-root>/
├── .git            # ファイル。gitdir: ./.bare（ルートでも git コマンドが動くように）
├── .bare/          # ベアリポジトリ本体
├── .shared-board/  # ローカル共有掲示板（Git 管理外）
├── .soratree/      # Soratree のメタデータ・設定・キャッシュ
└── worktrees/      # 各作業環境（wt-<名前>/）
```

## 2. REPO: リポジトリ管理

### FR-001 プロジェクト初期化

- `soratree init <url> [dir]` で次を行う。
  1. `git clone --bare --filter=blob:none <url> <dir>/.bare`
  2. `remote.origin.fetch` に `+refs/heads/*:refs/remotes/origin/*` を設定してフェッチする。
  3. `.shared-board/`・`.soratree/`・`worktrees/` とルートの `.git` ファイルを作る。
  4. `.bare/info/exclude` に Soratree が Worktree に置くファイル（文脈ファイル、掲示板リンク）を登録する。
  5. プロジェクトを登録簿（FR-002）に追加する。
- 既に `.bare` があるディレクトリを指定したときは、クローンせずに 2〜5 だけを行う（既存プロジェクトの取り込み）。
- **背景・根拠**: ベアクローンの既定ではリモートブランチを追跡しないため、2 の設定がないと `git fetch` で `origin/*` が更新されない。ルートの `.git` ファイルは、利用者がプロジェクトのルートで `git` を打ったときにも同じリポジトリを指すようにするため。

### FR-002 プロジェクトの登録と一覧

- 登録簿は利用者のホーム（`~/.soratree/projects.json`、環境変数 `SORATREE_HOME` で変更可）に置き、プロジェクトのパスと表示名を持つ。
- `soratree projects` で一覧、`soratree projects add <dir>` / `remove <dir>` で登録・解除する。
- CLI は登録簿を使わなくても、カレントディレクトリから上位へ `.bare` を探してプロジェクトを特定できる（`--root` で明示も可）。

### FR-003 フェッチ

- `soratree fetch` で `git fetch --prune origin` を行う。Worktree 作成（FR-011）とリモート作業の推測（FR-033）の前に使う。

## 3. WT: Worktree 管理

### FR-010 Worktree 一覧と Git 状態

各 Worktree について次を取得する（`soratree list`）。

| 項目           | 内容                                                                 |
| :------------- | :------------------------------------------------------------------- |
| 名前・パス     | `worktrees/` 配下のディレクトリ名と絶対パス                          |
| ブランチ       | チェックアウト中のブランチ（detached の場合はコミット）              |
| 未コミット変更 | 変更・未追跡ファイルの数                                             |
| Push 待ち      | 上流ブランチより先行しているコミット数（上流がなければ未設定と示す） |
| 最終更新       | 最新コミットの日時とメタデータの更新日時の新しい方                   |
| スパース対象   | Cone モードの対象ディレクトリ一覧（スパースでなければ「全体」）      |
| 割り当て       | FR-030 のメタデータ                                                  |

- `worktrees/` 以外に作られた Worktree も一覧に含める（Soratree 外で作られたものを見落とさないため）。

### FR-011 Worktree 作成

- `soratree add <name> [--branch <b>] [--base <ref>] [--sparse <dir,...>] [--assignee ..] [--task ..] [--note ..] [--link-board]`
- ブランチの決め方:
  - `--branch` のローカルブランチがあればそれを使う。
  - なければ `origin/<branch>` を追跡する新しいローカルブランチを作る。
  - どちらもなければ `--base`（既定はリモートの既定ブランチ）から新しいブランチを作る。
  - `--branch` を省略したときは `<name>` をブランチ名とする。
- 手順: `git worktree add --no-checkout` → （対象があれば）`git sparse-checkout set --cone` → `git checkout` → メタデータ保存 → 文脈ファイル生成（FR-032）→（指定時）掲示板リンク作成（FR-041）。
- 途中で失敗したときは、作りかけの Worktree を取り除いてから失敗を報告する。
- **背景・根拠**: `--no-checkout` で作ってからスパースを設定することで、対象外のファイルを一度も書き出さず、その中身（Blob）も取得しない（NFR-002）。

### FR-012 Worktree 削除

- `soratree remove <name> [--force]`。未コミット変更があれば `--force` なしでは削除しない（NFR-005）。削除時はメタデータも消す。

## 4. SPC: スパースチェックアウト

### FR-020 ディレクトリツリー取得

- `git ls-tree -d -r --name-only <ref>` でディレクトリ一覧を得る。パーシャルクローン（`blob:none`）でもツリーオブジェクトは手元にあるため、通信もファイルの中身の取得も発生しない。
- 対象の ref は、Worktree の HEAD、または作成前ならベースのブランチ。

### FR-021 ファイル数・サイズ・トークン推定

- **ファイル数**: `git ls-tree -r --name-only <ref>` から各ディレクトリ配下の数を集計する（正確な値）。
- **サイズ**: 次の順で求め、どの方法で得た値かを画面に示す。
  1. GitHub のリポジトリなら、GitHub API のツリー取得（`recursive=1`）が返すファイルサイズを使う（`gh` CLI があり、認証済みの場合）。結果はコミットごとにキャッシュする。
  2. それ以外は、チェックアウト済みのファイルだけ実サイズを測り、未取得部分は「不明」とする。
- **推定トークン**: サイズ（バイト）÷ 4 を目安とする（言語やモデルで変わるため「推定」と明記する）。
- **背景・根拠**: `git ls-tree -l` や `git cat-file` でサイズを得ると、パーシャルクローンでは未取得の中身をすべてダウンロードし、通信量削減（PP-001）を損なう。採らなかった案: サイズ取得のために Blob を取得する案（上記の理由）。

### FR-022 スパース適用

- `soratree sparse set <name> <dir...>` で `git sparse-checkout set --cone <dir...>` を実行する。`soratree sparse disable <name>` で全体に戻す。`soratree sparse list <name>` で現在の対象を表示する。
- Cone モードでは、ルート直下のファイルは常にチェックアウトされる（Git の仕様）。画面と出力でその旨を示す。

### FR-023 未コミット変更の保護

- 適用前に `git status` を調べ、新しい対象の外になるパスに変更・未追跡ファイルがあれば、適用を止めて該当パスを返す（終了コードは 0 以外）。
- `--stash` を指定すると、それらを `git stash push --include-untracked` で退避してから適用する。`--force` を指定すると確認せずに適用する（Git が残したファイルはそのまま残る）。
- **背景・根拠**: Git は変更のあるファイルを対象外にしても警告して残すだけで、利用者は気付きにくい。気付かないまま作業が分断されるのを防ぐ。
