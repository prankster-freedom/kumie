// 版番号・リリース本文・Canary チャネル判定・CLI 拡張 ID 解決の単体テスト

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { CANARY_EXTENSION_ID, EXTENSION_ID, resolveExtensionId } from "../../src/cli/main.ts";
import { conflictingExtensionId } from "../../src/extension/channel.ts";

const root = path.resolve(import.meta.dirname, "../..");
const versionScript = path.join(root, "tools", "version.cjs");
const releaseBodyScript = path.join(root, "tools", "release-body.cjs");
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kumie-rel-test-"));
  tmpDirs.push(dir);
  return dir;
}

after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

function runNode(script: string, args: string[], input?: string, cwd = root) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    input,
    encoding: "utf8",
  });
}

test("tools/version.cjs: 正式版・先頭ゼロ拒否・32bit上限・Canary JST 算出・未知引数エラー", () => {
  // 正式版（リポジトリの package.json）
  const formal = runNode(versionScript, []);
  assert.equal(formal.status, 0, formal.stderr);
  assert.match(formal.stdout.trim(), /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);

  // 標準入力から正式版
  const stdinFormal = runNode(versionScript, ["-"], JSON.stringify({ version: "1.2.3" }));
  assert.equal(stdinFormal.status, 0, stdinFormal.stderr);
  assert.equal(stdinFormal.stdout.trim(), "1.2.3");

  // 先頭ゼロ拒否
  const leadingZero = runNode(versionScript, ["-"], JSON.stringify({ version: "0.03.0" }));
  assert.notEqual(leadingZero.status, 0);

  // 32 ビット符号付き整数上限（2,147,483,647）検査
  const maxOk = runNode(versionScript, ["-"], JSON.stringify({ version: "0.3.2147483647" }));
  assert.equal(maxOk.status, 0, maxOk.stderr);
  const overMax = runNode(versionScript, ["-"], JSON.stringify({ version: "0.3.2147483648" }));
  assert.notEqual(overMax.status, 0);

  // --canary --at の JST 算出（2026-12-13T00:00:00Z = 2026-12-13 09:00:00 JST -> ttt = floor(9/24 * 1000) = 375）
  const canaryJst = runNode(versionScript, ["--canary", "--at", "2026-12-13T00:00:00Z", "-"], JSON.stringify({ version: "0.3.0" }));
  assert.equal(canaryJst.status, 0, canaryJst.stderr);
  assert.equal(canaryJst.stdout.trim(), "0.3.261213375");

  // 日付またぎ（UTC 2026-12-12T15:00:00Z = JST 2026-12-13 00:00:00 -> ttt = 000）
  const canaryMidnight = runNode(versionScript, ["--canary", "--at", "2026-12-12T15:00:00Z", "-"], JSON.stringify({ version: "1.4.2" }));
  assert.equal(canaryMidnight.status, 0, canaryMidnight.stderr);
  assert.equal(canaryMidnight.stdout.trim(), "1.4.261213000");

  // 未知引数エラー
  const unknown = runNode(versionScript, ["--unknown"]);
  assert.notEqual(unknown.status, 0);
});

test("tools/release-body.cjs: 正式版の日本語節必須・英語節連結・Canary の新ファイル名出力", () => {
  const dir = makeTmpDir();
  const outFormal = path.join(dir, "formal.md");

  // 正式版（現行リポジトリの 0.3.0 節を使用）
  const formal = runNode(releaseBodyScript, ["0.3.0", "kumie-v0.3.0", "prankster-freedom/kumie", outFormal]);
  assert.equal(formal.status, 0, formal.stderr);
  const formalBody = fs.readFileSync(outFormal, "utf8");
  assert.ok(formalBody.includes("kumie-0.3.0.vsix"));
  assert.ok(formalBody.includes("kumie-cli-0.3.0.zip"));
  assert.ok(formalBody.includes("## 0.3.0"));

  // 日本語節がない版は失敗する
  const outMissing = path.join(dir, "missing.md");
  const missing = runNode(releaseBodyScript, ["9.9.9", "kumie-v9.9.9", "prankster-freedom/kumie", outMissing]);
  assert.notEqual(missing.status, 0);

  // Canary 版は新ファイル名と同時有効化禁止の注意を英日で出力する
  const outCanary = path.join(dir, "canary.md");
  const canary = runNode(releaseBodyScript, [
    "0.3.261213375",
    "kumie-canary-v0.3.261213375",
    "prankster-freedom/kumie",
    outCanary,
    "--canary",
    "0.3.261213375-canary (build id: 12345)",
    "abcdef1234567890",
  ]);
  assert.equal(canary.status, 0, canary.stderr);
  const canaryBody = fs.readFileSync(outCanary, "utf8");
  assert.ok(canaryBody.includes("kumie-canary-0.3.261213375.vsix"));
  assert.ok(canaryBody.includes("kumie-canary-cli-0.3.261213375.zip"));
  assert.ok(canaryBody.includes("miyabitones.kumie-canary"));
  assert.ok(canaryBody.includes("miyabitones.kumie"));
  assert.ok(canaryBody.includes("0.3.261213375-canary (build id: 12345)"));
  // 版付きタグのダウンロード URL と、古い Canary が自動で消える旨を示す
  assert.ok(canaryBody.includes("/releases/download/kumie-canary-v0.3.261213375/kumie-canary-0.3.261213375.vsix"));
  assert.ok(canaryBody.includes("古いプレリリースは自動で削除されます"));
  assert.ok(canaryBody.includes("Older Canary pre-releases are deleted automatically"));
});

test("conflictingExtensionId: Canary 拡張のみ正式版 ID を返し、正式版は null を返す", () => {
  assert.equal(conflictingExtensionId("miyabitones.kumie-canary"), "miyabitones.kumie");
  assert.equal(conflictingExtensionId("miyabitones.kumie"), null);
  assert.equal(conflictingExtensionId(""), null);
  assert.equal(conflictingExtensionId("-canary"), null);
  assert.equal(conflictingExtensionId("miyabitones.-canary"), null);
});

test("resolveExtensionId: KUMIE_EXTENSION_ID 優先、未指定時は版表記の -canary で判定する", () => {
  assert.equal(resolveExtensionId("miyabitones.kumie-canary", "0.3.0"), CANARY_EXTENSION_ID);
  assert.equal(resolveExtensionId("miyabitones.kumie", "0.3.261213375-canary (build id: 1)"), EXTENSION_ID);
  assert.equal(resolveExtensionId(undefined, "0.3.261213375-canary (build id: 1)"), CANARY_EXTENSION_ID);
  assert.equal(resolveExtensionId("  ", "0.3.0 (build id: 1)"), EXTENSION_ID);
  assert.equal(resolveExtensionId(undefined, "0.3.0"), EXTENSION_ID);
});
