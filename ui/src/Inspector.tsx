import { Copy, ExternalLink, FolderTree, LoaderCircle, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IpcError, api, type OpenApp, type TreeInfo, type UsageList, type UsageRecord, type WorktreeInfo, type WorktreeMeta } from './api';
import { PullButton, canPull } from './BranchList';
import { Button } from './components/ui/button';
import { Alert } from './components/ui/card';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, SheetContent } from './components/ui/dialog';
import { Input, NativeSelect, Textarea } from './components/ui/input';
import { Label } from './components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { cn } from './lib/utils';
import { SparseTree } from './SparseTree';
import { AGENTS, AgentBadge, STATUSES, SectionTitle, StatusDot, UsageBadge, agentOf, copyText, splitUsage, timeAgo, type UsageMe } from './util';

// Worktree の詳細の引き出し（FR-050 の「詳細」、FR-052）。カードを押すと右から重ねて開く。
// ホワイトボードは作業環境の横に常に出すので、ここには置かない。

export type Tab = 'sparse' | 'agent';

/** 操作が返した結果（画面へすぐ反映する分） */
export interface Applied {
  worktree?: WorktreeInfo;
  usage?: UsageList;
}

export function Inspector({
  project,
  wt,
  open,
  onOpenChange,
  usage,
  me,
  tab,
  setTab,
  onChanged,
  onApply,
  onRemove,
  toast,
}: {
  project: number;
  wt: WorktreeInfo | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 選択した Worktree のブランチの使用中の記録（FR-036） */
  usage: UsageRecord[] | undefined;
  me: UsageMe;
  tab: Tab;
  setTab: (t: Tab) => void;
  onChanged: (selectName?: string | null) => Promise<void>;
  /** 操作の結果を、一覧の取り直しを待たずに画面へ反映する */
  onApply: (r: Applied) => void;
  onRemove: (wt: WorktreeInfo) => void;
  toast: (msg: string) => void;
}) {
  return (
    <Dialog open={open && wt !== null} onOpenChange={onOpenChange}>
      <SheetContent data-testid="inspector" aria-describedby={undefined}>
        {wt && (
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
            <div className="border-b px-4 pb-3 pt-4">
              <div className="mb-3 flex items-center gap-2">
                <DialogTitle className="min-w-0 flex-1 truncate font-mono text-sm" data-testid="inspector-title">
                  {wt.name}
                </DialogTitle>
                <DialogClose asChild>
                  <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label="閉じる" data-testid="inspector-close">
                    <X />
                  </Button>
                </DialogClose>
              </div>
              <WorktreeActions key={wt.name} project={project} wt={wt} onChanged={onChanged} toast={toast} />
              <TabsList className="w-full">
                <TabsTrigger value="sparse" className="flex-1 gap-1" data-testid="tab-sparse">
                  <FolderTree className="size-3.5" />
                  Sparse Checkout
                </TabsTrigger>
                <TabsTrigger value="agent" className="flex-1 gap-1" data-testid="tab-agent">
                  <UserRound className="size-3.5" />
                  Agent & Context
                </TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="sparse" className="flex min-h-0 flex-1 flex-col overflow-auto p-4">
              <SparseTab key={wt.name + wt.head} project={project} wt={wt} onChanged={onChanged} onApply={onApply} toast={toast} />
            </TabsContent>
            <TabsContent value="agent" className="min-h-0 flex-1 overflow-auto p-4">
              {/* メタデータが外から（エージェントの申告などで）変わったらフォームを最新に合わせる */}
              <AgentTab key={`${wt.name}@${wt.meta.updatedAt ?? ''}`} project={project} wt={wt} onChanged={onChanged} onApply={onApply} toast={toast} />
              {wt.branch && <UsageSection project={project} branch={wt.branch} usage={usage} me={me} onChanged={onChanged} onApply={onApply} toast={toast} />}
            </TabsContent>
          </Tabs>
        )}
        {/* 削除は Worktree そのものへの操作なので、タブの外に置いてどのタブからも使えるようにする（FR-050） */}
        {wt && <RemoveWorktree key={wt.name} wt={wt} onRemove={onRemove} />}
      </SheetContent>
    </Dialog>
  );
}

