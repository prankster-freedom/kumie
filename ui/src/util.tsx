import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo, type ReactNode } from 'react';
import type { UsageRecord } from './api';
import { cn } from './lib/utils';

// 白地で読める濃さの色にする（TC-UI-001）
export const AGENTS: { id: string; label: string; short: string; color: string }[] = [
  { id: 'human', label: 'Human (Me)', short: 'Me', color: '#334155' },
  { id: 'claude-code', label: 'Claude Code', short: 'CC', color: '#b4440c' },
  { id: 'antigravity', label: 'Antigravity', short: 'AG', color: '#1d4ed8' },
  { id: 'copilot', label: 'GitHub Copilot', short: 'CP', color: '#6d28d9' },
  { id: 'cursor', label: 'Cursor', short: 'CU', color: '#047857' },
];

/** ブランチ名の接頭辞と推測する作業主体。コア（remote.rs）と同じ表にする（FR-033） */
const AGENT_PREFIXES: [string[], string][] = [
  [['claude/', 'feature/claude-code-'], 'claude-code'],
  [['antigravity/', 'gemini/', 'feature/gemini-'], 'antigravity'],
  [['copilot/'], 'copilot'],
  [['cursor/'], 'cursor'],
];

/** ブランチ名から作業主体を推測する。推測できなければ空文字（未指定） */
export function inferAgent(branch: string): string {
  const b = branch.toLowerCase();
  return AGENT_PREFIXES.find(([prefixes]) => prefixes.some((p) => b.startsWith(p)))?.[1] ?? '';
}

export const STATUSES: { id: string; label: string; color: string }[] = [
  { id: 'active', label: '作業中', color: '#0b6d86' },
  { id: 'review', label: '確認待ち', color: '#a15c07' },
  { id: 'blocked', label: 'Blocked', color: '#c62828' },
  { id: 'idle', label: 'Idle', color: '#5b6b80' },
];

export function agentOf(id?: string) {
  if (!id) return { id: '', label: '未指定', short: '—', color: '#5b6b80' };
  const known = AGENTS.find((a) => a.id === id);
  if (known) return known;
  const name = id.replace(/^custom:/, '');
  return { id, label: name, short: name.slice(0, 2).toUpperCase(), color: '#475569' };
}

export function statusOf(id?: string) {
  return STATUSES.find((s) => s.id === id) ?? { id: '', label: '—', color: '#5b6b80' };
}

export function AgentBadge({ id }: { id?: string }) {
  const a = agentOf(id);
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border py-0.5 pl-0.5 pr-2 text-xs font-medium"
      style={{ borderColor: `${a.color}33`, background: `${a.color}0f`, color: a.color }}
      data-testid="agent-badge"
    >
      <span className="grid size-4 place-items-center rounded-full text-[9px] font-bold text-white" style={{ background: a.color }}>
        {a.short}
      </span>
      {a.label}
    </span>
  );
}

export function StatusDot({ id }: { id?: string }) {
  const s = statusOf(id);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium" style={{ color: s.color }}>
      <span className="size-2 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const sec = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (sec < 60) return 'たった今';
  if (sec < 3600) return `${Math.floor(sec / 60)} 分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} 時間前`;
  return `${Math.floor(sec / 86400)} 日前`;
}

export function humanBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

/** トークン数の目安（FR-021）: バイト数 ÷ 4 */
export function humanTokens(bytes: number): string {
  const t = Math.round(bytes / 4);
  return t >= 1000 ? `${(t / 1000).toFixed(t >= 10000 ? 0 : 1)}k` : String(t);
}

export type UsageMe = { user: string; host: string } | null;

/** 使用中の記録（FR-036）を自分と他に分ける */
export function splitUsage(records: UsageRecord[] | undefined, me: UsageMe) {
  const list = records ?? [];
  const isMe = (r: UsageRecord) => !!me && r.user === me.user && r.host === me.host;
  return { mine: list.filter(isMe), others: list.filter((r) => !isMe(r)) };
}

/**
 * 使用状況の表示（FR-050「使用状況の表示」の表）。
 * `local` は、この PC の Worktree で使っているか（Worktree カードなら true）
 */
export function UsageBadge({ records, me, local }: { records: UsageRecord[] | undefined; me: UsageMe; local: boolean }) {
  const { mine, others } = splitUsage(records, me);
  const who = others.map((r) => `${r.user}@${r.host}${r.assignee ? `（${agentOf(r.assignee).label}）` : ''}`).join('、');
  let label: string;
  let tone: 'ok' | 'warn' | 'muted' | 'info';
  if (local) {
    if (others.length) [label, tone] = [`競合: ${who} も使用中`, 'warn'];
    else if (mine.length) [label, tone] = ['使用中（この PC）', 'ok'];
    else [label, tone] = ['未登録（他の PC から見えない）', 'muted'];
  } else if (others.length) [label, tone] = [`使用中: ${who}`, 'info'];
  else if (mine.length) [label, tone] = ['自分の記録あり（Worktree なし）', 'muted'];
  else [label, tone] = ['空き', 'muted'];
  const color = { ok: '#0b6d86', warn: '#b45309', info: '#6d28d9', muted: '#5b6b80' }[tone];
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate text-xs font-medium" style={{ color }} title={label} data-testid="usage-badge" data-tone={tone}>
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{label}</span>
    </span>
  );
}

/** 小見出し（左ペイン・インスペクターの区切り） */
export function SectionTitle({ className, children }: { className?: string; children: ReactNode }) {
  return <h2 className={cn('mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground', className)}>{children}</h2>;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// Markdown 中の生の HTML は描画せず文字として見せる（掲示板にはエージェントが書くため、攻撃面を最小にする）
marked.use({ renderer: { html: ({ text }) => escapeHtml(text) } });

/** Markdown を HTML にして無害化してから表示する（ARC-013） */
export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false }) as string), [text]);
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // クリップボード API が使えない環境向けの代替
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
