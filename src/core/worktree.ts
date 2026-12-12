// Worktree の一覧・作成・削除（FR-010〜012）。メタデータと文脈ファイルは呼び出し側（kumie.ts）が扱う。

import * as fs from "node:fs";
import * as path from "node:path";
import { ErrorCode, KumieError } from "./error.ts";
import { git, gitAllow, gitAllowAsync, gitAsync } from "./git.ts";
import type { Project } from "./project.ts";
import { listSparse, listSparseAsync, normalizeDirs } from "./sparse.ts";
import { CONTEXT_FILE } from "./types.ts";
import { absolute, exists, isStrictlyWithin, lines, realPath } from "./util.ts";

export interface RawWorktree {
  path: string;
  head: string;
  branch: string | null;
  missing: boolean;
}

/** `git worktree list --porcelain` を解析する（ベアリポジトリ自身は除く） */
export function parseWorktreeList(text: string): RawWorktree[] {
  const result: RawWorktree[] = [];
  for (const block of text.replaceAll("\r\n", "\n").split("\n\n")) {
    const ls = lines(block);
    if (ls.length === 0 || ls.includes("bare")) continue;
    const wt: RawWorktree = { path: "", head: "", branch: null, missing: false };
    for (const l of ls) {
      if (l.startsWith("worktree ")) wt.path = absolute(l.slice("worktree ".length));
      else if (l.startsWith("HEAD ")) wt.head = l.slice("HEAD ".length);
      else if (l.startsWith("branch ")) {
        const b = l.slice("branch ".length);
        wt.branch = b.startsWith("refs/heads/") ? b.slice("refs/heads/".length) : b;
      } else if (l.startsWith("prunable")) wt.missing = true;
    }
    if (wt.path !== "") result.push(wt);
  }
  return result;
}

export function rawWorktrees(p: Project): RawWorktree[] {
  return parseWorktreeList(p.git(["worktree", "list", "--porcelain"]).stdout).map((w) => ({
    ...w,
    path: realPath(w.path),
    missing: w.missing || !exists(w.path),
  }));
}

export async function rawWorktreesAsync(p: Project): Promise<RawWorktree[]> {
  const out = (await p.gitAsync(["worktree", "list", "--porcelain"])).stdout;
  return parseWorktreeList(out).map((w) => ({
    ...w,
    path: realPath(w.path),
    missing: w.missing || !exists(w.path),
  }));
}

export function isManaged(p: Project, wtPath: string): boolean {
  return isStrictlyWithin(p.worktreesDir, wtPath);
}

export interface GitState {
  dirty: number;
  /** Git の状態を読めなかったときの理由（フォルダはあるが `.git` が壊れている等） */
  error?: string;
  ahead: number | null;
  behind: number | null;
  upstream: string | null;
  sparse: string[] | null;
  lastCommitAt: string | null;
}

function parseStatusOutput(stdout: string): Pick<GitState, "dirty" | "ahead" | "behind" | "upstream"> {
  let dirty = 0;
  let ahead: number | null = null;
  let behind: number | null = null;
  let upstream: string | null = null;
  for (const l of lines(stdout)) {
    if (l.startsWith("# branch.upstream ")) upstream = l.slice("# branch.upstream ".length);
    else if (l.startsWith("# branch.ab ")) {
      const m = /^\+(\d+)\s+-(\d+)/.exec(l.slice("# branch.ab ".length));
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (!l.startsWith("#")) dirty += 1;
  }
  return { dirty, ahead, behind, upstream };
}

/** 状態を読むだけの git の呼び出しで index のロックを取らない。エージェントや利用者の git 操作と競合させないため */
const READ_ONLY_IO = { env: { GIT_OPTIONAL_LOCKS: "0" } };
const STATUS_ARGS = ["status", "--porcelain=v2", "--branch", "--untracked-files=normal"];

/** 読めなかった Worktree の状態（一覧全体を止めないため、その Worktree だけを「読めない」として返す） */
export function unreadableState(e: unknown): GitState {
  return {
    dirty: 0,
    ahead: null,
    behind: null,
    upstream: null,
    sparse: null,
    lastCommitAt: null,
    error: e instanceof Error ? e.message : String(e),
  };
}

/** 未コミットの変更の数だけを数える（削除前の確かめ用。ログ・スパースは読まない） */
export function dirtyCount(wtPath: string): number {
  return parseStatusOutput(git(STATUS_ARGS, wtPath, READ_ONLY_IO).stdout).dirty;
}

/** 1 つの Worktree の Git 状態（FR-010） */
export function gitState(wtPath: string): GitState {
  const st = git(STATUS_ARGS, wtPath, READ_ONLY_IO);
  const parsed = parseStatusOutput(st.stdout);
  const log = gitAllow(["log", "-1", "--format=%cI"], wtPath);
  const t = log.stdout.trim();
  return {
    ...parsed,
    sparse: listSparse(wtPath),
    lastCommitAt: log.code === 0 && t !== "" ? t : null,
  };
}

/** 複数 Worktree の HEAD コミット日時を 1 回の git 呼び出しでまとめて取得する */
export async function lastCommitDatesAsync(p: Project, heads: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(heads.filter((h) => /^[0-9a-f]{40,64}$/i.test(h)))];
  const map = new Map<string, string>();
  if (unique.length === 0) return map;
  const r = await p.gitAllowAsync(["log", "--no-walk", "--format=%H%x09%cI", ...unique]);
  if (r.code !== 0) return map;
  for (const l of lines(r.stdout)) {
    const [sha = "", date = ""] = l.split("\t");
    if (sha && date) map.set(sha, date);
  }
  return map;
}

