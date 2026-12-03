import { useEffect, useState } from 'react';
import { ApiError, api, type TreeInfo, type WorktreeInfo, type WorktreeMeta } from './api';
import { BoardPanel } from './BoardPanel';
import { SparseTree } from './SparseTree';
import { AGENTS, AgentBadge, Button, STATUSES, StatusDot, copyText, inputCls } from './util';

// 右ペイン: インスペクター（FR-050 の右、FR-052）。

type Tab = 'sparse' | 'agent' | 'board';

export function Inspector({
  project,
  wt,
  tab,
  setTab,
  onChanged,
  toast,
}: {
  project: number;
  wt: WorktreeInfo | null;
  tab: Tab;
  setTab: (t: Tab) => void;
  onChanged: (selectName?: string | null) => void;
  toast: (msg: string) => void;
}) {
  const tabs: [Tab, string][] = [
    ['sparse', 'Sparse Checkout'],
    ['agent', 'Agent & Context'],
    ['board', 'Shared Board'],
  ];
  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-line bg-panel" data-testid="inspector">
      <div className="border-b border-line px-4 pt-3">
        <div className="mb-2 min-h-[22px] truncate text-sm">
          {wt ? (
            <span className="font-mono font-semibold" data-testid="inspector-title">{wt.name}</span>
          ) : (
            <span className="text-ink-dim">Worktree を選択してください</span>
          )}
        </div>
        <div className="flex gap-1" role="tablist">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-t-md px-3 py-1.5 text-xs ${tab === id ? 'bg-panel-2 text-cyan' : 'text-ink-dim hover:text-ink'}`}
              data-testid={`tab-${id}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">
        {tab === 'board' ? (
          <BoardPanel project={project} author={wt ? `${wt.meta.assignee ?? 'human'} @ ${wt.name}` : 'human'} toast={toast} />
        ) : !wt ? (
          <p className="text-ink-dim">中央の一覧から Worktree を選ぶと、ここで詳細を編集できます。</p>
        ) : tab === 'sparse' ? (
          <SparseTab key={wt.name + wt.head} project={project} wt={wt} onChanged={onChanged} toast={toast} />
        ) : (
          // メタデータが外から（エージェントの申告などで）変わったらフォームを最新に合わせる
          <AgentTab key={`${wt.name}@${wt.meta.updatedAt ?? ''}`} project={project} wt={wt} onChanged={onChanged} toast={toast} />
        )}
      </div>
    </aside>
  );
}

