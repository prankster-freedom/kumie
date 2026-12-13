// リモートホワイトボード（FR-092、ARC-015）。Orphan ブランチのファイルを、Worktree を作らずに読み書きする。
//
// 書き込みは、ベアリポジトリの中で一時インデックスを使ってコミットを作り、強制せずに origin へ push する。
// push が拒否されたら取得し直して当て直す。

import * as fs from "node:fs";
import * as path from "node:path";
import { appendHeader, appended, normalizeName } from "./board.ts";
import { ErrorCode, KumieError } from "./error.ts";
import { git } from "./git.ts";
import type { Project } from "./project.ts";
import { sharesHistory, sharesHistoryAsync } from "./remote.ts";
import { type BoardEntry, type RemoteBoardList, compareStr } from "./types.ts";
import { lines, parseTime } from "./util.ts";

/** 既定の書き込み先のブランチ（FR-092） */
export const DEFAULT_BRANCH = "remote-board";

/** push が拒否されたときのやり直しの回数（FR-092） */
const PUSH_RETRIES = 3;

/** Kumie が使う場所（使用中の記録、FR-036・ARC-017）。一覧に出さず、読み書きさせない */
export const RESERVED_DIR = ".kumie/";

/** push が先行する書き込みで拒否されたことを示す標準エラーの形（`LC_ALL=C`） */
export function isRejected(stderr: string): boolean {
  // 取得と push の間に別の書き込みがあると、origin 側で `incorrect old value provided` になる
  return ["[rejected]", "non-fast-forward", "fetch first", "cannot lock ref", "incorrect old value"].some((s) => stderr.includes(s));
}

function isReserved(p: string): boolean {
  return p.startsWith(RESERVED_DIR);
}

/** ホワイトボードとして扱うファイル名（Kumie が使う場所を除く） */
function boardName(name: string): string {
  const p = normalizeName(name);
  if (isReserved(p)) {
    throw KumieError.invalid(`${RESERVED_DIR} は Kumie が使う場所のため、ホワイトボードとしては読み書きできません: ${p}`);
  }
  return p;
}

/** git の日時（`%cI`）を、ローカルホワイトボードと同じ UTC の形にする */
export function iso(date: string): string {
  const t = parseTime(date.trim());
  return t === undefined ? date.trim() : new Date(t).toISOString();
}

export class RemoteBoard {
  private readonly project: Project;
  readonly branch: string;

  /** `branch` が空か undefined なら既定のブランチ。名前の形と、既定ブランチでないことを確かめる */
  constructor(project: Project, branch?: string) {
    const b = branch?.trim() || DEFAULT_BRANCH;
    if (b.startsWith("-") || project.gitAllow(["check-ref-format", `refs/heads/${b}`]).code !== 0) {
      throw KumieError.invalid(`ブランチ名が不正です: ${b}`);
    }
    if (b === project.defaultBranch()) {
      throw KumieError.invalid(`既定ブランチ ${b} はリモートホワイトボードに使えません（Orphan ブランチを指定してください）`);
    }
    this.project = project;
    this.branch = b;
  }

  private tracking(): string {
    return `refs/remotes/origin/${this.branch}`;
  }

  /** origin からブランチを取得し直し、その先頭のコミットを返す。origin になければ undefined */
  private fetch(): string | undefined {
    const b = this.branch;
    const r = this.project.gitAllow(["fetch", "--no-tags", "origin", `+refs/heads/${b}:${this.tracking()}`]);
    if (r.code !== 0) {
      if (r.stderr.includes("couldn't find remote ref")) {
        // origin で消されたブランチの追跡用の参照を残さない
        this.project.gitAllow(["update-ref", "-d", this.tracking()]);
        return undefined;
      }
      throw new KumieError(ErrorCode.GitFailed, `リモートホワイトボード（${b}）を取得できません: ${r.stderr.trim()}`);
    }
    if (sharesHistory(this.project, this.project.defaultBranch(), b)) {
      throw KumieError.invalid(
        `${b} は既定ブランチと履歴を共有しているため、リモートホワイトボードには使えません（Orphan ブランチを指定してください）`,
      );
    }
    return this.project.gitOut(["rev-parse", "--verify", `${this.tracking()}^{commit}`]);
  }

