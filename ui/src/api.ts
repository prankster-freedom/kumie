// ダッシュボードの IPC クライアント（ARC-004・ARC-012）。
// VS Code の Webview から拡張へ { id, cmd, args } をメッセージで送り、拡張がコア（src/core/ipc.ts の dispatch）で処理して
// { id, result: {ok, value} | {ok: false, error} } を返す。

// ---- コアが返す JSON の形（src/core/types.ts と同じ） ----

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
  formationId?: string;
  role?: string;
  roleOrder?: number;
  updatedAt?: string;
}

export type FormationPattern = 'orchestrator' | 'maker-checker' | 'map-reduce' | 'handoff' | 'shared-board' | 'debate';
export type FormationCategory = 'leader' | 'autonomous';

export interface FormationConfig {
  criteria?: string;
  maxHops?: number;
  fallback?: string;
  topic?: string;
  notes?: string;
}

export interface Formation {
  id: string;
  name: string;
  pattern: FormationPattern;
  goal?: string;
  boardFile: string;
  boardSource: BoardSource;
  config: FormationConfig;
  createdAt: string;
  updatedAt: string;
}

export interface FormationRoleTemplate {
  role: string;
  label: string;
  kind: 'lead' | 'worker' | 'maker' | 'checker' | 'shard' | 'reducer' | 'step' | 'participant' | 'debater' | 'judge';
  description: string;
  defaultNote: string;
}

export interface PatternDefinition {
  id: FormationPattern;
  number: string;
  name: string;
  category: FormationCategory;
  categoryLabel: string;
  flow: string;
  summary: string;
  caution?: string;
  useCase: string;
  defaultRoles: FormationRoleTemplate[];
}

export interface FormationRoleSpec {
  role: string;
  worktree: string;
  branch?: string;
  existingWorktree?: boolean;
  assignee?: string;
  sparse?: string[];
  note?: string;
}

export interface FormationSetupInput {
  id?: string;
  name: string;
  pattern: FormationPattern;
  base?: string;
  goal?: string;
  boardFile?: string;
  boardSource?: BoardSource;
  config?: FormationConfig;
  roles?: FormationRoleSpec[];
  deferUsage?: boolean;
}

export interface FormationSummary {
  formation: Formation;
  members: {
    worktree: string;
    role: string;
    roleOrder: number;
    branch: string | null;
    assignee?: string;
    status?: string;
    missing: boolean;
  }[];
}