function SparseTab({ project, wt, onChanged, toast }: { project: number; wt: WorktreeInfo; onChanged: () => void; toast: (m: string) => void }) {
  const [tree, setTree] = useState<TreeInfo | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set(wt.sparse ?? []));
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState<string[] | null>(null);

  useEffect(() => {
    api.tree(project, { worktree: wt.name }).then(setTree, (e: Error) => setError(e.message));
  }, [project, wt.name]);

  const apply = async (dirs: string[], opts: { stash?: boolean; force?: boolean } = {}) => {
    setBusy(true);
    try {
      await api.setSparse(project, wt.name, dirs, opts);
      setDirty(null);
      toast(dirs.length ? `スパース対象を適用しました（${dirs.length} フォルダ）` : '全体のチェックアウトに戻しました');
      onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DIRTY_PATHS') setDirty((e.details as { paths: string[] }).paths);
      else toast(`適用できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const dirs = [...selected].sort();
  const current = (wt.sparse ?? []).slice().sort();
  const changed = JSON.stringify(dirs) !== JSON.stringify(current);

  if (error) return <p className="text-[#ff9b9b]">{error}</p>;
  if (!tree) return <p className="text-ink-dim">ツリーを読み込み中…</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <SparseTree tree={tree} selected={selected} onChange={setSelected} />
      {dirty && (
        <div className="rounded-md border border-[#f5d76e66] bg-[#f5d76e14] p-3 text-xs" data-testid="dirty-warning">
          <p className="mb-1 font-semibold text-[#f5d76e]">対象外になるパスに未コミットの変更があります</p>
          <ul className="mb-2 max-h-28 overflow-auto font-mono">
            {dirty.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy} onClick={() => apply(dirs, { stash: true })} data-testid="apply-stash">
              退避（stash）して適用
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => apply(dirs, { force: true })}>
              そのまま適用
            </Button>
            <Button disabled={busy} onClick={() => setDirty(null)}>
              やめる
            </Button>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button disabled={busy || wt.sparse === null} onClick={() => apply([])}>
          全体に戻す
        </Button>
        <div className="flex gap-2">
          <Button disabled={busy || !changed} onClick={() => setSelected(new Set(wt.sparse ?? []))}>
            元に戻す
          </Button>
          <Button variant="primary" disabled={busy || !changed || dirs.length === 0} onClick={() => apply(dirs)} data-testid="apply-sparse">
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
  toast,
}: {
  project: number;
  wt: WorktreeInfo;
  onChanged: (selectName?: string | null) => void;
  toast: (m: string) => void;
}) {
  const [form, setForm] = useState<WorktreeMeta>({ ...wt.meta });
  const [busy, setBusy] = useState(false);
  const isCustom = !!form.assignee && form.assignee.startsWith('custom:');
  const set = (k: keyof WorktreeMeta, v: string) => setForm({ ...form, [k]: v });

  const save = async () => {
    setBusy(true);
    try {
      await api.assign(project, wt.name, {
        assignee: form.assignee ?? '',
        environment: form.environment ?? '',
        task: form.task ?? '',
        status: form.status ?? '',
        note: form.note ?? '',
      } as WorktreeMeta);
      toast('割り当てを保存しました');
      onChanged();
    } catch (e) {
      toast(`保存できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const copyContext = async (full: boolean) => {
    const text = full
      ? (await api.context(project, wt.name)).markdown
      : `作業を始める前に ${wt.contextFile} を読み、割り当て・見えている範囲・共有掲示板の使い方に従ってください。作業場所: ${wt.path}`;
    toast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした');
  };
  const remove = async () => {
    const force = wt.dirty > 0;
    const msg = force
      ? `${wt.name} には未コミットの変更が ${wt.dirty} 件あります。変更を破棄して削除しますか？`
      : `${wt.name} を削除しますか？（ブランチは残ります）`;
    if (!window.confirm(msg)) return;
    try {
      await api.removeWorktree(project, wt.name, force);
      toast(`削除しました: ${wt.name}`);
      onChanged(null);
    } catch (e) {
      toast(`削除できません: ${(e as Error).message}`);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="grid gap-3">
        <label className="grid gap-1 text-xs text-ink-dim">
          作業主体
          <select
            className={inputCls}
            value={isCustom ? 'custom' : (form.assignee ?? '')}
            onChange={(e) => set('assignee', e.target.value === 'custom' ? 'custom:agent' : e.target.value)}
            data-testid="meta-assignee"
          >
            <option value="">未割り当て</option>
            {AGENTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
            <option value="custom">Custom Agent…</option>
          </select>
        </label>
        {isCustom && (
          <input className={inputCls} value={form.assignee!.slice(7)} onChange={(e) => set('assignee', `custom:${e.target.value}`)} placeholder="エージェント名" />
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-xs text-ink-dim">
            状態
            <select className={inputCls} value={form.status ?? ''} onChange={(e) => set('status', e.target.value)} data-testid="meta-status">
              <option value="">—</option>
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-ink-dim">
            実行環境
            <select className={inputCls} value={form.environment ?? ''} onChange={(e) => set('environment', e.target.value)}>
              <option value="">—</option>
              <option value="local">Local</option>
              <option value="remote">Remote</option>
            </select>
          </label>
        </div>
        <label className="grid gap-1 text-xs text-ink-dim">
          タスク（Issue/PR 番号または URL）
          <input className={inputCls} value={form.task ?? ''} onChange={(e) => set('task', e.target.value)} placeholder="#123" data-testid="meta-task" />
        </label>
        <label className="grid gap-1 text-xs text-ink-dim">
          メモ（指示概要・引き継ぎ）
          <textarea className={`${inputCls} min-h-20`} value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} data-testid="meta-note" />
        </label>
        <div className="flex items-center justify-between">
          <span className="flex gap-2">
            <AgentBadge id={wt.meta.assignee} />
            <StatusDot id={wt.meta.status} />
          </span>
          <Button variant="primary" disabled={busy} onClick={save} data-testid="meta-save">
            保存
          </Button>
        </div>
      </section>
      <section className="grid gap-2 border-t border-line pt-4">
        <h3 className="text-xs font-semibold text-ink-dim">コピー</h3>
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => toast((await copyText(wt.path)) ? 'パスをコピーしました' : 'コピーできませんでした')}>パス</Button>
          <Button onClick={() => copyContext(false)} data-testid="copy-instruction">
            エージェントへの指示
          </Button>
          <Button onClick={() => copyContext(true)}>文脈（全文）</Button>
        </div>
        <p className="break-all font-mono text-[11px] text-ink-dim">{wt.path}</p>
      </section>
      <section className="border-t border-line pt-4">
        <Button variant="danger" onClick={remove} data-testid="remove-worktree">
          この Worktree を削除
        </Button>
      </section>
    </div>
  );
}