  /** `fetch` の非同期版。読み取りのワーカーで、他の読み取りを止めずに通信を待つ */
  private async fetchAsync(): Promise<string | undefined> {
    const b = this.branch;
    const r = await this.project.gitAllowAsync(["fetch", "--no-tags", "origin", `+refs/heads/${b}:${this.tracking()}`]);
    if (r.code !== 0) {
      if (r.stderr.includes("couldn't find remote ref")) {
        await this.project.gitAllowAsync(["update-ref", "-d", this.tracking()]);
        return undefined;
      }
      throw new KumieError(ErrorCode.GitFailed, `リモートホワイトボード（${b}）を取得できません: ${r.stderr.trim()}`);
    }
    const def = await this.project.defaultBranchAsync();
    if (await sharesHistoryAsync(this.project, def, b)) {
      throw KumieError.invalid(
        `${b} は既定ブランチと履歴を共有しているため、リモートホワイトボードには使えません（Orphan ブランチを指定してください）`,
      );
    }
    return this.project.gitOutAsync(["rev-parse", "--verify", `${this.tracking()}^{commit}`]);
  }

  private files(commit: string): string[] {
    return this.project
      .git(["ls-tree", "-r", "-z", "--name-only", commit])
      .stdout.split("\0")
      .filter((s) => s !== "");
  }

  private async filesAsync(commit: string): Promise<string[]> {
    return (await this.project.gitAsync(["ls-tree", "-r", "-z", "--name-only", commit])).stdout
      .split("\0")
      .filter((s) => s !== "");
  }

  /** コミット `commit` の `file` の内容。ファイルがなければ undefined（中身はこのファイルだけを取得する） */
  read(commit: string, file: string): string | undefined {
    const out = this.project.git(["ls-tree", "-z", commit, "--", file]).stdout;
    // 形: `<mode> <type> <id>\t<path>`
    for (const e of out.split("\0")) {
      const tab = e.indexOf("\t");
      if (tab < 0) continue;
      const [, kind, id] = e.slice(0, tab).split(" ");
      if (e.slice(tab + 1) === file && kind === "blob" && id) return this.project.git(["cat-file", "blob", id]).stdout;
    }
    return undefined;
  }

  async readAsync(commit: string, file: string, opts?: { timeoutMs?: number }): Promise<string | undefined> {
    const io = opts?.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : undefined;
    const out = (await this.project.gitAsync(["ls-tree", "-z", commit, "--", file], io)).stdout;
    for (const e of out.split("\0")) {
      const tab = e.indexOf("\t");
      if (tab < 0) continue;
      const [, kind, id] = e.slice(0, tab).split(" ");
      if (e.slice(tab + 1) === file && kind === "blob" && id) return (await this.project.gitAsync(["cat-file", "blob", id], io)).stdout;
    }
    return undefined;
  }

  /** 手元の追跡用参照から先頭のコミットを返す（ネットワークを使わない） */
  private localCommit(): string | undefined {
    const r = this.project.gitAllow(["rev-parse", "--verify", "--quiet", `${this.tracking()}^{commit}`]);
    const commit = r.stdout.trim();
    if (r.code !== 0 || commit === "") return undefined;
    if (sharesHistory(this.project, this.project.defaultBranch(), this.branch)) {
      throw KumieError.invalid(
        `${this.branch} は既定ブランチと履歴を共有しているため、リモートホワイトボードには使えません（Orphan ブランチを指定してください）`,
      );
    }
    return commit;
  }

  private async localCommitAsync(): Promise<string | undefined> {
    const r = await this.project.gitAllowAsync(["rev-parse", "--verify", "--quiet", `${this.tracking()}^{commit}`]);
    const commit = r.stdout.trim();
    if (r.code !== 0 || commit === "") return undefined;
    const def = await this.project.defaultBranchAsync();
    if (await sharesHistoryAsync(this.project, def, this.branch)) {
      throw KumieError.invalid(
        `${this.branch} は既定ブランチと履歴を共有しているため、リモートホワイトボードには使えません（Orphan ブランチを指定してください）`,
      );
    }
    return commit;
  }

  private buildListEntries(files: string[], log: string): RemoteBoardList {
    const dates = new Map<string, string>();
    let current = "";
    for (const l of lines(log)) {
      if (l.startsWith("\u0001")) current = l.slice(1);
      else if (!dates.has(l)) dates.set(l, current);
    }
    const entries: BoardEntry[] = files.map((name) => ({ name, modifiedAt: iso(dates.get(name) ?? "") }));
    entries.sort((a, b) => compareStr(b.modifiedAt, a.modifiedAt) || compareStr(a.name, b.name));
    return { branch: this.branch, exists: true, entries };
  }

