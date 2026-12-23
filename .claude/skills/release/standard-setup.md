# リリースの標準構成

ソフトウェアを配布するリポジトリにおいて、**`AGENTS.repo.md` で個別指定がない場合の標準（既定値）**とする。ワークフローを追加・変更するときもこれに従う。単位名・配布ファイルの中身・ビルドコマンド・後方互換の例外などの具体値のみを、`AGENTS.repo.md` とそこから参照する設計書・運用資料に書く。リリース作業そのものの手順は [SKILL.md](SKILL.md) に置く。

## 1. 版の表記・注入・更新確認

版番号・表示・識別子（`build id`）・環境変数による版注入・手動更新確認のチャネル分離は [versioning.md](versioning.md) に従う（要点: 正式版は人が決めた `X.Y.Z`、Canary は CI が日時から決める単調増加整数 `X.Y.P`。正式版と Canary はアプリの名称を分け、版表記は CI 環境変数 `<単位名大文字>_VERSION_OVERRIDE` で注入しソースにコミットしない。`run_number` は使わない）。版の算出は [version.cjs](version.cjs)（ひな形。リポジトリの `tools/version.cjs` へ写す）で行い、ワークフローに式を書かない。CI はビルドの後に、成果物が表示する版が埋め込んだ表記と一致することを確かめる。

## 2. 配布形式とストア公開

| 区分   | 置き場所とタグ                                                        | 配布ファイル名 |
| :----- | :-------------------------------------------------------------------- | :------------- |
| 正式版 | GitHub Release。注釈付きタグ `<単位名>-v<版>`（注釈に表示の版を書く） | `<単位名>[-<種別・対象>]-<版>.<形式>` |
| Canary | プレリリース。版付きタグ `<単位名>-canary-v<版>` で新規作成し、古い Canary のプレリリースを削除して最新 1 件に保つ | `<単位名>-canary[-<種別・対象>]-<版>.<形式>` |

- `<種別・対象>`（例: `cli`、`windows-x64`）は、複数の配布物や対象 OS を区別するときだけ付ける（[versioning.md](versioning.md) 2 章）。
- Canary のプレリリースは常に最新の 1 件だけを残し、「Latest」にしない（古い検証用ビルドとの取り違えと、正式版の案内への影響を防ぐため）。
- Canary のタグを版付きにするのは、Immutable Releases が有効な環境では削除したリリースのタグ名を再利用できず、固定タグ `<単位名>-canary` の作り直しが失敗するため（Immutable Releases の有無によらず同じ方式で動く）。
- ストア（VS Code Marketplace・Open VSX 等）へは、正式版と Canary を別のアプリ（拡張 ID `<単位名>` と `<単位名>-canary`）として出す。VS Code 拡張の Canary 包装・Trusted Publishing（OIDC）・ストア再公開・初回準備の標準は [vscode-publishing.md](vscode-publishing.md) に従う。
- **Immutable releases は、版が 1.0.0 に達してから適用する**（初期開発の間は、Release の作り直しや配布ファイルの差し替えができる状態を保つため）。
- **過去系列（N-2）のパッチリリース**: メンテナンスブランチ（`maintenance/vX.Y`）から発行する過去系列のパッチリリースは、GitHub Release で「Latest」を最新系列から奪わない（`gh release create --latest=false`）。また、`canary-release.yml` や本番 Web デプロイ（`deploy.yml`）を古い系列で上書きしない（[maintenance-policy.md](maintenance-policy.md)）。

## 3. ワークフロー

| ファイル                | 役割                      |
| :---------------------- | :------------------------ |
| `ci.yml`                | PR の検証（必須チェック） |
| `canary-auto-merge.yml` | 所有者の `canary` → `main` 昇格 PR（非 Draft）のみを CI 通過後に fast-forward で統合する（[ひな形](../branch-strategy/canary-auto-merge.yml)） |
| `self-approve.yml`      | `/self-approve` で PR を fast-forward する（[ひな形](../branch-strategy/self-approve.yml)） |
| `release.yml`           | `main`（および N-2 メンテナンス運用時は `maintenance/v*`）の版に対応するタグがなければ、正式版の配布物を 1 回のビルドで作り、タグ・Release を作る（[ひな形](release.yml)） |
| `canary-release.yml`    | `canary` への push と正式版の公開の後に、Canary の配布物を 1 回のビルドで作り、版付きタグのプレリリースを作って古い Canary を削除する（[ひな形](canary-release.yml)） |
| `deploy.yml`            | Web 版を持つリポジトリのみ。上の 2 つが置いた Web 版のアーティファクトを組み合わせて公開する（自分ではビルドしない） |

