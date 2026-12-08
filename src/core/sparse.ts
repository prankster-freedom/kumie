// スパースチェックアウト（FR-020〜023）。ツリー取得・集計では Blob を取得しない（NFR-002）。

import * as fs from "node:fs";
import * as path from "node:path";
import { ErrorCode, KumieError } from "./error.ts";
import { git, gitAllow, gitAllowAsync } from "./git.ts";
import { githubTreeSizes, githubTreeSizesAsync, parseGithubUrl, readCachedGithubTreeSizes } from "./github.ts";
import type { Project } from "./project.ts";
import { type SizeSource, type TreeDirStat, type TreeInfo, compareStr } from "./types.ts";
import { lines, mapLimit } from "./util.ts";

function splitZ(text: string): string[] {
  return text.split("\0").filter((s) => s !== "");
}

/** 対象ディレクトリの指定を正規化して検証する（Cone モードはディレクトリ単位） */
export function normalizeDirs(dirs: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of dirs) {
    let d = raw.trim().replaceAll("\\", "/");
    if (d.startsWith("./")) d = d.slice(2);
    d = d.replace(/^\/+|\/+$/g, "");
    if (d === "") continue;
    const drive = /^[A-Za-z]:/.test(d);
    if (d.startsWith("-") || d.split("/").some((s) => s === ".." || s === ".") || drive) {
      throw KumieError.invalid(`ディレクトリの指定が不正です: ${raw}`);
    }
    if (!out.includes(d)) out.push(d);
  }
  return out.sort(compareStr);
}

/** ファイル一覧から全親ディレクトリを導出する（ls-tree を 1 回で済ませる） */
function dirsFromFiles(files: readonly string[]): string[] {
  const set = new Set<string>();
  for (const f of files) {
    let pos = f.indexOf("/");
    while (pos > 0) {
      set.add(f.slice(0, pos));
      pos = f.indexOf("/", pos + 1);
    }
  }
  return [...set].sort(compareStr);
}

function sizesFor(
  p: Project,
  treeSha: string,
  files: string[],
  worktree: string | undefined,
  useGithub: boolean,
  skipSizes = false,
): [SizeSource, Map<string, number>] {
  const cacheDir = path.join(p.metaDir, "cache");
  if (skipSizes) {
    if (useGithub) {
      const cached = readCachedGithubTreeSizes(treeSha, cacheDir);
      if (cached) return ["github", cached];
    }
    return ["none", new Map()];
  }
  if (useGithub) {
    const gh = parseGithubUrl(p.remoteUrl());
    if (gh) {
      const sizes = githubTreeSizes(gh, treeSha, cacheDir);
      if (sizes) return ["github", sizes];
    }
  }
  const sizes = new Map<string, number>();
  if (worktree !== undefined) {
    for (const f of files) {
      // チェックアウトされていないファイルは測らない
      try {
        const m = fs.statSync(path.join(worktree, f));
        if (m.isFile()) sizes.set(f, m.size);
      } catch {
        // なし
      }
    }
  }
  return [sizes.size === 0 ? "none" : "local", sizes];
}

async function sizesForAsync(
  p: Project,
  treeSha: string,
  files: string[],
  worktree: string | undefined,
  useGithub: boolean,
  skipSizes = false,
): Promise<[SizeSource, Map<string, number>]> {
  const cacheDir = path.join(p.metaDir, "cache");
  if (skipSizes) {
    if (useGithub) {
      const cached = readCachedGithubTreeSizes(treeSha, cacheDir);
      if (cached) return ["github", cached];
    }
    return ["none", new Map()];
  }
  if (useGithub) {
    const cached = readCachedGithubTreeSizes(treeSha, cacheDir);
    if (cached) return ["github", cached];
    const gh = parseGithubUrl(await p.remoteUrlAsync());
    if (gh) {
      const sizes = await githubTreeSizesAsync(gh, treeSha, cacheDir);
      if (sizes) return ["github", sizes];
    }
  }
  const sizes = new Map<string, number>();
  if (worktree !== undefined) {
    await mapLimit(files, 32, async (f) => {
      try {
        const m = await fs.promises.stat(path.join(worktree, f));
        if (m.isFile()) sizes.set(f, m.size);
      } catch {
        // なし
      }
    });
  }
  return [sizes.size === 0 ? "none" : "local", sizes];
}

function emptyStat(p: string): TreeDirStat {
  return { path: p, files: 0, bytes: 0, sizedFiles: 0 };
}

function aggregateTree(reference: string, commit: string, files: string[], source: SizeSource, sizes: Map<string, number>): TreeInfo {
  const dirs = dirsFromFiles(files);
  const stats = dirs.map(emptyStat);
  const index = new Map(dirs.map((d, i) => [d, i] as const));
  const root = emptyStat("");
  for (const f of files) {
    const size = sizes.get(f);
    const add = (t: TreeDirStat): void => {
      t.files += 1;
      if (size !== undefined) {
        t.bytes += size;
        t.sizedFiles += 1;
      }
    };
    const parts = f.split("/");
    if (parts.length === 1) add(root);
    for (let i = 1; i < parts.length; i++) {
      const ix = index.get(parts.slice(0, i).join("/"));
      if (ix !== undefined) add(stats[ix] as TreeDirStat);
    }
  }
  return { ref: reference, commit, sizeSource: source, rootFiles: root, dirs: stats, totalFiles: files.length };
}

