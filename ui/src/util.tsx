import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo, type ButtonHTMLAttributes, type ReactNode } from 'react';

export const AGENTS: { id: string; label: string; short: string; color: string }[] = [
  { id: 'human', label: 'Human (Me)', short: 'Me', color: '#e6f6ff' },
  { id: 'claude-code', label: 'Claude Code', short: 'CC', color: '#f0a06a' },
  { id: 'antigravity', label: 'Antigravity', short: 'AG', color: '#8fb4ff' },
  { id: 'copilot', label: 'GitHub Copilot', short: 'CP', color: '#b99cff' },
  { id: 'cursor', label: 'Cursor', short: 'CU', color: '#7fe0b0' },
];

export const STATUSES: { id: string; label: string; color: string }[] = [
  { id: 'active', label: '作業中', color: '#38d6f5' },
  { id: 'review', label: '確認待ち', color: '#f5d76e' },
  { id: 'blocked', label: 'Blocked', color: '#ff7b7b' },
  { id: 'idle', label: 'Idle', color: '#8ea6c4' },
];

export function agentOf(id?: string) {
  if (!id) return { id: '', label: '未割り当て', short: '—', color: '#8ea6c4' };
  const known = AGENTS.find((a) => a.id === id);
  if (known) return known;
  const name = id.replace(/^custom:/, '');
  return { id, label: name, short: name.slice(0, 2).toUpperCase(), color: '#c9d6e8' };
}

export function statusOf(id?: string) {
  return STATUSES.find((s) => s.id === id) ?? { id: '', label: '—', color: '#8ea6c4' };
}

export function AgentBadge({ id }: { id?: string }) {
  const a = agentOf(id);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs whitespace-nowrap"
      style={{ borderColor: `${a.color}66`, color: a.color }}
      data-testid="agent-badge"
    >
      <span className="grid h-4 w-4 place-items-center rounded-full text-[9px] font-bold text-sky-deep" style={{ background: a.color }}>
        {a.short}
      </span>
      {a.label}
    </span>
  );
}

export function StatusDot({ id }: { id?: string }) {
  const s = statusOf(id);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap" style={{ color: s.color }}>
      <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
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

export function humanTokens(bytes: number): string {
  const t = Math.round(bytes / 4);
  return t >= 1000 ? `${(t / 1000).toFixed(t >= 10000 ? 0 : 1)}k` : String(t);
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; children: ReactNode };

export function Button({ variant = 'ghost', className = '', ...rest }: BtnProps) {
  const base =
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition disabled:opacity-40 disabled:cursor-not-allowed';
  const styles = {
    primary: 'bg-cyan text-sky-deep font-semibold hover:brightness-110',
    ghost: 'border border-line text-ink hover:border-cyan-dim hover:bg-panel-2',
    danger: 'border border-[#ff7b7b66] text-[#ff9b9b] hover:bg-[#ff7b7b1a]',
  }[variant];
  return <button type="button" className={`${base} ${styles} ${className}`} {...rest} />;
}

export const inputCls =
  'w-full rounded-md border border-line bg-sky-deep px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-dim/60 focus:border-cyan focus:outline-none';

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
