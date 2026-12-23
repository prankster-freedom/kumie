# Digital UI Styles

Web・アプリUIやプロダクト表現に直結するスタイル定義集です。

見本画像: [samples/digital-ui.md](samples/digital-ui.md)（人が雰囲気を確かめる用。エージェントは通常開かない）

## グラスモーフィズム (Glassmorphism)
- **概要**: 背景をぼかして透過させるすりガラス状のレイヤー表現。2020 年前後にニューモーフィズムに続くトレンドとして広まった。
- **視覚特徴**: 半透明背景（`backdrop-filter: blur()` と彩度の引き上げ）、微細な 1px の明るい境界線（上辺を最も明るくして光の当たりを示す）、奥行きを示す柔らかいドロップシャドウ。カードの裏に色の濃い図形（円・ブロブ）を置き、ぼけと透けを目立たせる。カードの重なりで奥行きの順序を示す。
- **推奨配色**: 鮮やかな背景グラデーション上に、白または黒の半透明サーフェス（不透明度 15%〜30%）。ダーク背景では縁の光を強める。
- **代表事例**: Windows Vista / 7 の Aero Glass（半透明の窓枠）、macOS Big Sur（2020）以降のサイドバーやメニューの透け、Apple の Liquid Glass（2025）。
- **プロンプトキーワード**: `glassmorphism, frosted glass UI card, translucent acrylic layer, 1px light border, soft background blur, colorful blurred blobs behind, floating depth, layered cards`
- **NG要素**: 背景コントラスト不足による文字の可読性低下、不透明すぎるパネル、背景が単色で透けが見えない構図。

## フラットデザイン (Flat Design)
- **概要**: 立体装飾や影を排し、面・色・タイポグラフィのみで情報を整理するスタイル。
- **視覚特徴**: 2次元的構成、明確なアイコン（単純な図形の組み合わせ）、高いコントラスト、装飾レス、角丸の面とベタ塗りのタイル。
- **推奨配色**: 明快なソリッドカラー（2〜4色）＋十分な余白（白またはライトグレー）。やや鮮やかな「フラット UI カラー」（緑・橙・青・紫・赤）も典型。
- **代表事例**: Windows Phone / Metro デザイン言語（2010 年。文字とタイルの面で構成）、iOS 7（2013 年。スキューモーフィズムからの転換）。
- **プロンプトキーワード**: `flat design illustration, 2D vector style, clean geometric shapes, solid colors, zero drop shadows, flat icon set on color tiles, minimalist UI aesthetic`
- **NG要素**: 過剰なグラデーション、写実的なテクスチャ、複雑な光沢、ドロップシャドウ。

## マテリアルデザイン (Material Design)
- **概要**: 「紙とインク」の物理メタファーに基づき、高さ（Elevation）と影で階層を示す設計体系。Google が 2014 年に発表した。
- **視覚特徴**: カード型レイアウト、Z軸の深度に応じた影の強弱（高いほど大きく柔らかい）、大胆なアクセントカラー、トップアプリバー、右下の浮いた丸いアクションボタン（FAB）、チップ、意図的なモーション。
- **推奨配色**: ニュートラルなサーフェス色＋視認性の高いプライマリ・アクセントカラー（例: インディゴ＋ピンク、ティール）。
- **代表事例**: Google の Material Design（2014）と Material You（Android 12、2021）。
- **プロンプトキーワード**: `material design system, layered paper cards, tactile elevation shadows, top app bar, floating action button, crisp grid layout, clean modern UI`
- **NG要素**: 物理法則を無視した不自然な影の向き、カード内の情報過多、影の強さが高さと対応しない配置。

## ニューモーフィズム (Neumorphism)
- **概要**: 背景と同色のサーフェスに対し、明暗2方向のソフトシャドウで押し出し・窪みを表現するスタイル。2019 年末に Dribbble の投稿で注目され、Michał Malewicz が名づけたとされる。
- **視覚特徴**: 境界線のないシームレスな凹凸、触覚的なボタン・スイッチ・つまみ表現。押し出し（左上が明、右下が暗）と窪み（内側の影）の対で状態を示す。
- **推奨配色**: 低彩度の単一ベースカラー（例: `#E0E5EC`）＋同系色のハイライトとシャドウ。アクセントは 1 色を小さく添える。
- **代表事例**: 2019 年末の Dribbble の投稿（Alexander Plyuto）、スマートホームやオーディオの操作パネル風 UI。
- **プロンプトキーワード**: `neumorphism UI, soft extruded plastic surface, subtle dual shadows, inset toggle switch and raised knob, monochromatic #E0E5EC, minimal emboss`
- **NG要素**: 高彩度背景での使用（影が破綻する）、重要な操作要素のコントラスト不足、凹凸の状態が見分けられない配置。

