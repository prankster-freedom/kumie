// コア全体で共有する型と定数（ARC-001）。UI は同じ形の JSON を IPC から受け取る。

export const ASSIGNEES = ["human", "claude-code", "antigravity", "copilot", "cursor"] as const;
export const STATUSES = ["active", "review", "blocked", "idle"] as const;
export const ENVIRONMENTS = ["local", "remote"] as const;
export const FORMATION_PATTERNS = ["orchestrator", "maker-checker", "map-reduce", "handoff", "shared-board", "debate"] as const;

export type FormationPattern = (typeof FORMATION_PATTERNS)[number];
export type FormationCategory = "leader" | "autonomous";

export const CONTEXT_FILE = ".kumie-context.md";
export const BOARD_DIR = ".shared-board";
export const META_DIR = ".kumie";
export const WORKTREES_DIR = "worktrees";
export const BARE_DIR = ".bare";

/** パターン固有の協調設定（FR-037） */
export interface FormationConfig {
  /** Maker-checker: チェッカーの合格基準（必須） */
  criteria?: string;
  /** Handoff: 最大ホップ数（既定 5） */
  maxHops?: number;
  /** Handoff: ホップ上限到達時のフォールバック先 */
  fallback?: string;
  /** Debate: 議論の論点 */
  topic?: string;
  /** 補足ルール */
  notes?: string;
}

/** マルチエージェント構成の保存形式（FR-037、ARC-010） */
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

/** パターン内のロールのひな形 */
export interface FormationRoleTemplate {
  role: string;
  label: string;
  kind: "lead" | "worker" | "maker" | "checker" | "shard" | "reducer" | "step" | "participant" | "debater" | "judge";
  description: string;
  defaultNote: string;
}

/** 6 パターンそれぞれの定義（FR-037） */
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

/** セットアップ時のロール指定 */
export interface FormationRoleSpec {
  role: string;
  worktree: string;
  branch?: string;
  existingWorktree?: boolean;
  assignee?: string;
  sparse?: string[];
  note?: string;
}

/** 構成の一括セットアップ入力 */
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

/** 構成一覧・詳細の 1 件（所属 Worktree の要約を含む） */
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

/**
 * Worktree に紐づく運用メタデータ（FR-030、ARC-010）。
 * 更新（パッチ）にも使い、`undefined` は「変えない」、空文字は「消す」を表す。
 */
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

export interface MetadataFile {
  version: number;
  worktrees: Record<string, WorktreeMeta>;
  formations?: Record<string, Formation>;
}

/** Worktree 一覧の 1 件（FR-010） */
export interface WorktreeInfo {
  name: string;
  path: string;
  branch: string | null;
  head: string;
  /** Kumie の worktrees/ 配下にあるか */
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
  /** フォルダはあるが Git の状態を読めなかったときの理由（`.git` が壊れている等）。読めたときは持たない */
  error?: string;
  meta: WorktreeMeta;
  /** 担当が未指定のときに提案する作業主体（FR-035）。保存はしない */
  suggestedAssignee: string | null;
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

/** github: GitHub API、local: チェックアウト済みのファイルだけ実測、none: サイズ不明 */
export type SizeSource = "github" | "local" | "none";

/** ディレクトリツリーと集計（FR-020・021） */
export interface TreeInfo {
  ref: string;
  commit: string;
  sizeSource: SizeSource;
  rootFiles: TreeDirStat;
  dirs: TreeDirStat[];
  totalFiles: number;
}

/** Worktree に紐づいていないリモートブランチの 1 件（FR-033） */
export interface RemoteWork {
  branch: string;
  agent: string | null;
  lastCommitAt: string;
  subject: string;
}

/** Worktree に紐づいていないブランチの 1 件（FR-060） */
export interface BranchWork {
  branch: string;
  local: boolean;
  remote: boolean;
  ahead: number | null;
  behind: number | null;
  merged: boolean;
  agent: string | null;
  lastCommitAt: string;
  subject: string;
  usage: UsageRecord[];
}

/** 取り込み（FR-061）の結果 */
export interface PullResult {
  branch: string;
  updated: boolean;
  worktree: string | null;
  from: string;
  to: string;
}

/** ブランチの使用中の記録の 1 件（FR-036、ARC-017） */
export interface UsageRecord {
  user: string;
  host: string;
  worktree?: string;
  assignee?: string;
  since: string;
}

/** 画面と CLI に出す使用者の表記（`user@host`） */
export function who(r: { user: string; host: string }): string {
  return `${r.user}@${r.host}`;
}

/** 使用中の記録のファイル（`.kumie/branch-usage.json`、FR-036） */
export interface UsageFile {
  version: number;
  branches: Record<string, UsageRecord[]>;
}

export interface UsageIdentity {
  user: string;
  host: string;
}

export interface UsageList {
  exists: boolean;
  me: UsageIdentity | null;
  branches: Record<string, UsageRecord[]>;
  warnings?: string[];
}

export interface RemoteBranch {
  branch: string;
  date: string;
  subject: string;
}

export interface BoardEntry {
  name: string;
  /** バイト数。リモートホワイトボードでは中身を取得しないため持たない（FR-092） */
  size?: number;
  modifiedAt: string;
}

export type BoardSource = "local" | "remote";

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

export interface Branches {
  local: string[];
  remote: string[];
}

/** トークン数の目安（FR-021）: バイト数 ÷ 4 */
export function estimateTokens(bytes: number): number {
  return Math.round(bytes / 4);
}

/** キーの昇順に並べたオブジェクト（JSON に書くときの順序を安定させる） */
export function sortedRecord<T>(r: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const k of Object.keys(r).sort(compareStr)) out[k] = r[k] as T;
  return out;
}

/** コードポイント順の比較（Rust の文字列の比較と同じ順） */
export function compareStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
