---
title: .claude フォルダの説明
description: AI エージェント共通のスキル（.claude/skills）と原則（AGENTS.md / CLAUDE.md）の構成と使い方。
tags: ["Claude Code", "Cursor", "GitHub Copilot", "Antigravity", "AGENTS.md", "CLAUDE.md", "skills"]
---

# .claude フォルダの説明

AI エージェント向け設定の構成と各スキルの役割を説明する。常時原則は `AGENTS.md`、作業別手順・専門知識は `.claude/skills/` に定義し、全 AI ツールで共用する（`AGENTS.md` 3 章）。

## フォルダ構成

```text
<repo>/
├── AGENTS.md                 # 最重要原則（全 AI ツール共通・唯一の定義元）
├── AGENTS.repo.md            # リポジトリ固有の規則・例外（共有しない）
├── CLAUDE.md                 # Claude Code 向けの入口
├── agents-support-tools/     # スキル実行用補助スクリプト
├── .github/                  # GitHub Copilot 向けの入口
├── .agent/                   # Antigravity 向けの入口（rules/agents.md, skills.json）
└── .claude/
    ├── README.md             # 本ファイル
    ├── models.md             # モデルの区分と具体的なモデル名の対応（AGENTS.md 1.2）
    ├── settings.json         # チーム共有の Claude Code 設定
    ├── hooks/                # Claude Code フックスクリプト
    └── skills/
        ├── branch-strategy/              # /branch-strategy
        ├── color-image/                  # /color-image
        ├── commit/                       # /commit
        ├── control-system-documentation/ # 制御系ブロック線図のお作法
        ├── cost-management/              # ツール別のコスト・キャッシュ管理
        ├── cr/                           # /cr
        ├── design-craft/                 # /design-craft
        ├── devenv/                       # /devenv
        ├── devtools/                     # 開発ツールの管理と導入・更新手順
        ├── devtools-update/              # /devtools-update
        ├── doc/                          # /doc
        ├── dtp/                          # /dtp
        ├── knowledge-intake/             # /knowledge-intake
        ├── markdown/                     # GFM 執筆の注意点
        ├── mermaid/                      # Mermaid 記法の注意点
        ├── modern-dev-style/             # アジャイル・MVP 開発スタイル
        ├── pi/                           # /pi
        ├── plantuml/                     # PlantUML 記法の注意点
        ├── release/                      # /release
        ├── structurizr/                  # Structurizr / C4 参照ガイド
        ├── swe1/ swe2/ swe3/ test/       # ソフトウェア開発工程
        └── visual-design-style-director/ # /visual-design-style-director
```

- 各スキルはディレクトリ単位で `SKILL.md` を必須とし、詳細リファレンス・ひな形・素材は同ディレクトリ配下（`references/`, `assets/`, `template.md` 等）に分離してオンデマンド読み込みする（Progressive Disclosure）。
- `settings.local.json` は個人環境設定のため git 管理外（`.claude/.gitignore`）。

## 承認工程の書き方

`modern-dev-style` スキル 1 章に従い、承認が必要な工程（方針・構成・計画確定、成果物完了、削除・上書き前）には **【承認】** を付ける。調査・確認のみには付けない。承認工程のないスキルは本文に明記する。

## skills 一覧

チャットで `/スキル名` と入力すると明示的に呼び出せる。`disable-model-invocation: true` がないスキルは `description` がタスクに合致したとき自動参照される。

### 手順系

| スキル           | 自動 | 説明                                                                           | 版    |
| :--------------- | :--- | :----------------------------------------------------------------------------- | :---- |
| branch-strategy  | 可   | Canary / Official 2 段階リリース対応のブランチ戦略と GitHub 設定（ひな形付き） | 1.0.0 |
| commit           | 可   | Conventional Commits 準拠のコミット分割・実行・セルフレビュー（承認工程なし）  | 2.0.0 |
| cr               | 可   | 変更要求（CR）の分析、GitHub Issue 起票・分類、影響工程からの対応と追跡        | 1.1.0 |
| devenv           | 不可 | ローカル開発サーバー（npm）の起動・再起動・停止（承認工程なし）                | 2.0.0 |
| devtools-update  | 不可 | リポジトリのツール一覧に挙げた開発ツールの確認・導入・更新の実行               | 1.0.0 |
| doc              | 可   | ドキュメントの整合確認・修正、格納先・表整形・ID 体系の定義                    | 2.0.0 |
| knowledge-intake | 可   | 分割共有される書籍・ノウハウの受け取り・保管・テキスト/SVG 化とスキル反映      | 1.0.0 |
| pi               | 不可 | プロセス改善（振り返り・改定案提示・反映）                                     | 2.0.0 |
| release          | 不可 | 版番号決定・更新、リリースノート記載、リリース PR と公開確認                   | 2.0.0 |

