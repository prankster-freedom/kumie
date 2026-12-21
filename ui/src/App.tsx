import { ArrowLeft, GitBranch, LoaderCircle, Network, Plus, RefreshCw, ScrollText, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  IpcError,
  NOT_FOUND_EVENT,
  api,
  type BranchWork,
  type FormationSetupInput,
  type FormationSummary,
  type NewWorktree,
  type OrphanBranch,
  type ProjectEntry,
  type ProjectInfo,
  type UsageList,
  type WorktreeInfo,
} from './api';
import { BoardPanel } from './BoardPanel';
import { BranchSection } from './BranchList';
import { BranchTree } from './BranchTree';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Alert } from './components/ui/card';
import { Checkbox } from './components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Input, NativeSelect } from './components/ui/input';
import { FormationGroup } from './FormationGroup';
import { FormationWizard } from './FormationWizard';
import { Inspector, type Tab } from './Inspector';
import { cn } from './lib/utils';
import { getLogsSnapshot, logAction, subscribeLogs } from './log';
import { LogDialog } from './LogDialog';
import { Wizard } from './Wizard';
import { AgentBadge, Markdown, StatusDot, UsageBadge, agentOf, timeAgo } from './util';

// ダッシュボード（FR-050）。上部・リモートとローカルの作業環境・2 つのホワイトボード・詳細の引き出し。
// 配置と装飾は doc/0.DTP/features/dashboard-layout.md（DTP-UI-001〜）による。

type Filter = 'all' | 'human' | 'claude-code' | 'antigravity' | 'copilot' | 'remote';
const FILTERS: [Filter, string][] = [
  ['all', 'すべて'],
  ['human', '自分の作業'],
  ['claude-code', 'Claude Code'],
  ['antigravity', 'Antigravity'],
  ['copilot', 'GitHub Copilot'],
  ['remote', 'リモート作業'],
];
/** 目印（dashboard.stamp。git を呼ばない）を確かめる間隔。参照・登録・メタデータが変わっていれば一覧を取り直す */
const POLL_MS = 5000;
/** 目印に出ない変化（Worktree の中のファイルの編集）を拾うため、目印が同じでも一覧を取り直す間隔 */
const DETAIL_POLL_MS = 20000;

