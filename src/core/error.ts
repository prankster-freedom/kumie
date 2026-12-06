// コアが返すエラー（ARC-001）。`code` は CLI の終了コードと IPC の結果の判断に使う。

export const ErrorCode = {
  NotAProject: "NOT_A_PROJECT",
  NotFound: "NOT_FOUND",
  AlreadyExists: "ALREADY_EXISTS",
  InvalidArgument: "INVALID_ARGUMENT",
  DirtyPaths: "DIRTY_PATHS",
  DirtyWorktree: "DIRTY_WORKTREE",
  GitFailed: "GIT_FAILED",
  LockTimeout: "LOCK_TIMEOUT",
  Unsupported: "UNSUPPORTED",
  IoFailed: "IO_FAILED",
  /** 早送りで取り込めない（FR-061） */
  NotFastForward: "NOT_FAST_FORWARD",
  /** 取り込まれていないコミットがあるブランチの削除（FR-062） */
  UnmergedBranch: "UNMERGED_BRANCH",
  /** 他の人が使用中として記録しているブランチの削除（FR-062・036） */
  BranchInUse: "BRANCH_IN_USE",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** コード・メッセージ・詳細をもつエラー。JSON では `{ code, message, details }` */
export class KumieError extends Error {
  readonly code: ErrorCode;
  details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "KumieError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }

  withDetails(details: unknown): this {
    this.details = details;
    return this;
  }

  toJSON(): { code: ErrorCode; message: string; details?: unknown } {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }

  static invalid(message: string): KumieError {
    return new KumieError(ErrorCode.InvalidArgument, message);
  }

  static notFound(message: string): KumieError {
    return new KumieError(ErrorCode.NotFound, message);
  }
}

/** 想定外の例外（ファイル操作の失敗など）を `KumieError` にする */
export function toKumieError(e: unknown): KumieError {
  if (e instanceof KumieError) return e;
  if (e instanceof SyntaxError) return new KumieError(ErrorCode.IoFailed, `JSON を扱えません: ${e.message}`);
  const msg = e instanceof Error ? e.message : String(e);
  return new KumieError(ErrorCode.IoFailed, `ファイルの操作に失敗しました: ${msg}`);
}

/** Node の例外のコード（ENOENT など） */
export function errno(e: unknown): string | undefined {
  return typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : undefined;
}