  /** ファイルの一覧。更新日時は、そのファイルを最後に変えたコミットの日時（中身は取得しない） */
  list(opts: { fetch?: boolean } = {}): RemoteBoardList {
    const commit = opts.fetch === false ? this.localCommit() : this.fetch();
    if (commit === undefined) return { branch: this.branch, exists: false, entries: [] };
    const files = this.files(commit).filter((f) => !isReserved(f));
    const log = this.project.gitOut(["-c", "core.quotepath=false", "log", "--no-renames", "--format=%x01%cI", "--name-only", commit]);
    return this.buildListEntries(files, log);
  }

  async listAsync(opts: { fetch?: boolean } = {}): Promise<RemoteBoardList> {
    const commit = opts.fetch === false ? await this.localCommitAsync() : await this.fetchAsync();
    if (commit === undefined) return { branch: this.branch, exists: false, entries: [] };
    const [rawFiles, log] = await Promise.all([
      this.filesAsync(commit),
      this.project.gitOutAsync(["-c", "core.quotepath=false", "log", "--no-renames", "--format=%x01%cI", "--name-only", commit]),
    ]);
    return this.buildListEntries(
      rawFiles.filter((f) => !isReserved(f)),
      log,
    );
  }

  show(name: string, opts: { fetch?: boolean } = {}): string {
    const p = boardName(name);
    const notFound = (): KumieError => KumieError.notFound(`リモートホワイトボード（${this.branch}）のファイルがありません: ${p}`);
    const commit = opts.fetch === false ? this.localCommit() : this.fetch();
    if (commit === undefined) throw notFound();
    const text = this.read(commit, p);
    if (text === undefined) throw notFound();
    return text;
  }

  async showAsync(name: string, opts: { fetch?: boolean } = {}): Promise<string> {
    const p = boardName(name);
    const notFound = (): KumieError => KumieError.notFound(`リモートホワイトボード（${this.branch}）のファイルがありません: ${p}`);
    const commit = opts.fetch === false ? await this.localCommitAsync() : await this.fetchAsync();
    if (commit === undefined) throw notFound();
    const text = await this.readAsync(commit, p);
    if (text === undefined) throw notFound();
    return text;
  }

  /** 新規作成。既にあれば `overwrite` 指定時のみ上書き */
  post(name: string, text: string, overwrite: boolean): BoardEntry {
    const p = boardName(name);
    return this.write(p, `board: post ${p}`, (cur) => {
      if (cur !== undefined && !overwrite) throw new KumieError(ErrorCode.AlreadyExists, `既に存在します: ${p}（追記は append）`);
      return text;
    });
  }

  /** 日時と投稿者の見出しを付けて追記する。ファイルがなければ作る */
  append(name: string, text: string, author: string, now: Date = new Date()): BoardEntry {
    const p = boardName(name);
    const header = appendHeader(author, now);
    return this.write(p, `board: append ${p}`, (cur) => appended(cur, header, text));
  }

  /** コミット `commit` に `file` が存在するか（Blob の中身は取得しない） */
  private hasFile(commit: string, file: string): boolean {
    const out = this.project.git(["ls-tree", "-z", commit, "--", file]).stdout;
    for (const e of out.split("\0")) {
      const tab = e.indexOf("\t");
      if (tab < 0) continue;
      const [, kind] = e.slice(0, tab).split(" ");
      if (e.slice(tab + 1) === file && kind === "blob") return true;
    }
    return false;
  }

  /** ファイルを削除してコミット・push する。存在しなければ NOT_FOUND。拒否されたら取得し直してやり直す（ARC-015） */
  delete(name: string): string {
    const p = boardName(name);
    return this.project.repoLock(() => {
      let last = "";
      for (let i = 0; i <= PUSH_RETRIES; i++) {
        const parent = this.fetch();
        if (parent === undefined || !this.hasFile(parent, p)) {
          throw KumieError.notFound(`リモートホワイトボード（${this.branch}）のファイルがありません: ${p}`);
        }
        const commit = this.commitRemove(parent, p, `board: delete ${p}`);
        const r = this.project.gitAllow(["push", "origin", `${commit}:refs/heads/${this.branch}`]);
        if (r.code === 0) {
          this.project.git(["update-ref", this.tracking(), commit]);
          return p;
        }
        if (!isRejected(r.stderr)) {
          throw new KumieError(ErrorCode.GitFailed, `リモートホワイトボード（${this.branch}）へ push できません: ${r.stderr.trim()}`);
        }
        last = r.stderr;
      }
      throw new KumieError(
        ErrorCode.GitFailed,
        `リモートホワイトボード（${this.branch}）への push が ${PUSH_RETRIES + 1} 回拒否されました。時間をおいてやり直してください: ${last.trim()}`,
      );
    });
  }

