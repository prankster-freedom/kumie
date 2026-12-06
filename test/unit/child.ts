// 並行の確かめ（TC-AGT-002・TC-LCK-001）に使う子プロセス。コアは同期処理のため、並行はプロセスを分けて作る。
// 使い方:
//   node test/unit/child.ts meta <メタデータのフォルダ> <Worktree 名> <メモ>
//   node test/unit/child.ts lock <ロックファイル> <記録ファイル>

import * as fs from "node:fs";
import { MetadataStore } from "../../src/core/metadata.ts";
import { withLock } from "../../src/core/lock.ts";
import { sleepSync } from "../../src/core/util.ts";

const [mode, a, b, c] = process.argv.slice(2);
if (mode === "meta" && a && b && c !== undefined) {
  new MetadataStore(a).update(b, { note: c });
} else if (mode === "lock" && a && b) {
  withLock(a, 30_000, () => {
    fs.appendFileSync(b, `start ${process.pid}\n`);
    sleepSync(20);
    fs.appendFileSync(b, `end ${process.pid}\n`);
  });
} else {
  process.stderr.write("使い方が違います\n");
  process.exitCode = 2;
}
