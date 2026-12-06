// プロセス間の排他ロック（ARC-011）。ロックファイルに PID と取得時刻を書く。
//
// 新規作成だけを許す開き方（`wx`）で作るため、同じプロセス内の別の呼び出しとも直列化される。

import * as fs from "node:fs";
import { ErrorCode, KumieError, errno } from "./error.ts";
import { sleepSync } from "./util.ts";

const STALE_MS = 10 * 60 * 1000;
export const DEFAULT_TIMEOUT_MS = 60_000;

/** プロセスが存在するか（シグナル 0 は送信せず存在だけを確かめる。Windows では問い合わせ権限だけで調べる） */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // 存在するが権限がない場合
    return errno(e) === "EPERM";
  }
}

function isStale(file: string): boolean {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    // 消された直後は取り直せばよい。読めないだけでは古いとみなさない
    return false;
  }
  let info: { pid?: unknown; at?: unknown };
  try {
    info = JSON.parse(text);
  } catch {
    // 書き込み途中の可能性があるため、読めないだけでは古いとみなさない
    return false;
  }
  if (typeof info.pid !== "number" || typeof info.at !== "number") return true;
  if (Date.now() - info.at > STALE_MS) return true;
  return !Number.isSafeInteger(info.pid) || info.pid <= 0 || !isAlive(info.pid);
}

function tryAcquire(file: string): boolean {
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: "wx" });
    return true;
  } catch (e) {
    const c = errno(e);
    if (c === "EEXIST") return false;
    // Windows では、他の保持者が削除中のロックファイルを開くとアクセス拒否になる。使用中と同じに扱って待つ
    if (process.platform === "win32" && c === "EPERM") return false;
    throw e;
  }
}

/** ロックを取って `f` を実行する。`timeoutMs` を過ぎても取れなければ `LOCK_TIMEOUT` */
export function withLock<T>(file: string, timeoutMs: number, f: () => T): T {
  const deadline = Date.now() + timeoutMs;
  let wait = 25;
  while (!tryAcquire(file)) {
    if (isStale(file)) {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        // 他の保持者が消した
      }
      continue;
    }
    if (Date.now() > deadline) {
      throw new KumieError(ErrorCode.LockTimeout, `ロックを取得できません: ${file}`, { path: file });
    }
    sleepSync(wait);
    wait = Math.min(wait * 2, 500);
  }
  try {
    return f();
  } finally {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      // 消せなくても次の取得で古いものとして扱う
    }
  }
}