const OPEN_APPS: { app: OpenApp; label: string }[] = [
  { app: 'vscode', label: 'VS Code' },
  { app: 'antigravity', label: 'Antigravity' },
  { app: 'claude', label: 'Claude' },
];

/** 外部ツールで開く（FR-090）と、遅れているときの Pull（FR-061） */
function WorktreeActions({ project, wt, onChanged, toast }: { project: number; wt: WorktreeInfo; onChanged: () => void; toast: (m: string) => void }) {
  const [opening, setOpening] = useState<OpenApp | null>(null);
  const open = async (app: OpenApp, label: string) => {
    setOpening(app);
    try {
      await api.openWorktree(project, wt.name, app);
      toast(app === 'claude' ? `${label} で開きます（Claude の確認ダイアログで許可してください）` : `${label} で開きました`);
    } catch (e) {
      toast(`開けません: ${(e as Error).message}`);
    } finally {
      setOpening(null);
    }
  };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5" data-testid="worktree-actions">
      <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden />
      {OPEN_APPS.map(({ app, label }) => (
        <Button key={app} size="sm" variant="outline" className="h-7 text-xs" disabled={wt.missing || opening !== null} onClick={() => open(app, label)} data-testid={`open-${app}`}>
          {opening === app && <LoaderCircle className="animate-spin" />}
          {label}
        </Button>
      ))}
      {wt.branch && (wt.behind ?? 0) > 0 && (
        <span className="ml-auto flex items-center gap-1.5">
          {canPull(wt.ahead, wt.behind) ? (
            <PullButton project={project} branch={wt.branch} onDone={onChanged} toast={toast} />
          ) : (
            <span className="text-xs text-amber-700" title="Worktree の中で Git を使って解決してください">
              分岐（Pull できません）
            </span>
          )}
        </span>
      )}
    </div>
  );
}