/** `gitState` の非同期版。`preloadedCommitAt` が渡されれば `git log -1` を省く */
export async function gitStateAsync(wtPath: string, preloadedCommitAt?: string | null): Promise<GitState> {
  const statusP = gitAsync(STATUS_ARGS, wtPath, READ_ONLY_IO);
  const sparseP = listSparseAsync(wtPath);
  const logP = preloadedCommitAt !== undefined ? Promise.resolve(null) : gitAllowAsync(["log", "-1", "--format=%cI"], wtPath);
  const [st, sparse, log] = await Promise.all([statusP, sparseP, logP]);
  const parsed = parseStatusOutput(st.stdout);
  let lastCommitAt = preloadedCommitAt ?? null;
  if (log !== null) {
    const t = log.stdout.trim();
    lastCommitAt = log.code === 0 && t !== "" ? t : null;
  }
  return { ...parsed, sparse, lastCommitAt };
}

/** Windows の予約されたデバイス名（ディレクトリ名に使えない） */
function isReservedName(name: string): boolean {
  const stem = (name.split(".")[0] ?? "").toUpperCase();
  return ["CON", "PRN", "AUX", "NUL"].includes(stem) || /^(COM|LPT)[1-9]$/.test(stem);
}

export function validateName(name: string): void {
  const ok =
    name.length > 0 &&
    name.length <= 100 &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) &&
    !name.endsWith(".lock") &&
    !name.endsWith(".") &&
    !isReservedName(name);
  if (!ok) throw KumieError.invalid(`Worktree 名が不正です: ${name}（英数字・. _ - のみ）`);
}

export interface AddOptions {
  name: string;
  branch?: string;
  base?: string;
  sparse?: string[];
}

function refExists(p: Project, r: string): boolean {
  return p.gitAllow(["rev-parse", "--verify", "--quiet", `${r}^{commit}`]).code === 0;
}

/** ブランチの決め方（FR-011）に従って `git worktree add` の引数を組み立てる。created はブランチを新しく作るか */
function worktreeAddArgs(p: Project, wtPath: string, branch: string, base: string | undefined): [string[], boolean] {
  if (refExists(p, `refs/heads/${branch}`)) {
    // 使われていないローカルブランチが origin より遅れていれば早送りする
    if (refExists(p, `refs/remotes/origin/${branch}`)) {
      const ff = p.gitAllow(["merge-base", "--is-ancestor", `refs/heads/${branch}`, `refs/remotes/origin/${branch}`]);
      if (ff.code === 0) p.gitAllow(["branch", "-f", branch, `refs/remotes/origin/${branch}`]);
    }
    return [["worktree", "add", "--no-checkout", wtPath, branch], false];
  }
  // リモートに同名のブランチがあるときは、ベースの指定にかかわらずそれを追跡する（別のコミットに同名ブランチを作らない）
  if (refExists(p, `refs/remotes/origin/${branch}`)) {
    return [["worktree", "add", "--no-checkout", "--track", "-b", branch, wtPath, `refs/remotes/origin/${branch}`], true];
  }
  const from = base ?? `origin/${p.defaultBranch()}`;
  if (!refExists(p, from)) throw KumieError.notFound(`ベースが見つかりません: ${from}`);
  // 新しいブランチの上流をベースにすると Push 待ち数が誤解を招くため、上流は付けない
  return [["worktree", "add", "--no-checkout", "--no-track", "-b", branch, wtPath, from], true];
}

function trimmed(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t ? t : undefined;
}

function isEmptyDir(dir: string): boolean {
  try {
    return fs.lstatSync(dir).isDirectory() && fs.readdirSync(dir).length === 0;
  } catch {
    return false;
  }
}

/**
 * フォルダが消えたまま登録だけが残った Worktree（Kumie の外でフォルダを消した等）のうち、
 * これから作る場所かブランチと重なるものの登録を外す。git は登録が残っていると、同じ場所・同じブランチでの作成を拒むため
 */
