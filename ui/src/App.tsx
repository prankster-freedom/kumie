import { ArrowLeft, CloudUpload, GitBranch, GitFork, MessagesSquare, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, type BoardSource, type OrphanBranch, type ProjectEntry, type ProjectInfo, type RemoteWork, type WorktreeInfo } from './api';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Alert, Card } from './components/ui/card';
import { Input } from './components/ui/input';
import { Inspector, type Tab } from './Inspector';
import { cn } from './lib/utils';
import { Wizard } from './Wizard';
import { AgentBadge, Markdown, SectionTitle, StatusDot, agentOf, timeAgo } from './util';

// 3 ペインのダッシュボード（FR-050）。

type Filter = 'all' | 'human' | 'claude-code' | 'antigravity' | 'copilot' | 'remote';
const FILTERS: [Filter, string][] = [
  ['all', 'すべて'],
  ['human', '自分の作業'],
  ['claude-code', 'Claude Code'],
  ['antigravity', 'Antigravity'],
  ['copilot', 'GitHub Copilot'],
  ['remote', 'リモート作業'],
];
const POLL_MS = 5000;

export function App() {
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [project, setProject] = useState<number | null>(null);
  const [version, setVersion] = useState('');
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [remote, setRemote] = useState<RemoteWork[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [tab, setTab] = useState<Tab>('sparse');
  const [boardSource, setBoardSource] = useState<BoardSource>('local');
  const [view, setView] = useState<'worktrees' | 'orphans'>('worktrees');
  const [wizard, setWizard] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [loadError, setLoadError] = useState('');

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg((cur) => (cur === m ? '' : cur)), 3500);
  }, []);

  // 起動時: 版の表記と、開くプロジェクト（`kumie ui` の指定 → 登録済みの先頭）を決める（FR-053）
  useEffect(() => {
    Promise.all([api.appInfo(), api.projects()]).then(
      ([app, list]) => {
        setVersion(app.version);
        setProjects(list);
        const initial = list.find((p) => p.id === app.initialProject && p.exists) ?? list.find((p) => p.exists);
        setProject((p) => p ?? initial?.id ?? null);
      },
      (e: Error) => setLoadError(e.message),
    );
  }, []);

  const reload = useCallback(async () => {
    if (project === null) return;
    try {
      const [w, r] = await Promise.all([api.worktrees(project), api.remote(project)]);
      setWorktrees(w);
      setRemote(r);
      setLoadError('');
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [project]);

  useEffect(() => {
    if (project === null) return;
    setInfo(null);
    api.info(project).then(setInfo, () => undefined);
    reload();
    const t = window.setInterval(reload, POLL_MS);
    return () => window.clearInterval(t);
  }, [project, reload]);

  // 一覧を取り直してから選択を移す。削除中の表示を、カードが消えるまで保つため
  const onChanged = async (selectName?: string | null) => {
    await reload();
    if (selectName !== undefined) setSelected(selectName);
  };

  // 提案された担当を、利用者の操作で保存する（FR-035・FR-050）
  const assignSuggested = async (name: string, agent: string) => {
    if (project === null) return;
    try {
      await api.assign(project, name, { assignee: agent });
      toast(`担当を割り当てました: ${agentOf(agent).label}`);
      reload();
    } catch (e) {
      toast(`割り当てできません: ${(e as Error).message}`);
    }
  };

  const shown = worktrees.filter((w) => (filter === 'all' ? true : filter === 'remote' ? w.meta.environment === 'remote' : w.meta.assignee === filter));
  const shownRemote = remote.filter((r) => filter === 'all' || filter === 'remote' || r.agent === filter);
  const current = worktrees.find((w) => w.name === selected) ?? null;

  return (
    <div className="grid h-full grid-cols-[240px_minmax(0,1fr)_minmax(360px,440px)]">
      <Sidebar
        projects={projects}
        project={project}
        version={version}
        setProject={(id) => {
          setProject(id);
          setSelected(null);
          setView('worktrees');
        }}
        setProjects={setProjects}
        filter={filter}
        setFilter={setFilter}
        openBoard={(s) => {
          setBoardSource(s);
          setTab('board');
        }}
        openOrphans={() => setView('orphans')}
        toast={toast}
      />
      <main className="flex min-h-0 min-w-0 flex-col bg-muted/40">
        {project === null ? (
          <EmptyState error={loadError} />
        ) : view === 'orphans' ? (
          <OrphanView project={project} onBack={() => setView('worktrees')} />
        ) : (
          <>
            <header className="flex items-center justify-between gap-3 border-b bg-background px-6 py-3">
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold text-primary" data-testid="project-title">
                  {projects.find((p) => p.id === project)?.name}
                </h1>
                <p className="truncate font-mono text-xs text-muted-foreground">{info?.remoteUrl ?? info?.root ?? ''}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      await api.fetch(project);
                      toast('フェッチしました');
                      reload();
                    } catch (e) {
                      toast(`フェッチできません: ${(e as Error).message}`);
                    }
                  }}
                >
                  <RefreshCw />
                  Fetch
                </Button>
                <Button onClick={() => setWizard(true)} data-testid="new-worktree">
                  <Plus />
                  New Worktree
                </Button>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-auto px-6 py-5">
              {loadError && (
                <Alert variant="error" className="mb-3">
                  {loadError}
                </Alert>
              )}
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]" data-testid="worktree-list">
                {shown.map((w) => (
                  <div key={w.path} className="flex min-w-0 flex-col">
                    <WorktreeCard wt={w} active={w.name === selected} onClick={() => setSelected(w.name)} />
                    {w.suggestedAssignee && <AssigneeSuggestion name={w.name} agent={w.suggestedAssignee} onAssign={assignSuggested} />}
                  </div>
                ))}
              </div>
              {shown.length === 0 && <p className="text-sm text-muted-foreground">表示する Worktree はありません。「New Worktree」で作成します。</p>}
              {shownRemote.length > 0 && (
                <section className="mt-8" data-testid="remote-section">
                  <SectionTitle className="px-0">Worktree に紐づいていないリモートブランチ</SectionTitle>
                  <Card className="divide-y border-dashed shadow-none">
                    {shownRemote.map((r) => (
                      <div key={r.branch} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid="remote-row">
                        <span className="min-w-0 flex-1 truncate font-mono" data-testid="remote-branch">
                          {r.branch}
                        </span>
                        {r.agent && (
                          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                            推測
                            <AgentBadge id={r.agent} />
                          </span>
                        )}
                        <span className="hidden min-w-0 max-w-[40%] truncate text-xs text-muted-foreground lg:block">{r.subject}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(r.lastCommitAt)}</span>
                      </div>
                    ))}
                  </Card>
                </section>
              )}
            </div>
          </>
        )}
      </main>
      {project !== null ? (
        <Inspector
          project={project}
          wt={current}
          tab={tab}
          setTab={setTab}
          boardSource={boardSource}
          setBoardSource={setBoardSource}
          onChanged={onChanged}
          toast={toast}
        />
      ) : (
        <aside className="border-l bg-background" />
      )}
      {wizard && project !== null && (
        <Wizard
          project={project}
          info={info}
          onClose={() => setWizard(false)}
          onCreated={(name) => {
            setWizard(false);
            setSelected(name);
            toast(`作成しました: ${name}`);
            reload();
          }}
        />
      )}
      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-md border bg-primary px-4 py-2 text-sm text-primary-foreground shadow-lg" role="status" data-testid="toast">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

