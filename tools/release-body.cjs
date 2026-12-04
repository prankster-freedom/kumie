'use strict';
// GitHub Release の本文を作る（.github/workflows/release.yml から呼ぶ。手順は doc/9.運用資料_リリース手順.md）。
// 英語・日本語の使い方（配布ファイルのダウンロードとインストール）に、release-notes.en.md・release-notes.md の
// 該当版の節を添える。日本語の節がなければ失敗する（リリースノートの書き忘れを公開前に止める）。
// 使い方: node tools/release-body.cjs <版> <タグ> <owner/repo> <出力ファイル>
const fs = require('node:fs');

const [version, tag, repo, out] = process.argv.slice(2);
if (!version || !tag || !repo || !out) {
  console.error('使い方: node tools/release-body.cjs <版> <タグ> <owner/repo> <出力ファイル>');
  process.exit(2);
}

const file = `kumie-${version}-windows-x64.zip`;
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

const ja = section('release-notes.md');
if (!ja) {
  console.error(`release-notes.md に ${version} の節がありません。`);
  process.exit(1);
}
const en = section('release-notes.en.md');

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
  `- \`kumie --version\` shows \`${version} (build id: <run_id>)\`.`,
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
  `- \`kumie --version\` で \`${version} (build id: <run_id>)\` と表示されます。`,
  `- 下部の \`Source code (zip / tar.gz)\` は開発者向けのリポジトリ全体です。利用者は **\`${file}\`** をお使いください。`,
  '',
];

const parts = [...headerEn];
if (en) parts.push(en, '');
parts.push('---', '', ...headerJa, ja, '');
fs.writeFileSync(out, parts.join('\n'), 'utf8');
console.log(`release body: ${out}`);
