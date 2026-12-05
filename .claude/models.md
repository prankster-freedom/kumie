# モデルの区分の対応

`AGENTS.md` 1.11 の推奨モデル区分に対応する、具体的なモデル名と推論の強さ（Effort）。モデルの切り替えを伝えるときは下表の名前と推論の強さで伝える。

| 区分 | Claude Code        | Antigravity                                               |
| :--- | :----------------- | :-------------------------------------------------------- |
| 軽量 | Haiku 5.5・Medium  | Gemini 4 Hydrogen・Medium（高速・低コストの定型作業向け） |
| 標準 | Sonnet 5.5・Medium | Gemini 4 Neon・Medium（複雑なコーディング・分析の標準）   |
| 上位 | Opus 5.5・High（デザイン・試作往復は Fable 5.2・High も可） | Gemini 4 Carbon・High（最難関設計・セキュリティ向け。コーディング中心は Neon・High も可） |

- 軽量は手順確定・機械検証可能な作業に使い、完了前に差分確認を行う。
- Antigravity は Gemini 枠を使う（Claude/GPT は別枠）。ツール選定はその時点の使用量残りで決める（`AGENTS.md` 1.11）。
