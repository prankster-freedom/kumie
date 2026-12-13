import { CloudUpload, FileText, FolderOpen, GitFork, HardDrive, LoaderCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_REMOTE_BOARD, api, type BoardEntry, type BoardSource } from './api';
import { Button } from './components/ui/button';
import { Alert } from './components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Input, NativeSelect, Textarea } from './components/ui/input';
import { cn } from './lib/utils';
import { Markdown, timeAgo } from './util';

// ホワイトボード（FR-040・FR-092、ui.md FR-050）。一覧・プレビュー・追記・新規作成（リモートは削除も）を行う。
// ローカルとリモートは別々の欄に 1 つずつ置き（source は固定）、どちらに書くかを位置と見出しで取り違えないようにする。

/** 見ているホワイトボードへの操作（ローカルとリモートの違いをここで吸収する） */
interface BoardOps {
  list: (refresh?: boolean) => Promise<{ entries: BoardEntry[]; exists: boolean }>;
  show: (file: string) => Promise<string>;
  post: (file: string, text: string) => Promise<unknown>;
  append: (file: string, text: string, author: string) => Promise<unknown>;
  remove?: (file: string) => Promise<unknown>;
}

function boardOps(project: number, source: BoardSource, branch: string): BoardOps {
  if (source === 'local') {
    return {
      list: async () => ({ entries: await api.localBoard(project), exists: true }),
      show: async (file) => (await api.localBoardShow(project, file)).text,
      post: (file, text) => api.localBoardPost(project, file, text),
      append: (file, text, author) => api.localBoardAppend(project, file, text, author),
    };
  }
  return {
    list: (refresh = false) => api.remoteBoard(project, branch, { fetch: refresh }),
    show: async (file) => (await api.remoteBoardShow(project, branch, file, { fetch: false })).text,
    post: (file, text) => api.remoteBoardPost(project, branch, file, text),
    append: (file, text, author) => api.remoteBoardAppend(project, branch, file, text, author),
    remove: (file) => api.remoteBoardDelete(project, branch, file),
  };
}