/** 使用中の記録（FR-036）の表示と、登録・解除・使用者変更 */
function UsageSection({
  project,
  branch,
  usage,
  me,
  onChanged,
  onApply,
  toast,
}: {
  project: number;
  branch: string;
  usage: UsageRecord[] | undefined;
  me: UsageMe;
  onChanged: () => void;
  onApply: (r: Applied) => void;
  toast: (m: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirmTakeover, setConfirmTakeover] = useState(false);
  const { mine, others } = splitUsage(usage, me);

  useEffect(() => {
    setConfirmTakeover(false);
  }, [branch]);

  const run = async (mode: 'use' | 'release' | 'takeover') => {
    setBusy(true);
    try {
      const u =
        mode === 'release'
          ? await api.releaseBranch(project, branch)
          : await api.useBranch(project, branch, mode === 'takeover' ? { takeover: true } : undefined);
      setConfirmTakeover(false);
      toast(
        mode === 'release'
          ? `使用中の記録を解除しました: ${branch}`
          : mode === 'takeover'
            ? `使用者を自分に変更しました: ${branch}`
            : `使用中として記録しました: ${branch}`,
      );
      onApply({ usage: u });
      onChanged();
    } catch (e) {
      toast(`記録できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-5 grid gap-2 border-t pt-4" data-testid="usage-section">
      <SectionTitle className="px-0">使用中の記録（リモート）</SectionTitle>
      <UsageBadge records={usage} me={me} local />
      {others.length > 0 && (
        <ul className="text-xs text-muted-foreground">
          {others.map((r) => (
            <li key={`${r.user}@${r.host}`}>
              {r.user}@{r.host}
              {r.worktree ? ` / ${r.worktree}` : ''}
              {r.assignee ? ` / ${agentOf(r.assignee).label}` : ''}（{timeAgo(r.since)}から）
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {mine.length === 0 ? (
          <Button size="sm" variant="outline" disabled={busy || !me} onClick={() => run('use')} data-testid="usage-use">
            {busy && !confirmTakeover && <LoaderCircle className="animate-spin" />}
            使用中として登録
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run('release')} data-testid="usage-release">
            {busy && !confirmTakeover && <LoaderCircle className="animate-spin" />}
            記録を解除
          </Button>
        )}
        {others.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="border-amber-300 text-amber-800 hover:bg-amber-50 hover:text-amber-900"
            disabled={busy || !me}
            onClick={() => setConfirmTakeover(true)}
            data-testid="usage-takeover"
          >
            使用者を自分に変更
          </Button>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {me ? `自分: ${me.user}@${me.host}。` : 'Git の user.name が未設定のため記録できません。'}リモートホワイトボード（remote-board）に push して他の PC と共有します。他の PC の記録は Fetch で最新になります。
      </p>
      {confirmTakeover && (
        <Dialog open onOpenChange={(open) => !open && !busy && setConfirmTakeover(false)}>
          <DialogContent className={cn('max-w-md', busy && '[&>button]:hidden')} data-testid="usage-takeover-dialog">
            <DialogHeader>
              <DialogTitle>{busy ? '使用者を変更しています' : '使用者を自分に変更しますか？'}</DialogTitle>
              <DialogDescription>
                {busy
                  ? '終わるまでお待ちください。'
                  : `現在、他の使用者が使用中として記録されています。変更すると他の使用者の記録を削除し、自分（${me ? `${me.user}@${me.host}` : ''}）のみを使用中として記録します。別の PC や他の人が作業中の場合は、変更が衝突するおそれがあります。`}
              </DialogDescription>
            </DialogHeader>
            {!busy && others.length > 0 && (
              <Alert>
                <p className="mb-1 font-semibold">削除される他の使用者の記録</p>
                <ul className="list-disc pl-4">
                  {others.map((r) => (
                    <li key={`${r.user}@${r.host}`}>
                      {r.user}@{r.host}
                      {r.worktree ? ` / ${r.worktree}` : ''}
                      {r.assignee ? ` / ${agentOf(r.assignee).label}` : ''}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setConfirmTakeover(false)}>
                やめる
              </Button>
              <Button variant="destructive" disabled={busy} onClick={() => run('takeover')} data-testid="usage-takeover-ok">
                {busy && <LoaderCircle className="animate-spin" />}
                {busy ? '変更中…' : '使用者を変更する'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

function SparseTab({
  project,
  wt,
  onChanged,
  onApply,
  toast,
}: {
  project: number;
  wt: WorktreeInfo;
  onChanged: (selectName?: string | null) => Promise<void>;
  onApply: (r: Applied) => void;
  toast: (m: string) => void;
}) {
  const [tree, setTree] = useState<TreeInfo | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set(wt.sparse ?? []));
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setTree(null);
    setError('');
    api.tree(project, { worktree: wt.name, skipSizes: true }).then(
      (fast) => {
        if (cancelled) return;
        setTree(fast);
        if (fast.sizeSource === 'none') {
          api.tree(project, { worktree: wt.name }).then(
            (full) => {
              if (!cancelled) setTree(full);
            },
            () => undefined,
          );
        }
      },
      (e: Error) => {
        if (cancelled) return;
        if (e instanceof IpcError && e.code === 'NOT_FOUND') {
          toast(`既に削除されています: ${wt.name}`);
          void onChanged(null);
        } else {
          setError(e.message);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [project, wt.name]);

  const apply = async (dirs: string[], opts: { stash?: boolean; force?: boolean } = {}) => {
    setBusy(true);
    try {
      const updated = await api.setSparse(project, wt.name, dirs, opts);
      setDirty(null);
      toast(dirs.length ? `スパース対象を適用しました（${dirs.length} フォルダ）` : '全体のチェックアウトに戻しました');
      onApply({ worktree: updated });
      void onChanged();
    } catch (e) {
      if (e instanceof IpcError && e.code === 'DIRTY_PATHS') setDirty((e.details as { paths: string[] }).paths);
      else toast(`適用できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const dirs = [...selected].sort();
  const current = (wt.sparse ?? []).slice().sort();
  const changed = JSON.stringify(dirs) !== JSON.stringify(current);

  // Kumie の外でフォルダが消された Worktree は、スパース対象を変えられない（削除して作り直す）
  if (wt.missing) {
    return (
      <Alert data-testid="sparse-missing">
        {wt.error ? `Git の状態を読めません（${wt.error}）。` : 'フォルダがありません。'}
        スパース対象は変えられません。下の「この Worktree を削除」で片付けてから作り直してください。
      </Alert>
    );
  }
  if (error) return <Alert variant="error">{error}</Alert>;
  if (!tree) return <p className="text-sm text-muted-foreground">ツリーを読み込み中…</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <SparseTree tree={tree} selected={selected} onChange={setSelected} />
      {dirty && (
        <Alert data-testid="dirty-warning">
          <p className="mb-1 font-semibold">対象外になるパスに未コミットの変更があります</p>
          <ul className="mb-2 max-h-28 overflow-auto font-mono">
            {dirty.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => apply(dirs, { stash: true })} data-testid="apply-stash">
              退避（stash）して適用
            </Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => apply(dirs, { force: true })}>
              そのまま適用
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setDirty(null)}>
              やめる
            </Button>
          </div>
        </Alert>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" disabled={busy || wt.sparse === null} onClick={() => apply([])}>
          全体に戻す
        </Button>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" disabled={busy || !changed} onClick={() => setSelected(new Set(wt.sparse ?? []))}>
            元に戻す
          </Button>
          <Button size="sm" disabled={busy || !changed || dirs.length === 0} onClick={() => apply(dirs)} data-testid="apply-sparse">
            Apply
          </Button>
        </div>
      </div>
    </div>
  );
}

function AgentTab({
  project,
  wt,
  onChanged,
  onApply,
  toast,
}: {
  project: number;
  wt: WorktreeInfo;
  onChanged: (selectName?: string | null) => void;
  onApply: (r: Applied) => void;
  toast: (m: string) => void;
}) {
  const [form, setForm] = useState<WorktreeMeta>({ ...wt.meta });
  const [busy, setBusy] = useState(false);
  const isCustom = !!form.assignee && form.assignee.startsWith('custom:');
  const set = (k: keyof WorktreeMeta, v: string) => setForm({ ...form, [k]: v });

  const save = async () => {
    setBusy(true);
    try {
      const updated = await api.assign(project, wt.name, {
        assignee: form.assignee ?? '',
        environment: form.environment ?? '',
        task: form.task ?? '',
        status: form.status ?? '',
        note: form.note ?? '',
        ...(wt.meta.formationId ? { role: form.role ?? '' } : {}),
      });
      toast('割り当てを保存しました');
      onApply({ worktree: updated });
      onChanged();
    } catch (e) {
      toast(`保存できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const copyContext = async (full: boolean) => {
    try {
      const roleHint = wt.meta.formationId && wt.meta.role ? `（構成: ${wt.meta.formationId} / 役割: ${wt.meta.role}）` : '';
      const text = full
        ? (await api.context(project, wt.name)).markdown
        : `作業を始める前に ${wt.contextFile} を読み、割り当て${roleHint}・見えている範囲・ホワイトボードの使い方に従ってください。作業場所: ${wt.path}`;
      toast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした');
    } catch (e) {
      toast(`コピーできません: ${(e as Error).message}`);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="grid gap-3">
        {wt.meta.formationId && (
          <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs">
            <div className="mb-1.5 font-medium text-primary">
              所属構成: <span className="font-mono">{wt.meta.formationId}</span>
            </div>
            <Label className="text-xs">
              役割（ロール）
              <Input value={form.role ?? ''} onChange={(e) => set('role', e.target.value)} placeholder="lead / checker / judge など" data-testid="meta-role" />
            </Label>
          </div>
        )}
        <Label>
          作業主体
          <NativeSelect
            value={isCustom ? 'custom' : (form.assignee ?? '')}
            onChange={(e) => set('assignee', e.target.value === 'custom' ? 'custom:agent' : e.target.value)}
            data-testid="meta-assignee"
          >
            <option value="">未指定</option>
            {AGENTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
            <option value="custom">Custom Agent…</option>
          </NativeSelect>
        </Label>
        {isCustom && <Input value={form.assignee!.slice(7)} onChange={(e) => set('assignee', `custom:${e.target.value}`)} placeholder="エージェント名" aria-label="エージェント名" />}
        <div className="grid grid-cols-2 gap-3">
          <Label>
            状態
            <NativeSelect value={form.status ?? ''} onChange={(e) => set('status', e.target.value)} data-testid="meta-status">
              <option value="">—</option>
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          </Label>
          <Label>
            実行環境
            <NativeSelect value={form.environment ?? ''} onChange={(e) => set('environment', e.target.value)}>
              <option value="">—</option>
              <option value="local">Local</option>
              <option value="remote">Remote</option>
            </NativeSelect>
          </Label>
        </div>
        <Label>
          タスク（Issue/PR 番号または URL）
          <Input value={form.task ?? ''} onChange={(e) => set('task', e.target.value)} placeholder="#123" data-testid="meta-task" />
        </Label>
        <Label>
          メモ（指示概要・引き継ぎ）
          <Textarea className="min-h-20" value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} data-testid="meta-note" />
        </Label>
        <div className="flex items-center justify-between">
          <span className="flex gap-2">
            <AgentBadge id={wt.meta.assignee} />
            <StatusDot id={wt.meta.status} />
          </span>
          <Button size="sm" disabled={busy} onClick={save} data-testid="meta-save">
            保存
          </Button>
        </div>
      </section>
      <section className="grid gap-2 border-t pt-4">
        <SectionTitle className="px-0">コピー</SectionTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={async () => toast((await copyText(wt.path)) ? 'パスをコピーしました' : 'コピーできませんでした')}>
            <Copy />
            パス
          </Button>
          <Button variant="outline" size="sm" onClick={() => copyContext(false)} data-testid="copy-instruction">
            <Copy />
            エージェントへの指示
          </Button>
          <Button variant="outline" size="sm" onClick={() => copyContext(true)}>
            <Copy />
            文脈（全文）
          </Button>
        </div>
        <p className="break-all font-mono text-[11px] text-muted-foreground">{wt.path}</p>
      </section>
    </div>
  );
}

/** 削除の確認文。フォルダがない・状態を読めない Worktree は、何が起きるかを分けて示す */
function removeMessage(wt: WorktreeInfo): string {
  if (wt.error) return `Git の状態を読めません（${wt.error}）。フォルダごと削除し、中のファイルは失われます。ブランチは残ります。`;
  if (wt.missing) return 'フォルダは既にありません。Git の登録と割り当てを片付けます。ブランチは残ります。';
  if (wt.dirty > 0) return `未コミットの変更が ${wt.dirty} 件あります。削除すると変更は失われます。`;
  return 'フォルダを削除します。ブランチは残ります。';
}

function RemoveWorktree({ wt, onRemove }: { wt: WorktreeInfo; onRemove: (wt: WorktreeInfo) => void }) {
  const [confirming, setConfirming] = useState(false);

  const remove = () => {
    setConfirming(false);
    onRemove(wt);
  };

  return (
    <div className="border-t px-4 py-3">
      <Button variant="outline" size="sm" className="border-red-200 text-destructive hover:bg-red-50 hover:text-destructive" onClick={() => setConfirming(true)} data-testid="remove-worktree">
        <Trash2 />
        この Worktree を削除
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-md" data-testid="confirm-dialog">
          <DialogHeader>
            <DialogTitle>{`${wt.name} を削除しますか？`}</DialogTitle>
            <DialogDescription>
              {removeMessage(wt)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              やめる
            </Button>
            <Button variant="destructive" onClick={remove} data-testid="confirm-ok">
              削除する
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
