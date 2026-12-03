/** コアが返すエラー。code は CLI の終了コード・API の HTTP 状態の判断に使う。 */
export type ErrorCode =
  | 'NOT_A_PROJECT'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'INVALID_ARGUMENT'
  | 'DIRTY_PATHS'
  | 'DIRTY_WORKTREE'
  | 'GIT_FAILED'
  | 'LOCK_TIMEOUT'
  | 'UNSUPPORTED';

export class SoratreeError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'SoratreeError';
  }

  toJSON(): { code: ErrorCode; message: string; details?: unknown } {
    return { code: this.code, message: this.message, details: this.details };
  }
}

export function invalid(message: string, details?: unknown): SoratreeError {
  return new SoratreeError('INVALID_ARGUMENT', message, details);
}
