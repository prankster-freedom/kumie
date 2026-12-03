---
name: devtools-update
description: ローカル開発ツール（Node.js・npm・gcloud・gh・uv）とプロジェクトの Playwright の版・導入方法を確認し、更新計画の承認後に更新する。明示指示時のみ使用。
disable-model-invocation: true
argument-hint: "[node | npm | gcloud | gh | uv | playwright ...]（省略時はすべて）"
metadata:
  version: "1.0.0"
---

# devtools-update（開発ツールの更新）

ローカル PC の開発ツールと作業プロジェクトの Playwright を確認し、承認を得てから更新する。

対象: $ARGUMENTS（省略時は下表のすべて）

| 対象       | ツール                             | 版の確認                                |
| :--------- | :--------------------------------- | :-------------------------------------- |
| node       | Node.js                            | `node -v`                               |
| npm        | npm                                | `npm -v`                                |
| gcloud     | Google Cloud SDK                   | `gcloud version`                        |
| gh         | GitHub CLI                         | `gh --version`                          |
| uv         | uv                                 | `uv --version`                          |
| playwright | Playwright（パッケージ＋ブラウザ） | `npx --no-install playwright --version` |

- **安全原則**: 承認を得るまでは確認コマンドのみ実行する。確認に使うコマンドは本スキルおよび [references/tools.md](references/tools.md) 記載のものに限る（`winget upgrade --id <ID>` 等は確認ではなく更新を実行するため禁止）。
- **ツール別詳細**: 対象ツールの確認・更新コマンドと OS 別注意点は **[references/tools.md](references/tools.md)** を参照する。

## 手順

1. **現状の確認**: 対象ごとに現在の版、実行ファイルパス（Windows: `Get-Command`、macOS/Linux: `command -v`）、インストール方法（下表）、更新可能な版（同メジャー最新・全体最新、プレリリース除外）を調べる。あわせて「プロジェクト内の版の記述の同期」対象を確認する。
2. **【承認】更新計画の提示**: 対象ごとに「現在版 / 同メジャー最新 / 全体最新 / 計画版 / コマンド / 注意点（UAC・プロセス停止・非互換・プロジェクト同期）」を表で提示し承認を得る。更新不要は「最新」と明記。
3. **更新の実行**: 承認対象のみ **`Node.js → npm → gcloud → gh → uv → Playwright`** の順に更新する（npm は Node 同梱、Playwright は npm 導入のため順序固定）。1 つ失敗したら止めて原因見立てを報告し判断を仰ぐ。
4. **結果の確認と報告**: 新しいシェルで版を確認し（PATH 反映のため）、更新前後の版を表で報告する。

## インストール方法の判別

判別できない場合は推測で更新せずユーザーに確認する。

| 判別の手がかり                                            | インストール方法                     |
| :-------------------------------------------------------- | :----------------------------------- |
| `winget list --id <ID>` に表示され、版が `Unknown` でない | winget                               |
| `brew list <名前>` に表示される                           | Homebrew                             |
| パスに `nvm`・`volta`・`fnm`・`.nvm` を含む（Node.js）    | 版管理ツール                         |
| 上記に当たらない                                          | 公式インストーラー・アーカイブの展開 |

## プロジェクト内の版の記述の同期

手順 2 の更新計画と同時に確認・承認を得て同期する（リポジトリ固有方針は `AGENTS.repo.md` 優先）。

| 対象           | 調べる場所                               | 同期のしかた              |
| :------------- | :--------------------------------------- | :------------------------ |
| node           | `.github/workflows/` の `node-version`、`.nvmrc`/`.node-version`、`engines`、`Dockerfile`、`AGENTS.repo.md` 等 | メジャー上げ時は CI・文書を 1 PR で統一更新。同メジャー内は固定記述なければ不要 |
| npm            | `packageManager`・`engines`、`package-lock.json` 差分 | 更新後 `npm install` で lockfile 意図外差分を確認。メジャー上げ時は CI 側 `npm ci` 確認 |
| playwright     | `package.json`・`package-lock.json`      | 手編集せず `npm install --save-dev --save-exact playwright@<版>` で同時更新 |
| gcloud・gh・uv | CI・ドキュメント・スクリプト内の版の記述 | Grep で検索し、あれば同期 |

- npm 12 以降は `postinstall` 等のスクリプトが既定無効。esbuild 等が必要な場合はビルド・テストで確認し `npm install-scripts approve <パッケージ>` で許可。
- 同期によるリポジトリ変更はツール更新とは別作業とし、コミットはユーザー指示時のみ行う。

## 対象外

- npm グローバルパッケージ（npm 以外）、gcloud 以外の Google Cloud ツール、Playwright 以外のプロジェクト依存パッケージ。
