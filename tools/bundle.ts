// 配布物の JavaScript を作る（ARCHITECTURE 4 章）。src/ の TypeScript を依存ごと 1 ファイルずつにまとめ、dist/ に出す。
//
// - dist/extension.cjs: VS Code 拡張の入口（`vscode` は VS Code が渡すので含めない）
// - dist/worker.cjs:    拡張のコアを動かすワーカースレッド
// - dist/kumie.cjs:     CLI（bin/kumie.cmd が動かす）
//
// 版は package.json の版を埋め込む。CI は環境変数 KUMIE_VERSION_OVERRIDE に `X.Y.Z (build id: <run_id>)` を渡す。

import * as fs from "node:fs";
import * as path from "node:path";
import { build } from "rolldown";

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
const override = process.env.KUMIE_VERSION_OVERRIDE?.trim() || undefined;

const define = {
  KUMIE_PACKAGE_VERSION: JSON.stringify(pkg.version),
  KUMIE_VERSION_OVERRIDE: override === undefined ? "undefined" : JSON.stringify(override),
};

const entries: Array<[string, string]> = [
  ["src/extension/extension.ts", "dist/extension.cjs"],
  ["src/extension/worker.ts", "dist/worker.cjs"],
  ["src/cli/bin.ts", "dist/kumie.cjs"],
];

fs.rmSync(path.join(root, "dist"), { recursive: true, force: true });
for (const [input, file] of entries) {
  await build({
    cwd: root,
    input,
    platform: "node",
    external: ["vscode"],
    transform: { define },
    output: { file, format: "cjs", sourcemap: false },
  });
  console.log(`${file} (${fs.statSync(path.join(root, file)).size} bytes)`);
}
console.log(`version: ${override ?? pkg.version}`);
