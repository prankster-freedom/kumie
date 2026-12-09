// ダッシュボード内の操作ログ・通信（IPC）ログをメモリ上に記録するストア。
// ネットワーク不調やブランチ未表示などの原因を切り分けるため、実行中の通信も含めて保持する。

export type LogKind = 'ipc' | 'action';
export type LogStatus = 'pending' | 'ok' | 'info' | 'error';

export interface LogEntry {
  id: number;
  at: string;
  kind: LogKind;
  status: LogStatus;
  title: string;
  summary?: string;
  result?: string;
  durationMs?: number;
  detail?: string;
  /** 定期ポーリングによる通信かどうか（エラー時はフィルタに関係なく表示する） */
  polling?: boolean;
}

const MAX_ENTRIES = 500;

let nextLogId = 1;
let entries: LogEntry[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  // useSyncExternalStore が変化を検知できるよう、配列の参照を新しくする
  entries = entries.slice(-MAX_ENTRIES);
  for (const fn of listeners) fn();
}

export function subscribeLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLogsSnapshot(): readonly LogEntry[] {
  return entries;
}

/** 実行中（pending）のログを残し、完了済み・操作ログをクリアする */
export function clearLogs(): void {
  entries = entries.filter((e) => e.status === 'pending');
  notify();
}

function truncate(s: string, max = 60): string {
  const oneLine = s.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

function summarizeArgs(args: Record<string, unknown>): string | undefined {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined) continue;
    if (typeof v === 'string') parts.push(`${k}=${truncate(v)}`);
    else if (typeof v === 'number' || typeof v === 'boolean') parts.push(`${k}=${String(v)}`);
    else if (Array.isArray(v)) parts.push(`${k}=[${v.length}]`);
    else if (v && typeof v === 'object') parts.push(`${k}={…}`);
  }
  return parts.length > 0 ? parts.join(', ') : undefined;
}

function summarizeValue(cmd: string, value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (cmd === 'branches' && typeof value === 'object' && !Array.isArray(value)) {
    const b = value as { local?: unknown[]; remote?: unknown[] };
    const local = Array.isArray(b.local) ? b.local.length : 0;
    const remote = Array.isArray(b.remote) ? b.remote.length : 0;
    return `local ${local} 件 / remote ${remote} 件`;
  }
  if (cmd === 'tree' && typeof value === 'object' && !Array.isArray(value)) {
    const t = value as { ref?: string; totalFiles?: number; sizeSource?: string };
    return `${t.ref ?? ''} (${t.totalFiles ?? 0} ファイル, ${t.sizeSource ?? 'none'})`.trim();
  }
  if (cmd === 'remoteBoard.list' && typeof value === 'object' && !Array.isArray(value)) {
    const r = value as { branch?: string; exists?: boolean; entries?: unknown[] };
    return `${r.branch ?? ''} (${r.exists ? `${r.entries?.length ?? 0} 件` : '未作成'})`.trim();
  }
  if (cmd === 'dashboard.fast' && typeof value === 'object' && !Array.isArray(value)) {
    const d = value as { worktrees?: unknown[]; branches?: unknown[] };
    const wt = Array.isArray(d.worktrees) ? d.worktrees.length : 0;
    const br = Array.isArray(d.branches) ? d.branches.length : 0;
    return `worktree ${wt} 件 / branch ${br} 件`;
  }
  if (cmd === 'dashboard.cache' && typeof value === 'object' && !Array.isArray(value)) {
    return 'キャッシュあり';
  }
  if (Array.isArray(value)) return `${value.length} 件`;
  return undefined;
}

function formatErrorDetail(code: string | undefined, message: string, details: unknown): string {
  const head = code ? `[${code}] ${message}` : message;
  if (details === undefined) return head;
  try {
    return `${head}\n${JSON.stringify(details, null, 2)}`;
  } catch {
    return head;
  }
}

/** IPC 通信の開始を記録する（ハング中でも「実行中」として見えるようにする） */
export function startIpcLog(cmd: string, args: Record<string, unknown>, polling = false): number {
  const id = nextLogId++;
  entries = [
    ...entries,
    {
      id,
      at: new Date().toISOString(),
      kind: 'ipc',
      status: 'pending',
      title: cmd,
      summary: summarizeArgs(args),
      polling,
    },
  ];
  notify();
  return id;
}

/** IPC 通信の完了（成功・失敗）を記録する */
export function finishIpcLog(
  id: number,
  outcome: { ok: true; value: unknown } | { ok: false; code?: string; message: string; details?: unknown },
  durationMs: number,
): void {
  const idx = entries.findIndex((e) => e.id === id);
  if (idx === -1) return;
  const cur = entries[idx];
  if (!cur) return;
  const updated: LogEntry = outcome.ok
    ? {
        ...cur,
        status: 'ok',
        durationMs,
        result: summarizeValue(cur.title, outcome.value),
      }
    : {
        ...cur,
        status: 'error',
        durationMs,
        result: outcome.code ? `${outcome.code}: ${truncate(outcome.message, 80)}` : truncate(outcome.message, 80),
        detail: formatErrorDetail(outcome.code, outcome.message, outcome.details),
      };
  entries = [...entries.slice(0, idx), updated, ...entries.slice(idx + 1)];
  notify();
}

/** 画面上の操作ログを記録する */
export function logAction(title: string, summary?: string, detail?: string): void {
  const id = nextLogId++;
  entries = [
    ...entries,
    {
      id,
      at: new Date().toISOString(),
      kind: 'action',
      status: 'info',
      title,
      summary,
      detail,
    },
  ];
  notify();
}

/** 表示用の時刻（ローカル時刻 HH:MM:SS.mmm） */
export function formatLogTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** クリップボードコピー用にログをプレーンテキストへ整形する */
export function formatLogsText(list: readonly LogEntry[]): string {
  return list
    .map((e) => {
      const head = `[${formatLogTime(e.at)}] [${e.kind.toUpperCase()}] [${e.status.toUpperCase()}] ${e.title}`;
      const meta = [e.summary, e.result, e.durationMs !== undefined ? `${e.durationMs}ms` : undefined].filter(Boolean).join(' | ');
      const line = meta ? `${head} — ${meta}` : head;
      return e.detail ? `${line}\n  ${e.detail.replace(/\n/g, '\n  ')}` : line;
    })
    .join('\n');
}
