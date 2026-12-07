---
name: cost-management
description: 利用中の AI ツール（Claude Code・Antigravity・GitHub Copilot）と契約形態に応じたトークン費用・プロンプトキャッシュ最適化ルール。AGENTS.repo.md の指定に応じて該当ツールのみ参照する。
metadata:
  version: "1.0.0"
---

# cost-management（ツール固有のコスト・キャッシュ管理）

`AGENTS.md` 1.2 章に基づき、利用ツールと契約形態に応じたトークン費用・プロンプトキャッシュ最適化ルールを定める。

## ツール別の手順

**`AGENTS.repo.md` に記載された利用ツール・契約形態に対応するファイルだけを読む**（コンテキストとトークンを節約するため、該当しないツールのファイルは読まない）。

| ツール・契約形態                               | 参照先                                                             |
| :--------------------------------------------- | :----------------------------------------------------------------- |
| Claude Code（直接契約 / Amazon Bedrock 経由）  | [references/cost-claude-code.md](references/cost-claude-code.md)   |
| Antigravity（Pro / Ultra）                     | [references/cost-antigravity.md](references/cost-antigravity.md)   |
| GitHub Copilot（Enterprise / AI Credits 従量制） | [references/cost-github-copilot.md](references/cost-github-copilot.md) |