## クレイモーフィズム (Claymorphism)
- **概要**: 粘土細工のような丸みとふっくらした立体感を持つ3Dスタイル。Michał Malewicz が名づけたとされる。
- **視覚特徴**: 大きな角丸、内側のハイライト（上側が明るい）と内側の暗がり（下側）＋外側の柔らかい色つきの影、マットな質感。キャラクターや雲・星などのふくらんだ小物。
- **推奨配色**: パステルカラーや明るく親しみやすいポップ配色（ピンク・ラベンダー・ミント・黄）。
- **代表事例**: Smashing Magazine「Claymorphism: Will It Stick Around?」（2022）が紹介するランディングページのイラスト・アイコン群。
- **プロンプトキーワード**: `claymorphism 3D render, soft matte clay texture, rounded puffy shapes, inner highlight and soft colored shadow, pastel color palette, playful icons, soft studio lighting`
- **NG要素**: 鋭利なエッジ、金属的な硬質光沢、暗く重い配色。

## オーロラUI (Aurora UI)
- **概要**: 複数の鮮やかな色光を大きくぼかして重ね、流動的で幻想的な背景を作るスタイル。定まった原典のある運動ではなく、メッシュグラデーションの呼び名の一つ。
- **視覚特徴**: メッシュグラデーション（大きくぼかした 2〜4 色の円）、有機的な光の滲み、細かなノイズ（グレイン）でバンディングを防ぐ、ダーク・ライト双方との高い親和性。前面のカードや見出しは半透明または暗い面で読みやすく保つ。
- **推奨配色**: シアン・バイオレット・マゼンタ・エメラルド等の隣接〜補色の発光グラデーション。ライト版はパステル。
- **代表事例**: 製品ランディングページのヒーロー背景としてのメッシュグラデーション（特定の原典は検証できていない）。
- **プロンプトキーワード**: `aurora UI background, smooth organic mesh gradient, glowing blurred color blobs, subtle film grain, diffused ambient blur, ethereal modern aesthetic, dark background with readable foreground`
- **NG要素**: 境界線がくっきりした帯状グラデーション、濁った中間色の混在、色を盛りすぎて前面の文字が読めない構図。

## Bento Grid
- **概要**: 弁当箱の仕切りのように異なるサイズの矩形カードをモジュール配置するレイアウト手法。Apple の製品紹介ページなどで広まったとされる。
- **視覚特徴**: 厳密に揃えられたギャップ（余白）、統一された角丸、各セル内の完結したマイクロビジュアル（数字・グラフ・色面・ミニ UI）、大小のセルで主役と脇役を示す。
- **推奨配色**: ニュートラルな背景（`#F5F5F7` や `#111111`）＋微細なボーダー付きのカード面。アクセントは数セルにだけ使う。
- **代表事例**: 製品の特長を並べるランディングページ、ダッシュボード、ポートフォリオの自己紹介ページ。
- **プロンプトキーワード**: `bento grid layout, modular UI dashboard cards, rounded rectangular tiles with equal gaps, one idea per tile, clean spacing, structured product showcase`
- **NG要素**: セル間の余白不統一、各タイル内の視線優先度の欠如、全セルが同じ大きさ。
- **骨格（レイアウト）の実装要点**: Bento は配色ではなく**レイアウト様式**であり、角丸・枠線を付け替えただけの等寸カード並びは「流行名を名乗る普通のカードグリッド」に見える。次を守る（Web の解説記事・作例の共通項を整理した合理的推論。数値は目安）。
  - **トラックと単位**: 列は固定トラック（4 列、または割付の自由度を取るなら 12 列）を `minmax(0, 1fr)` で切る。セルの大きさはすべて同じ単位の倍数（1×1・2×1・1×2・2×2 の 3〜4 種）にする。行に最低高さ（例: `grid-auto-rows: minmax(6.5rem, auto)`）を与えないと縦スパンが崩れる。
  - **主役 1 つ**: 2×2（または 2 行分の縦長）の主役セルを盤面に 1 つだけ置き、左上（読み始めの位置）に固定する。強調は**セルの大きさ**で行い、拡大（`scale`）は辺が格子からずれるので使わない。主役の上側に空く余白は大判の数字・アイコン・ミニ図で受け、文字は下端に寄せる。
  - **穴を出さない割付**: 項目数ごとに割付を決め、端数行に穴（空きセル）を残さない（例: 4 個 = 主役 2×2 ＋ 2×1 ＋ 1×1 ＋ 1×1、5 個 = 主役 2×2 ＋ 1×1 × 4、6 個 = 主役 2×2 ＋ 1×1 × 4 ＋ 全幅の帯）。`grid-auto-flow: dense` は穴埋めに使えるが見た目の順が DOM 順とずれるため、順序に意味がある並び（時系列・手順）やフォーカス移動のある要素には使わない。時系列・比較の対は主役スパンを持たせず、等寸または対置で組む。
  - **余白は 1 値**: セル間・見出しと本文の間・外枠の内側をすべて同じギャップ（例: 12〜16px）にする。見出しだけを離して置く（上下中央寄せの余りを見出しと本文の間に入れる等）と盤面が割れて見えるため、余りは盤面全体の外側に回す。
  - **全要素をセルに載せる**: 見出し・前置きの段落・脚注も盤面の上に直置きせずセルにする。見出しは「番号セル＋題セル」のように等高の小セルに分割すると Bento らしさが最も出る。表紙もタイトル・概要・数値スペック（章数・図数等）・ブランドを大小のセルで構成する。数値セルは「小ラベル（上）＋大きな値（下）」の 2 段にする。
  - **角丸と面**: 角丸はセル 20〜28px（16px 未満は普通のカードに見える）、内側の部品は外側から余白を引いた小さい値（外枠 28 ＞ セル 20 ＞ チップ 10 等）。Light は灰のトレー（`#F5F5F7` 前後）に白いセル、Dark は沈んだトレーに一段明るいセルとし、**セルを常にトレーより手前**にする。枠線は 1px の淡いヘアラインか無しにし、太い枠線・強い影は避ける。アクセント色の面は盤面に 1〜2 枚まで。
  - **応答**: 狭い幅では 12 列 → 2 列（主役は全幅の帯）→ 1 列へ段階的に畳み、スパンを解除する。固定高さのまま畳むと文字が切れる。