### ソフトウェア開発の工程（`dtp → swe1 → swe2 → swe3 → test → dtp → commit`）

| スキル | 自動 | 説明                                                                        | 版    |
| :----- | :--- | :-------------------------------------------------------------------------- | :---- |
| dtp    | 可   | デザイン設計（仕様・ラフ・素材管理）と `test` 完了後のデザイン校正          | 1.0.0 |
| swe1   | 可   | 工程 1（SWE.1）: ソフトウェア要求分析（全体 SRS・個別 feature 要求仕様書）  | 2.0.0 |
| swe2   | 可   | 工程 2（SWE.2）: アーキテクチャ設計（ADS・SwcRS）・依存版管理・ブランチ作成 | 2.0.0 |
| swe3   | 可   | 工程 3（SWE.3）: 詳細設計と実装（ソースコード・必要時の Design Notes）      | 2.0.0 |
| test   | 可   | 工程 4: テスト仕様書作成・実施・結果記録（ひな形付き）                      | 2.0.0 |

### 知識系（タスクに応じて自動参照）

| スキル                       | 説明                                                                 | 版    |
| :--------------------------- | :------------------------------------------------------------------- | :---- |
| cost-management              | ツール・契約形態に応じたトークン費用・プロンプトキャッシュ最適化     | 1.0.0 |
| modern-dev-style             | アジャイル・MVP 開発スタイル（承認・工程順序・Issue/PR）             | 1.0.0 |
| devtools                     | 開発ツールの一覧管理、承認の範囲、ツール別の確認・導入・更新手順     | 1.0.0 |
| markdown                     | GFM 執筆時の典型的な注意点（見出し・コードブロック・表・エスケープ） | 1.0.0 |
| mermaid                      | Mermaid 図表作成時の構文エラー回避と視認性の注意点                   | 1.0.0 |
| plantuml                     | PlantUML 作成時の構文エラー回避と設計記法の注意点                    | 1.0.0 |
| control-system-documentation | 制御系ブロック線図の慣例的なお作法（SVG 既定・Mermaid 簡易図近似）   | 1.0.0 |
| structurizr                  | Structurizr（C4 モデル）と DSL 公式一次情報の参照指針・要点          | 1.0.0 |
| design-craft                 | 伝わるデザインの考え方と 7 つ道具（要件整理・6 ステップ・要素設計）  | 1.0.0 |
| color-image                  | 伝えたい感情・イメージから配色を導く方法と配色見本                   | 1.0.0 |
| visual-design-style-director | スタイル選定とデザイン指示書・画像生成プロンプトの作成               | 1.0.0 |

### frontmatter キー

| キー                       | 用途                                                               |
| :------------------------- | :----------------------------------------------------------------- |
| `name`                     | スキル名（ディレクトリ名と一致）                                   |
| `description`              | 自動呼び出しの判断材料（常時読込のため 100〜150 字程度で簡潔に）   |
| `argument-hint`            | `/name` 入力時の引数ヒント（本文では `$ARGUMENTS` で参照）         |
| `allowed-tools`            | 承認なしで使えるツール（Claude Code 用）                           |
| `disable-model-invocation` | `true` で自動呼び出しを禁止し明示呼び出しのみにする                |
| `metadata.version`         | スキルの版番号（SemVer 2.0.0。詳細は `AGENTS.md` 1.10 / `release`） |

## リリースノート

各スキルの 2.0.0 は SemVer・Conventional Commits を導入し複数リポジトリ共有を始めた版である（それ以前は `git log` 参照）。

### 全スキル共通

#### 2.0.0（2026-10-28）

- doc!: 原則は `AGENTS.md`、スキルは `.claude/skills/` だけに書くこととし、全 AI ツールで共用する
- doc!: cr・release・control-system-documentation を追加し、各スキルを改訂する

### cr

#### 1.1.0（2026-11-13）

- doc: 変更要求（CR）を GitHub Issue に適切な Type とラベルを付与して起票・追跡するフローに改定する
