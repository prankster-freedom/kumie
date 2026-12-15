---
name: dtp
description: 出版・エディトリアルデザイン工程（基本フォーマット・ラフ・レイアウト・素材管理の設計と、test 完了後の描画出力ゲラ校正）。doc/DTP/・assets/ 管理および work/dtp_review/ 校正時に使用。
argument-hint: "[対象プロジェクト・feature 名・フェーズ（設計 / 校正）]"
metadata:
  version: "1.0.0"
  layer: workflow
---

# dtp（DTP・エディトリアルデザイン設計と校正）

出版制作工程（企画・基本設計 → ラフ・台割り → レイアウト → 素材準備 → 組版 → 校正・校了）に基づき、視覚デザイン設計と実装・テスト後のデザイン校正を行う。

対象: $ARGUMENTS

## エンジニアリング工程との関係性

`dtp（設計）` → `swe1` → `swe2` → `swe3` → `test` → `dtp（校正）` → `commit`

1. **Phase 1（デザイン設計）**: 基本フォーマット・ラフ・レイアウト・素材を設計し、確定デザイン仕様（`doc/DTP/`）と本番素材（`assets/`）を `swe1`〜`swe3` へ渡す。
2. **エンジニアリング工程**: `swe1`〜`swe3` で実装し、`test` で機能・表示テストを完了する。
3. **Phase 2（校正・デザインチェック）**: `test` 完了後に描画出力（ゲラ）を仕様書と照合して校正する。赤字があれば `swe3` 等へ差し戻して再校し、すべて解消して「校了」となったら `commit` へ進む。

## Work Product と素材のライフサイクル

格納先（`doc/DTP/`, `assets/`, `work/dtp_review/`）および ID 体系（`DTP-<FEAT>-<nnn>`, `RGH-<nnn>`, `AST-<nnn>`）は `doc` スキルの [格納先](../doc/references/storage.md)・[ID 体系](../doc/references/id-scheme.md) に従う（リポジトリ固有の置き場所は `AGENTS.repo.md` 優先）。製品同梱素材（`assets/`）と非公開ストック・仕様（`doc/DTP/`）を分離し、`doc/` と `work/` を除外するだけで未採用素材が本番混入しない構成とする。

1. **検討・収集時**: 候補素材は `doc/DTP/assets/stock/`（元データは `sources/`）に置き、`doc/DTP/assets/README.md` に `AST-<nnn>` で登録。
2. **採用決定時（昇格）**: 採用素材（状態: `使用中`）のみ最適化したファイルを `<プロジェクト>/assets/` に配置。製品コードは `<プロジェクト>/assets/` のみ参照する。
3. **不採用・廃止時（降格）**: `<プロジェクト>/assets/` から外して `doc/DTP/assets/stock/` に戻し、台帳を `ストック` / `ボツ`（理由・再利用条件付き）へ更新。

## 手順（Phase 1: デザイン設計 — エンジニアリングの前段）

1. **既存資産の確認**: `doc/DTP/`・`assets/` を確認し、`roughs/stock/`・`assets/stock/` に再利用候補がないか探す。
2. **企画・ラフ・レイアウト・素材の検討**（判断基準は `design-craft` / `color-image` スキル、既成のスタイルからトーン＆マナーを選ぶときは `visual-design-style-director` スキルを参照）:
   - **基本フォーマット**: トーン＆マナー（世界観・配色・フォント・ジャンプ率）と版面・グリッド設計。
   - **ラフ（`RGH-<nnn>`）**: 配置バランス・主従関係・視線誘導の複数案を検討。ボツ・保留案も不採用理由と再利用条件を残す。
   - **多言語 UI（言語切替）**: 現表示言語を読めない人が使う前提で、切替項目・ツールチップ・`aria-label` を**切替先の言語**で表記し（例: 日本語表示時は `Switch to English`）、地球アイコン等で見つけやすくする。
   - **素材整理（`AST-<nnn>`）**: 解像度・ベクター仕様・カラー・余白・権利情報を確認。
3. **【承認】方針・ラフ・採用素材の確認**: 基本フォーマット、ラフ採否、採用素材、確定仕様（`DTP-<FEAT>-<nnn>`）を提示して承認を得る。
4. **WP 反映と本番素材配置**: `doc/DTP/README.md`、`features/<feature名>.md`、採用ラフ（`roughs/adopted/`）・ボツ/保留（`roughs/stock/`）、採用素材（`assets/`）・ストック（`doc/DTP/assets/stock/`・`sources/`）および各台帳を更新。
5. **【承認】設計 WP 最終確認**: WP 一式を報告し、承認を得たら `swe1`〜`test` へ引き継ぐ。

## 手順（Phase 2: 校正・デザインチェック — `test` 完了後）

1. **ゲラ用意**: `test` 完了を確認し、スクリーンショット等の描画出力を `work/dtp_review/galley/` に取得（再実行時は前回分を退避、`AGENTS.md` 1.5）。
2. **校正実施**: ゲラを `doc/DTP/` の確定仕様および **[references/checklist.md](references/checklist.md)**（必ず開いて 4 観点を確認）と突き合わせて検査する。主役の伝わり方は `design-craft` の「離れて見るチェック」で確認。
3. **赤字指示書の記録**: `work/dtp_review/yyyy-mm-dd-<feature名>.md`（git 管理外）に各 `DTP` ID・観点ごとの判定（`校了（OK）` / `赤字（要修正）` / `所見（将来改善）`）と修正指示を記録。再校正は同ファイルに「再校」節を追記。
4. **【承認】レビューと校了判定**:
   - **赤字あり**: 修正方針の承認を得て `swe3` 等へ差し戻し、修正・`test` 再実施後に再校。
   - **赤字解消**: ユーザーの明示的承認をもって「校了」とし完了。軽微な所見は合意のうえ `roughs/stock/`・変更要求（`AGENTS.md` 2 章）・単位の `README.md` へ記録。