export function BoardPanel({
  project,
  worktree,
  source,
  defer = false,
  onOpenOrphans,
  onHasFilesChange,
  toast,
}: {
  project: number;
  /** 最後に選んだ Worktree（投稿者名に添える） */
  worktree?: string;
  source: BoardSource;
  /** 初回の軽量表示が終わるまでボード読み込みを後回しにする */
  defer?: boolean;
  /** Orphan ブランチ（読み取り専用）の一覧を開く。リモートの欄だけに置く */
  onOpenOrphans?: () => void;
  onHasFilesChange?: (hasFiles: boolean) => void;
  toast: (m: string) => void;
}) {
  const [branch, setBranch] = useState(DEFAULT_REMOTE_BOARD);
  const [orphans, setOrphans] = useState<string[]>([]);
  const [files, setFiles] = useState<BoardEntry[]>([]);
  const [exists, setExists] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [current, setCurrent] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const ops = useMemo(() => boardOps(project, source, branch), [project, source, branch]);
  const remote = source === 'remote';
  const title = remote ? 'リモートホワイトボード' : 'ローカルホワイトボード';
  // 画面に書き込むのは人なので、投稿者は常に human とし、どの作業についてかは Worktree 名で残す（FR-040）
  const author = worktree === undefined ? 'human' : `human @ ${worktree}`;

  const reloadOrphans = useCallback(() => {
    if (!remote) return;
    api.orphans(project).then(
      (list) => setOrphans(list.map((o) => o.branch)),
      () => setOrphans([]),
    );
  }, [project, remote]);

  const reload = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        const r = await ops.list(refresh);
        setFiles(r.entries);
        setExists(r.exists);
        setLoadError('');
        if (refresh) reloadOrphans();
        return r.entries;
      } catch (e) {
        setFiles([]);
        setLoadError((e as Error).message);
        return [];
      } finally {
        setLoading(false);
      }
    },
    [ops, reloadOrphans],
  );

  // 見るホワイトボードを替えたら、選択と下書きを捨てて手元の参照から即座に読み直す
  useEffect(() => {
    setCurrent(null);
    setText('');
    setDraft('');
    setDeleting(null);
    if (defer) return;
    reload(false).then((list) => setCurrent((c) => c ?? list[0]?.name ?? null));
  }, [reload, defer]);

  useEffect(() => {
    onHasFilesChange?.(files.length > 0);
  }, [files, onHasFilesChange]);

  useEffect(() => {
    if (!remote || defer) return;
    reloadOrphans();
  }, [remote, defer, reloadOrphans]);

  useEffect(() => {
    if (!current) return setText('');
    ops.show(current).then(
      (t) => setText(t),
      (e: Error) => setText(`読み込めません: ${e.message}`),
    );
  }, [ops, current, files]);

  /** 書き込み（リモートは push を伴うため、終わるまで操作を止める） */
  const write = async (run: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(true);
    try {
      await run();
      after?.();
      await reload(false);
      toast(done);
    } catch (e) {
      toast(`${title}に書き込めません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const append = () => {
    if (!current || !draft.trim()) return;
    return write(() => ops.append(current, draft, author), remote ? `${branch} に追記して push しました` : 'ローカルホワイトボードに追記しました', () => setDraft(''));
  };
  const create = () => {
    const name = newName.trim();
    if (!name) return;
    const file = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`;
    return write(() => ops.post(file, `# ${name.replace(/\.[a-z0-9]+$/i, '')}\n`), remote ? `${branch} に ${file} を作成して push しました` : `${file} を作成しました`, () => {
      setNewName('');
      setCurrent(file);
    });
  };
  const confirmDelete = async () => {
    if (!deleting || !ops.remove) return;
    const target = deleting;
    setBusy(true);
    try {
      await ops.remove(target);
      setDeleting(null);
      const next = await reload(false);
      if (current === target) {
        setCurrent(next[0]?.name ?? null);
        setDraft('');
      }
      toast(`${branch} から ${target} を削除して push しました`);
    } catch (e) {
      toast(`${title}から削除できません: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const openFolder = async () => {
    try {
      await api.localBoardOpen(project);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const branches = Array.from(new Set([DEFAULT_REMOTE_BOARD, ...orphans, branch]));
  const Icon = remote ? CloudUpload : HardDrive;

  return (
    <div className="flex min-h-0 flex-col gap-2.5" data-testid="board-panel" data-source={source}>
      <div className="flex items-center gap-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
          <Icon className="size-4 shrink-0 text-accent-foreground" />
          {title}
        </h2>
        <span className="ml-auto shrink-0">
          {remote ? (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => reload(true)} disabled={loading || busy} data-testid="board-refresh">
              <RefreshCw className={cn(loading && 'animate-spin')} />
              取得し直す
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={openFolder} data-testid="board-open-folder">
              <FolderOpen />
              エクスプローラーで開く
            </Button>
          )}
        </span>
      </div>
      {/* いまどのホワイトボード（どこ）に書くかを常に示す（FR-050） */}
      <span className="self-start break-all rounded bg-accent px-1.5 py-0.5 font-mono text-[11px] text-accent-foreground" data-testid="board-where">
        {remote ? `origin / ${branch}` : 'この PC / .shared-board'}
      </span>
      {remote ? (
        <label className="flex items-center gap-2 text-xs text-muted-foreground" title="origin の Orphan ブランチ。他の PC とも共有され、書くたびにコミットして push します。">
          <span className="shrink-0">書き先</span>
          <NativeSelect value={branch} onChange={(e) => setBranch(e.target.value)} disabled={busy} className="h-8 font-mono text-xs" data-testid="board-branch">
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </NativeSelect>
        </label>
      ) : (
        <p className="text-xs text-muted-foreground">この PC の全 Worktree で共有します（Git 管理外）。</p>
      )}
      {loadError && (
        <Alert variant="error" data-testid="board-error">
          {title}を読めません: {loadError}
        </Alert>
      )}
      <div className="flex gap-2">
        <Input className="h-8 text-xs" placeholder="新しいファイル名（例: handoff.md）" value={newName} onChange={(e) => setNewName(e.target.value)} disabled={busy} data-testid="board-new-name" />
        <Button variant="outline" size="sm" className="h-8" onClick={create} disabled={busy || !newName.trim()} data-testid="board-create">
          <Plus />
          作成
        </Button>
      </div>
      <ul className="max-h-28 shrink-0 overflow-auto rounded-md border" data-testid="board-files">
        {files.map((f) => (
          <li key={f.name} className="flex items-center">
            <button
              type="button"
              onClick={() => setCurrent(f.name)}
              className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-xs ${current === f.name ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}
            >
              <FileText className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-mono">{f.name}</span>
              <span className="shrink-0 text-muted-foreground">{timeAgo(f.modifiedAt)}</span>
            </button>
            {ops.remove && (
              <Button
                size="icon"
                variant="ghost"
                className="mr-1 size-6 shrink-0 text-muted-foreground hover:text-destructive"
                disabled={busy}
                aria-label={`${f.name} を削除`}
                title={`${f.name} を削除`}
                data-testid={`board-delete-${f.name}`}
                onClick={() => setDeleting(f.name)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </li>
        ))}
        {files.length === 0 && !loadError && (
          <li className="px-3 py-2 text-xs text-muted-foreground" data-testid="board-empty">
            {loading
              ? '読み込み中…'
              : remote && !exists
                ? `${branch} はまだありません。ファイルを作成すると Orphan ブランチとして作られます。`
                : `${title}は空です。ファイルを作成してください。`}
          </li>
        )}
      </ul>
      {current && (
        <>
          <div className="max-h-48 min-h-16 overflow-auto rounded-md border bg-sidebar p-3 text-[13px]" data-testid="board-preview">
            <Markdown text={text} />
          </div>
          <div className="grid gap-2">
            <Textarea className="min-h-14 text-xs" rows={2} placeholder={`${current} に追記（Markdown）`} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={busy} data-testid="board-draft" />
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="min-w-0 truncate">
                投稿者: {author}
                {remote && ` ・ 書き先: ${branch}`}
              </span>
              <Button size="sm" onClick={append} disabled={busy || !draft.trim()} data-testid="board-append">
                {busy ? (remote ? 'push 中…' : '書き込み中…') : remote ? '追記して push' : '追記'}
              </Button>
            </div>
          </div>
        </>
      )}
      {onOpenOrphans && (
        <Button variant="link" size="sm" className="h-6 justify-start px-0 text-xs" onClick={onOpenOrphans} data-testid="open-orphans">
          <GitFork />
          Orphan ブランチを見る（読み取り専用）
        </Button>
      )}
      {deleting && (
        <Dialog open onOpenChange={(open) => !open && !busy && setDeleting(null)}>
          <DialogContent className={cn('max-w-md', busy && '[&>button]:hidden')} data-testid="delete-board-file-dialog">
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
              <Button variant="destructive" disabled={busy} onClick={confirmDelete} data-testid="delete-board-file-ok">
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
