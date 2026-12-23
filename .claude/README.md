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
    ├── docs-diagrams.md      # 技術文書・図表ガイド（必要時のみ参照）
    ├── models.md             # モデルの区分と具体的なモデル名の対応（AGENTS.md 1.2）
    ├── settings.json         # チーム共有の Claude Code 設定
    ├── ui-ux.md              # UI・UX・デザインガイド（必要時のみ参照）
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
        ├── skill-refactor/               # ルール・スキル改定時の構造の最適化
        ├── structurizr/                  # Structurizr / C4 参照ガイド
        ├── swe1/ swe2/ swe3/ test/       # ソフトウェア開発工程
        ├── visual-design-style-director/ # /visual-design-style-director
        └── work-planning/                # 作業計画・引き継ぎ・非同期監視
```

- 各スキルはディレクトリ単位で `SKILL.md` を必須とし、詳細リファレンス・ひな形・素材は同ディレクトリ配下（`references/`, `assets/`, `template.md` 等）に分離してオンデマンド読み込みする（Progressive Disclosure）。`SKILL.md` には毎回必要な手順の骨子と「参照ファイル」の表だけを置き、特定の場面でしか使わない詳細は分ける。

## 粒度と依存の向き

トークン消費と保守性のため、規則は次の粒度で置く（`AGENTS.md` 2 章）。

| 置き場所                  | 読み込み               | 置くもの                                               |
| :------------------------ | :--------------------- | :----------------------------------------------------- |
| `AGENTS.md`               | 常時（全ツール・全リポジトリ共通） | 全作業に共通する原則と、詳細の置き場所へのポインタ |
| `AGENTS.repo.md`          | 常時（リポジトリ固有） | 共通の標準に対する具体値・例外と、詳細文書へのポインタ |
| `.claude/*.md`（領域別）  | 該当作業時のみ         | UI・UX や技術文書・図表など特定領域の工程・スキル案内  |
| スキルの `description`    | 常時                   | 自動呼び出しの判断に必要な用途だけ                     |
| スキルの `SKILL.md`       | 呼び出し時             | その作業で毎回使う手順の骨子                           |
| スキルの `references/` 等 | 必要時                 | 特定の場面でだけ使う詳細・例・ひな形                   |

スキルの層と依存の向きは次のとおり。矢印は「参照してよい向き」を示し、逆向きの参照と循環は作らない。工程・手順どうしは片方向に限り参照してよい。

```mermaid
flowchart LR
  R["原則<br/>AGENTS.md・AGENTS.repo.md"]
  P["進め方<br/>modern-dev-style・work-planning・cost-management"]
  W["工程・手順<br/>swe1〜swe3・test・dtp・cr・doc・commit・release・branch-strategy・pi・skill-refactor・knowledge-intake・devenv・devtools-update"]
  K["知識<br/>markdown・mermaid・plantuml・structurizr・control-system-documentation・design-craft・color-image・visual-design-style-director・devtools"]
  W --> P
  W --> K
  P --> R
  W --> R
  K --> R
```

- 各スキルの層は `SKILL.md` の frontmatter の `metadata.layer`（`process`＝進め方、`workflow`＝工程・手順、`knowledge`＝知識）を正とし、向きの違反・循環・サイズ・リンク切れは `agents-support-tools/skill-lint/` で検査する。ルール・スキルの改定時の整理の手順は `skill-refactor` スキル。
- 進め方の中は `modern-dev-style` → `work-planning` → `cost-management`、知識の中は `visual-design-style-director` → `design-craft` → `color-image`（`visual-design-style-director` → `color-image` も可）、`mermaid` → `control-system-documentation` の片方向とする。
- 工程・手順どうしでは、`cr` が各工程を呼び出し、`release` が `branch-strategy`・`commit` を使う。工程から変更要求の起票へ戻るときは `AGENTS.md` 2 章を経由し、`cr` を直接参照しない。
- 下の層（進め方・知識）が工程の名前に触れる必要がある場合は「呼び出し元の作業」「手順の範囲外」などと書き、スキル名で参照しない。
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
| doc              | 可   | ドキュメントの整合確認・修正、格納先・ID 体系の定義                            | 2.0.0 |
| knowledge-intake | 可   | 分割共有される書籍・ノウハウの受け取り・保管・テキスト/SVG 化とスキル反映      | 1.0.0 |
| pi               | 不可 | プロセス改善（振り返り・改定案提示・反映）                                     | 2.0.0 |
| skill-refactor   | 可   | ルール・スキルの改定指示に続けて全体の構造を最適化し、同期・コミットまで行う   | 1.0.0 |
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

| スキル                       | 説明                                                                       | 版    |
| :--------------------------- | :------------------------------------------------------------------------- | :---- |
| cost-management              | ツール・契約形態に応じたトークン費用・プロンプトキャッシュ最適化           | 1.0.0 |
| modern-dev-style             | アジャイル・MVP 開発スタイル（承認・工程順序・Issue/PR）                   | 1.0.0 |
| work-planning                | 状態遷移（作業・監視漏れ防止）、作業計画の 4 点セット、停止ライン、永続化、引き継ぎ、非同期監視 | 1.0.0 |
| devtools                     | 開発ツールの一覧管理、承認の範囲、ツール別の確認・導入・更新手順           | 1.0.0 |
| markdown                     | GFM 執筆時の典型的な注意点（見出し・コードブロック・表と整形・エスケープ） | 1.0.0 |
| mermaid                      | Mermaid 図表作成時の構文エラー回避と視認性の注意点                         | 1.0.0 |
| plantuml                     | PlantUML 作成時の構文エラー回避と設計記法の注意点                          | 1.0.0 |
| control-system-documentation | 制御系ブロック線図の慣例的なお作法（SVG 既定・Mermaid 簡易図近似）         | 1.0.0 |
| structurizr                  | Structurizr（C4 モデル）と DSL 公式一次情報の参照指針・要点                | 1.0.0 |
| design-craft                 | 伝わるデザインの考え方と 7 つ道具（要件整理・6 ステップ・要素設計）        | 1.0.0 |
| color-image                  | 伝えたい感情・イメージから配色を導く方法と配色見本                         | 1.0.0 |
| visual-design-style-director | スタイル選定とデザイン指示書・画像生成プロンプトの作成                     | 1.0.0 |

### frontmatter キー

| キー                       | 用途                                                                     |
| :------------------------- | :----------------------------------------------------------------------- |
| `name`                     | スキル名（ディレクトリ名と一致）                                         |
| `description`              | 自動呼び出しの判断材料（常時読込のため 100〜150 字程度で簡潔に）         |
| `argument-hint`            | `/name` 入力時の引数ヒント（本文では `$ARGUMENTS` で参照）               |
| `allowed-tools`            | 承認なしで使えるツール（Claude Code 用）                                 |
| `disable-model-invocation` | `true` で自動呼び出しを禁止し明示呼び出しのみにする                      |
| `metadata.version`         | スキルの版番号（SemVer 2.0.0。詳細は `AGENTS.md` 1.10 / `release`）      |
| `metadata.layer`           | スキルの層（`process` / `workflow` / `knowledge`。「粒度と依存の向き」） |

## リリースノート

各スキルの 2.0.0 は SemVer・Conventional Commits を導入し複数リポジトリ共有を始めた版である（それ以前は `git log` 参照）。

### 全スキル共通

#### 未リリース

- doc: `work-planning` スキルにエージェントの 7 状態遷移と終了ゲート・ターン終了前セルフチェック（`0 章`・`references/state-machine.md`）を追加し、5 章へ `gh run watch` 完了通知優先・返り値確認の方針を統合する（`AGENTS.md` 1.2 にも状態遷移の案内を追記）
- doc: 脆弱性・重大バグ対応およびサポート範囲ポリシー（N-2 標準）を反映し、`release` に `maintenance-policy.md`（メジャーアップグレードとの分離・既存系列へのパッチ提供・破壊的変更を伴う例外時のセキュリティアドバイザリ明記・N-2 サポート範囲と CI 自動化前提）と `standard-setup.md` の過去系列リリース指針、`commit` に `references/backport-commit.md`（チェリーピック可能な `fix` 分離・例外時の `fix!` 明記・`cherry-pick -x` 規約）、`branch-strategy` に `references/maintenance-branch.md`（時限メンテナンスブランチ `maintenance/vX.Y` の運用）を追加する。あわせて `test/SKILL.md` の品質ガイドラインを `references/quality-guidelines.md` へ分離する
- doc: `AGENTS.md` 1.1 に、ユーザーへの応答・各種ドキュメント・PR・コミットメッセージは想定読者と目的に応じた必要十分な記載のみとする原則を加える
- doc: `visual-design-style-director` のミニマリズムに「細部（仕上げ）の実装要点」（見出し・数字だけ字形の違うフリー書体に替える、実在ウェイトの読み込み、`palt` と行頭括弧、字の大小の逆転防止、小さな部品の仕上げ、灰の階調を増やさず差し色を 1 つ置く、2 倍ゲラでの点検）を加える
- doc: `visual-design-style-director` のミニマリズムに「骨格（レイアウト）の実装要点」（非対称の 2 段と吊り下げ索引、右と下を空ける、余白の比、文字の大小差、箱を作らない段、表紙の左下起点、寂しいときの見直し方、応答）を加え、7 項目めを置く対象に引き算型のスタイルを加える。`dtp` の校正チェックリストに、引き算型のスタイルを装飾なしの既定表示とも並べて見分けられるかの観点を加える
- doc: `visual-design-style-director` の Bento Grid に「骨格（レイアウト）の実装要点」（固定トラックと単位、主役 1 つの左上固定、穴を出さない割付、余白 1 値、全要素のセル化、入れ子角丸とトレー／セルの明暗、段階的な畳み方）を加え、レイアウト様式のスタイルは 7 項目めとして骨格を定義する規則と、表皮だけでなく骨格でもスタイルを出したかの点検項目を加える。`dtp` の校正チェックリストに、スタイル間で骨格が違うか（配色を無視しても見分けられるか）の観点を加える
- doc: `AGENTS.md` 2 章から UI・UX・デザイン（`dtp` の工程展開、`design-craft`・`color-image`・`visual-design-style-director`）および技術文書・図表（`markdown`・`mermaid`・`plantuml`・`control-system-documentation`・`structurizr`）の個別スキル列挙を外し、必要時のみ参照する領域別ガイド（`.claude/ui-ux.md`・`.claude/docs-diagrams.md`）へ分離する
- doc: `modern-dev-style` 3 章に、変更のたびにトレーサビリティを辿って影響するテストを洗い出し、期待結果・判定基準が成り立つかを実装・テストの実行前に確かめる規則を加え、`test` スキルに影響分析の手順（洗い出し・分類）、影響するテストを先に部分実行してから全体の回帰テストを行う順序、長いテストの途中の失敗に即座に着手する規則を加える。`work-planning` 5 章に、長い処理の途中の失敗も検知して知らせを受け、検知時と見込み超過時に報告する規則と、監視の仕組み自体のエラーも異常として監視を止めて報告する規則を加える
- doc: `release` スキルの Canary の版に「同じ刻みの中での再ビルド」の規則（同じ版のタグがあれば次の刻みまで待って版を付け直す。旧リリースを消してもタグは残す）を加え、ひな形 `canary-release.yml` に実装する
- doc: `commit` スキルの名義の確認に、名義をコマンドごとの `-c` ではなくリポジトリの設定で固定する規則（`rebase` 等がコミッターを上書きするため）と、push 前に範囲内の Author / Committer を確かめる手順を加える
- doc: `test` スキルに、不合格を「既存の失敗」「環境由来」で済ませず実測値と仕様から「ソフトウェアの修正」か「テストシナリオの修正」かを決めて対策する規則と、しきい値の両側を確かめるテストの入力に余裕（目安 10% 以上）を持たせる規則を加える
- doc: `knowledge-intake` の画像形式を JXL 既定（SVG・WebP は適切な場合のみ）に改め、人向けの見本画像集の決まり（定義と分けて置く、実例の調査、3 枚程度、パブリックドメインとオリジナルの使い分け、見本から定義の文章へ戻す）を 4.1 節に加える
- doc: スタイル選定とデザイン指示書・画像生成プロンプトを作る知識スキル `visual-design-style-director` を追加し、`AGENTS.md` 2 章と `dtp` から参照する（各カテゴリファイルから人向けの見本集 `references/samples/` へリンクする）
- doc: ルール・スキルの改定を指示されたら、続けて全体の構造を最適化し同期・コミットまで行う `skill-refactor` スキルと、構成の検査スクリプト `agents-support-tools/skill-lint/` を追加し、各スキルに `metadata.layer` を付ける
- doc: `AGENTS.md` を原則とポインタに絞り、計画・引き継ぎ・監視の手順を `work-planning` スキルへ、トークン費用の共通事項を `cost-management` スキルへ移す
- doc: スキルを進め方・工程・知識の 3 層に分け、参照の循環（`release`↔`branch-strategy`、`design-craft`↔`color-image`、`devtools`↔`devtools-update`、`test`・`dtp`↔`cr` など）と下の層から上の層への参照を解消する
- doc: 大きなスキル（`release`・`branch-strategy`・`doc`・`commit`・`swe2`）の場面限定の詳細を `references/` 等へ分け（`release` の置き場所とリリースノート形式は `notes-standard.md`、`branch-strategy` の Phase 4 は `references/official-release.md`）、表の書き方を `doc` から `markdown` へ移す。長すぎる `release`・`structurizr` の `description` を短くする
- doc: `release` スキルの Canary を版付きタグ `<単位名>-canary-v<版>` の方式（Immutable Releases 対応）に統一し、ひな形の `gh --jq` への `--arg` 指定の誤りを直す

#### 2.0.0（2026-10-28）

- doc!: 原則は `AGENTS.md`、スキルは `.claude/skills/` だけに書くこととし、全 AI ツールで共用する
- doc!: cr・release・control-system-documentation を追加し、各スキルを改訂する

### cr

#### 1.1.0（2026-11-13）

- doc: 変更要求（CR）を GitHub Issue に適切な Type とラベルを付与して起票・追跡するフローに改定する