export function App() {
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [project, setProject] = useState<number | null>(null);
  const [version, setVersion] = useState('');
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [formations, setFormations] = useState<FormationSummary[]>([]);
  const [branches, setBranches] = useState<BranchWork[]>([]);
  const [usage, setUsage] = useState<UsageList | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [tab, setTab] = useState<Tab>('sparse');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [view, setView] = useState<'worktrees' | 'orphans'>('worktrees');
  const stage = useRef<HTMLDivElement>(null);
  const [wizard, setWizard] = useState<{ branch?: string } | null>(null);
  const [formationWizardOpen, setFormationWizardOpen] = useState(false);
  const [remoteBoardHasFiles, setRemoteBoardHasFiles] = useState(false);
  const [localBoardHasFiles, setLocalBoardHasFiles] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [loadError, setLoadError] = useState('');
  const [bgError, setBgError] = useState('');
  const [pendingJobs, setPendingJobs] = useState<{ id: number; project: number; kind: 'create' | 'remove'; name: string }[]>([]);
  const nextJobId = useRef(1);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [loadedWorktreesProject, setLoadedWorktreesProject] = useState<number | null>(null);
  const [loadedRemoteProject, setLoadedRemoteProject] = useState<number | null>(null);
  const [fastReadyProject, setFastReadyProject] = useState<number | null>(null);
  const [detailLoadedProject, setDetailLoadedProject] = useState<number | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg((cur) => (cur === m ? '' : cur)), 3500);
  }, []);

  // 起動時: 版の表記と、開くプロジェクト（`kumie ui` の指定 → 登録済みの先頭）を決める（FR-053）
  useEffect(() => {
    Promise.all([api.appInfo(), api.projects()])
      .then(
        ([app, list]) => {
          setVersion(app.version);
          setProjects(list);
          const initial = list.find((p) => p.id === app.initialProject && p.exists) ?? list.find((p) => p.exists);
          setProject((p) => p ?? initial?.id ?? null);
        },
        (e: Error) => setLoadError(e.message),
      )
      .finally(() => setProjectsLoaded(true));
  }, []);

  const reloadingRef = useRef(false);

  const reload = useCallback(
    async (polling = false) => {
      const target = project;
      if (target === null) return;
      // 前回の更新がまだ終わっていないときは定期ポーリングを積み上げない
      if (polling && reloadingRef.current) return;
      reloadingRef.current = true;
      try {
        const opts = polling ? { polling: true } : undefined;
        let err: Error | null = null;
        const wtTask = api.worktrees(target, opts).then(
          (w) => {
            if (projectRef.current !== target) return;
            setWorktrees(w);
            setLoadedWorktreesProject(target);
          },
          (e: Error) => {
            err ??= e;
            if (projectRef.current === target) setLoadedWorktreesProject(target);
          },
        );
        const branchTask = api.branchList(target, opts).then(
          (b) => {
            if (projectRef.current !== target) return;
            setBranches(b);
            setLoadedRemoteProject(target);
          },
          (e: Error) => {
            err ??= e;
            if (projectRef.current === target) setLoadedRemoteProject(target);
          },
        );
        const usageTask = api.usage(target, opts).then(
          (u) => {
            if (projectRef.current !== target) return;
            setUsage(u);
          },
          (e: Error) => {
            err ??= e;
          },
        );
        const formationTask = api.formations(target, opts).then(
          (f) => {
            if (projectRef.current !== target) return;
            setFormations(f);
          },
          () => undefined,
        );
        await Promise.all([wtTask, branchTask, usageTask, formationTask]);
        if (projectRef.current !== target) return;
        setDetailLoadedProject(target);
        setLoadError(err ? (err as Error).message : '');
      } finally {
        reloadingRef.current = false;
      }
    },
    [project],
  );

  useEffect(() => {
    if (project === null) return;
    const target = project;
    let cancelled = false;
    let fastDone = false;
    let detailDone = false;
    setInfo(null);
    setWorktrees([]);
    setFormations([]);
    setBranches([]);
    setUsage(null);
    setLoadError('');

    // Stage 0: 前回スナップショットキャッシュ（git 呼び出し 0 回で即座に表示）
    void api.dashboardCache(target).then(
      (cached) => {
        if (cancelled || projectRef.current !== target || !cached || fastDone || detailDone) return;
        if (cached.info) setInfo(cached.info);
        if (cached.worktrees) {
          setWorktrees(cached.worktrees);
          setLoadedWorktreesProject(target);
        }
        if (cached.branches) {
          setBranches(cached.branches);
          setLoadedRemoteProject(target);
        }
        if (cached.usage) setUsage(cached.usage);
      },
      () => undefined,
    );

    // Stage 1: ローカル参照のみの超軽量骨格ロード → 完了後に Stage 2（詳細更新）を開始
    void api
      .dashboardFast(target)
      .then(
        (snap) => {
          if (cancelled || projectRef.current !== target) return;
          fastDone = true;
          if (!detailDone) {
            setInfo(snap.info);
            setWorktrees(snap.worktrees);
            setBranches(snap.branches);
            if (snap.usage) setUsage((cur) => cur ?? snap.usage);
            setLoadedWorktreesProject(target);
            setLoadedRemoteProject(target);
          }
        },
        () => undefined,
      )
      .finally(() => {
        if (cancelled || projectRef.current !== target) return;
        setFastReadyProject(target);
        api.info(target).then((i) => {
          if (!cancelled && projectRef.current === target) setInfo(i);
        }, () => undefined);
        void reload(false).finally(() => {
          detailDone = true;
        });
      });

    // 定期更新: 目印だけを取り、変わったとき（または DETAIL_POLL_MS ごと）に一覧を取り直す。
    // 毎回全 Worktree に git status をかけず、利用者やエージェントの git 操作と競合しにくくする
    let lastStamp: string | null = null;
    let lastFull = Date.now();
    let polling = false;
    const poll = async () => {
      if (!fastDone || polling || document.visibilityState === 'hidden') return;
      polling = true;
      try {
        let changed = true;
        try {
          const { stamp } = await api.stamp(target);
          changed = stamp !== lastStamp;
          lastStamp = stamp;
        } catch {
          // 目印を取れなければ、従来どおり一覧を取り直す
        }
        if (cancelled || projectRef.current !== target) return;
        if (changed || Date.now() - lastFull >= DETAIL_POLL_MS) {
          lastFull = Date.now();
          await reload(true);
        }
      } finally {
        polling = false;
      }
    };
    const t = window.setInterval(() => void poll(), POLL_MS);
    const onVisible = () => {
      if (fastDone && document.visibilityState !== 'hidden') {
        lastFull = Date.now();
        void reload(true);
      }
    };
    // Kumie の外で消された Worktree を操作したときは、一覧を取り直して画面を実際に合わせる
    const onNotFound = (e: Event) => {
      const cmd = (e as CustomEvent<{ cmd: string }>).detail?.cmd ?? '';
      if (fastDone && (cmd.startsWith('worktrees.') || cmd.startsWith('usage.'))) void reload(true);
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(NOT_FOUND_EVENT, onNotFound);
    return () => {
      cancelled = true;
      window.clearInterval(t);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(NOT_FOUND_EVENT, onNotFound);
    };
  }, [project, reload]);

  // 一覧を取り直してから選択を移す。削除中の表示を、カードが消えるまで保つため
  const onChanged = async (selectName?: string | null) => {
    await reload();
    if (selectName !== undefined) setSelected(selectName);
  };

  // 操作の結果（IPC が返した 1 件・使用中の記録）を、一覧の取り直しを待たずに画面へ反映する
  const applyWorktree = useCallback((target: number, wt: WorktreeInfo) => {
    if (projectRef.current !== target) return;
    setWorktrees((cur) => (cur.some((w) => w.name === wt.name) ? cur.map((w) => (w.name === wt.name ? wt : w)) : [...cur, wt]));
  }, []);
  const dropWorktree = useCallback((target: number, name: string) => {
    if (projectRef.current !== target) return;
    setWorktrees((cur) => cur.filter((w) => w.name !== name));
  }, []);
  const applyUsage = useCallback((target: number, u: UsageList) => {
    if (projectRef.current === target) setUsage(u);
  }, []);

  // 使用中の記録（FR-036）を後から行う。通信を伴うため、作成・削除の完了を先に示してから進める
  const recordUsage = (target: number, branch: string, use: boolean) => {
    void (use ? api.useBranch(target, branch) : api.releaseBranch(target, branch)).then(
      (u) => applyUsage(target, u),
      (e: Error) => toast(use ? `使用中の記録ができませんでした（${branch}）: ${e.message}` : `使用中の記録を解除できませんでした（${branch}）: ${e.message}`),
    );
  };

  const projectJobs = pendingJobs.filter((j) => j.project === project);
  const removingNames = useMemo(() => new Set(projectJobs.filter((j) => j.kind === 'remove').map((j) => j.name)), [projectJobs]);

  const startCreateWorktree = (target: number, payload: NewWorktree) => {
    const jobId = nextJobId.current++;
    setWizard(null);
    setBgError('');
    setPendingJobs((prev) => [...prev, { id: jobId, project: target, kind: 'create', name: payload.name }]);
    toast(`作成を開始しました: ${payload.name}`);
    void (async () => {
      try {
        const { usagePending, ...created } = await api.createWorktree(target, payload);
        toast(`作成しました: ${payload.name}`);
        applyWorktree(target, created);
        if (projectRef.current === target) {
          setSelected(payload.name);
          void reload();
        }
        if (usagePending) recordUsage(target, usagePending, true);
      } catch (e) {
        const msg = `${payload.name} を作成できません: ${(e as Error).message}`;
        toast(msg);
        if (projectRef.current === target) setBgError(msg);
      } finally {
        setPendingJobs((prev) => prev.filter((j) => j.id !== jobId));
      }
    })();
  };

  const startRemoveWorktree = (target: number, wt: WorktreeInfo) => {
    const jobId = nextJobId.current++;
    setInspectorOpen(false);
    setSelected(null);
    setBgError('');
    setPendingJobs((prev) => [...prev, { id: jobId, project: target, kind: 'remove', name: wt.name }]);
    toast(`削除を開始しました: ${wt.name}`);
    void (async () => {
      try {
        // 変更がある・状態を読めない Worktree は、確認の画面で失われることを示したうえで強制する（NFR-005）
        const r = await api.removeWorktree(target, wt.name, wt.dirty > 0 || Boolean(wt.error));
        toast(`削除しました: ${wt.name}`);
        dropWorktree(target, wt.name);
        if (projectRef.current === target) void reload();
        if (r.usagePending) recordUsage(target, r.usagePending, false);
      } catch (e) {
        if (e instanceof IpcError && e.code === 'NOT_FOUND') {
          toast(`既に削除されています（Kumie の外で削除されたため、残っていた割り当てを片付けました）: ${wt.name}`);
          dropWorktree(target, wt.name);
          if (projectRef.current === target) void reload();
        } else {
          const msg = `${wt.name} を削除できません: ${(e as Error).message}`;
          toast(msg);
          if (projectRef.current === target) {
            setBgError(msg);
            await reload();
          }
        }
      } finally {
        setPendingJobs((prev) => prev.filter((j) => j.id !== jobId));
      }
    })();
  };

  const startSetupFormation = (target: number, input: FormationSetupInput) => {
    const jobId = nextJobId.current++;
    setFormationWizardOpen(false);
    setBgError('');
    setPendingJobs((prev) => [...prev, { id: jobId, project: target, kind: 'create', name: `構成: ${input.name}` }]);
    toast(`構成セットアップを開始しました: ${input.name}`);
    void (async () => {
      try {
        const res = await api.setupFormation(target, input);
        toast(`構成をセットアップしました: ${res.formation.name}（${res.worktrees.length} Worktree）`);
        if (projectRef.current === target) {
          void reload();
        }
        for (const b of res.usagePending ?? []) {
          recordUsage(target, b, true);
        }
      } catch (e) {
        const msg = `構成 ${input.name} をセットアップできません: ${(e as Error).message}`;
        toast(msg);
        if (projectRef.current === target) setBgError(msg);
      } finally {
        setPendingJobs((prev) => prev.filter((j) => j.id !== jobId));
      }
    })();
  };

  const handleRemoveFormation = async (id: string) => {
    if (project === null) return;
    try {
      await api.removeFormation(project, id);
      toast(`構成を解除しました: ${id}`);
      await reload();
    } catch (e) {
      toast(`構成を解除できません: ${(e as Error).message}`);
    }
  };

  // 提案された担当を、利用者の操作で保存する（FR-035・FR-050）
  const assignSuggested = async (name: string, agent: string) => {
    if (project === null) return;
    try {
      const wt = await api.assign(project, name, { assignee: agent });
      toast(`担当を割り当てました: ${agentOf(agent).label}`);
      applyWorktree(project, wt);
      void reload();
    } catch (e) {
      toast(`割り当てできません: ${(e as Error).message}`);
    }
  };

  const loadingLocal = project !== null && loadedWorktreesProject !== project;
  const loadingRemote = project !== null && loadedRemoteProject !== project;
  const deferBoards = project !== null && fastReadyProject !== project;
  const refreshingDetails = project !== null && !loadingLocal && !loadingRemote && detailLoadedProject !== project;
  const shown = worktrees.filter((w) => (filter === 'all' ? true : filter === 'remote' ? w.meta.environment === 'remote' : w.meta.assignee === filter));
  const formationIds = useMemo(() => new Set(formations.map((f) => f.formation.id)), [formations]);
  const ungroupedShown = useMemo(
    () => shown.filter((w) => !w.meta.formationId || !formationIds.has(w.meta.formationId)),
    [shown, formationIds],
  );
  const shownBranches = branches.filter((r) => filter === 'all' || filter === 'remote' || r.agent === filter);
  const current = worktrees.find((w) => w.name === selected) ?? null;
  const me = usage?.me ?? null;
  const usageOf = (branch: string | null) => (branch ? usage?.branches[branch] : undefined);
  // 開いていた Worktree が消えたら（削除・外での削除）、引き出しを閉じた状態に戻す。
  // 次に作った Worktree を選んだときに、押していないのに開かないようにするため
  const hasCurrent = current !== null;
  useEffect(() => {
    if (!hasCurrent) setInspectorOpen(false);
  }, [hasCurrent]);
  // カードのダブルクリック: ダッシュボードを動かしているエディタで開く（FR-090）
  const openInHost = async (name: string, newWindow: boolean) => {
    if (project === null) return;
    try {
      await api.openWorktreeInHost(project, name, newWindow);
      toast(newWindow ? `新しいウィンドウで開きました: ${name}` : `このウィンドウで開きます: ${name}`);
    } catch (e) {
      toast(`開けません: ${(e as Error).message}`);
    }
  };
  const fetchRemote = async () => {
    if (project === null) return;
    logAction('Fetch を実行', `project=${project}`);
    try {
      await api.fetch(project);
      toast('フェッチしました');
      reload();
    } catch (e) {
      toast(`フェッチできません: ${(e as Error).message}`);
    }
  };

  const renderWorktreeCardItem = (w: WorktreeInfo) => {
    const isRemoving = removingNames.has(w.name);
    return (
      <div key={w.path} className="relative z-[2] flex min-w-0 flex-col" data-art-card="local" data-art-key={w.name}>
        <WorktreeCard
          wt={w}
          active={w.name === selected}
          removing={isRemoving}
          onClick={() => {
            setSelected(w.name);
            setInspectorOpen(true);
          }}
          onOpen={(newWindow) => openInHost(w.name, newWindow)}
          usage={<UsageBadge records={usageOf(w.branch)} me={me} local />}
        />
        {w.suggestedAssignee && <AssigneeSuggestion name={w.name} agent={w.suggestedAssignee} onAssign={assignSuggested} />}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBar
        projects={projects}
        project={project}
        info={info}
        version={version}
        setProject={(id) => {
          logAction('プロジェクトを切り替え', `project=${id}`);
          setProject(id);
          setSelected(null);
          setInspectorOpen(false);
          setView('worktrees');
        }}
        setProjects={setProjects}
        onOpenWizard={() => setWizard({})}
        filter={filter}
        setFilter={setFilter}
        onOpenLog={() => setLogOpen(true)}
        toast={toast}
      />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/30">
        {project === null ? (
          projectsLoaded ? (
            <EmptyState error={loadError} />
          ) : (
            <div className="m-auto flex items-center gap-2 p-8 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              読み込み中…
            </div>
          )
        ) : view === 'orphans' ? (
          <OrphanView project={project} onBack={() => setView('worktrees')} toast={toast} />
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            {/* 版面（DTP-UI-002〜004）: 主幹 | 作業環境（リモート・帯・ローカル） | 光の線 | ホワイトボード */}
            <div
              ref={stage}
              className="relative grid min-w-[880px] grid-cols-[52px_minmax(0,1fr)_56px_minmax(300px,380px)] grid-rows-[auto_56px_auto] content-start px-4 pb-8 pt-4"
              data-testid="stage"
            >
              <BranchTree container={stage} remoteActive={remoteBoardHasFiles} localActive={localBoardHasFiles} />
              <div className="col-start-1 row-span-3 row-start-1" data-art="trunk" />
              <section className="relative z-[1] col-start-2 row-start-1 flex min-w-0 flex-col rounded-xl border bg-transparent p-3.5" data-art="remote" data-testid="remote-envs">
                <EnvHeading title="リモートの作業環境" sub="この PC に Worktree がないブランチ">
                  {refreshingDetails && (
                    <span className="inline-flex items-center gap-1 rounded bg-background px-1.5 text-xs text-muted-foreground">
                      <LoaderCircle className="size-3 animate-spin" />
                      更新中…
                    </span>
                  )}
                  <Button variant="outline" size="sm" onClick={fetchRemote}>
                    <RefreshCw />
                    Fetch
                  </Button>
                </EnvHeading>
                {loadingRemote ? (
                  <LoadingPlaceholder />
                ) : shownBranches.length > 0 ? (
                  <BranchSection project={project} branches={shownBranches} defaultBranch={info?.defaultBranch} me={me} onChanged={reload} onCreateWorktree={(branch) => setWizard({ branch })} toast={toast} />
                ) : (
                  <Placeholder>表示するブランチはありません。</Placeholder>
                )}
              </section>
              <div className="col-start-2 row-start-2" data-art="band" />
              <section className="relative z-[1] col-start-2 row-start-3 flex min-w-0 flex-col rounded-xl border bg-transparent p-3.5" data-art="local" data-testid="local-envs">
                <EnvHeading title="ローカルの作業環境" sub="この PC の Worktree">
                  {refreshingDetails && (
                    <span className="inline-flex items-center gap-1 rounded bg-background px-1.5 text-xs text-muted-foreground">
                      <LoaderCircle className="size-3 animate-spin" />
                      更新中…
                    </span>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      logAction('パターン構成ウィザードを開く', `project=${project}`);
                      setFormationWizardOpen(true);
                    }}
                    data-testid="setup-formation"
                  >
                    <Network />
                    パターン構成
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      logAction('New Worktree を開く', `project=${project}`);
                      setWizard({});
                    }}
                    data-testid="new-worktree"
                  >
                    <Plus />
                    New Worktree
                  </Button>
                </EnvHeading>
                {loadError && (
                  <Alert variant="error" className="relative z-[2] mb-3">
                    {loadError}
                  </Alert>
                )}
                {bgError && (
                  <Alert variant="error" className="relative z-[2] mb-3 flex items-center justify-between gap-2" data-testid="bg-error">
                    <span>{bgError}</span>
                    <button type="button" onClick={() => setBgError('')} aria-label="閉じる" className="shrink-0 opacity-70 hover:opacity-100">
                      <X className="size-3.5" />
                    </button>
                  </Alert>
                )}
                {projectJobs.length > 0 && (
                  <div className="relative z-[2] mb-3 flex flex-wrap gap-2" data-testid="pending-jobs">
                    {projectJobs.map((j) => (
                      <Badge key={j.id} variant="accent" className="gap-1.5 py-1 text-xs" data-testid={`pending-${j.kind}-${j.name}`}>
                        <LoaderCircle className="size-3 animate-spin" />
                        {j.kind === 'create' ? `${j.name} を作成中…` : `${j.name} を削除中…`}
                      </Badge>
                    ))}
                  </div>
                )}
                {loadingLocal ? (
                  <LoadingPlaceholder />
                ) : (
                  <>
                    {formations.map((f) => (
                      <FormationGroup
                        key={f.formation.id}
                        summary={f}
                        worktrees={shown}
                        selectedWorktree={selected}
                        onSelectWorktree={(name) => {
                          setSelected(name);
                          setInspectorOpen(true);
                        }}
                        onRemoveFormation={handleRemoveFormation}
                        renderCard={renderWorktreeCardItem}
                      />
                    ))}
                    <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]" data-testid="worktree-list">
                      {ungroupedShown.map((w) => renderWorktreeCardItem(w))}
                    </div>
                    {shown.length === 0 && formations.length === 0 && <Placeholder>表示する Worktree はありません。「New Worktree」または「パターン構成」で作成します。</Placeholder>}
                  </>
                )}
                {usage?.warnings?.map((w) => (
                  <Alert key={w} className="relative z-[2] mt-3">
                    {w}
                  </Alert>
                ))}
              </section>
              <aside className="relative z-[1] col-start-4 row-start-1 self-start rounded-xl border bg-background p-3.5 shadow-sm" data-art="remote-board" data-testid="board-remote">
                <BoardPanel project={project} worktree={current?.name} source="remote" defer={deferBoards} onOpenOrphans={() => setView('orphans')} onHasFilesChange={setRemoteBoardHasFiles} toast={toast} />
              </aside>
              <aside className="relative z-[1] col-start-4 row-start-3 self-start rounded-xl border bg-background p-3.5 shadow-sm" data-art="local-board" data-testid="board-local">
                <BoardPanel project={project} worktree={current?.name} source="local" defer={deferBoards} onHasFilesChange={setLocalBoardHasFiles} toast={toast} />
              </aside>
            </div>
          </div>
        )}
      </main>
      {project !== null && (
        <Inspector
          project={project}
          wt={current}
          open={inspectorOpen}
          onOpenChange={setInspectorOpen}
          usage={usageOf(current?.branch ?? null)}
          me={me}
          tab={tab}
          setTab={setTab}
          onChanged={onChanged}
          onApply={(r) => {
            if (r.worktree) applyWorktree(project, r.worktree);
            if (r.usage) applyUsage(project, r.usage);
          }}
          onRemove={(wt) => startRemoveWorktree(project, wt)}
          toast={toast}
        />
      )}
      {wizard !== null && project !== null && (
        <Wizard
          key={`${project}-${wizard.branch ?? 'new'}`}
          project={project}
          info={info}
          initialBranch={wizard.branch}
          onClose={() => setWizard(null)}
          onSubmit={(payload) => startCreateWorktree(project, payload)}
        />
      )}
      {formationWizardOpen && project !== null && (
        <FormationWizard
          project={project}
          info={info}
          existingWorktrees={worktrees}
          onClose={() => setFormationWizardOpen(false)}
          onSubmit={(input) => startSetupFormation(project, input)}
        />
      )}
      <LogDialog open={logOpen} onOpenChange={setLogOpen} toast={toast} />
      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-md border bg-primary px-4 py-2 text-sm text-primary-foreground shadow-lg" role="status" data-testid="toast">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

