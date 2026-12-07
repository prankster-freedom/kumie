'use strict';
// 製品の版（package.json の version）を標準出力に出す（AGENTS.repo.md 4 章）。
// .github/workflows/release.yml・canary-release.yml から呼ぶ。
// 使い方: node tools/version.cjs [--canary] [package.json のパス | -]
const fs = require('node:fs');

const args = process.argv.slice(2);
const canary = args.includes('--canary');
const target = args.find((a) => a !== '--canary') || 'package.json';
const raw = target === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(target, 'utf8');
const pkg = JSON.parse(raw);
if (typeof pkg.version !== 'string') {
  console.error(`${target} に version がありません。`);
  process.exit(1);
}
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(pkg.version);
if (!m) {
  console.error(`版の形式が X.Y.Z ではありません: ${pkg.version}`);
  process.exit(1);
}
let [, maj, min, pat] = m.map(Number);
if (canary) {
  if (maj === 0) pat += 1;
  else {
    min += 1;
    pat = 0;
  }
}
process.stdout.write(`${maj}.${min}.${pat}\n`);