function WorktreeCard({ wt, active, onClick }: { wt: WorktreeInfo; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-w-0 flex-1 flex-col gap-2.5 rounded-lg border bg-card p-3.5 text-left shadow-sm transition hover:border-ring/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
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
        <StatusDot id={wt.meta.status} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AgentBadge id={wt.meta.assignee} />
        {wt.meta.task && (
          <Badge variant="accent" className="font-mono">
            {wt.meta.task}
          </Badge>
        )}
        {wt.meta.environment === 'remote' && <Badge>remote</Badge>}
      </div>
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
        <span className="ml-auto">{wt.missing ? 'フォルダなし' : timeAgo(wt.lastUpdatedAt)}</span>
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

function Sidebar(props: {
  projects: ProjectEntry[];
  project: number | null;
  version: string;
  setProject: (id: number) => void;
  setProjects: (p: ProjectEntry[]) => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  openBoard: (source: BoardSource) => void;
  openOrphans: () => void;
  toast: (m: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [dir, setDir] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      // URL があればクローンして初期化、なければ既存のプロジェクトを登録する
      const list = url.trim() ? await api.initProject(dir.trim(), url.trim()) : await api.addProject(dir.trim());
      props.setProjects(list);
      const added = list[list.length - 1];
      if (added) props.setProject(added.id);
      setAdding(false);
      setDir('');
      setUrl('');
    } catch (e) {
      props.toast(`追加できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const item = (active: boolean) => cn('w-full truncate rounded-md px-2 py-1.5 text-left text-sm transition-colors', active ? 'bg-accent font-medium text-accent-foreground' : 'text-foreground hover:bg-muted');
  return (
    <nav className="flex min-h-0 flex-col gap-6 overflow-auto border-r bg-sidebar px-3 py-4">
      <div className="flex items-center gap-2 px-2">
        <img src="./favicon.svg" alt="" className="size-7" />
        <span className="text-lg font-semibold tracking-wide text-primary">Kumie</span>
      </div>
      <section>
        <SectionTitle>Repositories</SectionTitle>
        <ul className="grid gap-0.5" data-testid="project-list">
          {props.projects.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={!p.exists} onClick={() => props.setProject(p.id)} title={p.root} className={cn(item(props.project === p.id), 'disabled:opacity-40')}>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
        {adding ? (
          <div className="mt-2 grid gap-1.5 px-1">
            <Input placeholder="プロジェクトのフォルダ（絶対パス）" value={dir} onChange={(e) => setDir(e.target.value)} />
            <Input placeholder="クローンする URL（既存なら空）" value={url} onChange={(e) => setUrl(e.target.value)} />
            <div className="flex gap-1.5">
              <Button size="sm" disabled={busy || !dir.trim()} onClick={add}>
                {busy ? '処理中…' : '追加'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                やめる
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="link" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => setAdding(true)}>
            <Plus />
            リポジトリを追加
          </Button>
        )}
      </section>
      <section>
        <SectionTitle>Filter</SectionTitle>
        <ul className="grid gap-0.5">
          {FILTERS.map(([id, label]) => (
            <li key={id}>
              <button type="button" onClick={() => props.setFilter(id)} className={item(props.filter === id)} data-testid={`filter-${id}`}>
                {label}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <SectionTitle>Shared Airspace</SectionTitle>
        <ul className="grid gap-0.5">
          <li>
            <button type="button" className={cn(item(false), 'flex items-center gap-2')} onClick={() => props.openBoard('local')} data-testid="open-board-local">
              <MessagesSquare className="size-4 text-accent-foreground" />
              ローカルホワイトボード
            </button>
          </li>
          <li>
            <button type="button" className={cn(item(false), 'flex items-center gap-2')} onClick={() => props.openBoard('remote')} data-testid="open-board-remote">
              <CloudUpload className="size-4 text-accent-foreground" />
              リモートホワイトボード
            </button>
          </li>
          <li>
            <button type="button" className={cn(item(false), 'flex items-center gap-2')} onClick={props.openOrphans} data-testid="open-orphans">
              <GitFork className="size-4 text-accent-foreground" />
              Orphan ブランチ
            </button>
          </li>
        </ul>
      </section>
      <p className="mt-auto px-2 font-mono text-[11px] text-muted-foreground" data-testid="app-version">
        Kumie {props.version}
      </p>
    </nav>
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
        左の「リポジトリを追加」から URL を指定するか、ターミナルで <code className="rounded bg-muted px-1 font-mono text-accent-foreground">kumie init &lt;url&gt;</code> を実行してください。
      </p>
    </div>
  );
}

function OrphanView({ project, onBack }: { project: number; onBack: () => void }) {
  const [branches, setBranches] = useState<OrphanBranch[] | null>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [file, setFile] = useState<string | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    api.orphans(project).then(setBranches, () => setBranches([]));
  }, [project]);
  useEffect(() => {
    if (branch) api.orphanFiles(project, branch).then(setFiles, () => setFiles([]));
  }, [project, branch]);
  useEffect(() => {
    if (branch && file)
      api.orphanShow(project, branch, file).then(
        (r) => setText(r.text),
        (e: Error) => setText(e.message),
      );
  }, [project, branch, file]);
  const item = (active: boolean) => cn('w-full truncate rounded px-2 py-1 text-left font-mono', active ? 'bg-accent text-accent-foreground' : 'hover:bg-muted');
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-testid="orphan-view">
      <header className="flex items-center gap-3 border-b px-6 py-3">
        <Button variant="outline" size="sm" onClick={onBack} aria-label="← Worktrees">
          <ArrowLeft />
          Worktrees
        </Button>
        <h1 className="font-semibold text-primary">Orphan ブランチ（読み取り専用）</h1>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[220px_220px_minmax(0,1fr)]">
        <ul className="overflow-auto border-r p-2 text-sm">
          {branches?.map((b) => (
            <li key={b.branch}>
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
            <li key={f}>
              <button type="button" onClick={() => setFile(f)} className={item(file === f)}>
                {f}
              </button>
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
    </div>
  );
}
