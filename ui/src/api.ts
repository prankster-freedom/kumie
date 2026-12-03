// ローカル API サーバーのクライアント（ARC-004）。トークンはサーバーが HTML に埋め込む（ARC-012）。
import type {
  BoardEntry,
  ProjectEntry,
  RemoteWork,
  TreeInfo,
  WorktreeInfo,
  WorktreeMeta,
} from '../../src/core/types';

export type { BoardEntry, ProjectEntry, RemoteWork, TreeInfo, WorktreeInfo, WorktreeMeta };

export interface ProjectInfo {
  root: string;
  boardDir: string;
  defaultBranch: string;
  remoteUrl: string | null;
  github: { owner: string; repo: string } | null;
  platform: string;
}

export interface WorktreeContext {
  name: string;
  path: string;
  markdown: string;
  taskUrl: string | null;
}

export interface OrphanBranch {
  branch: string;
  date: string;
  subject: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const token = document.querySelector<HTMLMetaElement>('meta[name="soratree-token"]')?.content ?? '';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'X-Soratree-Token': token,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string; details?: unknown } };
  if (!res.ok) {
    const e = data.error ?? { code: 'HTTP', message: `HTTP ${res.status}` };
    throw new ApiError(res.status, e.code, e.message, e.details);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  projects: () => call<ProjectEntry[]>('GET', '/projects'),
  addProject: (dir: string, url?: string) => call<ProjectEntry[]>('POST', '/projects', { dir, url }),
  info: (p: number) => call<ProjectInfo>('GET', `/p/${p}/info`),
  fetch: (p: number) => call<{ ok: boolean }>('POST', `/p/${p}/fetch`, {}),
  worktrees: (p: number) => call<WorktreeInfo[]>('GET', `/p/${p}/worktrees`),
  createWorktree: (
    p: number,
    body: { name: string; branch?: string; base?: string; sparse: string[]; linkBoard?: boolean } & WorktreeMeta,
  ) => call<WorktreeInfo>('POST', `/p/${p}/worktrees`, body),
  removeWorktree: (p: number, name: string, force: boolean) =>
    call<{ removed: string }>('DELETE', `/p/${p}/worktrees/${enc(name)}${force ? '?force=1' : ''}`),
  assign: (p: number, name: string, meta: WorktreeMeta) => call<WorktreeInfo>('PUT', `/p/${p}/worktrees/${enc(name)}/meta`, meta),
  context: (p: number, name: string) => call<WorktreeContext>('GET', `/p/${p}/worktrees/${enc(name)}/context`),
  setSparse: (p: number, name: string, dirs: string[], opts: { stash?: boolean; force?: boolean } = {}) =>
    call<WorktreeInfo>('PUT', `/p/${p}/worktrees/${enc(name)}/sparse`, { dirs, ...opts }),
  branches: (p: number) => call<{ local: string[]; remote: string[] }>('GET', `/p/${p}/branches`),
  tree: (p: number, q: { ref?: string; worktree?: string }) => {
    const s = new URLSearchParams();
    if (q.ref) s.set('ref', q.ref);
    if (q.worktree) s.set('worktree', q.worktree);
    return call<TreeInfo>('GET', `/p/${p}/tree?${s}`);
  },
  remote: (p: number) => call<RemoteWork[]>('GET', `/p/${p}/remote`),
  board: (p: number) => call<BoardEntry[]>('GET', `/p/${p}/board`),
  boardShow: (p: number, name: string) => call<{ name: string; text: string }>('GET', `/p/${p}/board/${enc(name)}`),
  boardWrite: (p: number, name: string, text: string, mode: 'post' | 'append', author?: string) =>
    call<BoardEntry>('POST', `/p/${p}/board/${enc(name)}`, { text, mode, author }),
  orphans: (p: number) => call<OrphanBranch[]>('GET', `/p/${p}/orphans`),
  orphanFiles: (p: number, b: string) => call<string[]>('GET', `/p/${p}/orphans/${enc(b)}`),
  orphanShow: (p: number, b: string, path: string) =>
    call<{ text: string }>('GET', `/p/${p}/orphans/${enc(b)}?path=${enc(path)}`),
};
