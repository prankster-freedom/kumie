'use strict';
// ビルドした CLI に表示用の版の表記を埋め込む（AGENTS.md 1.9、doc/2.ARCHITECTURE.md 4 章）。
// 環境変数 SORATREE_VERSION_OVERRIDE（例: "0.1.0 (build id: 123)"）があれば <dist>/version.json に書く。
// なければ前回のビルドで残った version.json を消し、soratree --version が package.json の版を表示するようにする。
// 使い方: node tools/stamp-version.cjs [dist のディレクトリ（既定: dist）]
const fs = require('node:fs');
const path = require('node:path');

const dist = path.resolve(process.argv[2] || 'dist');
const file = path.join(dist, 'version.json');
const override = (process.env.SORATREE_VERSION_OVERRIDE || '').trim();

if (override) {
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ version: override })}\n`, 'utf8');
  console.log(`version.json: ${override}`);
} else {
  fs.rmSync(file, { force: true });
}
