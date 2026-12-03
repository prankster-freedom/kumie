import { open, readFile, rm } from 'node:fs/promises';
import { SoratreeError } from './errors.js';

// プロセス間の排他ロック（ARC-011）。ロックファイルに PID と取得時刻を書く。

const STALE_MS = 10 * 60 * 1000;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM は「存在するが権限がない」
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function isStale(path: string): Promise<boolean> {
  try {
    const info = JSON.parse(await readFile(path, 'utf8')) as { pid?: number; at?: number };
    if (typeof info.pid !== 'number' || typeof info.at !== 'number') return true;
    if (Date.now() - info.at > STALE_MS) return true;
    return !isAlive(info.pid);
  } catch {
    // 書き込み途中の可能性があるため、読めないだけでは古いとみなさない
    return false;
  }
}

async function tryAcquire(path: string): Promise<boolean> {
  try {
    const fh = await open(path, 'wx');
    await fh.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
    await fh.close();
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return false;
    // Windows では、他の保持者が削除中（削除待ち）のロックファイルを開くと EPERM / EACCES になる。
    // 使用中と同じに扱って待つ（本当に権限がない場合は LOCK_TIMEOUT になる）
    if (process.platform === 'win32' && (code === 'EPERM' || code === 'EACCES')) return false;
    throw e;
  }
}

/** ロックを取って fn を実行する。timeoutMs を過ぎても取れなければ LOCK_TIMEOUT。 */
export async function withLock<T>(path: string, fn: () => Promise<T>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let wait = 25;
  while (!(await tryAcquire(path))) {
    if (await isStale(path)) {
      await rm(path, { force: true });
      continue;
    }
    if (Date.now() > deadline) {
      throw new SoratreeError('LOCK_TIMEOUT', `ロックを取得できません: ${path}`, { path });
    }
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait * 2, 500);
  }
  try {
    return await fn();
  } finally {
    await rm(path, { force: true });
  }
}
