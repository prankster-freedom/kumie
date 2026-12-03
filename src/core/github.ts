import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// GitHub 連携（FR-021 のサイズ補完、FR-030 のタスク URL）。gh CLI がない・未認証なら null を返して黙って退く。

export interface GitHubRepo {
  owner: string;
  repo: string;
}

/** https / ssh / scp 形式の github.com の URL から owner/repo を取り出す */
export function parseGitHubUrl(url: string | null): GitHubRepo | null {
  if (!url) return null;
  const m = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

/** タスク表記（#12、12、URL）を URL にする。GitHub 以外で番号だけなら null。 */
export function taskUrl(task: string | undefined, gh: GitHubRepo | null): string | null {
  if (!task) return null;
  if (/^https?:\/\//i.test(task)) return task;
  const m = /^#?(\d+)$/.exec(task.trim());
  if (m && gh) return `https://github.com/${gh.owner}/${gh.repo}/issues/${m[1]}`;
  return null;
}

function runGh(args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('gh', args, { windowsHide: true, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
    } catch {
      resolve(null);
      return;
    }
    const out: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 ? Buffer.concat(out).toString('utf8') : null));
  });
}

interface GhTree {
  truncated?: boolean;
  tree?: { path: string; type: string; size?: number }[];
}

/**
 * ツリーの全ファイルのサイズを GitHub API から得る（パス → バイト数）。
 * ツリー ID はローカルとリモートで同じため、ツリー ID 単位でキャッシュする。
 */
export async function githubTreeSizes(
  gh: GitHubRepo,
  treeSha: string,
  cacheDir: string,
): Promise<Map<string, number> | null> {
  if (process.env.SORATREE_NO_GITHUB === '1') return null;
  const cacheFile = join(cacheDir, `sizes-${treeSha}.json`);
  try {
    return new Map(Object.entries(JSON.parse(await readFile(cacheFile, 'utf8')) as Record<string, number>));
  } catch {
    // キャッシュなし
  }
  const out = await runGh(['api', `repos/${gh.owner}/${gh.repo}/git/trees/${treeSha}?recursive=1`]);
  if (!out) return null;
  let data: GhTree;
  try {
    data = JSON.parse(out) as GhTree;
  } catch {
    return null;
  }
  const sizes = new Map<string, number>();
  for (const e of data.tree ?? []) if (e.type === 'blob' && typeof e.size === 'number') sizes.set(e.path, e.size);
  // 切り詰められた結果は不完全なのでキャッシュしない
  if (!data.truncated) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(Object.fromEntries(sizes)));
  }
  return sizes;
}
