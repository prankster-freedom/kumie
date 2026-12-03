import { existsSync } from 'node:fs';
import { lstat, rm, symlink } from 'node:fs/promises';
import { basename, join, relative, resolve, isAbsolute } from 'node:path';
import { SoratreeError, invalid } from './errors.js';
import { git, lines } from './git.js';
import { realPath, type Project } from './project.js';
import { listSparse, normalizeDirs } from './sparse.js';
import { BOARD_DIR, CONTEXT_FILE, type WorktreeMeta } from './types.js';

// Worktree の一覧・作成・削除（FR-010〜012）。メタデータと文脈ファイルは呼び出し側（index.ts）が扱う。

export interface RawWorktree {
  path: string;
  head: string;
  branch: string | null;
  missing: boolean;
}

/** `git worktree list --porcelain` を解析する（ベアリポジトリ自身は除く） */
export function parseWorktreeList(text: string): RawWorktree[] {
  const result: RawWorktree[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const ls = lines(block);
    if (ls.length === 0 || ls.includes('bare')) continue;
    const wt: RawWorktree = { path: '', head: '', branch: null, missing: false };
    for (const l of ls) {
      if (l.startsWith('worktree ')) wt.path = resolve(l.slice(9));
      else if (l.startsWith('HEAD ')) wt.head = l.slice(5);
      else if (l.startsWith('branch ')) wt.branch = l.slice(7).replace(/^refs\/heads\//, '');
      else if (l.startsWith('prunable')) wt.missing = true;
    }
    if (wt.path) result.push(wt);
  }
  return result;
}

export async function rawWorktrees(p: Project): Promise<RawWorktree[]> {
  const out = (await p.git(['worktree', 'list', '--porcelain'])).stdout;
  return parseWorktreeList(out).map((w) => ({ ...w, path: realPath(w.path), missing: w.missing || !existsSync(w.path) }));
}

export function isManaged(p: Project, path: string): boolean {
  const rel = relative(p.worktreesDir, path);
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel);
}

export interface GitState {
  dirty: number;
  ahead: number | null;
  behind: number | null;
  upstream: string | null;
  sparse: string[] | null;
  lastCommitAt: string | null;
}

/** 1 つの Worktree の Git 状態（FR-010） */
export async function gitState(path: string): Promise<GitState> {
  const st = await git(['status', '--porcelain=v2', '--branch', '--untracked-files=all'], { cwd: path });
  let upstream: string | null = null;
  let ahead: number | null = null;
  let behind: number | null = null;
  let dirty = 0;
  for (const l of lines(st.stdout)) {
    if (l.startsWith('# branch.upstream ')) upstream = l.slice(18);
    else if (l.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(l);
      if (m) [ahead, behind] = [Number(m[1]), Number(m[2])];
    } else if (!l.startsWith('#')) dirty++;
  }
  const log = await git(['log', '-1', '--format=%cI'], { cwd: path, allowFail: true });
  return {
    dirty,
    ahead,
    behind,
    upstream,
    sparse: await listSparse(path),
    lastCommitAt: log.code === 0 && log.stdout.trim() ? log.stdout.trim() : null,
  };
}

export function validateName(name: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name) || name.endsWith('.lock')) {
    throw invalid(`Worktree 名が不正です: ${name}（英数字・. _ - のみ）`);
  }
}

export interface AddOptions {
  name: string;
  branch?: string;
  base?: string;
  sparse?: string[];
  linkBoard?: boolean;
  meta?: WorktreeMeta;
}

async function refExists(p: Project, ref: string): Promise<boolean> {
  return (await p.git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], true)).code === 0;
}

