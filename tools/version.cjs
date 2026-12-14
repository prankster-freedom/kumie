'use strict';
// 版番号を標準出力に出す（ひな形。リポジトリの tools/version.cjs へ写して使う。規則は release スキルの versioning.md）。
//
// 使い方: node tools/version.cjs [--canary] [--at <ISO 8601 の日時>] [package.json のパス | -]
//   - 既定: 正式版の版 X.Y.Z（package.json の version）をそのまま出す
//   - --canary: Canary の版 X.Y.P を出す。X.Y は渡した版（直前の正式版。main の版定義）の X.Y、
//     P はビルド日時（日本時間 JST）の 9 桁の固定桁 YYMMDDttt（ttt はその日の経過時間を 1/1000 日単位にした値）
//   - --at: Canary の日時を指定する（試験用。省略時は現在時刻）
//   - "-" を渡すと標準入力から読む（例: git show origin/main:package.json | node tools/version.cjs --canary -）
// 版の定義が package.json 以外のリポジトリは、readBaseVersion() を置き換える。
const fs = require('node:fs');

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_VERSION_INT = 2147483647;

function parseVersion(v) {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(String(v).trim());
  if (!m) throw new Error(`版の形式が X.Y.Z ではありません: ${v}`);
  const nums = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (nums.some(n => n > MAX_VERSION_INT)) {
    throw new Error(`版の各数値が上限（${MAX_VERSION_INT}）を超えています: ${v}`);
  }
  return nums;
}

/** Canary の PATCH（YYMMDDttt）。日本時間には夏時間がないため、時刻とともに単調に増える */
function canaryPatch(date) {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  const yy = String(jst.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(jst.getUTCDate()).padStart(2, '0');
  const msOfDay = jst.getTime() - Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate());
  const ttt = String(Math.floor((msOfDay * 1000) / DAY_MS)).padStart(3, '0');
  return `${yy}${mm}${dd}${ttt}`;
}

/** Canary の版 X.Y.P。X.Y は直前の正式版のもの */
function canaryVersion(baseVersion, date = new Date()) {
  const [maj, min] = parseVersion(baseVersion);
  return `${maj}.${min}.${Number(canaryPatch(date))}`;
}

function readBaseVersion(target) {
  const raw = target === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(target, 'utf8');
  const pkg = JSON.parse(raw);
  if (typeof pkg.version !== 'string') throw new Error(`${target} に version がありません。`);
  parseVersion(pkg.version);
  return pkg.version;
}

function main(argv) {
  let canary = false;
  let at = new Date();
  let target = 'package.json';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--canary') canary = true;
    else if (argv[i] === '--at') at = new Date(argv[++i]);
    else if (argv[i].startsWith('-') && argv[i] !== '-') throw new Error(`不明なオプションです: ${argv[i]}`);
    else target = argv[i];
  }
  if (Number.isNaN(at.getTime())) throw new Error('--at の日時を読めません。');
  const base = readBaseVersion(target);
  return canary ? canaryVersion(base, at) : base;
}

if (require.main === module) {
  try {
    process.stdout.write(`${main(process.argv.slice(2))}\n`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { parseVersion, canaryPatch, canaryVersion };
