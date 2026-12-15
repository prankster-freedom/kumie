---
name: mermaid
description: Mermaid 図表（flowchart・sequenceDiagram・classDiagram 等）作成時の典型的な構文エラー回避と描画品質の注意点。Mermaid を含む文書作成・修正時に参照する。
metadata:
  version: "1.0.0"
  layer: knowledge
---

# mermaid（Mermaid 記法の典型的な注意点）

Mermaid 図表の構文エラーや表示崩れを防ぐための典型的な注意点を定める（単体での承認工程なし）。

## 1. ノード ID とラベル（最頻出エラー）

- **ノード ID は ASCII 英数字・`_`・`-` のみ**とし、日本語や記号を直接 ID に使わない。
- **ラベルに括弧・記号を含む場合は必ずダブルクォートで囲む**: `()`, `[]`, `{}`, `:`, `/`, `<br/>`, 全角記号を含むラベルは `nodeA["処理 (非同期)"]` のように `"..."` で囲む。囲まないとパーサーが図形指定や構文と誤認する。
- **予約語を単独ノード ID にしない**: 特に小文字の `end` は `subgraph` 終端と衝突するため、`endNode["終了"]` のように別名にする。

## 2. subgraph・エッジラベル

- `subgraph` に日本語や記号を使う場合は `subgraph sg1["表示タイトル"]` 形式で英数字 ID を併記し、対応する `end` の閉じ忘れを防ぐ。
- エッジラベル `-->|ラベル|` 内に `|` や `"` を直接入れない。ラベルが長い場合は `<br/>` で明示的に折り返し、矢印との重なりを避ける。

## 3. 図種別の注意点

- **sequenceDiagram**: `participant` / `actor` は `participant A as "表示名"` でエイリアス定義する。`activate` / `deactivate` および `alt` / `opt` / `loop` と `end` の対応を必ず一致させる。
- **stateDiagram-v2**: 状態名に空白や記号を含む場合は `state "表示名" as s1` を使う。
- **erDiagram / classDiagram**: 属性型にジェネリクス（`List<T>`）を書く場合は `List~T~` 記法を使う（`<` `>` は構文衝突しやすい）。

## 4. 視認性・テーマ対応

- `style` / `classDef` で `fill`（背景色）を指定する場合は、Light / Dark テーマ切替で文字が背景に溶けないよう **`color`（文字色）と `stroke`（枠線色）も必ずセットで指定する**。
- 1 図に要素を詰め込みすぎず、読みにくくなったら図を分割する。制御系の厳密なブロック線図は `control-system-documentation` スキルに従い SVG を既定とする。