/** ブランチの決め方（FR-011）に従って `git worktree add` の引数を組み立てる */
async function worktreeAddArgs(p: Project, path: string, branch: string, base?: string) {
  if (await refExists(p, `refs/heads/${branch}`)) {
    // 使われていないローカルブランチが origin より遅れていれば早送りする
    if (await refExists(p, `refs/remotes/origin/${branch}`)) {
      const ff = await p.git(['merge-base', '--is-ancestor', `refs/heads/${branch}`, `refs/remotes/origin/${branch}`], true);
      if (ff.code === 0) await p.git(['branch', '-f', branch, `refs/remotes/origin/${branch}`], true);
    }
    return { args: ['worktree', 'add', '--no-checkout', path, branch], created: false };
  }
  if (!base && (await refExists(p, `refs/remotes/origin/${branch}`))) {
    return {
      args: ['worktree', 'add', '--no-checkout', '--track', '-b', branch, path, `refs/remotes/origin/${branch}`],
      created: true,
    };
  }
  const from = base ?? `origin/${await p.defaultBranch()}`;
  if (!(await refExists(p, from))) throw new SoratreeError('NOT_FOUND', `ベースが見つかりません: ${from}`);
  // 新しいブランチの上流をベースにすると Push 待ち数が誤解を招くため、上流は付けない
  return { args: ['worktree', 'add', '--no-checkout', '--no-track', '-b', branch, path, from], created: true };
}

/** FR-011: --no-checkout → sparse-checkout set → checkout。失敗時は作りかけを片付ける。 */
export async function addWorktree(p: Project, opts: AddOptions): Promise<string> {
  validateName(opts.name);
  const branch = opts.branch?.trim() || opts.name;
  const dirs = normalizeDirs(opts.sparse ?? []);
  const path = join(p.worktreesDir, opts.name);
  if (existsSync(path)) throw new SoratreeError('ALREADY_EXISTS', `既に存在します: ${path}`);

  const { created } = await p.repoLock(async () => {
    const r = await worktreeAddArgs(p, path, branch, opts.base);
    await p.git(r.args);
    return r;
  });
  try {
    if (dirs.length > 0) await git(['sparse-checkout', 'set', '--cone', ...dirs], { cwd: path });
    await git(['checkout'], { cwd: path });
    if (opts.linkBoard) await linkBoard(p, path);
  } catch (e) {
    await p.repoLock(async () => {
      await p.git(['worktree', 'remove', '--force', path], true);
      await rm(path, { recursive: true, force: true });
      await p.git(['worktree', 'prune'], true);
      if (created) await p.git(['branch', '-D', branch], true);
    });
    throw e;
  }
  return path;
}

/** FR-041: macOS・Linux だけでシンボリックリンクを作る。Windows では作らない。 */
export async function linkBoard(p: Project, worktreePath: string): Promise<boolean> {
  if (process.platform === 'win32') return false;
  const link = join(worktreePath, BOARD_DIR);
  if (existsSync(link)) return true;
  await symlink(p.boardDir, link, 'dir');
  return true;
}

/** FR-012 */
export async function removeWorktree(p: Project, path: string, force: boolean): Promise<void> {
  if (existsSync(path)) {
    const st = await gitState(path);
    if (st.dirty > 0 && !force) {
      throw new SoratreeError('DIRTY_WORKTREE', `未コミットの変更があります（${st.dirty} 件）: ${basename(path)}`, {
        dirty: st.dirty,
      });
    }
    // Soratree が置いたファイルは先に消す（リンク先の掲示板を巻き込まないため）
    const link = join(path, BOARD_DIR);
    const ls = await lstat(link).catch(() => null);
    if (ls?.isSymbolicLink()) await rm(link, { force: true });
    await rm(join(path, CONTEXT_FILE), { force: true });
  }
  await p.repoLock(async () => {
    const args = ['worktree', 'remove', ...(force ? ['--force'] : []), path];
    const r = await p.git(args, true);
    if (r.code !== 0 && existsSync(path)) {
      throw new SoratreeError('GIT_FAILED', `Worktree を削除できません: ${r.stderr.trim()}`);
    }
    await p.git(['worktree', 'prune'], true);
  });
}