function releaseStale(p: Project, wtPath: string, branch: string): void {
  const target = path.resolve(wtPath);
  for (const w of rawWorktrees(p)) {
    if (!w.missing) continue;
    if (path.resolve(w.path) !== target && w.branch !== branch) continue;
    // フォルダがないので消えるものはなく、登録だけが外れる
    p.gitAllow(["worktree", "remove", "--force", w.path]);
  }
  p.gitAllow(["worktree", "prune"]);
}

/** FR-011: `--no-checkout` → `sparse-checkout set` → `checkout`。失敗時は作りかけを片付ける */
export function addWorktree(p: Project, opts: AddOptions): string {
  validateName(opts.name);
  const branch = trimmed(opts.branch) ?? opts.name;
  const base = trimmed(opts.base);
  const dirs = normalizeDirs(opts.sparse ?? []);
  const wtPath = path.join(p.worktreesDir, opts.name);
  // 削除の失敗などで空フォルダだけ残っていた場合はそのまま再利用できるようにする（中身があるときは保護する）
  if (exists(wtPath) && !isEmptyDir(wtPath)) {
    const target = realPath(wtPath);
    const registered = rawWorktrees(p).some((w) => w.path === target);
    throw new KumieError(
      ErrorCode.AlreadyExists,
      registered
        ? `既に存在します: ${wtPath}`
        : `Git に登録されていないフォルダが残っています: ${wtPath}（中身を確かめて消すか、別の名前にしてください）`,
    );
  }
  fs.mkdirSync(p.worktreesDir, { recursive: true });

  const created = p.repoLock(() => {
    releaseStale(p, wtPath, branch);
    const [args, created] = worktreeAddArgs(p, wtPath, branch, base);
    p.git(args);
    return created;
  });
  try {
    if (dirs.length > 0) git(["sparse-checkout", "set", "--cone", ...dirs], wtPath);
    git(["checkout"], wtPath);
  } catch (e) {
    try {
      p.repoLock(() => {
        p.gitAllow(["worktree", "remove", "--force", wtPath]);
        fs.rmSync(wtPath, { recursive: true, force: true });
        p.gitAllow(["worktree", "prune"]);
        if (created) p.gitAllow(["branch", "-D", branch]);
      });
    } catch {
      // 片付けの失敗より元の失敗を知らせる
    }
    throw e;
  }
  return realPath(wtPath);
}

/** FR-012 */
export function removeWorktree(p: Project, wtPath: string, force: boolean): void {
  if (exists(wtPath)) {
    let dirty: number;
    try {
      dirty = dirtyCount(wtPath);
    } catch (e) {
      // `.git` が壊れている等で変更を確かめられないときは、中身を失わないよう強制の指定を求める（NFR-005）
      if (!force) {
        throw new KumieError(
          ErrorCode.DirtyWorktree,
          `Git の状態を読めないため、変更がないことを確かめられません: ${path.basename(wtPath)}（強制して削除できます）`,
          { dirty: null, reason: e instanceof Error ? e.message : String(e) },
        );
      }
      dirty = 0;
    }
    if (dirty > 0 && !force) {
      throw new KumieError(ErrorCode.DirtyWorktree, `未コミットの変更があります（${dirty} 件）: ${path.basename(wtPath)}`, {
        dirty,
      });
    }
    // Kumie が置いたファイルは先に消す
    fs.rmSync(path.join(wtPath, CONTEXT_FILE), { force: true });
  }
  p.repoLock(() => {
    const r = p.gitAllow(["worktree", "remove", ...(force ? ["--force"] : []), wtPath]);
    // フォルダの `.git` が消えた Worktree は git が削除を拒むが、登録は prune で外れる。そのため prune の後で登録を確かめる
    p.gitAllow(["worktree", "prune"]);
    const target = realPath(wtPath);
    const stillRegistered = rawWorktrees(p).some((w) => w.path === target);
    // git が管理から外したのに空フォルダだけ残ることがある（Windows のフォルダロックなど）ため、片付けを試みる。
    // git が削除を拒んだときは、強制の指定があるか空のときだけ消す（NFR-005）
    if (!stillRegistered && exists(wtPath) && (r.code === 0 || force || isEmptyDir(wtPath))) {
      try {
        fs.rmSync(wtPath, { recursive: true, force: true });
      } catch {
        // 開いている等で消せなくても、空フォルダであれば Worktree 自体は外れているため後続へ進める
      }
    }
    if (r.code !== 0 && exists(wtPath) && (stillRegistered || !isEmptyDir(wtPath))) {
      throw new KumieError(ErrorCode.GitFailed, `Worktree を削除できません: ${r.stderr.trim()}`);
    }
  });
}
