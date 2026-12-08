import { Check, LoaderCircle, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { api, type ProjectInfo, type TreeInfo } from './api';
import { Button } from './components/ui/button';
import { Alert } from './components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Input, NativeSelect, Textarea } from './components/ui/input';
import { Label } from './components/ui/label';
import { Tabs, TabsList, TabsTrigger } from './components/ui/tabs';
import { cn } from './lib/utils';
import { logAction } from './log';
import { SparseTree } from './SparseTree';
import { AGENTS, STATUSES, agentOf, inferAgent } from './util';

// 新規 Worktree ウィザード（FR-051）: ブランチ → 割り当て → 対象フォルダ → 確認

const STEPS = ['ブランチ', '割り当て', '対象フォルダ', '確認'];

const worktreeName = (branch: string) => `wt-${branch.replace(/[^A-Za-z0-9._-]+/g, '-')}`.slice(0, 100);

/** 入力欄の提案（FR-051）: 空欄か提案の先頭まで入力した状態で Tab を押すと確定する。フォーカスは欄に残す */
function SuggestInput({ value, suggestion, placeholder, onValue, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & { value: string; suggestion: string; onValue: (v: string) => void }) {
  const pending = suggestion !== '' && suggestion !== value && suggestion.startsWith(value);
  return (
    <>
      <Input
        {...props}
        // 提案（placeholder）を入力済みの文字と見分けられるようにする
        className="font-normal text-foreground placeholder:opacity-60"
        value={value}
        placeholder={suggestion || placeholder}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing || !pending) return;
          e.preventDefault();
          onValue(suggestion);
        }}
      />
      {pending && <span className="font-normal">Tab で「{suggestion}」を入力</span>}
    </>
  );
}

