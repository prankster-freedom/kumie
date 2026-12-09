import { Copy, LoaderCircle, Trash2 } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { cn } from './lib/utils';
import { clearLogs, formatLogTime, formatLogsText, getLogsSnapshot, subscribeLogs, type LogEntry } from './log';

// ダッシュボードの操作ログ・通信ログを確認するダイアログ

type LogFilter = 'all' | 'ipc' | 'action' | 'error';

const FILTERS: [LogFilter, string][] = [
  ['all', 'すべて'],
  ['ipc', '通信'],
  ['action', '操作'],
  ['error', 'エラー'],
];

function StatusBadge({ entry }: { entry: LogEntry }) {
  if (entry.status === 'pending') {
    return (
      <Badge className="gap-1 border-sky-300 bg-sky-50 text-sky-800">
        <LoaderCircle className="size-3 animate-spin" />
        実行中
      </Badge>
    );
  }
  if (entry.status === 'error') {
    return <Badge className="border-destructive/40 bg-destructive/10 text-destructive">エラー</Badge>;
  }
  if (entry.status === 'ok') {
    return <Badge className="border-emerald-300 bg-emerald-50 text-emerald-800">成功</Badge>;
  }
  return <Badge className="text-muted-foreground">操作</Badge>;
}

export function LogDialog({ open, onOpenChange, toast }: { open: boolean; onOpenChange: (open: boolean) => void; toast: (m: string) => void }) {
  const logs = useSyncExternalStore(subscribeLogs, getLogsSnapshot, getLogsSnapshot);
  const [filter, setFilter] = useState<LogFilter>('all');
  const [hidePolling, setHidePolling] = useState(true);

  const visible = useMemo(() => {
    const filtered = logs.filter((e) => {
      if (hidePolling && e.polling && e.status === 'ok') return false;
      if (filter === 'ipc') return e.kind === 'ipc';
      if (filter === 'action') return e.kind === 'action';
      if (filter === 'error') return e.status === 'error';
      return true;
    });
    // 新しいログを上に表示する
    return [...filtered].reverse();
  }, [logs, filter, hidePolling]);

  const errorCount = useMemo(() => logs.filter((e) => e.status === 'error').length, [logs]);
  const pendingCount = useMemo(() => logs.filter((e) => e.status === 'pending').length, [logs]);

  const copyAll = async () => {
    const text = formatLogsText([...visible].reverse());
    if (!text) {
      toast('コピーするログがありません');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(`ログをコピーしました（${visible.length} 件）`);
    } catch {
      toast('クリップボードへコピーできませんでした');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" data-testid="log-dialog">
        <DialogHeader>
          <DialogTitle>操作・通信ログ</DialogTitle>
          <DialogDescription>
            ダッシュボードの操作とコア（Git）との通信履歴です。エラーや応答待ちの状況を確認できます（最大 500 件）。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-2.5 text-xs">
          <div className="flex gap-1" role="group" aria-label="ログの絞り込み">
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 font-medium transition-colors',
                  filter === id ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground hover:bg-muted',
                )}
                data-testid={`log-filter-${id}`}
              >
                {label}
                {id === 'error' && errorCount > 0 ? ` (${errorCount})` : ''}
              </button>
            ))}
          </div>
          <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-muted-foreground">
            <Checkbox checked={hidePolling} onCheckedChange={(v) => setHidePolling(Boolean(v))} data-testid="log-hide-polling" />
            定期更新を隠す
          </label>
          <div className="ml-auto flex items-center gap-2 text-muted-foreground">
            {pendingCount > 0 && <span className="font-medium text-sky-700">実行中 {pendingCount} 件</span>}
            <span>{visible.length} 件表示</span>
          </div>
        </div>
        <div className="min-h-[40vh] max-h-[60vh] flex-1 overflow-auto px-5 py-3" data-testid="log-list">
          {visible.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">表示するログはありません。</p>
          ) : (
            <ul className="divide-y font-mono text-xs">
              {visible.map((e) => (
                <li key={e.id} className={cn('py-2', e.status === 'error' && 'bg-destructive/5 px-2 -mx-2 rounded')} data-testid="log-item">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="shrink-0 text-muted-foreground">{formatLogTime(e.at)}</span>
                    <StatusBadge entry={e} />
                    <span className="font-semibold text-foreground">{e.title}</span>
                    {e.summary && <span className="text-muted-foreground">{e.summary}</span>}
                    {e.result && <span className={cn(e.status === 'error' ? 'text-destructive' : 'text-accent-foreground')}>→ {e.result}</span>}
                    {e.durationMs !== undefined && <span className="ml-auto shrink-0 text-muted-foreground">{e.durationMs}ms</span>}
                  </div>
                  {e.detail && (
                    <pre className="mt-1.5 whitespace-pre-wrap break-all rounded border bg-background/80 p-2 text-[11px] text-destructive">
                      {e.detail}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter className="justify-between">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={copyAll} data-testid="log-copy">
              <Copy />
              コピー
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                clearLogs();
                toast(pendingCount > 0 ? '実行中以外のログをクリアしました' : 'ログをクリアしました');
              }}
              data-testid="log-clear"
            >
              <Trash2 />
              クリア
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            閉じる
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
