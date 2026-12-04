'use strict';
// 製品の版（Cargo.toml の [workspace.package] version）を標準出力に出す（AGENTS.repo.md 4 章）。
// .github/workflows/release.yml から呼ぶ。使い方: node tools/workspace-version.cjs [Cargo.toml のパス]
const fs = require('node:fs');

const path = process.argv[2] || 'Cargo.toml';
const text = fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
// [workspace.package] の節（次の [ の手前まで）から version を探す
const sec = text.match(/^\[workspace\.package\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/m);
const m = sec && sec[1].match(/^version\s*=\s*"([^"]+)"/m);
if (!m) {
  console.error(`${path} の [workspace.package] に version がありません。`);
  process.exit(1);
}
if (!/^\d+\.\d+\.\d+$/.test(m[1])) {
  console.error(`版の形式が X.Y.Z ではありません: ${m[1]}`);
  process.exit(1);
}
process.stdout.write(`${m[1]}\n`);
