import { useCallback, useEffect, useState } from 'react';
import { api, type BoardEntry } from './api';
import { Button, Markdown, inputCls, timeAgo } from './util';

// 共有掲示板（FR-040）。一覧・プレビュー・追記・新規作成。

export function BoardPanel({ project, author, toast }: { project: number; author: string; toast: (m: string) => void }) {
  const [files, setFiles] = useState<BoardEntry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');

  const reload = useCallback(async () => {
    const list = await api.board(project);
    setFiles(list);
    return list;
  }, [project]);

  useEffect(() => {
    reload().then((list) => setCurrent((c) => c ?? list[0]?.name ?? null), () => undefined);
  }, [reload]);

  useEffect(() => {
    if (!current) return setText('');
    api.boardShow(project, current).then((r) => setText(r.text), (e: Error) => setText(`読み込めません: ${e.message}`));
  }, [project, current, files]);

  const append = async () => {
    if (!current || !draft.trim()) return;
    await api.boardWrite(project, current, draft, 'append', author);
    setDraft('');
    await reload();
    toast('掲示板に追記しました');
  };
  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    const file = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`;
    try {
      await api.boardWrite(project, file, `# ${name.replace(/\.[a-z0-9]+$/i, '')}\n`, 'post');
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
        <input className={inputCls} placeholder="新しいファイル名（例: handoff.md）" value={newName} onChange={(e) => setNewName(e.target.value)} data-testid="board-new-name" />
        <Button onClick={create} data-testid="board-create">
          作成
        </Button>
      </div>
      <ul className="max-h-36 shrink-0 overflow-auto rounded-md border border-line" data-testid="board-files">
        {files.map((f) => (
          <li key={f.name}>
            <button
              type="button"
              onClick={() => setCurrent(f.name)}
              className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs ${current === f.name ? 'bg-panel-2 text-cyan' : 'hover:bg-panel-2'}`}
            >
              <span className="truncate font-mono">{f.name}</span>
              <span className="shrink-0 text-ink-dim">{timeAgo(f.modifiedAt)}</span>
            </button>
          </li>
        ))}
        {files.length === 0 && <li className="px-3 py-2 text-xs text-ink-dim">掲示板は空です。ファイルを作成してください。</li>}
      </ul>
      {current && (
        <>
          <div className="min-h-24 flex-1 overflow-auto rounded-md border border-line bg-sky-deep p-3" data-testid="board-preview">
            <Markdown text={text} />
          </div>
          <div className="grid gap-2">
            <textarea className={`${inputCls} min-h-16`} placeholder={`${current} に追記（Markdown）`} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="board-draft" />
            <div className="flex items-center justify-between text-xs text-ink-dim">
              <span>投稿者: {author}</span>
              <Button variant="primary" onClick={append} disabled={!draft.trim()} data-testid="board-append">
                追記
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
