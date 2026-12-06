// ローカルホワイトボード（FR-040）。`.shared-board/` の外を指すパスは受け付けない（ARC-013）。
//
// ファイル名の検査と追記の見出しは、リモートホワイトボード（`remote-board.ts`、FR-092）と共通にする。

import * as fs from "node:fs";
import * as path from "node:path";
import { ErrorCode, KumieError, errno } from "./error.ts";
import { type BoardEntry, compareStr } from "./types.ts";
import { absolute, isDir, isStrictlyWithin, isoFrom } from "./util.ts";

function invalidName(name: string): KumieError {
  return KumieError.invalid(`ホワイトボードのファイル名が不正です: ${name}`);
}

const DRIVE = /^[A-Za-z]:/;

/**
 * ホワイトボードのファイル名を `/` 区切りの相対パスにする。
 * 空・絶対パス・ドライブ文字・空や `.`・`..` の区切りは拒否する（ARC-013）
 */
export function normalizeName(name: string): string {
  const n = name.replaceAll("\\", "/").trim();
  if (n === "" || n.startsWith("/") || DRIVE.test(n) || n.split("/").some((s) => s === "" || s === "." || s === "..")) {
    throw invalidName(name);
  }
  return n;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** ローカル時刻を UTC からの差つきで表す（例: 2026-12-03 18:00 +09:00） */
export function formatLocal(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} ${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** 追記の見出し（日時と投稿者） */
export function appendHeader(author: string, now: Date): string {
  return `## ${formatLocal(now)} — ${author}`;
}

/** 現在の内容 `current`（なければ undefined）に、見出しと本文を足した内容 */
export function appended(current: string | undefined, header: string, text: string): string {
  const cur = current ?? "";
  const prefix = cur === "" || cur.endsWith("\n\n") ? "" : cur.endsWith("\n") ? "\n" : "\n\n";
  return `${cur}${prefix}${header}\n\n${text.trimEnd()}\n`;
}

export class Board {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** 掲示板内の相対パスを絶対パスにする。外に出るものは拒否する */
  resolve(name: string): string {
    const n = name.replaceAll("\\", "/").trim();
    if (n === "" || n.startsWith("/") || DRIVE.test(n) || n.split("/").some((s) => s === "..")) throw invalidName(name);
    const base = absolute(this.dir);
    const abs = absolute(path.join(base, n));
    if (!isStrictlyWithin(base, abs)) throw invalidName(name);
    return abs;
  }

  list(): BoardEntry[] {
    const result: BoardEntry[] = [];
    const walk = (dir: string): void => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch (e) {
        if (errno(e) === "ENOENT") return;
        throw e;
      }
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile()) {
          const m = fs.statSync(abs);
          result.push({
            name: path.relative(this.dir, abs).split(path.sep).join("/"),
            size: m.size,
            modifiedAt: isoFrom(m.mtime),
          });
        }
      }
    };
    walk(this.dir);
    return result.sort((a, b) => compareStr(b.modifiedAt, a.modifiedAt) || compareStr(a.name, b.name));
  }

  /** 開く処理を差し替えられる形（ホストごとの開き方とテスト用）。`launch` には開くフォルダの絶対パスが入る */
  openFolderWith(launch: (dir: string) => void): void {
    if (!isDir(this.dir)) throw KumieError.notFound("ローカルホワイトボードは未作成です");
    // エクスプローラーは区切りが `/` のパスを開けず、別の場所を表示する
    const dir = absolute(this.dir).replaceAll("/", "\\");
    try {
      launch(dir);
    } catch (e) {
      if (e instanceof KumieError) throw e;
      throw new KumieError(ErrorCode.Unsupported, `エクスプローラーで開けません: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  show(name: string): string {
    const abs = this.resolve(name);
    try {
      return fs.readFileSync(abs).toString("utf8");
    } catch (e) {
      if (errno(e) === "ENOENT") throw KumieError.notFound(`ローカルホワイトボードのファイルがありません: ${name}`);
      throw e;
    }
  }

  /** 新規作成。既にあれば `overwrite` 指定時のみ上書き */
  post(name: string, text: string, overwrite: boolean): BoardEntry {
    const abs = this.resolve(name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    try {
      fs.writeFileSync(abs, text, { flag: overwrite ? "w" : "wx" });
    } catch (e) {
      if (errno(e) === "EEXIST") throw new KumieError(ErrorCode.AlreadyExists, `既に存在します: ${name}（追記は append）`);
      throw e;
    }
    return this.entry(name, abs);
  }

  /** 日時と投稿者の見出しを付けて追記する。ファイルがなければ作る */
  append(name: string, text: string, author: string, now: Date = new Date()): BoardEntry {
    const abs = this.resolve(name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    let cur: string | undefined;
    try {
      cur = fs.readFileSync(abs, "utf8");
    } catch {
      cur = undefined;
    }
    // 追記分だけを書き足す（既存の内容は書き直さない）
    const all = appended(cur, appendHeader(author, now), text);
    fs.appendFileSync(abs, all.slice(cur?.length ?? 0));
    return this.entry(name, abs);
  }

  private entry(name: string, abs: string): BoardEntry {
    const m = fs.statSync(abs);
    return { name: normalizeName(name), size: m.size, modifiedAt: isoFrom(m.mtime) };
  }
}
