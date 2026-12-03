import { appendFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { SoratreeError, invalid } from './errors.js';
import type { BoardEntry } from './types.js';

// 共有掲示板（FR-040）。.shared-board/ の外を指すパスは受け付けない（ARC-013）。

export class Board {
  constructor(readonly dir: string) {}

  /** 掲示板内の相対パスを絶対パスにする。外に出るものは拒否する。 */
  resolve(name: string): string {
    const n = name.replace(/\\/g, '/').trim();
    if (!n || isAbsolute(n) || /^[A-Za-z]:/.test(n) || n.split('/').some((s) => s === '..')) {
      throw invalid(`掲示板のファイル名が不正です: ${name}`);
    }
    const abs = resolve(this.dir, n);
    const rel = relative(resolve(this.dir), abs);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw invalid(`掲示板のファイル名が不正です: ${name}`);
    return abs;
  }

  async list(): Promise<BoardEntry[]> {
    const result: BoardEntry[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw e;
      }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const abs = join(dir, e.name);
        if (e.isDirectory()) await walk(abs);
        else if (e.isFile()) {
          const s = await stat(abs);
          const name = relative(this.dir, abs).split(sep).join('/');
          result.push({ name, size: s.size, modifiedAt: s.mtime.toISOString() });
        }
      }
    };
    await walk(this.dir);
    return result.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  async show(name: string): Promise<string> {
    try {
      return await readFile(this.resolve(name), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new SoratreeError('NOT_FOUND', `掲示板のファイルがありません: ${name}`);
      }
      throw e;
    }
  }

  /** 新規作成。既にあれば overwrite 指定時のみ上書き。 */
  async post(name: string, text: string, overwrite = false): Promise<BoardEntry> {
    const abs = this.resolve(name);
    await mkdir(dirname(abs), { recursive: true });
    try {
      await writeFile(abs, text, { flag: overwrite ? 'w' : 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new SoratreeError('ALREADY_EXISTS', `既に存在します: ${name}（追記は append）`);
      }
      throw e;
    }
    return this.entry(name, abs);
  }

  /** 日時と投稿者の見出しを付けて追記する。ファイルがなければ作る。 */
  async append(name: string, text: string, author: string, now = new Date()): Promise<BoardEntry> {
    const abs = this.resolve(name);
    await mkdir(dirname(abs), { recursive: true });
    const header = `## ${formatLocal(now)} — ${author}`;
    let prefix = '';
    try {
      const cur = await readFile(abs, 'utf8');
      prefix = cur === '' ? '' : cur.endsWith('\n\n') ? '' : cur.endsWith('\n') ? '\n' : '\n\n';
    } catch {
      // 新規
    }
    await appendFile(abs, `${prefix}${header}\n\n${text.replace(/\s+$/, '')}\n`);
    return this.entry(name, abs);
  }

  private async entry(name: string, abs: string): Promise<BoardEntry> {
    const s = await stat(abs);
    return { name: name.replace(/\\/g, '/'), size: s.size, modifiedAt: s.mtime.toISOString() };
  }
}

/** ローカル時刻を UTC からの差つきで表す（例: 2026-12-03 18:00 +09:00） */
export function formatLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} ` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}
