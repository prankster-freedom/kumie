---
name: structurizr
description: Structurizr（C4 モデル）および Structurizr DSL の仕様確認・パーサー拡張・ビュー解決・スタイル/テーマ実装・サンプル作成を行うための知識スキル。公式一次情報（structurizr.com / docs.structurizr.com / github.com/structurizr/structurizr）を状況に応じて参照し、推測ではなく一次仕様に基づいて設計・実装・検証する。
argument-hint: "[確認・実装したい Structurizr DSL 構文や機能]"
metadata:
  version: "1.0.0"
---

# structurizr（Structurizr / C4 モデル公式仕様参照ガイド）

Structurizr DSL の仕様確認・実装・サンプル執筆において、推測に頼らず公式一次情報を参照し、各プロジェクトの設計原則と整合させるための指針を定める（単体での承認工程なし。仕様変更・実装時は `swe1`〜`test` の手順に従う）。

対象: $ARGUMENTS

## 1. 公式情報源と参照原則

構文・意味論・エッジケースに迷いがある場合は記憶や推測で実装せず、以下の公式一次情報で裏付けを取る（`AGENTS.md` 1.1）。

| 知りたいこと                                      | 参照先 URL                                               |
| :------------------------------------------------ | :------------------------------------------------------- |
| 製品概要・C4 モデルとの対応                       | `https://structurizr.com`                                |
| 公式ドキュメント総合                              | `https://docs.structurizr.com/`                          |
| DSL 言語リファレンス（キーワード・引数・子要素）  | `https://docs.structurizr.com/dsl/language`              |
| 基本規則・コメント・`!const` / `!var`・文字列展開 | `https://docs.structurizr.com/dsl/basics`                |
| 識別子スコープ（`flat` / `hierarchical`）         | `https://docs.structurizr.com/dsl/identifiers`           |
| 式フィルタ（`include` / `exclude`）               | `https://docs.structurizr.com/dsl/expressions`           |
| 暗黙的関係（Implied Relationships）               | `https://docs.structurizr.com/dsl/implied-relationships` |
| チュートリアル・クックブック（実例集）            | `https://docs.structurizr.com/dsl/tutorial` / `https://docs.structurizr.com/dsl/cookbook` |
| テーマ仕様（`theme` / `themes`）                  | `https://docs.structurizr.com/dsl/cookbook/themes/` / `https://docs.structurizr.com/server/diagrams/themes` |
| ソースコード・Issue・最新仕様                     | `https://github.com/structurizr/structurizr`             |

- **公式仕様との差分を設計書に明記する**: プロジェクト固有の制約（オフライン制約、段階的対応、セキュリティ制約等）により公式仕様と異なる挙動をとる箇所は、要求仕様書・設計書に背景と根拠を明記する。
- **サンプル DSL は公式標準構文に準拠させる**: 独自方言を入れず、公式 Structurizr（local / playground / CLI）でも通る構文にする。

## 2. 公式 DSL 仕様の要点

### 基本規則（Basics）
- キーワードは大文字小文字を区別しない（例: `softwareSystem` / `softwaresystem`、`autoLayout` / `autolayout`）。
- 空白を含まないトークンは `"..."` を省略可。省略可能な前方引数を飛ばすときは `""` をプレースホルダに使う。
- コメントは `// ...`、`# ...`、`/* ... */` の 3 種類（`#HEX` カラー値との区別に注意）。
- 定数・変数: `!const <name> <value>`（エイリアス `!constant`）、再定義可能な `!var <name> <value>`（名前文字種 `a-zA-Z0-9-_`）。定義済みの `${NAME}` を展開し、未定義はそのまま残す。

### 識別子スコープ（Identifiers）
- 既定は `!identifiers flat`（全要素でグローバル一意）。
- `!identifiers hierarchical` 指定時、要素の識別子は親要素でドット修飾される（例: `sysA.api` と `sysB.api` は重複なし）。
- **`group` は階層識別子に含まれない**（`!identifiers hierarchical does not apply to groups`）。

### テーマとスタイルのカスケード順（Themes & Styles）
- `theme` / `themes` がベースとして適用され、ワークスペース内の `styles { ... }` が後勝ちで上書きする。
- 標準タグ: `person`（`Element`, `Person`）、`softwareSystem`（`Element`, `Software System`）、`container`（`Element`, `Container`）、`component`（`Element`, `Component`）、関係（`Relationship`）。