/** FR-020・021: ディレクトリ一覧と各ディレクトリ配下のファイル数・サイズ */
export function getTree(
  p: Project,
  reference: string,
  worktree: string | undefined,
  useGithub: boolean,
  opts?: { skipSizes?: boolean },
): TreeInfo {
  const r = p.gitAllow(["rev-parse", "--verify", "--quiet", `${reference}^{commit}`]);
  const commit = r.stdout.trim();
  if (r.code !== 0 || commit === "") throw KumieError.notFound(`参照が見つかりません: ${reference}`);
  const treeSha = p.gitOut(["rev-parse", `${commit}^{tree}`]);
  const files = splitZ(p.git(["ls-tree", "-r", "-z", "--name-only", commit]).stdout);
  const [source, sizes] = sizesFor(p, treeSha, files, worktree, useGithub, opts?.skipSizes);
  return aggregateTree(reference, commit, files, source, sizes);
}

/** `getTree` の非同期版。`skipSizes: true` ならネットワーク・stat を待たず即座に構造とファイル数を返す */
export async function getTreeAsync(
  p: Project,
  reference: string,
  worktree: string | undefined,
  useGithub: boolean,
  opts?: { skipSizes?: boolean },
): Promise<TreeInfo> {
  const r = await p.gitAllowAsync(["rev-parse", "--verify", "--quiet", `${reference}^{commit}`]);
  const commit = r.stdout.trim();
  if (r.code !== 0 || commit === "") throw KumieError.notFound(`参照が見つかりません: ${reference}`);
  const [treeSha, lsOut] = await Promise.all([
    p.gitOutAsync(["rev-parse", `${commit}^{tree}`]),
    p.gitAsync(["ls-tree", "-r", "-z", "--name-only", commit]),
  ]);
  const files = splitZ(lsOut.stdout);
  const [source, sizes] = await sizesForAsync(p, treeSha, files, worktree, useGithub, opts?.skipSizes);
  return aggregateTree(reference, commit, files, source, sizes);
}

/** 現在のスパース対象。スパースでなければ null（＝全体） */
export function listSparse(worktree: string): string[] | null {
  const enabled = gitAllow(["config", "--get", "core.sparseCheckout"], worktree);
  if (enabled.stdout.trim() !== "true") return null;
  const r = gitAllow(["sparse-checkout", "list"], worktree);
  if (r.code !== 0) return null;
  return lines(r.stdout);
}

/** `listSparse` の非同期版 */
export async function listSparseAsync(worktree: string): Promise<string[] | null> {
  const enabled = await gitAllowAsync(["config", "--get", "core.sparseCheckout"], worktree);
  if (enabled.stdout.trim() !== "true") return null;
  const r = await gitAllowAsync(["sparse-checkout", "list"], worktree);
  if (r.code !== 0) return null;
  return lines(r.stdout);
}

/** 変更・未追跡のパス（git status -z）。リネームは新旧両方を返す */
export function changedPaths(worktree: string): string[] {
  const tokens = git(["status", "--porcelain=v1", "-z", "--untracked-files=all"], worktree).stdout.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as string;
    if (t.length >= 4) {
      paths.push(t.slice(3));
      const x = t[0];
      if ((x === "R" || x === "C") && i + 1 < tokens.length) {
        i += 1;
        paths.push(tokens[i] as string);
      }
    }
  }
  return paths;
}

/**
 * Cone モードで `dirs` を対象にしたとき、外に出るパス。
 * Cone モードの対象は「ルート直下のファイル」「対象ディレクトリの祖先の直下のファイル」「対象ディレクトリ配下の全て」。
 */
export function outsideCone(paths: readonly string[], dirs: readonly string[]): string[] {
  if (dirs.length === 0) return [];
  return paths.filter((f) => {
    const slash = f.lastIndexOf("/");
    if (slash < 0) return false;
    const parent = f.slice(0, slash);
    return !dirs.some((d) => f.startsWith(`${d}/`) || d === parent || d.startsWith(`${parent}/`));
  });
}

export interface ApplyOptions {
  stash?: boolean;
  force?: boolean;
}

/** FR-022・023: `dirs` が空なら全体に戻す */
export function applySparse(worktree: string, dirsIn: readonly string[], opts: ApplyOptions): string[] | null {
  const dirs = normalizeDirs(dirsIn);
  const outside = outsideCone(changedPaths(worktree), dirs);
  if (outside.length > 0 && !opts.force) {
    if (!opts.stash) {
      throw new KumieError(ErrorCode.DirtyPaths, "対象外になるパスに未コミットの変更があります", { paths: outside });
    }
    git(["stash", "push", "--include-untracked", "-m", "kumie: sparse apply", "--", ...outside], worktree);
  }
  if (dirs.length === 0) git(["sparse-checkout", "disable"], worktree);
  else git(["sparse-checkout", "set", "--cone", ...dirs], worktree);
  return listSparse(worktree);
}
