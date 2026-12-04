'use strict';
// GitHub Release の本文を作る（手順は doc/9.運用資料_リリース手順.md）。
// - 正式版（.github/workflows/release.yml）: 英語・日本語の使い方（配布ファイルのダウンロードとインストール）に、
//   release-notes.en.md・release-notes.md の該当版の節を添える。日本語の節がなければ失敗する（書き忘れを公開前に止める）。
// - Canary 版（.github/workflows/canary-release.yml）: `--canary` を付けると、リリースノートの代わりに
//   検証用であることとビルド元のコミットを示す（リリースノートは求めない）。
// 使い方: node tools/release-body.cjs <版> <タグ> <owner/repo> <出力ファイル> [--canary <ファイル名> <版の表記> <コミット>]
const fs = require('node:fs');

const [version, tag, repo, out, mode, canaryFile, canaryLabel, canarySha] = process.argv.slice(2);
const canary = mode === '--canary';
if (!version || !tag || !repo || !out || (mode && !canary) || (canary && (!canaryFile || !canaryLabel || !canarySha))) {
  console.error('使い方: node tools/release-body.cjs <版> <タグ> <owner/repo> <出力ファイル> [--canary <ファイル名> <版の表記> <コミット>]');
  process.exit(2);
}

const file = canary ? canaryFile : `kumie-${version}-windows-x64.zip`;
const label = canary ? canaryLabel : `${version} (build id: <run_id>)`;
const dir = `$env:LOCALAPPDATA\\Programs\\Kumie`;
const url = `https://github.com/${repo}/releases/download/${tag}/${file}`;

/** `## <版>（日付）` から次の `## ` の手前までを取り出す */
function section(path) {
  if (!fs.existsSync(path)) return '';
  const text = fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^##\\s+${escaped}(?![0-9A-Za-z.-])[^\\n]*\\n[\\s\\S]*?(?=^##\\s|(?![\\s\\S]))`, 'm');
  const m = text.match(re);
  return m ? m[0].trim() : '';
}

let ja = '';
let en = '';
if (canary) {
  const commit = `[\`${canarySha.slice(0, 7)}\`](https://github.com/${repo}/commit/${canarySha})`;
  en = ['## About this build', '', `Pre-release build from the \`canary\` branch (commit ${commit}) for verification. It is replaced by every push to \`canary\`. Use the official release for regular work.`].join('\n');
  ja = ['## このビルドについて', '', `\`canary\` ブランチ（コミット ${commit}）から作った検証用のプレリリースです。\`canary\` へ push するたびに作り直されます。普段の作業には正式版をお使いください。`].join('\n');
} else {
  ja = section('release-notes.md');
  if (!ja) {
    console.error(`release-notes.md に ${version} の節がありません。`);
    process.exit(1);
  }
  en = section('release-notes.en.md');
}

// 展開して PATH に加える手順（PowerShell）。kumie.exe と kumie-app.exe は同じフォルダに置く（kumie ui が隣のアプリを起動するため）
const install = [
  '```powershell',
  `Invoke-WebRequest ${url} -OutFile ${file}`,
  `Expand-Archive .\\${file} -DestinationPath "${dir}" -Force`,
  `[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ";${dir}", 'User')`,
  '```',
];

const headerEn = [
  '## How to install',
  '',
  `Windows (x64) only. Download [**${file}**](${url}), extract it, and add the folder to \`PATH\` (Git 2.38+ and the Microsoft Edge WebView2 Runtime are required; Windows 11 includes WebView2).`,
  '',
  ...install,
  '',
  '- Open a new terminal, then run `kumie ui` in a project folder to start the desktop app.',
  `- \`kumie --version\` shows \`${label}\`.`,
  `- \`Source code (zip / tar.gz)\` below is the developer repository. Please use **\`${file}\`**.`,
  '',
];

const headerJa = [
  '## インストール方法',
  '',
  `Windows（x64）専用です。[**${file}**](${url}) をダウンロードして展開し、そのフォルダを \`PATH\` に加えてください（Git 2.38 以降と Microsoft Edge WebView2 ランタイムが必要です。Windows 11 には WebView2 が入っています）。`,
  '',
  ...install,
  '',
  '- 新しいターミナルを開き、プロジェクトのフォルダで `kumie ui` を実行するとデスクトップアプリが起動します。',
  `- \`kumie --version\` で \`${label}\` と表示されます。`,
  `- 下部の \`Source code (zip / tar.gz)\` は開発者向けのリポジトリ全体です。利用者は **\`${file}\`** をお使いください。`,
  '',
];

const parts = [];
if (canary) parts.push(en, '');
parts.push(...headerEn);
if (!canary && en) parts.push(en, '');
parts.push('---', '');
if (canary) parts.push(ja, '');
parts.push(...headerJa);
if (!canary) parts.push(ja, '');
fs.writeFileSync(out, parts.join('\n'), 'utf8');
console.log(`release body: ${out}`);
