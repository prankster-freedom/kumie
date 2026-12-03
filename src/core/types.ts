// コア全体で共有する型と定数（ARC-001）。UI 側は同じ形の JSON を API から受け取る。

export const ASSIGNEES = ['human', 'claude-code', 'antigravity', 'copilot', 'cursor'] as const;
export const STATUSES = ['active', 'review', 'blocked', 'idle'] as const;
export const ENVIRONMENTS = ['local', 'remote'] as const;

/** 既知の作業主体、または `custom:<名前>`（FR-030） */
export type Assignee = (typeof ASSIGNEES)[number] | `custom:${string}`;
export type WorkStatus = (typeof STATUSES)[number];
export type Environment = (typeof ENVIRONMENTS)[number];

/** Worktree に紐づく運用メタデータ（FR-030、ARC-010） */
export interface WorktreeMeta {
  assignee?: Assignee;
  environment?: Environment;
  task?: string;
  status?: WorkStatus;
  note?: string;
  updatedAt?: string;
}

export interface MetadataFile {
  version: 1;
  worktrees: Record<string, WorktreeMeta>;
}

/** Worktree 一覧の 1 件（FR-010） */
export interface WorktreeInfo {
  name: string;
  path: string;
  branch: string | null;
  head: string;
  /** Soratree の worktrees/ 配下にあるか */
  managed: boolean;
  /** ディレクトリが存在しない（prunable）場合 true */
  missing: boolean;
  dirty: number;
  /** 上流がなければ null */
  ahead: number | null;
  behind: number | null;
  upstream: string | null;
  /** スパースでなければ null（＝全体） */
  sparse: string[] | null;
  lastCommitAt: string | null;
  lastUpdatedAt: string | null;
  meta: WorktreeMeta;
  /** 文脈ファイル（FR-032）のパス */
  contextFile: string;
}

export interface TreeDirStat {
  path: string;
  /** 配下（再帰）のファイル数 */
  files: number;
  /** 配下のサイズ合計。不明な分は含まない */
  bytes: number;
  /** 配下のうちサイズが分かったファイル数 */
  sizedFiles: number;
}

/** ディレクトリツリーと集計（FR-020・021） */
export interface TreeInfo {
  ref: string;
  commit: string;
  /** 'github' = GitHub API、'local' = チェックアウト済みのみ実測、'none' = サイズ不明 */
  sizeSource: 'github' | 'local' | 'none';
  rootFiles: TreeDirStat;
  dirs: TreeDirStat[];
  totalFiles: number;
}

export interface RemoteWork {
  branch: string;
  agent: Assignee;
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

/** トークン数の目安（FR-021）: バイト数 ÷ 4 */
export function estimateTokens(bytes: number): number {
  return Math.round(bytes / 4);
}

export const CONTEXT_FILE = '.soratree-context.md';
export const BOARD_DIR = '.shared-board';
export const META_DIR = '.soratree';
export const WORKTREES_DIR = 'worktrees';
export const BARE_DIR = '.bare';
