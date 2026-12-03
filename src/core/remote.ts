import { SoratreeError } from './errors.js';
import { lines } from './git.js';
import type { Project } from './project.js';
import type { Assignee, RemoteWork } from './types.js';

// リモート作業の推測（FR-033）と Orphan ブランチの閲覧（FR-042）。

const AGENT_PREFIXES: [RegExp, Assignee][] = [
  [/^(claude\/|feature\/claude-code-)/i, 'claude-code'],
  [/^(antigravity\/|gemini\/|feature\/gemini-)/i, 'antigravity'],
  [/^copilot\//i, 'copilot'],
  [/^cursor\//i, 'cursor'],
];

export function inferAgent(branch: string): Assignee | null {
  for (const [re, agent] of AGENT_PREFIXES) if (re.test(branch)) return agent;
  return null;
}

interface RemoteBranch {
  branch: string;
  date: string;
  subject: string;
}

async function remoteBranches(p: Project): Promise<RemoteBranch[]> {
  const out = await p.gitOut([
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname)%09%(committerdate:iso-strict)%09%(contents:subject)',
    'refs/remotes/origin',
  ]);
  return lines(out)
    .map((l) => {
      const [ref, date, ...rest] = l.split('\t');
      return { branch: ref.slice('refs/remotes/origin/'.length), date, subject: rest.join('\t') };
    })
    .filter((b) => b.branch !== 'HEAD');
}

/** checkedOut: ローカルの Worktree でチェックアウト中のブランチ（除外する） */
export async function remoteWork(p: Project, checkedOut: Set<string>): Promise<RemoteWork[]> {
  const result: RemoteWork[] = [];
  for (const b of await remoteBranches(p)) {
    const agent = inferAgent(b.branch);
    if (!agent || checkedOut.has(b.branch)) continue;
    result.push({ branch: b.branch, agent, lastCommitAt: b.date, subject: b.subject });
  }
  return result;
}

/** 既定ブランチと共通の祖先を持たない origin のブランチ */
export async function listOrphans(p: Project): Promise<RemoteBranch[]> {
  const def = await p.defaultBranch();
  const all = await remoteBranches(p);
  if (!all.some((b) => b.branch === def)) return [];
  const result: RemoteBranch[] = [];
  for (const b of all) {
    if (b.branch === def) continue;
    const r = await p.git(['merge-base', `refs/remotes/origin/${def}`, `refs/remotes/origin/${b.branch}`], true);
    if (r.code === 1 && r.stdout.trim() === '') result.push(b);
  }
  return result;
}

async function assertOrphan(p: Project, branch: string): Promise<void> {
  if (!(await listOrphans(p)).some((b) => b.branch === branch)) {
    throw new SoratreeError('NOT_FOUND', `Orphan ブランチが見つかりません: ${branch}`);
  }
}

export async function orphanFiles(p: Project, branch: string): Promise<string[]> {
  await assertOrphan(p, branch);
  const out = (await p.git(['ls-tree', '-r', '-z', '--name-only', `refs/remotes/origin/${branch}`])).stdout;
  return out.split('\0').filter(Boolean);
}

/** ファイルの内容（パーシャルクローンではこのファイルの中身だけが取得される） */
export async function orphanShow(p: Project, branch: string, path: string): Promise<string> {
  const files = await orphanFiles(p, branch);
  if (!files.includes(path)) throw new SoratreeError('NOT_FOUND', `ファイルが見つかりません: ${branch}:${path}`);
  return (await p.git(['show', `refs/remotes/origin/${branch}:${path}`])).stdout;
}
