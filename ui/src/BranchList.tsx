import { ArrowDownToLine, Check, ChevronDown, GitBranch, LoaderCircle, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { IpcError, api, type BranchWork } from './api';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';
import { Checkbox } from './components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { cn } from './lib/utils';
import { AgentBadge, UsageBadge, splitUsage, timeAgo, type UsageMe } from './util';

// リモートの作業環境: Worktree に紐づいていないブランチのカード（FR-050・FR-060〜062）。

/** 進み・遅れの表示。分岐していれば「分岐」 */
export function AheadBehind({ ahead, behind }: { ahead: number | null; behind: number | null }) {
  if (ahead === null || behind === null) return null;
  if (ahead > 0 && behind > 0)
    return (
      <Badge className="border-amber-300 bg-amber-50 text-amber-800" data-testid="diverged">
        分岐 ↑{ahead} ↓{behind}
      </Badge>
    );
  return (
    <span className="shrink-0 font-mono text-xs text-muted-foreground" data-testid="ahead-behind">
      ↑{ahead} ↓{behind}
    </span>
  );
}

/** 早送りで取り込めるか（FR-061） */
export const canPull = (ahead: number | null, behind: number | null) => ahead === 0 && (behind ?? 0) > 0;

export function PullButton({ project, branch, onDone, toast, className }: { project: number; branch: string; onDone: () => void; toast: (m: string) => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      className={cn('h-7 shrink-0 text-xs', className)}
      disabled={busy}
      data-testid={`pull-${branch}`}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          const r = await api.pull(project, branch);
          toast(r.updated ? `取り込みました: ${branch}` : `最新です: ${branch}`);
          onDone();
        } catch (e) {
          toast(`取り込めません: ${(e as Error).message}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <LoaderCircle className="animate-spin" /> : <ArrowDownToLine />}
      {busy ? '取り込み中…' : 'Pull'}
    </Button>
  );
}

function branchOptionLabel(b: BranchWork): string {
  const where = b.local && b.remote ? 'ローカル・リモート' : b.local ? 'ローカル' : 'リモート';
  const ab = b.ahead !== null && b.behind !== null ? ` · ↑${b.ahead} ↓${b.behind}` : '';
  return `${b.branch}（${where}${ab}）`;
}

function BranchSelect({ branches, value, onChange }: { branches: BranchWork[]; value: string; onChange: (branch: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const current = branches.find((b) => b.branch === value) ?? branches[0];
  const needle = query.trim().toLowerCase();
  const filtered = needle ? branches.filter((b) => b.branch.toLowerCase().includes(needle)) : branches;
  const safeIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  const close = (returnFocus = false) => {
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
    if (returnFocus) triggerRef.current?.focus();
  };

  const pick = (branch: string) => {
    onChange(branch);
    close(true);
  };

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const openDropdown = () => {
    const idx = branches.findIndex((b) => b.branch === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    setQuery('');
    setOpen(true);
  };

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label="リモートのブランチを選択"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        data-testid="branch-select"
        onClick={() => (open ? close(false) : openDropdown())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) openDropdown();
          }
        }}
        className="flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-left font-mono text-xs shadow-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 truncate">{current ? branchOptionLabel(current) : ''}</span>
        <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div
          className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-md border border-input bg-background shadow-md"
          data-testid="branch-dropdown"
        >
          <div className="flex items-center gap-1.5 border-b px-2.5 py-1.5">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((i) => (filtered.length ? Math.min(i + 1, filtered.length - 1) : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((i) => Math.max(i - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const hit = filtered[safeIndex];
                  if (hit) pick(hit.branch);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  close(true);
                }
              }}
              placeholder="ブランチ名で絞り込み…"
              aria-label="ブランチ名で絞り込み"
              className="h-6 w-full min-w-0 bg-transparent font-mono text-xs placeholder:text-muted-foreground focus:outline-none"
              data-testid="branch-search"
            />
            {query && (
              <button
                type="button"
                aria-label="検索をクリア"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <ul id={listboxId} role="listbox" className="max-h-60 overflow-y-auto py-1" data-testid="branch-options">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-xs text-muted-foreground" data-testid="branch-no-match">
                一致するブランチはありません
              </li>
            ) : (
              filtered.map((b, i) => {
                const selected = b.branch === current?.branch;
                const active = i === safeIndex;
                return (
                  <li
                    key={b.branch}
                    role="option"
                    aria-selected={selected}
                    data-branch={b.branch}
                    onMouseEnter={() => setActiveIndex(i)}
                    onClick={() => pick(b.branch)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 px-2.5 py-1.5 font-mono text-xs',
                      active && 'bg-accent text-accent-foreground',
                      selected && 'font-semibold',
                    )}
                  >
                    <Check className={cn('size-3.5 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
                    <span className="min-w-0 truncate">{branchOptionLabel(b)}</span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export function BranchSection({
  project,
  branches,
  defaultBranch,
  me,
  onChanged,
  onCreateWorktree,
  toast,
}: {
  project: number;
  branches: BranchWork[];
  defaultBranch?: string;
  me: UsageMe;
  onChanged: () => void;
  onCreateWorktree: (branch: string) => void;
  toast: (m: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<BranchWork | null>(null);
  const current = branches.find((b) => b.branch === selected) ?? branches[0] ?? null;
  if (!current) return null;
  return (
    <>
      <div className="flex flex-col gap-2.5" data-testid="branch-list">
        <div className="flex items-center gap-2">
          <BranchSelect branches={branches} value={current.branch} onChange={setSelected} />
          <span className="shrink-0 text-xs text-muted-foreground" data-testid="branch-count">
            {branches.length} 件
          </span>
        </div>
        <Card
          key={current.branch}
          className="relative z-[2] flex min-w-0 flex-col gap-2 p-3 text-sm"
          data-testid="branch-row"
          data-art-card="remote"
          data-art-key={current.branch}
        >
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 truncate font-mono text-sm font-semibold" data-testid="branch-name">
              <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
              {current.branch}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(current.lastCommitAt)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {current.local && <Badge className="text-[11px] font-normal">ローカル</Badge>}
            {current.remote && <Badge className="text-[11px] font-normal">リモート</Badge>}
            <AheadBehind ahead={current.ahead} behind={current.behind} />
            {current.agent && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                推測
                <AgentBadge id={current.agent} />
              </span>
            )}
            <UsageBadge records={current.usage} me={me} local={false} />
          </div>
          {current.subject && <p className="line-clamp-1 text-xs text-muted-foreground">{current.subject}</p>}
          <div className="flex items-center justify-end gap-1.5 border-t pt-2">
            <Button
              size="sm"
              className="mr-auto h-7 shrink-0 text-xs"
              data-testid={`create-wt-${current.branch}`}
              onClick={() => onCreateWorktree(current.branch)}
            >
              <Plus />
              Worktree 作成
            </Button>
            {current.local && current.remote && canPull(current.ahead, current.behind) && (
              <PullButton project={project} branch={current.branch} onDone={onChanged} toast={toast} />
            )}
            {current.branch !== defaultBranch && (
              <Button
                size="icon"
                variant="ghost"
                className="size-7 shrink-0 text-destructive hover:text-destructive"
                aria-label={`${current.branch} を削除`}
                data-testid={`delete-${current.branch}`}
                onClick={() => setDeleting(current)}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        </Card>
      </div>
      {deleting && (
        <DeleteBranchDialog
          key={deleting.branch}
          project={project}
          branch={deleting}
          me={me}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            onChanged();
          }}
          toast={toast}
        />
      )}
    </>
  );
}

function DeleteBranchDialog({
  project,
  branch: b,
  me,
  onClose,
  onDeleted,
  toast,
}: {
  project: number;
  branch: BranchWork;
  me: UsageMe;
  onClose: () => void;
  onDeleted: () => void;
  toast: (m: string) => void;
}) {
  const [local, setLocal] = useState(b.local);
  const [remote, setRemote] = useState(!b.local && b.remote);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const others = splitUsage(b.usage, me).others;
  const warnings = [
    ...(local && !b.merged ? ['ローカルに、既定ブランチにもリモートにもないコミットがあります。削除すると失われます。'] : []),
    ...(others.length ? [`${others.map((r) => `${r.user}@${r.host}`).join('、')} が使用中として記録しています。`] : []),
    ...(remote ? ['origin から削除します。他の人からも見えなくなります。'] : []),
  ];

  const run = async (force: boolean) => {
    setBusy(true);
    try {
      await api.deleteBranch(project, b.branch, { local, remote, force });
      toast(`削除しました: ${b.branch}`);
      onDeleted();
    } catch (e) {
      // 保護に当たったら理由を示し、承認したときだけ強制する（FR-062）
      if (e instanceof IpcError && (e.code === 'UNMERGED_BRANCH' || e.code === 'BRANCH_IN_USE')) setBlocked(e.message);
      else toast(`削除できません: ${(e as Error).message}`);
    }
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn('max-w-md', busy && '[&>button]:hidden')} data-testid="delete-branch-dialog">
        <DialogHeader>
          <DialogTitle>{busy ? `${b.branch} を削除しています` : `${b.branch} を削除しますか？`}</DialogTitle>
          <DialogDescription>{busy ? '終わるまでお待ちください。' : '削除するものを選んでください。'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-sm">
          <label className={cn('flex items-center gap-2', !b.local && 'opacity-50')}>
            <Checkbox checked={local} disabled={!b.local || busy} onCheckedChange={(v) => setLocal(v === true)} data-testid="delete-local" />
            ローカルブランチ
          </label>
          <label className={cn('flex items-center gap-2', !b.remote && 'opacity-50')}>
            <Checkbox checked={remote} disabled={!b.remote || busy} onCheckedChange={(v) => setRemote(v === true)} data-testid="delete-remote" />
            リモートブランチ（origin）
          </label>
          {warnings.length > 0 && (
            <ul className="list-disc rounded-md border border-amber-200 bg-amber-50 py-2 pl-6 pr-3 text-xs text-amber-900" data-testid="delete-warnings">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {blocked && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-destructive" data-testid="delete-blocked">
              {blocked}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            やめる
          </Button>
          <Button variant="destructive" disabled={busy || (!local && !remote)} onClick={() => run(blocked !== null)} data-testid="delete-branch-ok">
            {busy && <LoaderCircle className="animate-spin" />}
            {busy ? '削除中…' : blocked ? 'それでも削除する' : '削除する'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
