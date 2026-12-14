// 配布ファイルを作る（ARCHITECTURE 4 章、AGENTS.repo.md 4 章、release スキルの vscode-publishing.md）。先に `npm run build` を済ませておく。
//
// - 正式版: kumie-<X.Y.Z>.vsix / kumie-cli-<X.Y.Z>.zip
// - Canary: kumie-canary-<X.Y.P>.vsix / kumie-canary-cli-<X.Y.P>.zip
//
// 使い方: node tools/package.ts [--canary]（Canary は環境変数 KUMIE_VERSION_OVERRIDE または KUMIE_CANARY_VERSION で X.Y.P を渡し、別拡張 miyabitones.kumie-canary + preview: true として生成する）

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const pkgPath = path.join(root, "package.json");
const pkgRaw = fs.readFileSync(pkgPath, "utf8");
const pkg = JSON.parse(pkgRaw) as { name: string; displayName: string; version: string; preview?: boolean };
const isCanary = process.argv.includes("--canary");

const MAX_VERSION_INT = 2147483647;

function parseSemver(v: string): [number, number, number] {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v);
  if (!m) throw new Error(`版の形式が X.Y.Z ではありません: ${v}`);
  const nums: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (nums.some((n) => n > MAX_VERSION_INT)) {
    throw new Error(`版の各数値が上限（${MAX_VERSION_INT}）を超えています: ${v}`);
  }
  return nums;
}

/**
 * Canary 梱包用の版番号（X.Y.P）を環境変数から取得して検証する。
 * `KUMIE_VERSION_OVERRIDE`（`<X.Y.P>-canary (build id: <run_id>)`）を優先し、
 * 未指定時は `KUMIE_CANARY_VERSION`（`<X.Y.P>`）を使う。形式が合わなければ即エラー終了する。
 */
function resolveCanaryVersion(): string {
  const override = process.env.KUMIE_VERSION_OVERRIDE?.trim();
  if (override) {
    const m = /^(\d+\.\d+\.\d+)-canary \(build id: [^)]+\)$/.exec(override);
    if (!m) {
      throw new Error(`KUMIE_VERSION_OVERRIDE の形式が '<X.Y.P>-canary (build id: <run_id>)' ではありません: ${override}`);
    }
    parseSemver(m[1]!);
    return m[1]!;
  }
  const direct = process.env.KUMIE_CANARY_VERSION?.trim();
  if (direct) {
    parseSemver(direct);
    return direct;
  }
  throw new Error("Canary 梱包には環境変数 KUMIE_VERSION_OVERRIDE（または KUMIE_CANARY_VERSION）が必要です。");
}

function stripFrontmatter(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "");
}

const canaryVer = isCanary ? resolveCanaryVersion() : undefined;
const vsix = isCanary ? `kumie-canary-${canaryVer}.vsix` : `kumie-${pkg.version}.vsix`;
const cliZip = isCanary ? `kumie-canary-cli-${canaryVer}.zip` : `kumie-cli-${pkg.version}.zip`;

for (const f of ["dist/extension.cjs", "dist/worker.cjs", "dist/kumie.cjs", "ui/dist/index.html"]) {
  if (!fs.existsSync(path.join(root, f))) throw new Error(`${f} がありません。先に npm run build を実行してください`);
}

// VS Code 拡張。Marketplace / Open VSX 向けに README（英語・frontmatter 除去）・CHANGELOG・Canary メタデータを一時配置して梱包し、必ず復元する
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
    "> **Canary**: This is a verification Canary build of Kumie. Use the stable **Kumie** extension (`miyabitones.kumie`) for daily work, and **do not enable both Kumie and Kumie Canary at the same time**.",
    ">",
    "> **Canary**: 検証用の Canary 版です。普段の作業には正式版の **Kumie**（`miyabitones.kumie`）をお使いください。**正式版と Canary 版を同時に有効にしないでください。**",
    "",
    "",
  ].join("\n");
  writeTemp("README.md", isCanary ? `${canaryBanner}${readmeEn}` : readmeEn);

  const changelogEn = stripFrontmatter(fs.readFileSync(path.join(root, "release-notes.en.md"), "utf8"));
  writeTemp("CHANGELOG.md", changelogEn);

  if (isCanary && canaryVer) {
    const canaryPkg = {
      ...pkg,
      name: "kumie-canary",
      displayName: "Kumie Canary",
      version: canaryVer,
      preview: true,
    };
    writeTemp("package.json", `${JSON.stringify(canaryPkg, null, 2)}\n`);

    const nlsNotices: Record<string, string> = {
      "package.nls.json": "[Canary] Verification build. Use stable Kumie for daily work and do not enable both at the same time. ",
      "package.nls.ja.json": "[Canary] 検証用の Canary 版です。普段の作業には正式版（Kumie）を使い、正式版と同時に有効にしないでください。",
    };
    for (const [nlsFile, notice] of Object.entries(nlsNotices)) {
      const nls = JSON.parse(fs.readFileSync(path.join(root, nlsFile), "utf8")) as Record<string, string>;
      if (nls["extension.description"] && !nls["extension.description"].startsWith("[Canary] ")) {
        nls["extension.description"] = `${notice}${nls["extension.description"]}`;
      }
      writeTemp(nlsFile, `${JSON.stringify(nls, null, 2)}\n`);
    }
    console.log(`Packaging Kumie Canary VSIX (${canaryPkg.name}@${canaryVer}) -> ${vsix}`);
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