export function Wizard({ project, info, initialBranch, onClose, onCreated }: { project: number; info: ProjectInfo | null; initialBranch?: string; onClose: () => void; onCreated: (name: string, usageWarning?: string) => void }) {
  const [step, setStep] = useState(1);
  const [branches, setBranches] = useState<{ local: string[]; remote: string[] }>({ local: [], remote: [] });
  const [loadingBranches, setLoadingBranches] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [branchError, setBranchError] = useState('');
  const [fetchError, setFetchError] = useState('');
  const [mode, setMode] = useState<'new' | 'existing'>(initialBranch ? 'existing' : 'new');
  const [name, setName] = useState(initialBranch ? worktreeName(initialBranch) : '');
  const [branch, setBranch] = useState(initialBranch ?? '');
  const [base, setBase] = useState('');
  const [basePicked, setBasePicked] = useState(false);
  // 利用者が選んだ作業主体。選んでいなければ null（空文字は「未指定」を選んだ状態）
  const [pickedAssignee, setPickedAssignee] = useState<string | null>(null);
  const [status, setStatus] = useState('active');
  const [task, setTask] = useState('');
  const [note, setNote] = useState('');
  const [tree, setTree] = useState<TreeInfo | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // 開いたときにまず手元のブランチを即座に読み、並行してリモートをフェッチして最新化する。
  // fetch が遅い・失敗しても手元のブランチを選べるようにし、失敗理由は握りつぶさず表示する。
  const refreshBranches = useCallback(
    async (withFetch: boolean) => {
      setLoadingBranches(true);
      setBranchError('');
      try {
        const current = await api.branches(project);
        if (!mounted.current) return;
        setBranches(current);
      } catch (e) {
        if (!mounted.current) return;
        setBranchError((e as Error).message);
      } finally {
        if (mounted.current) setLoadingBranches(false);
      }
      if (!withFetch) return;
      setFetching(true);
      setFetchError('');
      try {
        await api.fetch(project);
        const latest = await api.branches(project);
        if (!mounted.current) return;
        setBranches(latest);
      } catch (e) {
        if (!mounted.current) return;
        setFetchError((e as Error).message);
      } finally {
        if (mounted.current) setFetching(false);
      }
    },
    [project],
  );

  // 開いたときは手元のブランチ一覧だけを即座に読み込む。
  // 自動フェッチは単一ワーカーを塞いで Step 3 のツリー表示等まで遅らせるため、必要なときだけ「再取得」ボタンで行う。
  useEffect(() => {
    void refreshBranches(false);
  }, [refreshBranches]);

  const baseOptions = useMemo(() => {
    if (branches.remote.length > 0) {
      return branches.remote.map((b) => ({ value: `origin/${b}`, label: `origin/${b}` }));
    }
    // リモート参照がまだない場合はローカルブランチをベース候補にフォールバックする
    return branches.local.map((b) => ({ value: b, label: `${b}（ローカル）` }));
  }, [branches]);

  useEffect(() => {
    if (info && !base) setBase(`origin/${info.defaultBranch}`);
  }, [info, base]);

  useEffect(() => {
    if (basePicked || baseOptions.length === 0) return;
    if (!baseOptions.some((o) => o.value === base)) {
      const defRemote = info ? `origin/${info.defaultBranch}` : '';
      const defLocal = info?.defaultBranch ?? '';
      const fallback = baseOptions.find((o) => o.value === defRemote || o.value === defLocal) ?? baseOptions[0];
      if (fallback) setBase(fallback.value);
    }
  }, [base, baseOptions, basePicked, info]);

  const allBranches = useMemo(() => [...new Set([...(initialBranch ? [initialBranch] : []), ...branches.local, ...branches.remote])].sort(), [branches, initialBranch]);
  const typed = branch.trim();
  // リモートに同名のブランチがあるときは、コアがそれを追跡する（FR-011）ので、ベースもそれに固定する
  const tracked = branches.remote.includes(typed);
  const newBase = tracked ? `origin/${typed}` : base;
  const branchSuggestion = newBase ? newBase.replace(/^origin\//, '') : '';
  const nameSuggestion = typed ? worktreeName(typed) : '';
  // 作業主体の初期値は未指定。既存のブランチで接頭辞が一致するときは推測を初期選択にする（FR-051）
  const guessed = mode === 'existing' ? inferAgent(branch) : '';
  const assignee = pickedAssignee ?? guessed;
  const isGuess = pickedAssignee === null && guessed !== '';
  const assigneeLabel = `${agentOf(assignee).label}${isGuess ? '（推測）' : ''}`;
  const ref = mode === 'existing' ? (branches.remote.includes(branch) ? `origin/${branch}` : branch) : newBase;
  const nameOk = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name);
  const step1Ok = nameOk && (mode === 'new' ? !!newBase : !!branch);
  const newBranchNote = branches.local.includes(typed) ? '既存のローカルブランチ' : tracked ? `${newBase} を追跡` : `新規 / ${newBase}`;

  useEffect(() => {
    if (step !== 3 || !ref) return;
    let cancelled = false;
    setTree(null);
    setError('');
    api.tree(project, { ref, skipSizes: true }).then(
      (fast) => {
        if (cancelled) return;
        setTree(fast);
        if (fast.sizeSource === 'none') {
          api.tree(project, { ref }).then(
            (full) => {
              if (!cancelled) setTree(full);
            },
            () => undefined,
          );
        }
      },
      (e: Error) => {
        if (!cancelled) setError(e.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [step, project, ref]);

  const pickExisting = (b: string) => {
    setBranch(b);
    if (!name) setName(worktreeName(b));
  };

  const create = async () => {
    setBusy(true);
    setError('');
    logAction('Worktree を作成', `name=${name}, mode=${mode}`);
    try {
      const created = await api.createWorktree(project, {
        name,
        branch: mode === 'new' ? branch.trim() || name : branch,
        base: mode === 'new' ? newBase : undefined,
        sparse: [...selected],
        meta: { assignee, status, task: task || undefined, note: note || undefined, environment: 'local' },
      });
      onCreated(name, created.usageWarning);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl" data-testid="wizard">
        <DialogHeader>
          <DialogTitle>New Worktree</DialogTitle>
          <DialogDescription>ブランチ・作業主体・見せるフォルダを決めて、作業環境を切り出します。</DialogDescription>
          <ol className="mt-2 flex gap-4 text-xs">
            {STEPS.map((s, i) => {
              const n = i + 1;
              return (
                <li key={s} className={cn('flex items-center gap-1.5', n === step ? 'font-semibold text-primary' : n < step ? 'text-foreground' : 'text-muted-foreground')}>
                  <span className={cn('grid size-5 place-items-center rounded-full border text-[10px]', n === step && 'border-primary bg-primary text-primary-foreground', n < step && 'border-primary text-primary')}>
                    {n < step ? <Check className="size-3" /> : n}
                  </span>
                  {s}
                </li>
              );
            })}
          </ol>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
          {step === 1 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs
                  value={mode}
                  onValueChange={(v) => {
                    const next = v as 'new' | 'existing';
                    setMode(next);
                    logAction('ウィザードのモード切替', next === 'new' ? '新しいブランチ' : '既存のブランチ');
                  }}
                >
                  <TabsList>
                    <TabsTrigger value="new">新しいブランチ</TabsTrigger>
                    <TabsTrigger value="existing" data-testid="wizard-existing">
                      既存のブランチ
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {fetching && (
                    <span className="flex items-center gap-1" data-testid="wizard-fetching">
                      <LoaderCircle className="size-3.5 animate-spin" />
                      リモートを取得中…
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={fetching}
                    onClick={() => {
                      logAction('ウィザードでブランチを再取得', `project=${project}`);
                      void refreshBranches(true);
                    }}
                    data-testid="wizard-refresh"
                  >
                    <RefreshCw className={cn('size-3.5', fetching && 'animate-spin')} />
                    再取得
                  </Button>
                </div>
              </div>
              {branchError && (
                <Alert variant="error" data-testid="wizard-branch-error">
                  ブランチ一覧を取得できません: {branchError}
                </Alert>
              )}
              {fetchError && (
                <Alert data-testid="wizard-fetch-error">
                  リモートからの取得に失敗しました（手元のブランチを表示しています）: {fetchError}
                </Alert>
              )}
              {mode === 'existing' ? (
                <Label>
                  ブランチ
                  <NativeSelect value={branch} onChange={(e) => pickExisting(e.target.value)} data-testid="wizard-branch-select">
                    <option value="">{loadingBranches && allBranches.length === 0 ? '読み込み中…' : '選択してください'}</option>
                    {allBranches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </NativeSelect>
                  {!loadingBranches && allBranches.length === 0 && (
                    <span className="font-normal text-muted-foreground">表示できるブランチがありません。ログまたはリポジトリの状態を確認してください。</span>
                  )}
                </Label>
              ) : (
                <div className="grid grid-cols-2 items-start gap-3">
                  <Label>
                    新しいブランチ名（省略時は Worktree 名）
                    <SuggestInput value={branch} suggestion={branchSuggestion} onValue={setBranch} placeholder="feature/xxx" data-testid="wizard-branch" />
                  </Label>
                  <Label>
                    ベース
                    <NativeSelect
                      value={newBase}
                      disabled={tracked || (loadingBranches && baseOptions.length === 0)}
                      onChange={(e) => {
                        setBase(e.target.value);
                        setBasePicked(true);
                      }}
                      data-testid="wizard-base"
                    >
                      {baseOptions.length === 0 && (
                        <option value="">{loadingBranches ? '読み込み中…' : '選択できるベースがありません'}</option>
                      )}
                      {baseOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                    {tracked && <span className="font-normal">リモートに同名のブランチがあるため固定</span>}
                  </Label>
                </div>
              )}
              <Label>
                Worktree 名（worktrees/ 配下のフォルダ名）
                <SuggestInput value={name} suggestion={mode === 'new' ? nameSuggestion : ''} onValue={setName} placeholder="wt-feat-auth" data-testid="wizard-name" />
                {name && !nameOk && <span className="text-destructive">英数字と . _ - だけを使えます</span>}
              </Label>
            </>
          )}
          {step === 2 && (
            <>
              <Label>
                作業主体
                <NativeSelect value={assignee} onChange={(e) => setPickedAssignee(e.target.value)} data-testid="wizard-assignee">
                  <option value="">未指定</option>
                  {AGENTS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </NativeSelect>
                {isGuess && (
                  <span className="font-normal" data-testid="wizard-assignee-guess">
                    ブランチ名からの推測です
                  </span>
                )}
              </Label>
              <div className="grid grid-cols-2 gap-3">
                <Label>
                  タスク（Issue/PR 番号または URL）
                  <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="#123" data-testid="wizard-task" />
                </Label>
                <Label>
                  状態
                  <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
                    {STATUSES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </NativeSelect>
                </Label>
              </div>
              <Label>
                メモ（エージェントへの指示概要）
                <Textarea className="min-h-20" value={note} onChange={(e) => setNote(e.target.value)} />
              </Label>
            </>
          )}
          {step === 3 && (
            <div className="flex h-[50vh] min-h-0 flex-col gap-2">
              <p className="text-xs text-muted-foreground">チェックしたフォルダだけをチェックアウトします（未選択なら全体）。対象: {ref}</p>
              {tree ? <SparseTree tree={tree} selected={selected} onChange={setSelected} /> : <p className="text-sm text-muted-foreground">ツリーを読み込み中…</p>}
            </div>
          )}
          {step === 4 && (
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm" data-testid="wizard-summary">
              <dt className="text-muted-foreground">Worktree</dt>
              <dd className="font-mono">worktrees/{name}</dd>
              <dt className="text-muted-foreground">ブランチ</dt>
              <dd className="font-mono">{mode === 'new' ? `${typed || name}（${newBranchNote}）` : branch}</dd>
              <dt className="text-muted-foreground">作業主体</dt>
              <dd>{assigneeLabel}</dd>
              <dt className="text-muted-foreground">タスク</dt>
              <dd>{task || '—'}</dd>
              <dt className="text-muted-foreground">対象フォルダ</dt>
              <dd className="font-mono text-xs">{selected.size ? [...selected].sort().join(', ') : '全体'}</dd>
            </dl>
          )}
          {error && (
            <Alert variant="error" data-testid="wizard-error">
              {error}
            </Alert>
          )}
        </div>
        <DialogFooter className="justify-between">
          <Button variant="ghost" onClick={onClose}>
            キャンセル
          </Button>
          <div className="flex gap-2">
            {step > 1 && (
              <Button variant="outline" onClick={() => setStep(step - 1)}>
                戻る
              </Button>
            )}
            {step < 4 ? (
              <Button disabled={step === 1 && !step1Ok} onClick={() => setStep(step + 1)} data-testid="wizard-next">
                次へ
              </Button>
            ) : (
              <Button disabled={busy} onClick={create} data-testid="wizard-create">
                {busy ? '作成中…' : '作成'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
