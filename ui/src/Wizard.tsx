import { useEffect, useMemo, useState } from 'react';
import { api, type ProjectInfo, type TreeInfo } from './api';
import { SparseTree } from './SparseTree';
import { AGENTS, Button, STATUSES, inputCls } from './util';

// 新規 Worktree ウィザード（FR-051）: ブランチ → 割り当て → 対象フォルダ → 作成

const AGENT_PREFIX: Record<string, string> = { 'claude-code': 'claude/', antigravity: 'antigravity/', copilot: 'copilot/', cursor: 'cursor/' };

export function Wizard({
  project,
  info,
  onClose,
  onCreated,
}: {
  project: number;
  info: ProjectInfo | null;
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const [step, setStep] = useState(1);
  const [branches, setBranches] = useState<{ local: string[]; remote: string[] }>({ local: [], remote: [] });
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [base, setBase] = useState('');
  const [assignee, setAssignee] = useState('human');
  const [status, setStatus] = useState('active');
  const [task, setTask] = useState('');
  const [note, setNote] = useState('');
  const [linkBoard, setLinkBoard] = useState(false);
  const [tree, setTree] = useState<TreeInfo | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // 開いたときにフェッチしてからブランチを読む
  useEffect(() => {
    api.fetch(project).catch(() => undefined).finally(() => api.branches(project).then(setBranches, () => undefined));
  }, [project]);
  useEffect(() => {
    if (info && !base) setBase(`origin/${info.defaultBranch}`);
  }, [info, base]);

  const allBranches = useMemo(() => [...new Set([...branches.local, ...branches.remote])].sort(), [branches]);
  const ref = mode === 'existing' ? (branches.remote.includes(branch) ? `origin/${branch}` : branch) : base;
  const nameOk = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name);
  const step1Ok = nameOk && (mode === 'new' ? !!base : !!branch);

  useEffect(() => {
    if (step !== 3 || !ref) return;
    setTree(null);
    api.tree(project, { ref }).then(setTree, (e: Error) => setError(e.message));
  }, [step, project, ref]);

  const pickExisting = (b: string) => {
    setBranch(b);
    if (!name) setName(`wt-${b.replace(/[^A-Za-z0-9._-]+/g, '-')}`.slice(0, 100));
    const agent = Object.entries(AGENT_PREFIX).find(([, p]) => b.toLowerCase().startsWith(p));
    if (agent) setAssignee(agent[0]);
  };

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const newBranch = mode === 'new' ? branch.trim() || name : branch;
      await api.createWorktree(project, {
        name,
        branch: newBranch,
        base: mode === 'new' ? base : undefined,
        sparse: [...selected],
        linkBoard,
        assignee: assignee as never,
        status: status as never,
        task: task || undefined,
        note: note || undefined,
        environment: 'local',
      });
      onCreated(name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps = ['ブランチ', '割り当て', '対象フォルダ', '確認'];
  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="wizard">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-line bg-panel shadow-2xl">
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-semibold">New Worktree</h2>
          <ol className="flex gap-3 text-xs">
            {steps.map((s, i) => (
              <li key={s} className={i + 1 === step ? 'text-cyan' : i + 1 < step ? 'text-ink' : 'text-ink-dim'}>
                {i + 1}. {s}
              </li>
            ))}
          </ol>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4">
          {step === 1 && (
            <>
              <div className="flex gap-2">
                <Button variant={mode === 'new' ? 'primary' : 'ghost'} onClick={() => setMode('new')}>
                  新しいブランチ
                </Button>
                <Button variant={mode === 'existing' ? 'primary' : 'ghost'} onClick={() => setMode('existing')} data-testid="wizard-existing">
                  既存のブランチ
                </Button>
              </div>
              {mode === 'existing' ? (
                <label className="grid gap-1 text-xs text-ink-dim">
                  ブランチ
                  <select className={inputCls} value={branch} onChange={(e) => pickExisting(e.target.value)} data-testid="wizard-branch-select">
                    <option value="">選択してください</option>
                    {allBranches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1 text-xs text-ink-dim">
                    新しいブランチ名（省略時は Worktree 名）
                    <input className={inputCls} value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="feature/xxx" data-testid="wizard-branch" />
                  </label>
                  <label className="grid gap-1 text-xs text-ink-dim">
                    ベース
                    <select className={inputCls} value={base} onChange={(e) => setBase(e.target.value)}>
                      {branches.remote.map((b) => (
                        <option key={b} value={`origin/${b}`}>
                          origin/{b}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <label className="grid gap-1 text-xs text-ink-dim">
                Worktree 名（worktrees/ 配下のフォルダ名）
                <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="wt-feat-auth" data-testid="wizard-name" />
                {name && !nameOk && <span className="text-[#ff9b9b]">英数字と . _ - だけを使えます</span>}
              </label>
            </>
          )}
          {step === 2 && (
            <>
              <label className="grid gap-1 text-xs text-ink-dim">
                作業主体
                <select className={inputCls} value={assignee} onChange={(e) => setAssignee(e.target.value)} data-testid="wizard-assignee">
                  {AGENTS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-xs text-ink-dim">
                  タスク（Issue/PR 番号または URL）
                  <input className={inputCls} value={task} onChange={(e) => setTask(e.target.value)} placeholder="#123" data-testid="wizard-task" />
                </label>
                <label className="grid gap-1 text-xs text-ink-dim">
                  状態
                  <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
                    {STATUSES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="grid gap-1 text-xs text-ink-dim">
                メモ（エージェントへの指示概要）
                <textarea className={`${inputCls} min-h-20`} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
            </>
          )}
          {step === 3 && (
            <div className="flex h-[50vh] min-h-0 flex-col gap-2">
              <p className="text-xs text-ink-dim">チェックしたフォルダだけをチェックアウトします（未選択なら全体）。対象: {ref}</p>
              {tree ? <SparseTree tree={tree} selected={selected} onChange={setSelected} /> : <p className="text-ink-dim">ツリーを読み込み中…</p>}
            </div>
          )}
          {step === 4 && (
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-sm" data-testid="wizard-summary">
              <dt className="text-ink-dim">Worktree</dt>
              <dd className="font-mono">worktrees/{name}</dd>
              <dt className="text-ink-dim">ブランチ</dt>
              <dd className="font-mono">{mode === 'new' ? `${branch.trim() || name}（新規 / ${base}）` : branch}</dd>
              <dt className="text-ink-dim">作業主体</dt>
              <dd>{AGENTS.find((a) => a.id === assignee)?.label}</dd>
              <dt className="text-ink-dim">タスク</dt>
              <dd>{task || '—'}</dd>
              <dt className="text-ink-dim">対象フォルダ</dt>
              <dd className="font-mono text-xs">{selected.size ? [...selected].sort().join(', ') : '全体'}</dd>
              {info && info.platform !== 'win32' && (
                <>
                  <dt className="text-ink-dim">掲示板リンク</dt>
                  <dd>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" className="accent-cyan" checked={linkBoard} onChange={(e) => setLinkBoard(e.target.checked)} />
                      Worktree に .shared-board へのリンクを作る
                    </label>
                  </dd>
                </>
              )}
            </dl>
          )}
          {error && <p className="rounded-md border border-[#ff7b7b66] bg-[#ff7b7b14] p-2 text-xs text-[#ff9b9b]" data-testid="wizard-error">{error}</p>}
        </div>
        <footer className="flex justify-between border-t border-line px-5 py-3">
          <Button onClick={onClose}>キャンセル</Button>
          <div className="flex gap-2">
            {step > 1 && <Button onClick={() => setStep(step - 1)}>戻る</Button>}
            {step < 4 ? (
              <Button variant="primary" disabled={step === 1 && !step1Ok} onClick={() => setStep(step + 1)} data-testid="wizard-next">
                次へ
              </Button>
            ) : (
              <Button variant="primary" disabled={busy} onClick={create} data-testid="wizard-create">
                {busy ? '作成中…' : '作成'}
              </Button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
