// 版の表記（`AGENTS.md` 1.9、ARCHITECTURE 4 章）。
//
// 配布物はビルド時にバンドラーが `KUMIE_PACKAGE_VERSION`（package.json の版）と `KUMIE_VERSION_OVERRIDE`
// （CI が渡す `X.Y.Z (build id: <run_id>)`）を埋め込む。ビルドせずにソースを実行するとき（開発・テスト）は
// package.json を読み、環境変数 `KUMIE_VERSION_OVERRIDE` を使う。

import * as fs from "node:fs";
import * as path from "node:path";

declare const KUMIE_PACKAGE_VERSION: string | undefined;
declare const KUMIE_VERSION_OVERRIDE: string | undefined;

/** package.json の版 */
export function packageVersion(): string {
  if (typeof KUMIE_PACKAGE_VERSION === "string") return KUMIE_PACKAGE_VERSION;
  // ソースから実行しているときは、実行中のファイルから上へたどって package.json を探す
  let dir = path.dirname(path.resolve(process.argv[1] ?? "."));
  for (;;) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as { name?: string; version?: string };
      if (pkg.name === "kumie" && pkg.version) return pkg.version;
    } catch {
      // なければ上へ
    }
    const parent = path.dirname(dir);
    if (parent === dir) return "0.0.0";
    dir = parent;
  }
}

/** ビルド時の指定（なければ undefined） */
export function buildOverride(): string | undefined {
  if (typeof KUMIE_VERSION_OVERRIDE === "string") return KUMIE_VERSION_OVERRIDE;
  return process.env.KUMIE_VERSION_OVERRIDE;
}