  /**
   * 取得し直して内容を作り、コミットして push する。拒否されたらやり直す（ARC-015）。
   * 作った内容が親の内容と同じなら、コミットも push もしない
   */
  write(file: string, message: string, make: (cur: string | undefined) => string): BoardEntry {
    return this.project.repoLock(() => {
      let last = "";
      for (let i = 0; i <= PUSH_RETRIES; i++) {
        const parent = this.fetch();
        const current = parent === undefined ? undefined : this.read(parent, file);
        const content = make(current);
        if (parent !== undefined && current !== undefined && current === content) {
          const date = this.project.gitOut(["show", "-s", "--format=%cI", parent]);
          return { name: file, modifiedAt: iso(date) };
        }
        const commit = this.commit(parent, file, content, message);
        const r = this.project.gitAllow(["push", "origin", `${commit}:refs/heads/${this.branch}`]);
        if (r.code === 0) {
          this.project.git(["update-ref", this.tracking(), commit]);
          const date = this.project.gitOut(["show", "-s", "--format=%cI", commit]);
          return { name: file, modifiedAt: iso(date) };
        }
        if (!isRejected(r.stderr)) {
          throw new KumieError(ErrorCode.GitFailed, `リモートホワイトボード（${this.branch}）へ push できません: ${r.stderr.trim()}`);
        }
        last = r.stderr;
      }
      throw new KumieError(
        ErrorCode.GitFailed,
        `リモートホワイトボード（${this.branch}）への push が ${PUSH_RETRIES + 1} 回拒否されました。時間をおいてやり直してください: ${last.trim()}`,
      );
    });
  }

  /** `parent` のツリーの `file` を `content` に差し替えたコミットを作る（一時インデックスを使う） */
  private commit(parent: string | undefined, file: string, content: string, message: string): string {
    const bare = this.project.bare;
    const blob = git(["hash-object", "-w", "--stdin", "--no-filters"], bare, { input: Buffer.from(content, "utf8") }).stdout.trim();
    fs.mkdirSync(this.project.metaDir, { recursive: true });
    // 書き込みは repo.lock で直列化しているため、プロセスごとの名前で足りる
    const index = path.join(this.project.metaDir, `remote-board-${process.pid}.index`);
    fs.rmSync(index, { force: true });
    const io = { env: { GIT_INDEX_FILE: index } };
    try {
      git(parent === undefined ? ["read-tree", "--empty"] : ["read-tree", parent], bare, io);
      git(["update-index", "--add", "--cacheinfo", `100644,${blob},${file}`], bare, io);
      const tree = git(["write-tree", "--missing-ok"], bare, io).stdout.trim();
      const args = ["commit-tree", tree, ...(parent === undefined ? [] : ["-p", parent]), "-m", message];
      return this.project.git(args).stdout.trim();
    } finally {
      fs.rmSync(index, { force: true });
    }
  }

  /** `parent` のツリーから `file` を取り除いたコミットを作る（一時インデックスを使う） */
  private commitRemove(parent: string, file: string, message: string): string {
    const bare = this.project.bare;
    fs.mkdirSync(this.project.metaDir, { recursive: true });
    const index = path.join(this.project.metaDir, `remote-board-${process.pid}.index`);
    fs.rmSync(index, { force: true });
    const io = { env: { GIT_INDEX_FILE: index } };
    try {
      git(["read-tree", parent], bare, io);
      git(["update-index", "--index-info"], bare, { ...io, input: Buffer.from(`0 0000000000000000000000000000000000000000\t${file}\n`, "utf8") });
      const tree = git(["write-tree", "--missing-ok"], bare, io).stdout.trim();
      return this.project.git(["commit-tree", tree, "-p", parent, "-m", message]).stdout.trim();
    } finally {
      fs.rmSync(index, { force: true });
    }
  }
}
