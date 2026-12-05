import { ArrowDownToLine, LoaderCircle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { IpcError, api, type BranchWork } from './api';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';
import { Checkbox } from './components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { cn } from './lib/utils';
import { AgentBadge, SectionTitle, UsageBadge, splitUsage, timeAgo, type UsageMe } from './util';

// 中央の節「Worktree に紐づいていないブランチ」（FR-050・FR-060〜062）。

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
      onClick={async () => {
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

export function BranchSection({
  project,
  branches,
  me,
  onChanged,
  toast,
}: {
  project: number;
  branches: BranchWork[];
  me: UsageMe;
  onChanged: () => void;
  toast: (m: string) => void;
}) {
  const [deleting, setDeleting] = useState<BranchWork | null>(null);
  return (
    <section className="mt-8" data-testid="branch-section">
      <SectionTitle className="px-0">Worktree に紐づいていないブランチ</SectionTitle>
      <Card className="divide-y border-dashed shadow-none">
        {branches.map((b) => (
          <div key={b.branch} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid="branch-row">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate font-mono" data-testid="branch-name">
                  {b.branch}
                </span>
                {b.local && <Badge className="shrink-0 text-[11px] font-normal">ローカル</Badge>}
                {b.remote && <Badge className="shrink-0 text-[11px] font-normal">リモート</Badge>}
                <AheadBehind ahead={b.ahead} behind={b.behind} />
              </div>
              <div className="flex min-w-0 items-center gap-3">
                <UsageBadge records={b.usage} me={me} local={false} />
                <span className="hidden min-w-0 truncate text-xs text-muted-foreground lg:block">{b.subject}</span>
              </div>
            </div>
            {b.agent && (
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                推測
                <AgentBadge id={b.agent} />
              </span>
            )}
            <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(b.lastCommitAt)}</span>
            {b.local && b.remote && canPull(b.ahead, b.behind) && <PullButton project={project} branch={b.branch} onDone={onChanged} toast={toast} />}
            <Button size="icon" variant="ghost" className="size-7 shrink-0 text-destructive hover:text-destructive" aria-label={`${b.branch} を削除`} data-testid={`delete-${b.branch}`} onClick={() => setDeleting(b)}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </Card>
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
    </section>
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
