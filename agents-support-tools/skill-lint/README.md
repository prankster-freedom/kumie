# skill-lint

エージェントのルール（`AGENTS.md`・`AGENTS.repo.md`）とスキル（`.claude/skills/`）の構成を検査する。規則は `AGENTS.md` 2 章（層と依存の向き）と `.claude/README.md`「粒度と依存の向き」に従う。

| 区分                   | 検査する内容 |
| :--------------------- | :----------- |
| エラー（終了コード 1） | `metadata.layer` の未設定・誤り、進め方・知識の層から工程・手順の層への参照、参照の循環、相対リンク切れ、`AGENTS.md`・`AGENTS.repo.md` の 20 KB 超過、`name` とフォルダ名の不一致、`description` の欠落 |
| 警告（終了コード 0）   | `AGENTS.md` の 12 KB 超、`SKILL.md` の 10 KB 超、`description` の 150 文字超、`.claude/README.md` の一覧漏れ |

- スキルの層は、各 `SKILL.md` の frontmatter の `metadata.layer`（`process`＝進め方、`workflow`＝工程・手順、`knowledge`＝知識）で決める。
- スキル間の参照として数えるのは「`` `X` スキル ``」「X スキル」「`` `X` の「 ``」「`../X/`」「`` `/X` ``」の形だけ。コミットの型（`test`・`doc`）や CI のジョブ名など、スキル名と同じ綴りの語を誤って数えないため。参照するときはこの形で書く。
- 目安の値は `skill-lint.cjs` の `LIMITS` にある。根拠: `AGENTS.md` は Antigravity の単一ルール上限（24,000 bytes）に余裕を持たせる。`SKILL.md` は、Claude Code の圧縮後の再注入上限（1 スキル 5,000 トークン）に収める。

## 使い方

Node.js が必要。リポジトリ直下で実行する。

```sh
node agents-support-tools/skill-lint/skill-lint.cjs            # 検査
node agents-support-tools/skill-lint/skill-lint.cjs --graph    # スキル間の参照の一覧も出す
```

## 呼び出し元

- skill-refactor スキル（ルール・スキルの改定時の測定と検証）
- doc スキル（ルール・スキルを対象にした整合確認）
