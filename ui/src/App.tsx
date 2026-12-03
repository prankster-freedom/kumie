import { useCallback, useEffect, useState } from 'react';
import { api, type OrphanBranch, type ProjectEntry, type ProjectInfo, type RemoteWork, type WorktreeInfo } from './api';
import { Inspector } from './Inspector';
import { Wizard } from './Wizard';
import { AgentBadge, Button, Markdown, StatusDot, inputCls, timeAgo } from './util';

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
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [remote, setRemote] = useState<RemoteWork[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [tab, setTab] = useState<'sparse' | 'agent' | 'board'>('sparse');
  const [view, setView] = useState<'worktrees' | 'orphans'>('worktrees');
  const [wizard, setWizard] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [loadError, setLoadError] = useState('');

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg((cur) => (cur === m ? '' : cur)), 3500);
  }, []);

  useEffect(() => {
    api.projects().then((list) => {
      setProjects(list);
      setProject((p) => p ?? list.find((x) => x.exists)?.id ?? null);
    }, (e: Error) => setLoadError(e.message));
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

  const onChanged = (selectName?: string | null) => {
    if (selectName !== undefined) setSelected(selectName);
    reload();
  };

  const shown = worktrees.filter((w) =>
    filter === 'all' ? true : filter === 'remote' ? w.meta.environment === 'remote' : w.meta.assignee === filter,
  );
  const shownRemote = remote.filter((r) => filter === 'all' || filter === 'remote' || r.agent === filter);
  const current = worktrees.find((w) => w.name === selected) ?? null;

  return (
    <div className="grid h-full grid-cols-[230px_minmax(0,1fr)_minmax(340px,420px)]">
      <Sidebar
        projects={projects}
        project={project}
        setProject={(id) => {
          setProject(id);
          setSelected(null);
          setView('worktrees');
        }}
        setProjects={setProjects}
        filter={filter}
        setFilter={setFilter}
        openBoard={() => setTab('board')}
        openOrphans={() => setView('orphans')}
        toast={toast}
      />
      <main className="flex min-h-0 min-w-0 flex-col">
        {project === null ? (
          <EmptyState />
        ) : view === 'orphans' ? (
          <OrphanView project={project} onBack={() => setView('worktrees')} />
        ) : (
          <>
            <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="min-w-0">
                <h1 className="truncate font-semibold" data-testid="project-title">{projects.find((p) => p.id === project)?.name}</h1>
                <p className="truncate font-mono text-xs text-ink-dim">{info?.remoteUrl ?? info?.root ?? ''}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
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
                  Fetch
                </Button>
                <Button variant="primary" onClick={() => setWizard(true)} data-testid="new-worktree">
                  + New Worktree
                </Button>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
              {loadError && <p className="mb-3 rounded-md border border-[#ff7b7b66] p-2 text-xs text-[#ff9b9b]">{loadError}</p>}
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]" data-testid="worktree-list">
                {shown.map((w) => (
                  <WorktreeCard key={w.path} wt={w} active={w.name === selected} onClick={() => setSelected(w.name)} />
                ))}
              </div>
              {shown.length === 0 && <p className="text-ink-dim">表示する Worktree はありません。「+ New Worktree」で作成します。</p>}
              {shownRemote.length > 0 && (
                <section className="mt-8" data-testid="remote-section">
                  <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-dim">REMOTE WORKTREES（ブランチ名から推測）</h2>
                  <ul className="divide-y divide-line rounded-lg border border-dashed border-line">
                    {shownRemote.map((r) => (
                      <li key={r.branch} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <AgentBadge id={r.agent} />
                        <span className="min-w-0 flex-1 truncate font-mono">{r.branch}</span>
                        <span className="hidden min-w-0 max-w-[40%] truncate text-xs text-ink-dim lg:block">{r.subject}</span>
                        <span className="shrink-0 text-xs text-ink-dim">{timeAgo(r.lastCommitAt)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </>
        )}
      </main>
      {project !== null ? (
        <Inspector project={project} wt={current} tab={tab} setTab={setTab} onChanged={onChanged} toast={toast} />
      ) : (
        <aside className="border-l border-line bg-panel" />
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
        <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-md border border-cyan-dim bg-panel-2 px-4 py-2 text-sm shadow-lg" role="status" data-testid="toast">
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
      className={`flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-left transition ${active ? 'border-cyan bg-panel-2' : 'border-line bg-panel hover:border-cyan-dim'}`}
      data-testid={`card-${wt.name}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm font-semibold">{wt.name}</div>
          <div className="truncate font-mono text-xs text-ink-dim">⎇ {wt.branch ?? wt.head.slice(0, 8)}</div>
        </div>
        <StatusDot id={wt.meta.status} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AgentBadge id={wt.meta.assignee} />
        {wt.meta.task && <span className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-xs text-cyan">{wt.meta.task}</span>}
        {wt.meta.environment === 'remote' && <span className="text-xs text-ink-dim">remote</span>}
      </div>
      <div className="flex flex-wrap gap-1" data-testid="card-sparse">
        {wt.sparse ? (
          wt.sparse.map((d) => (
            <span key={d} className="max-w-full truncate rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-dim">
              {d}/
            </span>
          ))
        ) : (
          <span className="rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-dim">全体</span>
        )}
      </div>
      {wt.meta.note && <p className="line-clamp-2 text-xs text-ink-dim">{wt.meta.note}</p>}
      <div className="flex items-center gap-3 border-t border-line pt-2 text-xs text-ink-dim">
        <span className={wt.dirty ? 'text-[#f5d76e]' : ''} data-testid="card-dirty">● {wt.dirty} 変更</span>
        <span>↑ {wt.ahead ?? '—'}</span>
        <span className="ml-auto">{wt.missing ? 'フォルダなし' : timeAgo(wt.lastUpdatedAt)}</span>
      </div>
    </button>
  );
}

function Sidebar(props: {
  projects: ProjectEntry[];
  project: number | null;
  setProject: (id: number) => void;
  setProjects: (p: ProjectEntry[]) => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  openBoard: () => void;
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
      const list = await api.addProject(dir.trim(), url.trim() || undefined);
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
  return (
    <nav className="flex min-h-0 flex-col gap-5 overflow-auto border-r border-line bg-panel px-3 py-4">
      <div className="flex items-center gap-2 px-1">
        <img src="./favicon.svg" alt="" className="h-7 w-7" />
        <span className="text-lg font-semibold tracking-wide">Soratree</span>
      </div>
      <section>
        <h2 className="mb-1.5 px-1 text-[11px] font-semibold tracking-wider text-ink-dim">REPOSITORIES</h2>
        <ul className="grid gap-0.5" data-testid="project-list">
          {props.projects.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={!p.exists}
                onClick={() => props.setProject(p.id)}
                title={p.root}
                className={`w-full truncate rounded-md px-2 py-1.5 text-left text-sm ${props.project === p.id ? 'bg-panel-2 text-cyan' : 'hover:bg-panel-2'} disabled:opacity-40`}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
        {adding ? (
          <div className="mt-2 grid gap-1.5">
            <input className={inputCls} placeholder="プロジェクトのフォルダ（絶対パス）" value={dir} onChange={(e) => setDir(e.target.value)} />
            <input className={inputCls} placeholder="クローンする URL（既存なら空）" value={url} onChange={(e) => setUrl(e.target.value)} />
            <div className="flex gap-1.5">
              <Button variant="primary" disabled={busy || !dir.trim()} onClick={add}>
                {busy ? '処理中…' : '追加'}
              </Button>
              <Button onClick={() => setAdding(false)}>やめる</Button>
            </div>
          </div>
        ) : (
          <button type="button" className="mt-1 px-2 text-xs text-ink-dim hover:text-cyan" onClick={() => setAdding(true)}>
            + リポジトリを追加
          </button>
        )}
      </section>
      <section>
        <h2 className="mb-1.5 px-1 text-[11px] font-semibold tracking-wider text-ink-dim">FILTER</h2>
        <ul className="grid gap-0.5">
          {FILTERS.map(([id, label]) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => props.setFilter(id)}
                className={`w-full rounded-md px-2 py-1 text-left text-sm ${props.filter === id ? 'bg-panel-2 text-cyan' : 'text-ink-dim hover:text-ink'}`}
                data-testid={`filter-${id}`}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-1.5 px-1 text-[11px] font-semibold tracking-wider text-ink-dim">SHARED AIRSPACE</h2>
        <ul className="grid gap-0.5 text-sm">
          <li>
            <button type="button" className="w-full rounded-md px-2 py-1 text-left hover:bg-panel-2" onClick={props.openBoard} data-testid="open-board">
              .shared-board
            </button>
          </li>
          <li>
            <button type="button" className="w-full rounded-md px-2 py-1 text-left hover:bg-panel-2" onClick={props.openOrphans} data-testid="open-orphans">
              Orphan ブランチ
            </button>
          </li>
        </ul>
      </section>
    </nav>
  );
}

function EmptyState() {
  return (
    <div className="m-auto max-w-md p-8 text-center text-ink-dim">
      <p className="mb-2 text-lg text-ink">プロジェクトがありません</p>
      <p className="text-sm">
        左の「+ リポジトリを追加」から URL を指定するか、ターミナルで <code className="font-mono text-cyan">soratree init &lt;url&gt;</code> を実行してください。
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
    if (branch && file) api.orphanShow(project, branch, file).then((r) => setText(r.text), (e: Error) => setText(e.message));
  }, [project, branch, file]);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="orphan-view">
      <header className="flex items-center gap-3 border-b border-line px-5 py-3">
        <Button onClick={onBack}>← Worktrees</Button>
        <h1 className="font-semibold">Orphan ブランチ（読み取り専用）</h1>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[220px_220px_minmax(0,1fr)]">
        <ul className="overflow-auto border-r border-line p-2 text-sm">
          {branches?.map((b) => (
            <li key={b.branch}>
              <button type="button" onClick={() => { setBranch(b.branch); setFile(null); setText(''); }} className={`w-full truncate rounded px-2 py-1 text-left font-mono ${branch === b.branch ? 'bg-panel-2 text-cyan' : 'hover:bg-panel-2'}`}>
                {b.branch}
              </button>
            </li>
          ))}
          {branches?.length === 0 && <li className="p-2 text-xs text-ink-dim">Orphan ブランチはありません。</li>}
        </ul>
        <ul className="overflow-auto border-r border-line p-2 text-xs">
          {files.map((f) => (
            <li key={f}>
              <button type="button" onClick={() => setFile(f)} className={`w-full truncate rounded px-2 py-1 text-left font-mono ${file === f ? 'bg-panel-2 text-cyan' : 'hover:bg-panel-2'}`}>
                {f}
              </button>
            </li>
          ))}
        </ul>
        <div className="overflow-auto p-4" data-testid="orphan-content">
          {file ? /\.(md|markdown)$/i.test(file) ? <Markdown text={text} /> : <pre className="whitespace-pre-wrap font-mono text-xs">{text}</pre> : <p className="text-ink-dim">ファイルを選択してください。</p>}
        </div>
      </div>
    </div>
  );
}