## リキッド・デザイン (Liquid Design)
- **概要**: 液体や有機的な曲線（Blob形状）を取り入れた流動的でダイナミックなスタイル。
- **視覚特徴**: 非対称の滑らかな曲線、メタリックまたは光沢のある流体、動きのある画面構成、重なる波の層、ブロブが溶け合う表現（ゴーイー効果）、一方向からのハイライト。
- **推奨配色**: 玉虫色（イリデッセント）、クローム質感、または鮮烈なデュオグラデーション。
- **代表事例**: ブランドのヒーロー用 3D ブロブや波の背景。近縁として Apple の Liquid Glass（2025。半透明で流体的に変形する素材）。
- **プロンプトキーワード**: `liquid design abstract, organic fluid blob, glossy iridescent wave, layered flowing curves, metaball merge, smooth specular highlight, contemporary digital art`
- **NG要素**: 直線ばかりの硬直したグリッドとの無計画な混在、ハイライトの向きがばらばらな光沢。

## スキューモーフィズム (Skeuomorphism)
- **概要**: 革・金属・木目・ガラスなど現実世界の素材質感や物理スイッチを忠実に再現する手法。
- **視覚特徴**: 精密なテクスチャ、光沢反射、ベベル（面取り）、物理的な操作感。革のステッチ、紙のリング綴じ、ヘアライン金属のつまみ、ねじ、LED、木の棚、光沢のあるボタン。
- **推奨配色**: 素材固有のリアルな色彩（ブラッシュドメタル、ウォルナット、レザー等）。
- **代表事例**: iOS 6 までのメモ（黄色い罫線紙と革の綴じ）、iBooks の木の本棚、ゲームセンターの緑のフェルト、オーディオ機器風のつまみ（Apple が iOS 7 で平面化するまで主流）。
- **プロンプトキーワード**: `skeuomorphic design, realistic tactile dials and switches, brushed aluminum knob, stitched leather and paper notepad, walnut wood grain, detailed specular highlights, glossy buttons`
- **NG要素**: 現代のレスポンシブUIにおける過度な情報ノイズ化、素材の混在で主役が定まらない構図。

## アイソメトリック (Isometric)
- **概要**: 3軸を均等角度（120度）で投影する等角投影法を用いた立体イラスト・図解スタイル。
- **視覚特徴**: 透視図法（パース）を使わない平行線構成、ミニチュア模型のような俯瞰視点、部屋の断面（カットアウェイ）、都市ブロック、積み木。上面・左面・右面の明度差、床への薄い影。
- **推奨配色**: 光源方向（上面・左面・右面）に応じた明度差をつけたクリーンな配色。背景は淡色。
- **代表事例**: 技術図解、SimCity 2000（1993）のようなアイソメの都市、ustwo の Monument Valley（2014）、IT 製品の機能説明イラスト。
- **プロンプトキーワード**: `isometric 3D illustration, orthographic projection, miniature cutaway room, city blocks, clean vector shading with three tones per object, 30-degree angle`
- **NG要素**: 消失点のある遠近パースの混入、面ごとの明度差の欠如、軸角度の不揃い。

