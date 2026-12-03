import type { RemoteWork, TreeInfo, WorktreeInfo } from '../core/index.js';
import { estimateTokens } from '../core/index.js';

// 人間向けの表示（ARC-002）。機械向けは --json を使う。

function pad(s: string, n: number): string {
  // 全角文字は幅 2 として数える
  const w = [...s].reduce((a, c) => a + (/[　-￿]/.test(c) ? 2 : 1), 0);
  return s + ' '.repeat(Math.max(0, n - w));
}

export function table(rows: string[][]): string {
  if (rows.length === 0) return '';
  const widths = rows[0].map((_, i) =>
    Math.max(...rows.map((r) => [...(r[i] ?? '')].reduce((a, c) => a + (/[　-￿]/.test(c) ? 2 : 1), 0))),
  );
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? c : pad(c, widths[i]))).join('  ')).join('\n');
}

export function formatWorktrees(list: WorktreeInfo[]): string {
  if (list.length === 0) return 'Worktree はまだありません。`soratree add <name>` で作成します。';
  const rows = [['NAME', 'BRANCH', 'ASSIGNEE', 'STATUS', 'CHANGES', 'PUSH', 'SPARSE', 'TASK']];
  for (const w of list) {
    rows.push([
      w.name + (w.missing ? ' (missing)' : ''),
      w.branch ?? w.head.slice(0, 8),
      w.meta.assignee ?? '-',
      w.meta.status ?? '-',
      String(w.dirty),
      w.ahead === null ? '-' : String(w.ahead),
      w.sparse ? w.sparse.join(',') : '(all)',
      w.meta.task ?? '-',
    ]);
  }
  return table(rows);
}

export function formatWorktree(w: WorktreeInfo): string {
  const m = w.meta;
  return [
    `name:      ${w.name}`,
    `path:      ${w.path}`,
    `branch:    ${w.branch ?? '(detached)'}`,
    `assignee:  ${m.assignee ?? '-'}`,
    `env:       ${m.environment ?? '-'}`,
    `status:    ${m.status ?? '-'}`,
    `task:      ${m.task ?? '-'}`,
    `note:      ${m.note ?? '-'}`,
    `changes:   ${w.dirty}`,
    `push:      ${w.ahead === null ? '(no upstream)' : `${w.ahead} ahead / ${w.behind} behind ${w.upstream}`}`,
    `sparse:    ${w.sparse ? w.sparse.join(', ') : '(all)'}`,
  ].join('\n');
}

function human(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatTree(t: TreeInfo, depth: number): string {
  const sizeOf = (bytes: number, sized: number, files: number) =>
    t.sizeSource === 'none' || sized === 0 ? '-' : `${human(bytes)} ~${estimateTokens(bytes)} tok${sized < files ? '+' : ''}`;
  const rows = [['DIR', 'FILES', 'SIZE / TOKENS']];
  rows.push(['(root files)', String(t.rootFiles.files), sizeOf(t.rootFiles.bytes, t.rootFiles.sizedFiles, t.rootFiles.files)]);
  for (const d of t.dirs) {
    const level = d.path.split('/').length;
    if (level > depth) continue;
    rows.push(['  '.repeat(level - 1) + d.path.split('/').pop() + '/', String(d.files), sizeOf(d.bytes, d.sizedFiles, d.files)]);
  }
  const src = { github: 'GitHub API', local: 'checked-out files only', none: 'unknown' }[t.sizeSource];
  return `${t.ref} (${t.commit.slice(0, 8)})  files: ${t.totalFiles}  size source: ${src}\n${table(rows)}`;
}

export function formatRemote(list: RemoteWork[]): string {
  if (list.length === 0) return 'エージェントのリモートブランチは見つかりません。';
  return table([
    ['BRANCH', 'AGENT', 'LAST COMMIT', 'SUBJECT'],
    ...list.map((r) => [r.branch, r.agent, r.lastCommitAt, r.subject]),
  ]);
}
