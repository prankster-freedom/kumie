# VS Code 拡張の包装・ストア公開の標準

VS Code 拡張を配布し、VS Code Marketplace・Open VSX へ公開するリポジトリの標準を定める（`AGENTS.repo.md` で個別指定がない場合の既定）。版の規則は [versioning.md](versioning.md)、全体の流れは [standard-setup.md](standard-setup.md) に従う。

## 1. 正式版と Canary の包装

- 版の定義はリポジトリ本体の `package.json` の `version` のみを正とし、拡張用サブフォルダの `package.json` の `version` は包装スクリプトでビルド時に自動注入する（`release/v<版>` PR で書き換えるファイルを増やさないため）。
- Canary（`--canary`）は正式版と別の拡張として包装する。
  - **拡張 ID（`name`）**: `<単位名>-canary`（`publisher` は正式版と同じ）。
  - **表示名（`displayName`）**: 末尾に ` Canary` を付ける（Marketplace は拡張名だけでなく表示名も一意性を求めるため）。
  - **Preview バッジ**: manifest に `"preview": true` を付け、通常の公開（`--pre-release` なし）のまま Marketplace と VS Code 拡張一覧に公式の `Preview` バッジを表示させる。
  - **誤導入・同時有効化の防止**: `description` と同梱 `README.md` の冒頭に「検証用の Canary 版であり、普段の利用には正式版を使うこと・正式版と同時に有効にしないこと」を日英で自動挿入する。
  - **競合時の警告と中断**: Canary の拡張は `activate()` の冒頭（コマンドやビューを登録する前）で正式版の拡張 ID（末尾 `-canary` を除いた ID）が有効かを `vscode.extensions.getExtension()` で調べ、有効なら警告を出してそのまま処理を中断（早期 `return`）し、正式版側のコマンド登録を妨げない。

## 2. Trusted Publishing（OIDC）による公開と失敗時の扱い

- **長期トークン（Secrets）の不使用**: VS Code Marketplace（`vsce publish --oidc`）・Open VSX（`ovsx publish --trusted-publishing`）とも、GitHub Actions の OIDC（ジョブまたはワークフローに `permissions: id-token: write`）で短命トークンを取得して公開する。リポジトリの Secrets に長期の PAT（`VSCE_PAT`・`OVSX_PAT`）は置かない。
  - 背景: Azure DevOps のグローバル PAT 廃止および長期トークン漏洩時のサプライチェーンリスクを防ぐため。
- **失敗の顕在化と独立試行**:
  - 版の重複や設定不備を握り潰さないよう、`--skip-duplicate` も恒久的な `continue-on-error: true` も使わない。
  - 2 つのストアへ直列で出すステップでは、2 つ目のステップに `if: ${{ !cancelled() && ... }}` を付け、片方のストアが一時障害で失敗しても他方の公開を試みる。
  - 後続の `deploy.yml` や `canary-release.yml` は、ワークフロー全体の `conclusion` ではなく前段の「GitHub Release 作成」や「Web 版アーティファクト保存」ステップの `conclusion == 'success'` を見て起動させ、ストア側の未設定・一時障害に巻き込まれないようにする。
- **ストア公開のみ失敗したときの再公開**:
  - 正式版で GitHub Release は作成済みだが片方のストア公開だけ失敗した場合、タグが既に存在するため通常の再実行ではスキップされ、また再ビルドすると `build id`（`run_id`）がずれる。
  - `release.yml` の `workflow_dispatch` に既存タグと対象ストア（`both` / `marketplace` / `openvsx`）の入力を用意し、GitHub Release に添付済みの `.vsix`（同一 `build id`）を取得して再ビルドなしで OIDC 公開だけをやり直す。

## 3. 初回準備（リポジトリ・拡張ごとに 1 回だけ）

Publisher ID・リポジトリ名・ワークフローファイル名の具体値は `AGENTS.repo.md` または運用資料に書く。初回準備が済むまでの間はストア公開ステップだけが失敗になり、GitHub Release（および Pages）は公開される。

1. **VS Code Marketplace**:
   - [Visual Studio Marketplace の管理画面](https://marketplace.visualstudio.com/manage) で対象の publisher を開き、**Trusted Publishing** > **Create** から次の 2 つの方針を登録する（Environment を設けない場合は空欄）。
     - 正式版（`<単位名>`）用: Repository owner、Repository、Workflow `release.yml`
     - Canary（`<単位名>-canary`）用: Repository owner、Repository、Workflow `canary-release.yml`
   - 初回の公開が CI から通らない場合は、初回の GitHub Release に添付された `.vsix` を管理画面から 1 回手動アップロードして拡張を作成し、次の版から CI 公開を確認する。
2. **Open VSX**:
   - [open-vsx.org](https://open-vsx.org/) にログインして Publisher Agreement に同意し、Marketplace と同じ名前の namespace を作成する（`npx ovsx create-namespace <publisher> -p <一時トークン>`）。
   - **前提制約**: Open VSX の Trusted Publisher は**拡張ごとに 1 件ずつ登録**する仕様であり、**少なくとも 1 つの有効な版が公開済みでない拡張には登録できない（未作成の拡張への登録は拒否される）**。
   - そのため、新設の拡張（`<単位名>` および `<単位名>-canary` のうち未公開のもの）は、先に手元から初回の `.vsix` を一時トークンで 1 回だけ公開して拡張を作成する（`npx ovsx publish <.vsix> -p <一時トークン>`）。
   - 両拡張が作成された状態で、Open VSX の Settings > Trusted Publishers から、`<publisher>.<単位名>` に `release.yml` を、`<publisher>.<単位名>-canary` に `canary-release.yml` をそれぞれ登録する。一時トークンは直後に失効させ、Secrets には保存しない。
