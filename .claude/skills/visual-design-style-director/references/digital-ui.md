# Digital UI Styles

Web・アプリUIやプロダクト表現に直結するスタイル定義集です。

見本画像: [samples/digital-ui.md](samples/digital-ui.md)（人が雰囲気を確かめる用。エージェントは通常開かない）

## グラスモーフィズム (Glassmorphism)
- **概要**: 背景をぼかして透過させるすりガラス状のレイヤー表現。
- **視覚特徴**: 半透明背景（`backdrop-filter: blur()`）、微細な1pxの明るい境界線、奥行きを示す柔らかいドロップシャドウ。
- **推奨配色**: 鮮やかな背景グラデーション上に、白または黒の半透明サーフェス（不透明度15%〜30%）。
- **プロンプトキーワード**: `glassmorphism, frosted glass UI card, translucent acrylic layer, subtle light border, soft background blur, floating depth`
- **NG要素**: 背景コントラスト不足による文字の可読性低下、不透明すぎるパネル。

## フラットデザイン (Flat Design)
- **概要**: 立体装飾や影を排し、面・色・タイポグラフィのみで情報を整理するスタイル。
- **視覚特徴**: 2次元的構成、明確なアイコン、高いコントラスト、装飾レス。
- **推奨配色**: 明快なソリッドカラー（2〜4色）＋十分な余白（白またはライトグレー）。
- **プロンプトキーワード**: `flat design illustration, 2D vector style, clean geometric shapes, solid colors, zero drop shadows, minimalist UI aesthetic`
- **NG要素**: 過剰なグラデーション、写実的なテクスチャ、複雑な光沢。

## マテリアルデザイン (Material Design)
- **概要**: 「紙とインク」の物理メタファーに基づき、高さ（Elevation）と影で階層を示す設計体系。
- **視覚特徴**: カード型レイアウト、Z軸の深度に応じた影の強弱、大胆なアクセントカラー、意図的なモーション。
- **推奨配色**: ニュートラルなサーフェス色＋視認性の高いプライマリ・アクセントカラー。
- **プロンプトキーワード**: `material design system, layered paper cards, tactile elevation shadows, crisp grid layout, clean modern UI`
- **NG要素**: 物理法則を無視した不自然な影の向き、カード内の情報過多。

## ニューモーフィズム (Neumorphism)
- **概要**: 背景と同色のサーフェスに対し、明暗2方向のソフトシャドウで押し出し・窪みを表現するスタイル。
- **視覚特徴**: 境界線のないシームレスな凹凸、触覚的なボタン・スイッチ表現。
- **推奨配色**: 低彩度の単一ベースカラー（例: `#E0E5EC`）＋同系色のハイライトとシャドウ。
- **プロンプトキーワード**: `neumorphism UI, soft extruded plastic surface, subtle dual shadows, monochromatic tactile buttons, minimal emboss`
- **NG要素**: 高彩度背景での使用（影が破綻する）、重要な操作要素のコントラスト不足。

## クレイモーフィズム (Claymorphism)
- **概要**: 粘土細工のような丸みとふっくらした立体感を持つ3Dスタイル。
- **視覚特徴**: 大きな角丸、内側のハイライト（inner shadow）＋外側の柔らかい影、マットな質感。
- **推奨配色**: パステルカラーや明るく親しみやすいポップ配色。
- **プロンプトキーワード**: `claymorphism 3D render, soft matte clay texture, rounded puffy shapes, pastel color palette, playful isometric icon, soft studio lighting`
- **NG要素**: 鋭利なエッジ、金属的な硬質光沢、暗く重い配色。

## オーロラUI (Aurora UI)
- **概要**: 複数の鮮やかな色光を大きくぼかして重ね、流動的で幻想的な背景を作るスタイル。
- **視覚特徴**: メッシュグラデーション、有機的な光の滲み、ダーク・ライト双方との高い親和性。
- **推奨配色**: シアン・バイオレット・マゼンタ・エメラルド等の隣接〜補色の発光グラデーション。
- **プロンプトキーワード**: `aurora UI background, smooth organic mesh gradient, glowing pastel light waves, diffused ambient blur, ethereal modern aesthetic`
- **NG要素**: 境界線がくっきりした帯状グラデーション、濁った中間色の混在。

## Bento Grid
- **概要**: 弁当箱の仕切りのように異なるサイズの矩形カードをモジュール配置するレイアウト手法。
- **視覚特徴**: 厳密に揃えられたギャップ（余白）、統一された角丸、各セル内の完結したマイクロビジュアル。
- **推奨配色**: ニュートラルな背景（`#F5F5F7` や `#111111`）＋微細なボーダー付きのカード面。
- **プロンプトキーワード**: `bento grid layout, modular UI dashboard cards, rounded rectangular tiles, clean spacing, structured product showcase`
- **NG要素**: セル間の余白不統一、各タイル内の視線優先度の欠如。

