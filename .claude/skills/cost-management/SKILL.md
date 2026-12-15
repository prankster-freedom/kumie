---
name: cost-management
description: 利用中の AI ツール（Claude Code・Antigravity・GitHub Copilot）と契約形態に応じたトークン費用・プロンプトキャッシュ最適化ルール。AGENTS.repo.md の指定に応じて該当ツールのみ参照する。
metadata:
  version: "1.0.0"
  layer: process
---

# cost-management（ツール固有のコスト・キャッシュ管理）

`AGENTS.md` 1.2 章に基づき、利用ツールと契約形態に応じたトークン費用・プロンプトキャッシュ最適化ルールを定める。本スキルはツールの課金・キャッシュの性質だけを扱い、計画・引き継ぎの手順は書かない。

## 全ツール共通

- コストの主因は**入力トークン**（常時ルール・大量ファイル読込・長大ツール出力・肥大化した履歴）。読む範囲を絞り、5 ファイル以上の探索や大量ログ解析はサブエージェントに隔離する。
- 常時ロードされる要素（`AGENTS.md`、`AGENTS.repo.md`、スキルの `description`、不要な MCP サーバー）を小さく保つ。スキルは `SKILL.md` に手順の骨子だけを置き、詳細は `references/` 等に分けて必要時に読む。
- サブスク枠（Claude Pro/Max、Antigravity Pro/Ultra）は「5 時間ローリングウィンドウ＋週間上限」の構造を持つため、重い作業を分散する。一方、API キー・Bedrock 経由・GitHub Copilot（AI Credits 従量制）は**トークン従量課金**のため、キャッシュミスや無秩序な巨大出力の流し込みが直接金銭・クレジットコストに響く。

## ツール別の手順

**`AGENTS.repo.md` に記載された利用ツール・契約形態に対応するファイルだけを読む**（コンテキストとトークンを節約するため、該当しないツールのファイルは読まない）。

| ツール・契約形態                                 | 参照先                                                           |
| :----------------------------------------------- | :--------------------------------------------------------------- |
| Claude Code（直接契約 / Amazon Bedrock 経由）    | [references/cost-claude-code.md](references/cost-claude-code.md) |
| Antigravity（Pro / Ultra）                       | [references/cost-antigravity.md](references/cost-antigravity.md) |
| GitHub Copilot（Enterprise / AI Credits 従量制） | [references/cost-github-copilot.md](references/cost-github-copilot.md) |
