// 配布ファイルを作る（ARCHITECTURE 4 章、AGENTS.repo.md 4 章）。先に `npm run build` を済ませておく。
//
// - kumie-<版>.vsix:      VS Code 拡張（@vscode/vsce で作る。中身は .vscodeignore で決める）
// - kumie-cli-<版>.zip:   CLI だけ（bin/kumie.cmd・dist/kumie.cjs・LICENSE）。Node.js で動かす
//
// 使い方: node tools/package.ts [--canary]（Canary は版に `-canary` を付けたファイル名にし、--pre-release かつ Canary(preview) 表記で生成する）

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const pkgPath = path.join(root, "package.json");
const pkgRaw = fs.readFileSync(pkgPath, "utf8");
const pkg = JSON.parse(pkgRaw) as { version: string; preview?: boolean };
const isCanary = process.argv.includes("--canary");

function parseSemver(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!m) throw new Error(`版の形式が X.Y.Z ではありません: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function nextCanaryVersion(v: string): string {
  const [maj, min, pat] = parseSemver(v);
  return maj === 0 ? `${maj}.${min}.${pat + 1}` : `${maj}.${min + 1}.0`;
}

/**
 * VS Code Marketplace / Open VSX の Pre-release 用の版番号（X.Y.Z の 3 整数のみ、同一版の再公開不可）。
 * 正式版（PATCH < 1000000）と衝突せず、CI 実行ごとに単調増加するよう `M.m.<1000000 + runNumber>` とする。
 */
function canaryMarketplaceVersion(baseVersion: string): string {
  const override = process.env.KUMIE_MARKETPLACE_VERSION?.trim();
  if (override) {
    parseSemver(override);
    return override;
  }
  const [maj, min] = parseSemver(baseVersion);
  const runNumRaw = process.env.GITHUB_RUN_NUMBER?.trim();
  const seq = runNumRaw && /^\d+$/.test(runNumRaw) ? Number(runNumRaw) : Math.floor(Date.now() / 60000) % 1000000;
  return `${maj}.${min}.${1000000 + seq}`;
}

function stripFrontmatter(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "");
}

const canaryVer = process.env.KUMIE_CANARY_VERSION?.trim() || nextCanaryVersion(pkg.version);
const suffix = isCanary ? `${canaryVer}-canary` : pkg.version;
const vsix = `kumie-${suffix}.vsix`;
const cliZip = `kumie-cli-${suffix}.zip`;

for (const f of ["dist/extension.cjs", "dist/worker.cjs", "dist/kumie.cjs", "ui/dist/index.html"]) {
  if (!fs.existsSync(path.join(root, f))) throw new Error(`${f} がありません。先に npm run build を実行してください`);
}

// VS Code 拡張。Marketplace / Open VSX 向けに README（英語・frontmatter 除去）・CHANGELOG・Canary(preview) メタデータを一時配置して梱包し、必ず復元する
const backups = new Map<string, string | null>();
function writeTemp(rel: string, content: string): void {
  const full = path.join(root, rel);
  if (!backups.has(full)) {
    backups.set(full, fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null);
  }
  fs.writeFileSync(full, content, "utf8");
}

// canary ブランチは main 統合後に削除されるため、画像・リンクの基準は常に main を使う
const baseContentUrl = "https://github.com/prankster-freedom/kumie/blob/main";
const baseImagesUrl = "https://github.com/prankster-freedom/kumie/raw/main";

try {
  const readmeEn = stripFrontmatter(fs.readFileSync(path.join(root, "README.en.md"), "utf8"));
  const canaryBanner = [
    "> **Canary(preview)**: This is a pre-release (Canary) build of Kumie for early testing. For stable releases, switch to the release version in your editor.",
    "",
    "",
  ].join("\n");
  writeTemp("README.md", isCanary ? `${canaryBanner}${readmeEn}` : readmeEn);

  const changelogEn = stripFrontmatter(fs.readFileSync(path.join(root, "release-notes.en.md"), "utf8"));
  writeTemp("CHANGELOG.md", changelogEn);

  if (isCanary) {
    const mpVer = canaryMarketplaceVersion(pkg.version);
    const canaryPkg = { ...pkg, version: mpVer, preview: true };
    writeTemp("package.json", `${JSON.stringify(canaryPkg, null, 2)}\n`);

    for (const nlsFile of ["package.nls.json", "package.nls.ja.json"]) {
      const nls = JSON.parse(fs.readFileSync(path.join(root, nlsFile), "utf8")) as Record<string, string>;
      if (nls["extension.description"] && !nls["extension.description"].startsWith("[Canary(preview)] ")) {
        nls["extension.description"] = `[Canary(preview)] ${nls["extension.description"]}`;
      }
      writeTemp(nlsFile, `${JSON.stringify(nls, null, 2)}\n`);
    }
    console.log(`Packaging Canary(preview) VSIX as version ${mpVer} -> ${vsix}`);
  }

  // 実行時の依存はすべてバンドル済みのため、node_modules を調べない
  const vsce = path.join(root, "node_modules", "@vscode", "vsce", "vsce");
  const vsceArgs = [
    vsce,
    "package",
    "--no-dependencies",
    "--baseContentUrl",
    baseContentUrl,
    "--baseImagesUrl",
    baseImagesUrl,
    "--out",
    vsix,
  ];
  if (isCanary) vsceArgs.push("--pre-release");
  const r = spawnSync(process.execPath, vsceArgs, { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
} finally {
  for (const [full, prev] of backups) {
    if (prev === null) {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } else {
      fs.writeFileSync(full, prev, "utf8");
    }
  }
}

// CLI の zip（無圧縮ではなく deflate。外部のツールに頼らず Node.js の zlib で作る）
writeZip(path.join(root, cliZip), [
  ["bin/kumie.cmd", fs.readFileSync(path.join(root, "bin", "kumie.cmd"))],
  ["dist/kumie.cjs", fs.readFileSync(path.join(root, "dist", "kumie.cjs"))],
  ["LICENSE", fs.readFileSync(path.join(root, "LICENSE"))],
]);
console.log(`${cliZip} (${fs.statSync(path.join(root, cliZip)).size} bytes)`);

/** ZIP（PKWARE APPNOTE の最小構成: ローカルヘッダー・中央ディレクトリ・終端レコード）を書く */
function writeZip(file: string, entries: Array<[string, Buffer]>): void {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  // 更新日時は固定（同じ入力から同じ zip を作る）。1980-01-01 00:00
  const dosTime = 0;
  const dosDate = (0 << 9) | (1 << 5) | 1;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // 展開に必要な版
    local.writeUInt16LE(0x0800, 6); // UTF-8 の名前
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, deflated);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // 作成した版
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + deflated.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, ...centrals, end]));
}
