---
title: Soratree — 人間と AI エージェントのための Git Worktree オーケストレーター
description: ベアリポジトリ・パーシャルクローン・スパースチェックアウトで軽量な Worktree を作り、人間と複数の AI エージェントの並行開発を 3 ペイン UI で一望するスタンドアロンアプリ。
tags: ["Soratree", "Git", "Worktree", "AI エージェント", "スパースチェックアウト"]
---

# Soratree（ソラツリー）

- **Version**: `0.0.0`（開発開始前）
- **Language**: 日本語 | [English](README.en.md)

> 最小のコンテキストで、人間と AI の並行開発を軽やかにする Worktree オーケストレーター。
> （Lightweight Git worktrees for humans and AI agents.）

Soratree は、中身が空っぽ（`--bare`）で軽やかな構造と、必要なディレクトリだけを切り出すスパースチェックアウトを直感的な UI に統合し、ローカルからクラウドまで広がる Worktree を 1 つの視界に収めるスタンドアロンアプリです。

## 状況

リポジトリのひな型のみを用意した段階です。実装・仕様書は未着手で、技術スタックも未確定です（[AGENTS.repo.md](AGENTS.repo.md) 1 章）。

## 構想

| 要素                                          | 役割                                                             |
| :-------------------------------------------- | :--------------------------------------------------------------- |
| ベアリポジトリ（`.bare`）＋パーシャルクローン | Blob を持たない軽量な幹。無数の Worktree を支える                |
| スパースチェックアウト（Cone モード）         | 必要なディレクトリだけを切り出し、エージェントのコンテキストノイズを減らす |
| Worktree 単位の作業分離                       | 複数のエージェントと人間が Git ロック競合なしで並行作業する      |
| `.shared-board` ＆ Orphan ブランチ            | エージェントと人間が非同期にコンテキスト・引き継ぎメモを共有する |
| 3 ペイン UI                                   | どの Worktree で・誰が・どの Issue を進めているかを一望する      |

名称の由来・ブランド方針は [doc/0.DTP/product-name-concept.md](doc/0.DTP/product-name-concept.md) を参照してください。

## リポジトリの構成

```text
.
├── AGENTS.md            # 全 AI エージェント共通の原則（唯一の定義元）
├── AGENTS.repo.md       # 本リポジトリ固有の規則・例外
├── CLAUDE.md            # Claude Code 向けの入口
├── .claude/             # スキル（作業別の手順）と Claude Code 設定
├── .agent/              # Antigravity 向けの入口
├── .github/             # GitHub Copilot 向けの入口、Issue テンプレート
├── agents-support-tools/# スキル実行用の補助スクリプト
└── doc/                 # 設計・仕様ドキュメント
```

AI エージェントで作業する場合は、まず [AGENTS.md](AGENTS.md) と [AGENTS.repo.md](AGENTS.repo.md) を読んでください。スキルの一覧は [.claude/README.md](.claude/README.md) にあります。

## ライセンス

[MIT License](LICENSE)

## セキュリティ

脆弱性の報告方法は [SECURITY.md](SECURITY.md) を参照してください。
