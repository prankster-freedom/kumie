'use strict';
// 製品の版（package.json の version）を標準出力に出す（AGENTS.repo.md 4 章）。
// .github/workflows/release.yml・canary-release.yml から呼ぶ。使い方: node tools/version.cjs [package.json のパス]
const fs = require('node:fs');

const path = process.argv[2] || 'package.json';
const pkg = JSON.parse(fs.readFileSync(path, 'utf8'));
if (typeof pkg.version !== 'string') {
  console.error(`${path} に version がありません。`);
  process.exit(1);
}
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) {
  console.error(`版の形式が X.Y.Z ではありません: ${pkg.version}`);
  process.exit(1);
}
process.stdout.write(`${pkg.version}\n`);