## リキッド・デザイン (Liquid Design)
- **概要**: 液体や有機的な曲線（Blob形状）を取り入れた流動的でダイナミックなスタイル。
- **視覚特徴**: 非対称の滑らかな曲線、メタリックまたは光沢のある流体、動きのある画面構成。
- **推奨配色**: 玉虫色（イリデッセント）、クローム質感、または鮮烈なデュオグラデーション。
- **プロンプトキーワード**: `liquid design abstract, organic fluid shapes, glossy iridescent wave, smooth flowing curves, contemporary digital art`
- **NG要素**: 直線ばかりの硬直したグリッドとの無計画な混在。

## スキューモーフィズム (Skeuomorphism)
- **概要**: 革・金属・木目・ガラスなど現実世界の素材質感や物理スイッチを忠実に再現する手法。
- **視覚特徴**: 精密なテクスチャ、光沢反射、ベベル（面取り）、物理的な操作感。
- **推奨配色**: 素材固有のリアルな色彩（ブラッシュドメタル、ウォルナット、レザー等）。
- **プロンプトキーワード**: `skeuomorphic design, realistic tactile dials and switches, brushed aluminum and leather texture, detailed specular highlights`
- **NG要素**: 現代のレスポンシブUIにおける過度な情報ノイズ化。

## アイソメトリック (Isometric)
- **概要**: 3軸を均等角度（120度）で投影する等角投影法を用いた立体イラスト・図解スタイル。
- **視覚特徴**: 透視図法（パース）を使わない平行線構成、ミニチュア模型のような俯瞰視点。
- **推奨配色**: 光源方向（上面・左面・右面）に応じた明度差をつけたクリーンな配色。
- **プロンプトキーワード**: `isometric 3D illustration, orthographic projection, miniature cutaway architecture, clean vector shading, 30-degree angle`
- **NG要素**: 消失点のある遠近パースの混入。

## グリッチアート (Glitch Art)
- **概要**: データの破損、走査線の乱れ、RGBチャンネルのズレを意図的な美意識として扱う表現。
- **視覚特徴**: RGB色収差（Chromatic Aberration）、水平スライス、ピクセル崩壊、VHSノイズ。
- **推奨配色**: ダークベース＋シアン・マゼンタ・ライムグリーンの発光ノイズ。
- **プロンプトキーワード**: `glitch art aesthetic, RGB color channel split, digital signal distortion, scanlines, corrupted data visual`
- **NG要素**: 文字情報が完全に読めなくなる過度なノイズ適用。

## フルーティガー・エアロ (Frutiger Aero)
- **概要**: 2000年代中盤〜後半に流行した、透明感・水・空・緑とテクノロジーの調和を描くスタイル。
- **視覚特徴**: 光沢のあるオーブ、水滴、レンズフレア、青空と草原、ヒューマニスト系サンセリフ体。
- **推奨配色**: スカイブルー、リーフグリーン、クリアホワイト、アクア。
- **プロンプトキーワード**: `Frutiger Aero aesthetic, glossy translucent water droplets, bright blue sky and lush green grass, 2000s optimistic tech UI, lens flare`
- **NG要素**: マットでくすんだアースカラー、ダークで退廃的な雰囲気。

## Webブルータリズム (Web Brutalism)
- **概要**: 装飾や従来のUX慣習を意図的に拒否し、システム標準の粗さや剥き出しの構造を見せるスタイル。
- **視覚特徴**: 太い黒枠線、デフォルトのシステムフォントや等幅フォント、高コントラストな原色ベタ塗り、非対称配置。
- **推奨配色**: 純白・純黒＋警告色のような原色（イエロー、レッド、ブルー）。
- **プロンプトキーワード**: `web brutalism design, raw unstyled HTML aesthetic, heavy black borders, stark monochrome with primary color blocks, utilitarian typography`
- **NG要素**: 繊細なドロップシャドウ、角丸の優しい装飾。

## エコ・ブルータリズム (Eco Brutalism)
- **概要**: 無骨なコンクリート・グリッド構造と、植物・自然素材の有機性を融合させたスタイル。
- **視覚特徴**: 打ち放しコンクリートや粗いタイポグラフィに、生い茂る植物や自然光・再生紙質感を組み合わせる。
- **推奨配色**: ストーングレー、モスグリーン、サンドベージュ、オフホワイト。
- **プロンプトキーワード**: `eco brutalism architecture and design, raw concrete texture intertwined with lush green plants, earthy minimalist layout, natural sunlight`
- **NG要素**: プラスチック的な人工ネオンカラー。
