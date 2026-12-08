// パスと日時の補助。

import * as fs from "node:fs";
import * as path from "node:path";

/** 絶対パスにし、`.`・`..` を畳む（存在しないパスにも使える） */
export function absolute(p: string): string {
  return path.resolve(p);
}

/**
 * 存在するパスは実パス（シンボリックリンク・Windows の短い名前を解決した形）にする。
 * git が返すパスと比べるため（Windows の `RUNNER~1` など）。
 */
export function realPath(p: string): string {
  const abs = absolute(p);
  try {
    return fs.realpathSync.native(abs);
  } catch {
    return abs;
  }
}

/** `child` が `parent` 自身またはその配下か（どちらも実パスで渡す） */
export function isWithin(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** `parent` の真の配下か（自身は含まない） */
export function isStrictlyWithin(parent: string, child: string): boolean {
  return path.relative(parent, child) !== "" && isWithin(parent, child);
}

/** 同じパスか（Windows は大文字・小文字を区別しない） */
export function samePath(a: string, b: string): boolean {
  return path.relative(a, b) === "";
}

/** `2026-12-03T00:00:00.000Z` の形の現在時刻 */
export function isoNow(): string {
  return new Date().toISOString();
}

export function isoFrom(t: Date): string {
  return t.toISOString();
}

/** 日時の文字列を比べられる値（ミリ秒）にする（読めなければ undefined） */
export function parseTime(s: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s.trim())) return undefined;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : t;
}

/** 指定ミリ秒だけ同期的に待つ（コアは同期処理のため） */
export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 指定ミリ秒だけ非同期に待つ */
export function sleepAsync(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 同時実行数を制限して配列を非同期マップする */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx] as T, idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function exists(p: string): boolean {
  return fs.existsSync(p);
}

/** 空でない行（CRLF も扱う） */
export function lines(text: string): string[] {
  return text.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l)).filter((l) => l !== "");
}

/** 一時ファイルに書いてから置き換える */
let tmpSeq = 0;
export function writeAtomic(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${tmpSeq++}.tmp`;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, file);
}
