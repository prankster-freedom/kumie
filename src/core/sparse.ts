import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { SoratreeError, invalid } from './errors.js';
import { git, gitOut } from './git.js';
import { githubTreeSizes, parseGitHubUrl } from './github.js';
import type { Project } from './project.js';
import type { TreeDirStat, TreeInfo } from './types.js';

// スパースチェックアウト（FR-020〜023）。ツリー取得・集計では Blob を取得しない（NFR-002）。

function splitZ(text: string): string[] {
  return text.split('\0').filter((s) => s.length > 0);
}

/** 対象ディレクトリの指定を正規化して検証する（Cone モードはディレクトリ単位） */
export function normalizeDirs(dirs: string[]): string[] {
  const out = new Set<string>();
  for (const raw of dirs) {
    const d = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
    if (!d) continue;
    if (d.startsWith('-') || d.split('/').some((s) => s === '..' || s === '.') || /^[A-Za-z]:/.test(d)) {
      throw invalid(`ディレクトリの指定が不正です: ${raw}`);
    }
    out.add(d);
  }
  return [...out].sort();
}

async function sizesFor(
  p: Project,
  treeSha: string,
  files: string[],
  worktreePath?: string,
): Promise<{ source: TreeInfo['sizeSource']; sizes: Map<string, number> }> {
  const gh = parseGitHubUrl(await p.remoteUrl());
  if (gh) {
    const sizes = await githubTreeSizes(gh, treeSha, join(p.metaDir, 'cache'));
    if (sizes) return { source: 'github', sizes };
  }
  const sizes = new Map<string, number>();
  if (worktreePath) {
    await Promise.all(
      files.map(async (f) => {
        try {
          const s = await stat(join(worktreePath, f));
          if (s.isFile()) sizes.set(f, s.size);
        } catch {
          // チェックアウトされていないファイル
        }
      }),
    );
  }
  return { source: sizes.size > 0 ? 'local' : 'none', sizes };
}

/** FR-020・021: ディレクトリ一覧と各ディレクトリ配下のファイル数・サイズ */
export async function getTree(p: Project, ref: string, worktreePath?: string): Promise<TreeInfo> {
  const commit = await gitOut(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: p.bare }).catch(() => {
    throw new SoratreeError('NOT_FOUND', `参照が見つかりません: ${ref}`);
  });
  const treeSha = await p.gitOut(['rev-parse', `${commit}^{tree}`]);
  const dirs = splitZ((await p.git(['ls-tree', '-d', '-r', '-z', '--name-only', commit])).stdout);
  const files = splitZ((await p.git(['ls-tree', '-r', '-z', '--name-only', commit])).stdout);
  const { source, sizes } = await sizesFor(p, treeSha, files, worktreePath);

  const stats = new Map<string, TreeDirStat>();
  for (const d of dirs) stats.set(d, { path: d, files: 0, bytes: 0, sizedFiles: 0 });
  const root: TreeDirStat = { path: '', files: 0, bytes: 0, sizedFiles: 0 };
  for (const f of files) {
    const size = sizes.get(f);
    const parts = f.split('/');
    const targets = parts.length === 1 ? [root] : [];
    for (let i = 1; i < parts.length; i++) {
      const s = stats.get(parts.slice(0, i).join('/'));
      if (s) targets.push(s);
    }
    for (const t of targets) {
      t.files++;
      if (size !== undefined) {
        t.bytes += size;
        t.sizedFiles++;
      }
    }
  }
  return { ref, commit, sizeSource: source, rootFiles: root, dirs: [...stats.values()], totalFiles: files.length };
}

/** 現在のスパース対象。スパースでなければ null（＝全体） */
export async function listSparse(worktreePath: string): Promise<string[] | null> {
  const enabled = await git(['config', '--get', 'core.sparseCheckout'], { cwd: worktreePath, allowFail: true });
  if (enabled.stdout.trim() !== 'true') return null;
  const r = await git(['sparse-checkout', 'list'], { cwd: worktreePath, allowFail: true });
  if (r.code !== 0) return null;
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

/** 変更・未追跡のパス（git status -z）。リネームは新旧両方を返す。 */
export async function changedPaths(worktreePath: string): Promise<string[]> {
  const out = (await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: worktreePath })).stdout;
  const tokens = out.split('\0');
  const paths: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.length < 4) continue;
    paths.push(t.slice(3));
    if (t[0] === 'R' || t[0] === 'C') paths.push(tokens[++i]);
  }
  return paths;
}

/**
 * Cone モードで dirs を対象にしたとき、外に出るパス。
 * Cone モードの対象は「ルート直下のファイル」「対象ディレクトリの祖先の直下のファイル」「対象ディレクトリ配下の全て」。
 */
export function outsideCone(paths: string[], dirs: string[]): string[] {
  if (dirs.length === 0) return [];
  return paths.filter((f) => {
    const slash = f.lastIndexOf('/');
    if (slash < 0) return false;
    const parent = f.slice(0, slash);
    return !dirs.some((d) => f.startsWith(`${d}/`) || d === parent || d.startsWith(`${parent}/`));
  });
}

export interface ApplyOptions {
  stash?: boolean;
  force?: boolean;
}

/** FR-022・023: dirs が空なら全体に戻す */
export async function applySparse(worktreePath: string, dirsIn: string[], opts: ApplyOptions = {}): Promise<string[] | null> {
  const dirs = normalizeDirs(dirsIn);
  const outside = outsideCone(await changedPaths(worktreePath), dirs);
  if (outside.length > 0 && !opts.force) {
    if (!opts.stash) {
      throw new SoratreeError('DIRTY_PATHS', '対象外になるパスに未コミットの変更があります', { paths: outside });
    }
    await git(['stash', 'push', '--include-untracked', '-m', 'soratree: sparse apply', '--', ...outside], {
      cwd: worktreePath,
    });
  }
  if (dirs.length === 0) {
    await git(['sparse-checkout', 'disable'], { cwd: worktreePath });
  } else {
    await git(['sparse-checkout', 'set', '--cone', ...dirs], { cwd: worktreePath });
  }
  return listSparse(worktreePath);
}
