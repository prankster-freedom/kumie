import { FileText, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, type BoardEntry } from './api';
import { Button } from './components/ui/button';
import { Input, Textarea } from './components/ui/input';
import { Markdown, timeAgo } from './util';

// 共有掲示板（FR-040）。一覧・プレビュー・追記・新規作成。

export function BoardPanel({ project, worktree, assignee, toast }: { project: number; worktree?: string; assignee?: string; toast: (m: string) => void }) {
  const [files, setFiles] = useState<BoardEntry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  // 担当が未指定の Worktree では投稿者名を入力させる（FR-040）。入力は Worktree ごとで、別の Worktree には引き継がない
  const [typed, setTyped] = useState({ worktree: '', name: '' });
  const needsName = worktree !== undefined && !assignee;
  const typedName = typed.worktree === worktree ? typed.name : '';
  const who = needsName ? typedName.trim() : (assignee ?? '');
  // Worktree を選んでいないときは human。空文字は投稿者が決まっていない状態
  const author = worktree === undefined ? 'human' : who && `${who} @ ${worktree}`;

  const reload = useCallback(async () => {
    const list = await api.board(project);
    setFiles(list);
    return list;
  }, [project]);

  useEffect(() => {
    reload().then(
      (list) => setCurrent((c) => c ?? list[0]?.name ?? null),
      (e: Error) => toast(`掲示板を読み込めません: ${e.message}`),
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
    if (!current || !draft.trim() || !author) return;
    try {
      await api.boardAppend(project, current, draft, author);
      setDraft('');
      await reload();
      toast('掲示板に追記しました');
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="board-panel">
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
        {files.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">掲示板は空です。ファイルを作成してください。</li>}
      </ul>
      {current && (
        <>
          <div className="min-h-24 flex-1 overflow-auto rounded-md border bg-sidebar p-3" data-testid="board-preview">
            <Markdown text={text} />
          </div>
          <div className="grid gap-2">
            <Textarea placeholder={`${current} に追記（Markdown）`} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="board-draft" />
            {needsName && (
              <Input
                placeholder="投稿者名（この Worktree は担当が未指定のため必須）"
                aria-label="投稿者名"
                value={typedName}
                onChange={(e) => setTyped({ worktree: worktree!, name: e.target.value })}
                data-testid="board-author"
              />
            )}
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>投稿者: {author || '（名前を入力してください）'}</span>
              <Button size="sm" onClick={append} disabled={!draft.trim() || !author} data-testid="board-append">
                追記
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
