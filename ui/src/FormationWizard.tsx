import { AlertTriangle, ArrowLeft, ArrowRight, Check, Info, Network, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  api,
  type BoardSource,
  type FormationPattern,
  type FormationRoleSpec,
  type FormationSetupInput,
  type PatternDefinition,
  type ProjectInfo,
  type WorktreeInfo,
} from './api';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Alert } from './components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Input, NativeSelect, Textarea } from './components/ui/input';
import { Label } from './components/ui/label';
import { FormationDiagram } from './FormationDiagram';
import { cn } from './lib/utils';
import { AGENTS } from './util';

// マルチエージェント構成 6 パターンのセットアップウィザード（FR-054、Issue #67）。

interface RoleDraft {
  key: number;
  role: string;
  worktree: string;
  branch: string;
  existingWorktree: boolean;
  assignee: string;
  note: string;
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

export function FormationWizard({
  project,
  info,
  existingWorktrees,
  onClose,
  onSubmit,
}: {
  project: number;
  info: ProjectInfo | null;
  existingWorktrees: WorktreeInfo[];
  onClose: () => void;
  onSubmit: (input: FormationSetupInput) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [principle, setPrinciple] = useState(
    'まずは 1 エージェントから始め、作業が明確に分割できるときにだけマルチエージェント化する（start with one agent, add more only when the work splits）。',
  );
  const [patterns, setPatterns] = useState<PatternDefinition[]>([]);
  const [selectedPattern, setSelectedPattern] = useState<FormationPattern>('orchestrator');

  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [base, setBase] = useState('');
  const [branches, setBranches] = useState<string[]>([]);
  const [boardSource, setBoardSource] = useState<BoardSource>('local');
  const [boardFile, setBoardFile] = useState('');

  // パターン固有設定
  const [criteria, setCriteria] = useState('');
  const [maxHops, setMaxHops] = useState('5');
  const [fallback, setFallback] = useState('human（人間へエスカレーション）');
  const [topic, setTopic] = useState('');
  const [notes, setNotes] = useState('');

  // ロール一覧
  const [roles, setRoles] = useState<RoleDraft[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    void api.formationsPatterns().then(
      (res) => {
        setPrinciple(res.principle);
        setPatterns(res.patterns);
      },
      () => undefined,
    );
    void api.branches(project).then(
      (b) => {
        const list = b.remote.length > 0 ? b.remote.map((r) => `origin/${r}`) : b.local;
        setBranches(list);
        const def = info?.defaultBranch;
        const initial = (def && list.find((x) => x === `origin/${def}` || x === def)) ?? list[0] ?? '';
        setBase((cur) => cur || initial);
      },
      () => undefined,
    );
  }, [project, info?.defaultBranch]);

  const activeDef = useMemo(
    () => patterns.find((p) => p.id === selectedPattern) ?? patterns[0],
    [patterns, selectedPattern],
  );

  const initRolesFor = (def: PatternDefinition, formationName: string) => {
    const prefix = slug(formationName) || def.id;
    let k = nextKey;
    const drafts: RoleDraft[] = def.defaultRoles.map((r) => ({
      key: k++,
      role: r.role,
      worktree: `wt-${prefix}-${r.role}`,
      branch: `${prefix}/${r.role}`,
      existingWorktree: false,
      assignee: '',
      note: r.defaultNote,
    }));
    setNextKey(k);
    setRoles(drafts);
  };

  const goStep2 = () => {
    setError('');
    if (!name.trim() && activeDef) {
      setName(`${activeDef.name} チーム`);
    }
    setStep(2);
  };

  const goStep3 = () => {
    setError('');
    if (!name.trim()) {
      setError('構成名を入力してください。');
      return;
    }
    if (selectedPattern === 'maker-checker' && !criteria.trim()) {
      setError('Maker-checker パターンでは「合格基準（Exact Criteria）」の入力が必須です。');
      return;
    }
    if (selectedPattern === 'handoff') {
      const n = Number(maxHops);
      if (!Number.isSafeInteger(n) || n < 1 || n > 50) {
        setError('最大ホップ数は 1〜50 の整数にしてください。');
        return;
      }
    }
    if (roles.length === 0 && activeDef) {
      initRolesFor(activeDef, name);
    }
    setStep(3);
  };

  const handleSelectPattern = (p: FormationPattern) => {
    setSelectedPattern(p);
    setRoles([]);
    setError('');
  };

  const addRole = () => {
    const prefix = slug(name) || selectedPattern;
    const idx = roles.length + 1;
    const roleName = selectedPattern === 'map-reduce' ? `shard-${idx}` : `role-${idx}`;
    setRoles((cur) => [
      ...cur,
      {
        key: nextKey,
        role: roleName,
        worktree: `wt-${prefix}-${roleName}`,
        branch: `${prefix}/${roleName}`,
        existingWorktree: false,
        assignee: '',
        note: '',
      },
    ]);
    setNextKey((k) => k + 1);
  };

  const updateRole = (key: number, patch: Partial<RoleDraft>) => {
    setRoles((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRole = (key: number) => {
    setRoles((cur) => cur.filter((r) => r.key !== key));
  };

  const submit = () => {
    setError('');
    if (roles.length === 0) {
      setError('少なくとも 1 つのロールを設定してください。');
      return;
    }
    const seen = new Set<string>();
    const roleSpecs: FormationRoleSpec[] = [];
    for (const r of roles) {
      if (!r.role.trim()) {
        setError('ロール名が空の行があります。');
        return;
      }
      if (!r.worktree.trim()) {
        setError(`ロール「${r.role}」の Worktree 名を入力してください。`);
        return;
      }
      if (seen.has(r.worktree.trim())) {
        setError(`Worktree 名が重複しています: ${r.worktree.trim()}`);
        return;
      }
      seen.add(r.worktree.trim());
      roleSpecs.push({
        role: r.role.trim(),
        worktree: r.worktree.trim(),
        branch: r.existingWorktree ? undefined : r.branch.trim() || undefined,
        existingWorktree: r.existingWorktree,
        assignee: r.assignee || undefined,
        note: r.note.trim() || undefined,
      });
    }

    const input: FormationSetupInput = {
      name: name.trim(),
      pattern: selectedPattern,
      base: base || undefined,
      goal: goal.trim() || undefined,
      boardSource,
      boardFile: boardFile.trim() || undefined,
      config: {
        ...(criteria.trim() ? { criteria: criteria.trim() } : {}),
        ...(selectedPattern === 'handoff' ? { maxHops: Number(maxHops) || 5, fallback: fallback.trim() || undefined } : {}),
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
      roles: roleSpecs,
    };
    onSubmit(input);
    onClose();
  };

  const leaderPatterns = patterns.filter((p) => p.category === 'leader');
  const autonomousPatterns = patterns.filter((p) => p.category === 'autonomous');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-2rem)] max-w-[1080px] overflow-hidden" data-testid="formation-wizard">
        <DialogHeader className="py-3">
          <DialogTitle className="flex items-center gap-2">
            <Network className="size-4 text-primary" />
            マルチエージェント構成セットアップ（Step {step} / 3）
          </DialogTitle>
          <DialogDescription>
            6 つの基本パターンから選び、Worktree 群・役割付き文脈（.kumie-context.md）・ホワイトボードを一括セットアップします。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3.5" data-testid="formation-wizard-body">
          {error && (
            <Alert variant="error" className="mb-3" data-testid="formation-wizard-error">
              {error}
            </Alert>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-lg border border-cyan-200 bg-cyan-50/70 px-3 py-1.5 text-xs text-cyan-950">
                <Info className="mt-0.5 size-4 shrink-0 text-cyan-700" />
                <span>
                  <strong>大前提:</strong> {principle}
                </span>
              </div>

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                  1. 統括役あり（Someone in charge）
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {leaderPatterns.map((p) => (
                    <PatternCard
                      key={p.id}
                      def={p}
                      selected={selectedPattern === p.id}
                      onSelect={() => handleSelectPattern(p.id)}
                    />
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-cyan-800">
                  2. 統括役なし（No single boss）
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {autonomousPatterns.map((p) => (
                    <PatternCard
                      key={p.id}
                      def={p}
                      selected={selectedPattern === p.id}
                      onSelect={() => handleSelectPattern(p.id)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && activeDef && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                <Badge variant="accent" className={activeDef.category === 'leader' ? 'bg-primary text-primary-foreground' : 'bg-cyan-700 text-white'}>
                  {activeDef.number}. {activeDef.name}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">{activeDef.flow}</span>
                <span className="text-xs text-muted-foreground">— {activeDef.summary}</span>
              </div>

              {selectedPattern === 'debate' && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>コスト注意:</strong> Debate パターンは複数論者と審判がやり取りするためトークンコストが数倍になります。アーキテクチャ選定や難解なバグ調査など高難度タスク限定での利用を推奨します。
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fm-name">構成名 *</Label>
                  <Input
                    id="fm-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例: 認証機能の実装"
                    data-testid="formation-name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fm-base">新規ブランチのベース</Label>
                  <NativeSelect id="fm-base" value={base} onChange={(e) => setBase(e.target.value)}>
                    {branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fm-goal">目的・概要（任意）</Label>
                <Input
                  id="fm-goal"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="例: OAuth 連携の調査・実装・テストを並列で進める"
                  data-testid="formation-goal"
                />
              </div>

              {selectedPattern === 'maker-checker' && (
                <div className="space-y-1.5">
                  <Label htmlFor="fm-criteria">合格基準（Exact Criteria）*</Label>
                  <Textarea
                    id="fm-criteria"
                    rows={3}
                    value={criteria}
                    onChange={(e) => setCriteria(e.target.value)}
                    placeholder="例: 1. 型検査と単体テストが全件通過すること&#10;2. 仕様書の例外ケースを網羅すること"
                    data-testid="formation-criteria"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    チェッカーに明確な合格基準を与えないと何でも承認してしまうため、必ず具体的な受入条件を記入してください。
                  </p>
                </div>
              )}

              {selectedPattern === 'handoff' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="fm-max-hops">最大ホップ数（1〜50）*</Label>
                    <Input
                      id="fm-max-hops"
                      type="number"
                      min={1}
                      max={50}
                      value={maxHops}
                      onChange={(e) => setMaxHops(e.target.value)}
                      data-testid="formation-max-hops"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fm-fallback">上限到達時のフォールバック先</Label>
                    <Input
                      id="fm-fallback"
                      value={fallback}
                      onChange={(e) => setFallback(e.target.value)}
                      placeholder="例: human（人間へエスカレーション）"
                    />
                  </div>
                </div>
              )}

              {selectedPattern === 'debate' && (
                <div className="space-y-1.5">
                  <Label htmlFor="fm-topic">議論の論点</Label>
                  <Textarea
                    id="fm-topic"
                    rows={2}
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="例: 状態管理をファイルベースにするか SQLite にするか"
                    data-testid="formation-topic"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fm-board-source">連携ホワイトボード</Label>
                  <NativeSelect
                    id="fm-board-source"
                    value={boardSource}
                    onChange={(e) => setBoardSource(e.target.value as BoardSource)}
                  >
                    <option value="local">ローカルホワイトボード（.shared-board/）</option>
                    <option value="remote">リモートホワイトボード（remote-board）</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fm-board-file">ボードファイル名（省略時は自動生成）</Label>
                  <Input
                    id="fm-board-file"
                    value={boardFile}
                    onChange={(e) => setBoardFile(e.target.value)}
                    placeholder={`例: formation-${selectedPattern}.md`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fm-notes">補足ルール（任意）</Label>
                <Input
                  id="fm-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="全メンバーの .kumie-context.md に追記される共通ルール"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  各ロールの Worktree と担当を設定します。作成するとそれぞれの `.kumie-context.md` と初期ボードが自動生成されます。
                </p>
                <Button size="sm" variant="outline" className="shrink-0" onClick={addRole} data-testid="formation-add-role">
                  <Plus className="size-3.5" />
                  ロールを追加
                </Button>
              </div>

              <div className="grid gap-2.5 md:grid-cols-2">
                {roles.map((r, idx) => (
                  <div key={r.key} className="rounded-lg border bg-card p-2.5" data-testid={`formation-role-row-${idx}`}>
                    <div className="mb-1.5 flex items-center gap-2">
                      <Badge variant="accent" className="font-mono text-[11px]">
                        #{idx + 1}
                      </Badge>
                      <Input
                        value={r.role}
                        onChange={(e) => updateRole(r.key, { role: e.target.value })}
                        placeholder="ロール名（例: lead）"
                        className="h-8 max-w-[140px] font-mono text-xs"
                      />
                      <label className="ml-1 flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={r.existingWorktree}
                          disabled={existingWorktrees.length === 0}
                          onChange={(e) =>
                            updateRole(r.key, {
                              existingWorktree: e.target.checked,
                              worktree: e.target.checked ? existingWorktrees[0]?.name ?? '' : r.worktree,
                            })
                          }
                        />
                        既存 Worktree を割り当て
                      </label>
                      {roles.length > 1 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="ml-auto size-7 text-muted-foreground hover:text-destructive"
                          onClick={() => removeRole(r.key)}
                          aria-label="ロールを削除"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>

                    <div className="grid gap-2 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Worktree 名 *</Label>
                        {r.existingWorktree ? (
                          <NativeSelect
                            value={r.worktree}
                            onChange={(e) => updateRole(r.key, { worktree: e.target.value })}
                            className="h-8 font-mono text-xs"
                          >
                            {existingWorktrees.map((w) => (
                              <option key={w.name} value={w.name}>
                                {w.name} ({w.branch ?? 'detached'})
                              </option>
                            ))}
                          </NativeSelect>
                        ) : (
                          <Input
                            value={r.worktree}
                            onChange={(e) => updateRole(r.key, { worktree: e.target.value })}
                            className="h-8 font-mono text-xs"
                            placeholder="wt-..."
                          />
                        )}
                      </div>

                      {!r.existingWorktree && (
                        <div className="space-y-1">
                          <Label className="text-[11px]">ブランチ名</Label>
                          <Input
                            value={r.branch}
                            onChange={(e) => updateRole(r.key, { branch: e.target.value })}
                            className="h-8 font-mono text-xs"
                            placeholder="feature/..."
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label className="text-[11px]">担当エージェント</Label>
                        <NativeSelect
                          value={r.assignee}
                          onChange={(e) => updateRole(r.key, { assignee: e.target.value })}
                          className="h-8 text-xs"
                        >
                          <option value="">未指定</option>
                          {AGENTS.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    </div>

                    <div className="mt-2">
                      <Input
                        value={r.note}
                        onChange={(e) => updateRole(r.key, { note: e.target.value })}
                        className="h-8 text-xs"
                        placeholder="このロールの担当メモ"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="py-2.5">
          {step > 1 ? (
            <Button variant="outline" onClick={() => setStep((s) => (s === 3 ? 2 : 1))}>
              <ArrowLeft className="size-3.5" />
              戻る
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              キャンセル
            </Button>
          )}
          {step === 1 && (
            <Button onClick={goStep2} data-testid="formation-next-1">
              次へ（設定）
              <ArrowRight className="size-3.5" />
            </Button>
          )}
          {step === 2 && (
            <Button onClick={goStep3} data-testid="formation-next-2">
              次へ（ロール編集）
              <ArrowRight className="size-3.5" />
            </Button>
          )}
          {step === 3 && (
            <Button onClick={submit} data-testid="formation-submit">
              <Check className="size-3.5" />
              一括セットアップを実行
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PatternCard({
  def,
  selected,
  onSelect,
}: {
  def: PatternDefinition;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex flex-col gap-1 rounded-lg border bg-card p-2.5 text-left transition hover:border-ring/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-primary bg-primary/5 ring-2 ring-primary/30',
      )}
      data-testid={`pattern-card-${def.id}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-semibold text-foreground">
          {def.number}. {def.name}
        </span>
        <span className="rounded bg-muted px-1 py-0.5 font-mono text-[9.5px] text-muted-foreground">
          {def.defaultRoles.length} roles
        </span>
      </div>
      <div className="font-mono text-[10px] font-medium text-primary">{def.flow}</div>
      <div className="rounded border bg-background/80 px-1 py-0.5">
        <FormationDiagram pattern={def.id} compact />
      </div>
      <p className="text-[11px] leading-snug text-muted-foreground">{def.summary}</p>
      {def.caution && (
        <p className="text-[10.5px] leading-snug text-amber-800">
          ※ {def.caution}
        </p>
      )}
    </button>
  );
}