## 4. ビルド・デプロイ・リリースの流れ

```mermaid
flowchart LR
  pr["PR"] --> ci["ci.yml<br/>lint・test"]
  ci --> merge["canary-auto-merge.yml<br/>self-approve.yml"]
  push["canary への push"] --> cr["canary-release.yml<br/>Canary の配布物"]
  merge -- "release/* の反映" --> rel["release.yml<br/>正式版の配布物"]
  rel -- "新規タグ作成時のみ main から" --> cr
  rel --> dep["deploy.yml<br/>Web 版の公開"]
  cr --> dep
```

1. **1 チャネル 1 ビルド**: 配布物を作るのは `release.yml`（正式版）と `canary-release.yml`（Canary）だけとし、そのチャネルの配布物（ZIP・Web 版・VS Code 拡張等）を 1 回の実行でまとめて作る。同じ版・同じ `build id` を埋め込むため（[versioning.md](versioning.md) 4 章）。
2. **公開はビルドしない（`deploy.yml` の標準）**: `deploy.yml` は、起動元ワークフローで「Web 版アーティファクトの保存」ステップが成功したときだけ起動し、GitHub Artifacts API から期限内の正式版アーティファクト（公開用 URL 用）と Canary アーティファクト（テスト用 URL 用）を取得して合成・公開する。保存期限が切れていたときだけ、公開用 URL は最新タグの注釈本文から版表記を復元してタグから再ビルドし、テスト用 URL は `main` から再ビルドして警告を出す（再ビルドすると `build id` が配布物とずれるため）。
3. **正式版の後の Canary と空振り抑止**: `release.yml` が**実際に新しいタグと GitHub Release を作成したときだけ**、`canary-release.yml` が `main` から Canary を作る（タグ作成済みでスキップ終了した `Release` 実行では `canary-release.yml` も `deploy.yml` も動かさない。また、次期版向けの未統合コミットを持つ `canary` ブランチが進行中のときは `main` で上書きしない）。
4. **ビルド前の確認とリリース本文の標準（`tools/release-body.cjs`）**:
   - 標準引数は正式版が `<版> <タグ> <owner/repo> <出力先>`、Canary が末尾に `--canary <表示の版> <コミット>`。
   - 正式版は `release-notes.md`（必須）と `release-notes.en.md`（任意）から見出し `## <版>` の節を取り出し、「英語の配布物案内（GitHub 自動生成の `Source code (zip / tar.gz)` ではなく添付の配布物を使う注意書きを含む）＋英語節＋`---`＋日本語の配布物案内＋日本語節」の順に並べる。日本語の節が見つからなければ終了コード 1 でビルドの前に止める。
   - Canary は検証用ビルドである旨・表示の版・コミット SHA・配布物の案内・新しい Canary の公開時に古いプレリリースが削除される旨を英日で出力する。
5. **ビルド後の確認**: 成果物が表示する版が、埋め込んだ表記と一致することを確かめる。
6. **公開の順序と失敗**: GitHub Release を作ってから、アーティファクトを置き、最後にストアへ出す。ストアへの公開で版が既にあれば、黙って飛ばさず失敗させる（`--skip-duplicate` や恒久的な `continue-on-error` を使わない）。複数ストアへの独立試行、後続ワークフローの巻き添え防止、およびストア公開のみ失敗したときの既存配布物による再公開は [vscode-publishing.md](vscode-publishing.md) 2 章に従う。
7. **取り消し**: `canary-release.yml` は続けて起動されたら古い実行を取り消す（最新だけを置く）。`release.yml` と `deploy.yml` は取り消さない。

## 5. 必須チェック名

必須チェックのジョブ名は `lint`（BOM・ゼロ幅文字・制御文字の検出）と `test`（型検査・ビルド・テスト）とする。マージ用のワークフローがこの名前を参照するため、変えない。