export interface FormationSetupResult {
  formation: Formation;
  worktrees: WorktreeInfo[];
  boardFile: string;
  boardCreated: boolean;
  usagePending?: string[];
  usageWarnings?: string[];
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
  /** フォルダはあるが Git の状態を読めなかったときの理由。読めたときは持たない */
  error?: string;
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

/** ブランチの使用中の記録の 1 件（FR-036） */
export interface UsageRecord {
  user: string;
  host: string;
  worktree?: string;
  assignee?: string;
  since: string;
}

/** 使用中の記録の一覧（FR-036）。`me` は自分（`user.name` が未設定なら null） */
export interface UsageList {
  exists: boolean;
  me: { user: string; host: string } | null;
  branches: Record<string, UsageRecord[]>;
  warnings?: string[];
}

/** Worktree に紐づいていないブランチ（FR-060） */
export interface BranchWork {
  branch: string;
  local: boolean;
  remote: boolean;
  /** 両方にあるときだけ数が入る */
  ahead: number | null;
  behind: number | null;
  /** ローカルのコミットがすべて origin に含まれるか */
  merged: boolean;
  agent: string | null;
  lastCommitAt: string;
  subject: string;
  usage: UsageRecord[];
}

export interface PullResult {
  branch: string;
  updated: boolean;
  worktree: string | null;
  from: string;
  to: string;
}

/** 外部ツール（FR-090） */
export type OpenApp = 'vscode' | 'antigravity' | 'claude';

export interface BoardEntry {
  name: string;
  /** バイト数。リモートホワイトボードでは持たない（FR-092） */
  size?: number;
  modifiedAt: string;
}

/** ホワイトボードの出どころ（FR-040・FR-092） */
export type BoardSource = 'local' | 'remote';

/** リモートホワイトボードの既定の書き込み先（FR-092） */
export const DEFAULT_REMOTE_BOARD = 'remote-board';

/** リモートホワイトボードの一覧（FR-092）。`exists` はブランチが origin にあるか */
export interface RemoteBoardList {
  branch: string;
  exists: boolean;
  entries: BoardEntry[];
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

export interface DashboardCache {
  version: number;
  savedAt: string;
  info?: ProjectInfo;
  worktrees?: WorktreeInfo[];
  branches?: BranchWork[];
  usage?: UsageList;
  orphans?: string[];
}

export interface DashboardFastSnapshot {
  info: ProjectInfo;
  worktrees: WorktreeInfo[];
  branches: BranchWork[];
  usage: UsageList | null;
}

// ---- 呼び出し ----

import { finishIpcLog, startIpcLog } from './log';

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

type IpcResult = { ok: true; value: unknown } | { ok: false; error: { code: string; message?: string; details?: unknown } };

interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

let vscodeApi: VsCodeApi | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();

function host(): VsCodeApi {
  if (vscodeApi) return vscodeApi;
  if (typeof acquireVsCodeApi !== 'function') throw new IpcError('IPC_FAILED', 'VS Code の Webview の外では動きません');
  vscodeApi = acquireVsCodeApi();
  window.addEventListener('message', (ev: MessageEvent) => {
    const m = ev.data as { id?: unknown; result?: IpcResult } | null;
    if (!m || typeof m.id !== 'number' || !m.result) return;
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.result.ok) p.resolve(m.result.value);
    else {
      const x = m.result.error;
      p.reject(new IpcError(x.code, x.message ?? x.code, x.details));
    }
  });
  return vscodeApi;
}

/** IPC が `NOT_FOUND` を返したときに window へ送るイベント名 */
export const NOT_FOUND_EVENT = 'kumie:not-found';

function call<T>(cmd: string, args: Record<string, unknown> = {}, opts: { polling?: boolean } = {}): Promise<T> {
  const logId = startIpcLog(cmd, args, opts.polling);
  const startedAt = Date.now();
  return new Promise<T>((resolve, reject) => {
    let api: VsCodeApi;
    try {
      api = host();
    } catch (e) {
      const err = e instanceof IpcError ? e : new IpcError('IPC_FAILED', e instanceof Error ? e.message : String(e));
      finishIpcLog(logId, { ok: false, code: err.code, message: err.message, details: err.details }, Date.now() - startedAt);
      reject(e);
      return;
    }
    const id = nextId++;
    pending.set(id, {
      resolve: (v: unknown) => {
        finishIpcLog(logId, { ok: true, value: v }, Date.now() - startedAt);
        resolve(v as T);
      },
      reject: (e: unknown) => {
        // Kumie の外で消された Worktree 等を操作した。画面が一覧を取り直せるよう知らせる
        if (e instanceof IpcError && e.code === 'NOT_FOUND') window.dispatchEvent(new CustomEvent(NOT_FOUND_EVENT, { detail: { cmd } }));
        if (e instanceof IpcError) {
          finishIpcLog(logId, { ok: false, code: e.code, message: e.message, details: e.details }, Date.now() - startedAt);
        } else {
          finishIpcLog(logId, { ok: false, message: e instanceof Error ? e.message : String(e) }, Date.now() - startedAt);
        }
        reject(e);
      },
    });
    api.postMessage({ id, cmd, args });
  });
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
  addProject: (root: string) => call<{ projects: ProjectEntry[]; project?: ProjectEntry }>('projects.add', { root }),
  initProject: (dir: string, url: string) => call<{ projects: ProjectEntry[]; project?: ProjectEntry }>('projects.init', { dir, url }),
  openProject: (project: number) => call<{ ok: boolean; root: string }>('projects.open', { project }),
  info: (project: number) => call<ProjectInfo>('project.info', { project }),
  dashboardCache: (project: number) => call<DashboardCache | null>('dashboard.cache', { project }),
  dashboardFast: (project: number) => call<DashboardFastSnapshot>('dashboard.fast', { project }),
  fetch: (project: number) => call<{ ok: boolean }>('fetch', { project }),
  worktrees: (project: number, opts?: { polling?: boolean }) => call<WorktreeInfo[]>('worktrees.list', { project }, opts),
  /** 作成する。使用中の記録（通信を伴う）は待たず、要るブランチを usagePending で返す（画面が後から useBranch を呼ぶ） */
  createWorktree: (project: number, w: NewWorktree) =>
    call<WorktreeInfo & { usagePending?: string }>('worktrees.add', { project, ...w, deferUsage: true }),
  /** 削除する。記録の解除は待たず、要るブランチを usagePending で返す */
  removeWorktree: (project: number, name: string, force: boolean) =>
    call<{ removed: string; usagePending?: string }>('worktrees.remove', { project, name, force, deferUsage: true }),
  /** 一覧に関わる状態の目印（git を呼ばない。変わったときだけ一覧を取り直すために使う） */
  stamp: (project: number) => call<{ stamp: string }>('dashboard.stamp', { project }, { polling: true }),
  openWorktree: (project: number, name: string, app: OpenApp) => call<{ app: OpenApp }>('worktrees.open', { project, name, app }),
  /** ダッシュボードを動かしているエディタで開く（`newWindow` が false なら同じウィンドウ） */
  openWorktreeInHost: (project: number, name: string, newWindow: boolean) => call<{ app: OpenApp }>('worktrees.open', { project, name, newWindow }),
  branchList: (project: number, opts?: { polling?: boolean }) => call<BranchWork[]>('branches.list', { project }, opts),
  pull: (project: number, branch: string) => call<PullResult>('branches.pull', { project, branch }),
  deleteBranch: (project: number, branch: string, opts: { local: boolean; remote: boolean; force: boolean }) =>
    call<{ deleted: string }>('branches.delete', { project, branch, ...opts }),
  usage: (project: number, opts?: { polling?: boolean }) => call<UsageList>('usage.list', { project }, opts),
  useBranch: (project: number, branch: string, opts?: { takeover?: boolean }) =>
    call<UsageList>('usage.use', { project, branch, ...(opts?.takeover ? { takeover: true } : {}) }),
  releaseBranch: (project: number, branch: string) => call<UsageList>('usage.release', { project, branch }),
  assign: (project: number, name: string, meta: WorktreeMeta) => call<WorktreeInfo>('worktrees.assign', { project, name, meta }),
  context: (project: number, name: string) => call<WorktreeContext>('worktrees.context', { project, name }),
  setSparse: (project: number, name: string, dirs: string[], opts: { stash?: boolean; force?: boolean } = {}) =>
    call<WorktreeInfo>('worktrees.sparse', { project, name, dirs, ...opts }),
  branches: (project: number) => call<{ local: string[]; remote: string[] }>('branches', { project }),
  tree: (project: number, q: { ref?: string; worktree?: string; skipSizes?: boolean }) => call<TreeInfo>('tree', { project, ...q }),
  remote: (project: number) => call<RemoteWork[]>('remote', { project }),
  localBoard: (project: number) => call<BoardEntry[]>('localBoard.list', { project }),
  localBoardShow: (project: number, file: string) => call<{ name: string; text: string }>('localBoard.show', { project, file }),
  localBoardPost: (project: number, file: string, text: string) => call<BoardEntry>('localBoard.post', { project, file, text }),
  localBoardAppend: (project: number, file: string, text: string, author: string) =>
    call<BoardEntry>('localBoard.append', { project, file, text, author }),
  localBoardOpen: (project: number) => call<{ ok: boolean }>('localBoard.open', { project }),
  remoteBoard: (project: number, branch: string, opts?: { fetch?: boolean }) => call<RemoteBoardList>('remoteBoard.list', { project, branch, ...opts }),
  remoteBoardShow: (project: number, branch: string, file: string, opts?: { fetch?: boolean }) =>
    call<{ branch: string; name: string; text: string }>('remoteBoard.show', { project, branch, file, ...opts }),
  remoteBoardPost: (project: number, branch: string, file: string, text: string) =>
    call<BoardEntry>('remoteBoard.post', { project, branch, file, text }),
  remoteBoardAppend: (project: number, branch: string, file: string, text: string, author: string) =>
    call<BoardEntry>('remoteBoard.append', { project, branch, file, text, author }),
  remoteBoardDelete: (project: number, branch: string, file: string) =>
    call<{ branch: string; deleted: string }>('remoteBoard.delete', { project, branch, file }),
  orphans: (project: number) => call<OrphanBranch[]>('orphans.list', { project }),
  orphanFiles: (project: number, branch: string) => call<string[]>('orphans.files', { project, branch }),
  orphanShow: (project: number, branch: string, path: string) => call<{ text: string }>('orphans.show', { project, branch, path }),
  formationsPatterns: () => call<{ principle: string; patterns: PatternDefinition[] }>('formations.patterns'),
  formations: (project: number, opts?: { polling?: boolean }) => call<FormationSummary[]>('formations.list', { project }, opts),
  setupFormation: (project: number, input: FormationSetupInput) =>
    call<FormationSetupResult>('formations.setup', { project, ...input, deferUsage: true }),
  removeFormation: (project: number, id: string) =>
    call<{ removed: string; updatedWorktrees: string[] }>('formations.remove', { project, id }),
};
