import { AlertTriangle, FileText, Network, Unlink } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { FormationPattern, FormationSummary, WorktreeInfo } from './api';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { FormationDiagram, type DiagramNode } from './FormationDiagram';

// マルチエージェント構成グループ枠（DTP-UI-030〜032、FR-054、Issue #67）。

const PATTERN_META: Record<FormationPattern, { number: string; name: string; flow: string; leader: boolean }> = {
  orchestrator: { number: '01', name: 'Orchestrator', flow: 'SPLIT / DELEGATE / MERGE', leader: true },
  'maker-checker': { number: '02', name: 'Maker-checker', flow: 'MAKE / CHECK / REDO', leader: true },
  'map-reduce': { number: '03', name: 'Map-reduce', flow: 'SHARD / SCAN / COMBINE', leader: true },
  handoff: { number: '04', name: 'Handoff', flow: 'NO BOSS / PASS CONTROL', leader: false },
  'shared-board': { number: '05', name: 'Shared board', flow: 'READ / WRITE / REACT', leader: false },
  debate: { number: '06', name: 'Debate', flow: 'ARGUE / JUDGE', leader: false },
};

export function FormationGroup({
  summary,
  worktrees,
  selectedWorktree,
  onSelectWorktree,
  onRemoveFormation,
  renderCard,
}: {
  summary: FormationSummary;
  worktrees: WorktreeInfo[];
  selectedWorktree: string | null;
  onSelectWorktree: (name: string) => void;
  onRemoveFormation: (id: string) => Promise<void>;
  renderCard: (wt: WorktreeInfo) => ReactNode;
}) {
  const { formation, members } = summary;
  const meta = PATTERN_META[formation.pattern];
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [removing, setRemoving] = useState(false);

  const wtMap = new Map(worktrees.map((w) => [w.name, w]));
  const orderedWorktrees = members
    .map((m) => wtMap.get(m.worktree))
    .filter((w): w is WorktreeInfo => w !== undefined);

  const diagramNodes: DiagramNode[] = members.map((m) => {
    const wt = wtMap.get(m.worktree);
    return {
      id: `${m.role}-${m.worktree}`,
      role: m.role,
      worktree: wt ? wt.name : undefined,
      assignee: wt?.meta.assignee ?? m.assignee,
      status: wt?.meta.status ?? m.status,
      missing: wt?.missing ?? m.missing,
    };
  });

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await onRemoveFormation(formation.id);
      setConfirmOpen(false);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      className="relative z-[2] mb-4 rounded-xl border border-primary/25 bg-card/90 p-3.5 shadow-sm"
      data-testid={`formation-group-${formation.id}`}
    >
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <Badge
          variant="accent"
          className={meta.leader ? 'bg-primary text-primary-foreground' : 'bg-cyan-700 text-white'}
        >
          <Network className="mr-1 size-3" />
          {meta.number}. {meta.name}
        </Badge>
        <span className="text-sm font-semibold text-foreground">{formation.name}</span>
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{meta.flow}</span>
        <Badge className="ml-auto gap-1 font-mono text-[11px] font-normal">
          <FileText className="size-3" />
          {formation.boardSource === 'remote' ? 'remote' : 'local'}:{formation.boardFile}
        </Badge>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
          onClick={() => setConfirmOpen(true)}
          data-testid={`formation-remove-${formation.id}`}
          title="構成を解除する（Worktree とボードは残ります）"
        >
          <Unlink className="size-3.5" />
          解除
        </Button>
      </div>

      {(formation.goal || formation.config.criteria || formation.config.topic || formation.pattern === 'debate') && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
          {formation.goal && (
            <span>
              <strong className="text-foreground">目的:</strong> {formation.goal}
            </span>
          )}
          {formation.config.criteria && (
            <span>
              <strong className="text-foreground">合格基準:</strong> {formation.config.criteria}
            </span>
          )}
          {formation.config.topic && (
            <span>
              <strong className="text-foreground">論点:</strong> {formation.config.topic}
            </span>
          )}
          {formation.pattern === 'debate' && (
            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
              <AlertTriangle className="size-3" />
              コスト注意（高難度タスク向け）
            </span>
          )}
        </div>
      )}

      <div className="mb-3 flex justify-center rounded-lg border bg-background/80 px-2 py-1.5">
        <FormationDiagram
          pattern={formation.pattern}
          formation={formation}
          nodes={diagramNodes}
          selectedWorktree={selectedWorktree}
          onSelectWorktree={onSelectWorktree}
        />
      </div>

      {orderedWorktrees.length > 0 ? (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
          {orderedWorktrees.map((w) => renderCard(w))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">現在のフィルターに一致する所属 Worktree はありません。</p>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>構成を解除しますか？</DialogTitle>
            <DialogDescription>
              「{formation.name}」（{meta.name}）のグループ設定を解除します。所属している Worktree とホワイトボードのファイルは削除されません。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={removing}>
              キャンセル
            </Button>
            <Button variant="destructive" onClick={handleRemove} disabled={removing} data-testid={`formation-remove-confirm-${formation.id}`}>
              {removing ? '解除中…' : '構成を解除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
