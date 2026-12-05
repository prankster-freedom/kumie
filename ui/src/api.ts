// デスクトップアプリの IPC クライアント（ARC-004・ARC-012）。
// すべての呼び出しを単一の Tauri コマンド `kumie` に { cmd, args } で渡し、コア（kumie_core::ipc::dispatch）が処理する。
import { invoke } from '@tauri-apps/api/core';

// ---- コアが返す JSON の形（crates/kumie-core/src/types.rs と同じ） ----

export const ASSIGNEES = ['human', 'claude-code', 'antigravity', 'copilot', 'cursor'] as const;
export const WORK_STATUSES = ['active', 'review', 'blocked', 'idle'] as const;

/** 既知の作業主体、または `custom:<名前>`（FR-030） */
export type Assignee = (typeof ASSIGNEES)[number] | `custom:${string}`;
export type WorkStatus = (typeof WORK_STATUSES)[number];

/** Worktree に紐づく運用メタデータ（FR-030、ARC-010）。更新では空文字が「消す」を表す */
export interface WorktreeMeta {
  assignee?: string;
  environment?: string;
  task?: string;
  status?: string;
  note?: string;
  updatedAt?: string;
}

export interface WorktreeInfo {
  name: string;
  path: string;
  branch: string | null;
  head: string;
  managed: boolean;
  missing: boolean;
  dirty: number;
  ahead: number | null;
  behind: number | null;
  upstream: string | null;
  /** スパースでなければ null（＝全体） */
  sparse: string[] | null;
  lastCommitAt: string | null;
  lastUpdatedAt: string | null;
  meta: WorktreeMeta;
  /** 担当が未指定のときに提案する作業主体（FR-035）。なければ null */
  suggestedAssignee: string | null;
  contextFile: string;
}

export interface TreeDirStat {
  path: string;
  files: number;
  bytes: number;
  sizedFiles: number;
}

export interface TreeInfo {
  ref: string;
  commit: string;
  sizeSource: 'github' | 'local' | 'none';
  rootFiles: TreeDirStat;
  dirs: TreeDirStat[];
  totalFiles: number;
}

/** Worktree に紐づいていないリモートブランチ（FR-033） */
export interface RemoteWork {
  branch: string;
  /** ブランチ名から推測した作業主体。推測できなければ null */
  agent: string | null;
  lastCommitAt: string;
  subject: string;
}

export interface BoardEntry {
  name: string;
  size: number;
  modifiedAt: string;
}

export interface ProjectEntry {
  id: number;
  name: string;
  root: string;
  exists: boolean;
}

export interface ProjectInfo {
  name: string;
  root: string;
  boardDir: string;
  defaultBranch: string;
  remoteUrl: string | null;
  github: { owner: string; repo: string } | null;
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

export interface AppInfo {
  version: string;
  initialProject: number | null;
}

// ---- 呼び出し ----

/** コアが返した失敗（`{code, message, details}`） */
export class IpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>('kumie', { cmd, args });
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e) {
      const x = e as { code: string; message?: string; details?: unknown };
      throw new IpcError(x.code, x.message ?? x.code, x.details);
    }
    throw new IpcError('IPC_FAILED', String(e));
  }
}

export interface NewWorktree {
  name: string;
  branch?: string;
  base?: string;
  sparse: string[];
  meta: WorktreeMeta;
}

export const api = {
  appInfo: () => call<AppInfo>('app.info'),
  projects: () => call<ProjectEntry[]>('projects.list'),
  addProject: (root: string) => call<ProjectEntry[]>('projects.add', { root }),
  initProject: (dir: string, url: string) => call<ProjectEntry[]>('projects.init', { dir, url }),
  info: (project: number) => call<ProjectInfo>('project.info', { project }),
  fetch: (project: number) => call<{ ok: boolean }>('fetch', { project }),
  worktrees: (project: number) => call<WorktreeInfo[]>('worktrees.list', { project }),
  createWorktree: (project: number, w: NewWorktree) => call<WorktreeInfo>('worktrees.add', { project, ...w }),
  removeWorktree: (project: number, name: string, force: boolean) => call<{ removed: string }>('worktrees.remove', { project, name, force }),
  assign: (project: number, name: string, meta: WorktreeMeta) => call<WorktreeInfo>('worktrees.assign', { project, name, meta }),
  context: (project: number, name: string) => call<WorktreeContext>('worktrees.context', { project, name }),
  setSparse: (project: number, name: string, dirs: string[], opts: { stash?: boolean; force?: boolean } = {}) =>
    call<WorktreeInfo>('worktrees.sparse', { project, name, dirs, ...opts }),
  branches: (project: number) => call<{ local: string[]; remote: string[] }>('branches', { project }),
  tree: (project: number, q: { ref?: string; worktree?: string }) => call<TreeInfo>('tree', { project, ...q }),
  remote: (project: number) => call<RemoteWork[]>('remote', { project }),
  board: (project: number) => call<BoardEntry[]>('board.list', { project }),
  boardShow: (project: number, file: string) => call<{ name: string; text: string }>('board.show', { project, file }),
  boardPost: (project: number, file: string, text: string) => call<BoardEntry>('board.post', { project, file, text }),
  boardAppend: (project: number, file: string, text: string, author: string) => call<BoardEntry>('board.append', { project, file, text, author }),
  boardOpen: (project: number) => call<{ ok: boolean }>('board.open', { project }),
  orphans: (project: number) => call<OrphanBranch[]>('orphans.list', { project }),
  orphanFiles: (project: number, branch: string) => call<string[]>('orphans.files', { project, branch }),
  orphanShow: (project: number, branch: string, path: string) => call<{ text: string }>('orphans.show', { project, branch, path }),
};
