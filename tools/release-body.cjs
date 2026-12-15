'use strict';
// GitHub Release の本文を作る（手順は doc/9.運用資料_リリース手順.md）。
// - 正式版（.github/workflows/release.yml）: 英語・日本語の使い方（配布ファイルのダウンロードとインストール）に、
//   release-notes.en.md・release-notes.md の該当版の節を添える。日本語の節がなければ失敗する（書き忘れを公開前に止める）。
// - Canary 版（.github/workflows/canary-release.yml）: `--canary` を付けると、リリースノートの代わりに
//   検証用であることとビルド元のコミット、古い Canary が自動で消えることを示す（リリースノートは求めない）。
//   タグは版付きの kumie-canary-v<版>（ダウンロード URL に使う）。
// 配布ファイルは VS Code 拡張（正式版 kumie-<版>.vsix / Canary kumie-canary-<版>.vsix）と CLI だけの zip（正式版 kumie-cli-<版>.zip / Canary kumie-canary-cli-<版>.zip）。
// 使い方: node tools/release-body.cjs <版> <タグ> <owner/repo> <出力ファイル> [--canary <版の表記> <コミット>]
const fs = require('node:fs');

const [version, tag, repo, out, mode, canaryLabel, canarySha] = process.argv.slice(2);
const canary = mode === '--canary';
if (!version || !tag || !repo || !out || (mode && !canary) || (canary && (!canaryLabel || !canarySha))) {
  console.error('使い方: node tools/release-body.cjs <版> <タグ> <owner/repo> <出力ファイル> [--canary <版の表記> <コミット>]');
  process.exit(2);
}

const vsix = canary ? `kumie-canary-${version}.vsix` : `kumie-${version}.vsix`;
const cli = canary ? `kumie-canary-cli-${version}.zip` : `kumie-cli-${version}.zip`;
const label = canary ? canaryLabel : `${version} (build id: <run_id>)`;
const dir = `$env:LOCALAPPDATA\\Programs\\Kumie`;
const url = (file) => `https://github.com/${repo}/releases/download/${tag}/${file}`;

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
  en = [
    '## About this build',
    '',
    `Verification pre-release build (commit ${commit}) generated on every push to \`canary\` and after each official release. Older Canary pre-releases are deleted automatically when a new one is published. Use the official release for regular work. In VS Code, do not enable **Kumie Canary** (\`miyabitones.kumie-canary\`) at the same time as the stable **Kumie** extension (\`miyabitones.kumie\`).`,
  ].join('\n');
  ja = [
    '## このビルドについて',
    '',
    `\`canary\` ブランチへの push および正式版リリース後に作成される検証用のプレリリースです（コミット ${commit}）。新しい Canary が公開されると古いプレリリースは自動で削除されます。普段の作業には正式版をお使いください。VS Code では **Kumie Canary**（\`miyabitones.kumie-canary\`）と正式版の **Kumie**（\`miyabitones.kumie\`）を同時に有効にしないでください。`,
  ].join('\n');
} else {
  ja = section('release-notes.md');
  if (!ja) {
    console.error(`release-notes.md に ${version} の節がありません。`);
    process.exit(1);
  }
  en = section('release-notes.en.md');
}

// VS Code 拡張を入れる手順（PowerShell）
const installVsix = ['```powershell', `Invoke-WebRequest ${url(vsix)} -OutFile ${vsix}`, `code --install-extension .\\${vsix}`, '', '```'];

// CLI だけを使う手順（PowerShell）。展開した bin を PATH に加える（未登録のときだけ追加）
const installCli = [
  '```powershell',
  `Invoke-WebRequest ${url(cli)} -OutFile ${cli}`,
  `Expand-Archive .\\${cli} -DestinationPath "${dir}" -Force`,
  `$bin = "${dir}\\bin"`,
  `$entries = @([Environment]::GetEnvironmentVariable('Path', 'User') -split ';' | Where-Object { $_ })`,
  `if ($entries -notcontains $bin) {`,
  `  [Environment]::SetEnvironmentVariable('Path', (($entries + $bin) -join ';'), 'User')`,
  `}`,
  '',
  '```',
];

const headerEn = [
  '## How to install',
  '',
  `Kumie is a VS Code extension with a command-line tool. It contains no executable files (exe). Git 2.38+ is required.`,
  '',
  `**VS Code extension (recommended)**: download [**${vsix}**](${url(vsix)}) and install it (or use *Extensions: Install from VSIX...* in VS Code).`,
  '',
  ...installVsix,
  '',
  '- Run **Kumie: ダッシュボードを開く** from the Command Palette to open the dashboard.',
  '- In the VS Code integrated terminal, the `kumie` command is available (it runs on the Node.js bundled with VS Code).',
  '',
  `**CLI only (without VS Code)**: requires Node.js 22 or later. Download [**${cli}**](${url(cli)}), extract it, and add its \`bin\` folder to \`PATH\`.`,
  '',
  ...installCli,
  '',
  `- \`kumie --version\` shows \`${label}\`.`,
  `- \`Source code (zip / tar.gz)\` below is the developer repository. Please use **\`${vsix}\`** or **\`${cli}\`**.`,
  '',
];

const headerJa = [
  '## インストール方法',
  '',
  'Kumie は VS Code 拡張とコマンドラインツールです。実行ファイル（exe）は含みません。Git 2.38 以降が必要です。',
  '',
  `**VS Code 拡張（推奨）**: [**${vsix}**](${url(vsix)}) をダウンロードして入れてください（VS Code の「拡張機能: VSIX からのインストール...」でも入れられます）。`,
  '',
  ...installVsix,
  '',
  '- コマンドパレットで **Kumie: ダッシュボードを開く** を実行するとダッシュボードが開きます。',
  '- VS Code の統合ターミナルで `kumie` コマンドを使えます（VS Code に同梱の Node.js で動きます）。',
  '',
  `**CLI だけを使う（VS Code なし）**: Node.js 22 以降が必要です。[**${cli}**](${url(cli)}) をダウンロードして展開し、中の \`bin\` フォルダを \`PATH\` に加えてください。`,
  '',
  ...installCli,
  '',
  `- \`kumie --version\` で \`${label}\` と表示されます。`,
  `- 下部の \`Source code (zip / tar.gz)\` は開発者向けのリポジトリ全体です。利用者は **\`${vsix}\`** または **\`${cli}\`** をお使いください。`,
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
