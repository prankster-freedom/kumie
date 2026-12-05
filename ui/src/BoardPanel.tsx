import { FileText, FolderOpen, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, type BoardEntry } from './api';
import { Button } from './components/ui/button';
import { Input, Textarea } from './components/ui/input';
import { Markdown, timeAgo } from './util';

// ローカルホワイトボード（FR-040）。一覧・プレビュー・追記・新規作成・フォルダを開く。

export function BoardPanel({ project, worktree, toast }: { project: number; worktree?: string; toast: (m: string) => void }) {
  const [files, setFiles] = useState<BoardEntry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  // 画面に書き込むのは人なので、投稿者は常に human とし、どの作業についてかは Worktree 名で残す（FR-040）
  const author = worktree === undefined ? 'human' : `human @ ${worktree}`;

  const reload = useCallback(async () => {
    const list = await api.board(project);
    setFiles(list);
    return list;
  }, [project]);

  useEffect(() => {
    reload().then(
      (list) => setCurrent((c) => c ?? list[0]?.name ?? null),
      (e: Error) => toast(`ローカルホワイトボードを読み込めません: ${e.message}`),
    );
  }, [reload, toast]);

  useEffect(() => {
    if (!current) return setText('');
    api.boardShow(project, current).then(
      (r) => setText(r.text),
      (e: Error) => setText(`読み込めません: ${e.message}`),
    );
  }, [project, current, files]);

  const append = async () => {
    if (!current || !draft.trim()) return;
    try {
      await api.boardAppend(project, current, draft, author);
      setDraft('');
      await reload();
      toast('ローカルホワイトボードに追記しました');
    } catch (e) {
      toast(`追記できません: ${(e as Error).message}`);
    }
  };
  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    const file = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`;
    try {
      await api.boardPost(project, file, `# ${name.replace(/\.[a-z0-9]+$/i, '')}\n`);
      setNewName('');
      await reload();
      setCurrent(file);
    } catch (e) {
      toast(`作成できません: ${(e as Error).message}`);
    }
  };
  const openFolder = async () => {
    try {
      await api.boardOpen(project);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="board-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">ローカルホワイトボード</h2>
        <Button variant="outline" size="sm" onClick={openFolder} data-testid="board-open-folder">
          <FolderOpen />
          エクスプローラーで開く
        </Button>
      </div>
      <div className="flex gap-2">
        <Input placeholder="新しいファイル名（例: handoff.md）" value={newName} onChange={(e) => setNewName(e.target.value)} data-testid="board-new-name" />
        <Button variant="outline" onClick={create} disabled={!newName.trim()} data-testid="board-create">
          <Plus />
          作成
        </Button>
      </div>
      <ul className="max-h-36 shrink-0 overflow-auto rounded-md border" data-testid="board-files">
        {files.map((f) => (
          <li key={f.name}>
            <button
              type="button"
              onClick={() => setCurrent(f.name)}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs ${current === f.name ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}
            >
              <FileText className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-mono">{f.name}</span>
              <span className="shrink-0 text-muted-foreground">{timeAgo(f.modifiedAt)}</span>
            </button>
          </li>
        ))}
        {files.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">ローカルホワイトボードは空です。ファイルを作成してください。</li>}
      </ul>
      {current && (
        <>
          <div className="min-h-24 flex-1 overflow-auto rounded-md border bg-sidebar p-3" data-testid="board-preview">
            <Markdown text={text} />
          </div>
          <div className="grid gap-2">
            <Textarea placeholder={`${current} に追記（Markdown）`} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="board-draft" />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>投稿者: {author}</span>
              <Button size="sm" onClick={append} disabled={!draft.trim()} data-testid="board-append">
                追記
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