/** 1 回目のクリックを、ダブルクリックにならないと分かるまで待つ時間（ミリ秒） */
const DOUBLE_CLICK_WAIT_MS = 250;

/**
 * Worktree のカード。クリックで詳細の引き出しを開き、ダブルクリックでエディタで開く（Shift を押すと新しいウィンドウ。FR-090）。
 * ダブルクリックのときに引き出しが一瞬開かないよう、1 回目のクリックは少し待ってから扱う。キーボード（detail が 0）はすぐ開く
 */
function WorktreeCard({
  wt,
  active,
  removing,
  onClick,
  onOpen,
  usage,
}: {
  wt: WorktreeInfo;
  active: boolean;
  removing?: boolean;
  onClick: () => void;
  onOpen: (newWindow: boolean) => void;
  usage: ReactNode;
}) {
  const pending = useRef<number | undefined>(undefined);
  const cancel = () => {
    if (pending.current !== undefined) window.clearTimeout(pending.current);
    pending.current = undefined;
  };
  useEffect(() => cancel, []);
  return (
    <button
      type="button"
      disabled={removing}
      onClick={(e) => {
        cancel();
        if (e.detail === 0) onClick();
        else if (e.detail === 1) pending.current = window.setTimeout(onClick, DOUBLE_CLICK_WAIT_MS);
      }}
      onDoubleClick={(e) => {
        cancel();
        if (!wt.missing) onOpen(e.shiftKey);
      }}
      // ダブルクリック・Shift+クリックで文字が選択されないようにする
      onMouseDown={(e) => {
        if (e.detail > 1 || e.shiftKey) e.preventDefault();
      }}
      title="ダブルクリックでこのウィンドウに開く（Shift+ダブルクリックで新しいウィンドウ）"
      className={cn(
        'flex min-w-0 flex-1 flex-col gap-2.5 rounded-lg border bg-card p-3.5 text-left shadow-sm transition hover:border-ring/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60',
        active && 'border-ring ring-2 ring-ring/30',
      )}
      data-testid={`card-${wt.name}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm font-semibold">{wt.name}</div>
          <div className="flex items-center gap-1 truncate font-mono text-xs text-muted-foreground">
            <GitBranch className="size-3 shrink-0" />
            {wt.branch ?? wt.head.slice(0, 8)}
          </div>
        </div>
        {removing ? (
          <Badge variant="accent" className="shrink-0 gap-1 text-[11px]">
            <LoaderCircle className="size-3 animate-spin" />
            削除中…
          </Badge>
        ) : (
          <StatusDot id={wt.meta.status} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {wt.meta.role && (
          <Badge variant="accent" className="bg-primary/10 font-mono text-[11px] text-primary" data-testid={`card-role-${wt.name}`}>
            {wt.meta.role}
          </Badge>
        )}
        <AgentBadge id={wt.meta.assignee} />
        {wt.meta.task && (
          <Badge variant="accent" className="font-mono">
            {wt.meta.task}
          </Badge>
        )}
        {wt.meta.environment === 'remote' && <Badge>remote</Badge>}
      </div>
      {wt.branch && usage}
      <div className="flex flex-wrap gap-1" data-testid="card-sparse">
        {wt.sparse ? (
          wt.sparse.map((d) => (
            <Badge key={d} className="max-w-full truncate font-mono text-[11px] font-normal">
              {d}/
            </Badge>
          ))
        ) : (
          <Badge className="text-[11px] font-normal">全体</Badge>
        )}
      </div>
      {wt.meta.note && <p className="line-clamp-2 text-xs text-muted-foreground">{wt.meta.note}</p>}
      <div className="flex items-center gap-3 border-t pt-2 text-xs text-muted-foreground">
        <span className={wt.dirty ? 'font-medium text-amber-700' : ''} data-testid="card-dirty">
          ● {wt.dirty} 変更
        </span>
        <span>↑ {wt.ahead ?? '—'}</span>
        {(wt.behind ?? 0) > 0 && (
          <span className={wt.ahead ? 'font-medium text-amber-700' : 'font-medium text-accent-foreground'} data-testid="card-behind">
            ↓ {wt.behind}
            {wt.ahead ? '（分岐）' : ''}
          </span>
        )}
        {/* Kumie の外でフォルダや .git が消された Worktree は、何が起きているかを示す（詳細は引き出しで片付ける） */}
        <span className={cn('ml-auto', (wt.missing || wt.error) && 'font-medium text-amber-700')} title={wt.error} data-testid="card-state">
          {wt.error ? '状態を読めません' : wt.missing ? 'フォルダなし' : timeAgo(wt.lastUpdatedAt)}
        </span>
      </div>
    </button>
  );
}

// カードはボタンなので、割り当てボタンは入れ子にせずカードの下に置く
function AssigneeSuggestion({ name, agent, onAssign }: { name: string; agent: string; onAssign: (name: string, agent: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-dashed bg-card px-3 py-1.5" data-testid={`suggest-${name}`}>
      <span className="truncate text-xs text-muted-foreground">{agentOf(agent).label}（推測）</span>
      <Button
        size="sm"
        variant="outline"
        className="h-7 shrink-0 text-xs"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onAssign(name, agent);
          setBusy(false);
        }}
      >
        割り当てる
      </Button>
    </div>
  );
}

/** 作業環境の欄の見出し（枝が透けて見えるので、文字の後ろだけ白地にする） */
function EnvHeading({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="relative z-[2] mb-3 flex flex-wrap items-center gap-2">
      <h2 className="rounded bg-background px-1 text-sm font-semibold text-primary">{title}</h2>
      <span className="rounded bg-background px-1 text-xs text-muted-foreground">{sub}</span>
      <span className="ml-auto flex gap-2">{children}</span>
    </div>
  );
}

function Placeholder({ children }: { children: ReactNode }) {
  return <p className="relative z-[2] self-start rounded bg-background px-1 text-sm text-muted-foreground">{children}</p>;
}

function LoadingPlaceholder() {
  return (
    <p className="relative z-[2] flex items-center gap-1.5 self-start rounded bg-background px-1 text-sm text-muted-foreground">
      <LoaderCircle className="size-3.5 animate-spin" />
      読み込み中…
    </p>
  );
}

const ADD_PROJECT = '__add';

/** 上部（DTP-UI-001）: ロゴ、プロジェクトの切り替え、作業主体のフィルター、版の表記 */
function TopBar(props: {
  projects: ProjectEntry[];
  project: number | null;
  info: ProjectInfo | null;
  version: string;
  setProject: (id: number) => void;
  setProjects: (p: ProjectEntry[]) => void;
  onOpenWizard: () => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  onOpenLog: () => void;
  toast: (m: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [dir, setDir] = useState('');
  const [url, setUrl] = useState('');
  const [createWorktree, setCreateWorktree] = useState(false);
  const [busy, setBusy] = useState(false);
  const logs = useSyncExternalStore(subscribeLogs, getLogsSnapshot, getLogsSnapshot);
  const errorCount = useMemo(() => logs.filter((e) => e.status === 'error').length, [logs]);
  const pendingCount = useMemo(() => logs.filter((e) => e.status === 'pending' && !e.polling).length, [logs]);
  const closeAdd = () => {
    setAdding(false);
    setDir('');
    setUrl('');
    setCreateWorktree(false);
  };
  const add = async () => {
    setBusy(true);
    try {
      // URL があればクローンして初期化、なければ既存のプロジェクトを登録する
      const res = url.trim() ? await api.initProject(dir.trim(), url.trim()) : await api.addProject(dir.trim());
      props.setProjects(res.projects);
      const added = res.project ?? res.projects[res.projects.length - 1];
      if (added) props.setProject(added.id);
      const shouldOpenWizard = createWorktree && !!added;
      closeAdd();
      if (shouldOpenWizard) props.onOpenWizard();
      else if (added) void api.openProject(added.id).catch(() => undefined);
    } catch (e) {
      props.toast(`追加できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background px-4 py-2.5">
      <div className="flex items-center gap-2">
        <img src="./favicon.svg" alt="" className="size-7" />
        <span className="text-lg font-semibold tracking-wide text-primary">Kumie</span>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <NativeSelect
          aria-label="プロジェクトの切り替え"
          className="h-8 w-56 text-sm"
          value={props.project ?? ''}
          onChange={(e) => {
            if (e.target.value === ADD_PROJECT) {
              setAdding(true);
              return;
            }
            const id = Number(e.target.value);
            props.setProject(id);
            void api.openProject(id).catch(() => undefined);
          }}
          data-testid="project-select"
        >
          {props.project === null && <option value="">プロジェクトを選択</option>}
          {props.projects
            .filter((p) => p.exists || p.id === props.project)
            .map((p) => (
              <option key={p.id} value={p.id} disabled={!p.exists} title={p.root}>
                {p.name}
              </option>
            ))}
          <option value={ADD_PROJECT}>＋ リポジトリを追加…</option>
        </NativeSelect>
        <span className="hidden max-w-72 truncate font-mono text-xs text-muted-foreground xl:inline" data-testid="project-root">
          {props.info?.remoteUrl ?? props.info?.root ?? ''}
        </span>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="作業主体のフィルター">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={props.filter === id}
            onClick={() => props.setFilter(id)}
            className={cn(
              'rounded-full border px-3 py-0.5 text-xs font-medium transition-colors',
              props.filter === id ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground hover:bg-muted',
            )}
            data-testid={`filter-${id}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="ml-auto flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          className={cn('h-7 gap-1.5 px-2.5 text-xs', errorCount > 0 && 'border-destructive/50 text-destructive hover:text-destructive')}
          onClick={props.onOpenLog}
          data-testid="open-log"
        >
          {pendingCount > 0 ? <LoaderCircle className="size-3.5 animate-spin" /> : <ScrollText className="size-3.5" />}
          ログ
          {errorCount > 0 && (
            <span className="rounded-full bg-destructive px-1.5 py-0.2 font-mono text-[10px] leading-tight text-destructive-foreground" data-testid="log-error-count">
              {errorCount}
            </span>
          )}
        </Button>
        <p className="font-mono text-[11px] text-muted-foreground" data-testid="app-version">
          Kumie {props.version}
        </p>
      </div>
      <Dialog open={adding} onOpenChange={(open) => !busy && (open ? setAdding(true) : closeAdd())}>
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>リポジトリを追加</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 px-5 py-4">
            <Input placeholder="プロジェクトのフォルダ（絶対パス）" value={dir} onChange={(e) => setDir(e.target.value)} data-testid="add-repo-dir" />
            <Input placeholder="クローンする URL（既存なら空）" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="add-repo-url" />
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={createWorktree} onCheckedChange={(v) => setCreateWorktree(v === true)} data-testid="add-repo-create-worktree" />
              <span>追加後に Worktree を作成する（New Worktree を開く）</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={closeAdd}>
              やめる
            </Button>
            <Button disabled={busy || !dir.trim()} onClick={add} data-testid="add-repo-submit">
              {busy ? '処理中…' : '追加'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}

function EmptyState({ error }: { error: string }) {
  return (
    <div className="m-auto max-w-md p-8 text-center text-muted-foreground">
      {error && (
        <Alert variant="error" className="mb-4 text-left">
          {error}
        </Alert>
      )}
      <p className="mb-2 text-lg font-medium text-foreground">プロジェクトがありません</p>
      <p className="text-sm">
        上部のプロジェクトの切り替えにある「リポジトリを追加」から URL を指定するか、ターミナルで <code className="rounded bg-muted px-1 font-mono text-accent-foreground">kumie clone &lt;url&gt;</code> を実行してください。
      </p>
    </div>
  );
}

function OrphanView({ project, onBack, toast }: { project: number; onBack: () => void; toast: (m: string) => void }) {
  const [branches, setBranches] = useState<OrphanBranch[] | null>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [file, setFile] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.orphans(project).then(setBranches, () => setBranches([]));
  }, [project]);
  useEffect(() => {
    setDeleting(null);
    if (branch) api.orphanFiles(project, branch).then(setFiles, () => setFiles([]));
    else setFiles([]);
  }, [project, branch]);
  useEffect(() => {
    if (branch && file)
      api.orphanShow(project, branch, file).then(
        (r) => setText(r.text),
        (e: Error) => setText(e.message),
      );
  }, [project, branch, file]);

  const confirmDelete = async () => {
    if (!branch || !deleting) return;
    const target = deleting;
    setBusy(true);
    try {
      await api.remoteBoardDelete(project, branch, target);
      setDeleting(null);
      const next = await api.orphanFiles(project, branch).catch(() => []);
      setFiles(next);
      if (file === target) {
        setFile(null);
        setText('');
      }
      toast(`${branch} から ${target} を削除して push しました`);
    } catch (e) {
      toast(`削除できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const item = (active: boolean) => cn('min-w-0 flex-1 truncate rounded px-2 py-1 text-left font-mono', active ? 'bg-accent text-accent-foreground' : 'hover:bg-muted');
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-testid="orphan-view">
      <header className="flex items-center gap-3 border-b px-6 py-3">
        <Button variant="outline" size="sm" onClick={onBack} aria-label="← Worktrees">
          <ArrowLeft />
          Worktrees
        </Button>
        <h1 className="font-semibold text-primary">Orphan ブランチ</h1>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[220px_240px_minmax(0,1fr)]">
        <ul className="overflow-auto border-r p-2 text-sm">
          {branches?.map((b) => (
            <li key={b.branch} className="flex items-center">
              <button
                type="button"
                onClick={() => {
                  setBranch(b.branch);
                  setFile(null);
                  setText('');
                }}
                className={item(branch === b.branch)}
              >
                {b.branch}
              </button>
            </li>
          ))}
          {branches?.length === 0 && <li className="p-2 text-xs text-muted-foreground">Orphan ブランチはありません。</li>}
        </ul>
        <ul className="overflow-auto border-r p-2 text-xs">
          {files.map((f) => (
            <li key={f} className="flex items-center gap-1">
              <button type="button" onClick={() => setFile(f)} className={item(file === f)}>
                {f}
              </button>
              {!f.startsWith('.kumie/') && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                  disabled={busy}
                  aria-label={`${f} を削除`}
                  title={`${f} を削除`}
                  data-testid={`orphan-delete-${f}`}
                  onClick={() => setDeleting(f)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="overflow-auto p-4" data-testid="orphan-content">
          {file ? (
            /\.(md|markdown)$/i.test(file) ? (
              <Markdown text={text} />
            ) : (
              <pre className="whitespace-pre-wrap font-mono text-xs">{text}</pre>
            )
          ) : (
            <p className="text-sm text-muted-foreground">ファイルを選択してください。</p>
          )}
        </div>
      </div>
      {deleting && branch && (
        <Dialog open onOpenChange={(open) => !open && !busy && setDeleting(null)}>
          <DialogContent className={cn('max-w-md', busy && '[&>button]:hidden')} data-testid="orphan-delete-dialog">
            <DialogHeader>
              <DialogTitle>{busy ? `${deleting} を削除しています` : `${deleting} を削除しますか？`}</DialogTitle>
              <DialogDescription>
                {busy ? '終わるまでお待ちください。' : `origin / ${branch} から ${deleting} を削除して push します。`}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>
                やめる
              </Button>
              <Button variant="destructive" disabled={busy} onClick={confirmDelete} data-testid="orphan-delete-ok">
                {busy && <LoaderCircle className="animate-spin" />}
                {busy ? '削除中…' : '削除する'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