## グリッチアート (Glitch Art)
- **概要**: データの破損、走査線の乱れ、RGBチャンネルのズレを意図的な美意識として扱う表現。
- **視覚特徴**: RGB色収差（Chromatic Aberration）、水平スライスのずれ、ピクセル崩壊（矩形ブロックの欠損）、VHSノイズ、走査線、端末風のエラー文言。元の図像（文字・人物）は判別できる範囲に留める。
- **推奨配色**: ダークベース＋シアン・マゼンタ（赤）・ライムグリーンの発光ノイズ。
- **代表事例**: Rosa Menkman の『Glitch Studies Manifesto』（2010）に代表される芸術実践、VHS・デジタル放送の乱れを模した映像、音楽ビジュアル。
- **プロンプトキーワード**: `glitch art aesthetic, RGB channel split, horizontal slice displacement, digital signal distortion, scanlines, corrupted data blocks, legible subject under the noise`
- **NG要素**: 文字情報が完全に読めなくなる過度なノイズ適用、全面に均一なノイズ。

## フルーティガー・エアロ (Frutiger Aero)
- **概要**: 2000年代中盤〜後半に流行した、透明感・水・空・緑とテクノロジーの調和を描くスタイル。名称はアドリアン・フルティガーの書体と Windows Aero に由来する（呼称は後年の回顧的なもの）。
- **視覚特徴**: 光沢のあるオーブ、水滴・泡、レンズフレア、青空と草原、半透明で光沢のある窓枠、ぷっくりした光沢ボタン（上半分に白いハイライト）、ヒューマニスト系サンセリフ体。
- **推奨配色**: スカイブルー、リーフグリーン、クリアホワイト、アクア。
- **代表事例**: Windows Vista / 7 の Aero、Windows XP の壁紙「Bliss」（Charles O'Rear 撮影の写真）、Mac OS X Leopard、初期の iOS、Web 2.0 期のサイト。
- **プロンプトキーワード**: `Frutiger Aero aesthetic, glossy translucent bubbles and water droplets, bright blue sky and lush green hill, glossy aqua buttons with top highlight, 2000s optimistic tech UI, lens flare`
- **NG要素**: マットでくすんだアースカラー、ダークで退廃的な雰囲気。

## Webブルータリズム (Web Brutalism)
- **概要**: 装飾や従来のUX慣習を意図的に拒否し、システム標準の粗さや剥き出しの構造を見せるスタイル。Pascal Deville のカタログ「Brutalist Websites」で知られ、純粋主義・UX ミニマリズム・アートの 3 系統に分けて語られる。
- **視覚特徴**: 太い黒枠線、デフォルトのシステムフォントや等幅フォント、高コントラストな原色ベタ塗り、非対称配置、素の青い下線リンクと罫線の表、ずらした硬い影（ぼかしなし）、巨大で詰まった見出し文字。
- **推奨配色**: 純白・純黒＋警告色のような原色（イエロー、レッド、ブルー）、またはシルバーのシステム灰色。
- **代表事例**: Craigslist（1995〜。素の HTML 風の構成の例としてよく挙げられる）、Brutalist Websites に載る個人・スタジオのサイト。
- **プロンプトキーワード**: `web brutalism design, raw unstyled HTML aesthetic, default serif and monospace type, heavy black borders, hard offset shadow, stark monochrome with primary color blocks, utilitarian typography`
- **NG要素**: 繊細なドロップシャドウ、角丸の優しい装飾、洗練されたグラデーション。

## エコ・ブルータリズム (Eco Brutalism)
- **概要**: 無骨なコンクリート・グリッド構造と、植物・自然素材の有機性を融合させたスタイル。
- **視覚特徴**: 打ち放しコンクリートや粗いタイポグラフィに、垂れ下がる蔦や生い茂る植物、自然光、再生紙質感を組み合わせる。コンクリートの型枠の跡・ざらつき、段状のテラス、開口部（窓・隙間）からの光。文字は太く詰めた大文字。
- **推奨配色**: ストーングレー、モスグリーン、サンドベージュ、オフホワイト。
- **代表事例**: ブルータリズム建築の原型であるル・コルビュジエのユニテ・ダビタシオン（打ち放しコンクリート）に、緑化建築（ボスコ・ヴェルティカーレ等）の植栽を重ねた発想。特定の原典は検証できていない。
- **プロンプトキーワード**: `eco brutalism architecture and design, raw board-formed concrete texture with hanging vines and lush green plants, stepped terraces, earthy minimalist layout, bold condensed typography, natural sunlight`
- **NG要素**: プラスチック的な人工ネオンカラー、均一でつるつるしたコンクリート、植物のない冷たいだけの構成。
