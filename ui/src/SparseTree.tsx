import { ChevronDown, ChevronRight, Folder } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TreeInfo } from './api';
import { Checkbox } from './components/ui/checkbox';
import { humanBytes, humanTokens } from './util';

// チェックボックス付きのディレクトリツリー（FR-020・021）。Cone モードなのでディレクトリ単位で選ぶ。

interface Node {
  path: string;
  name: string;
  files: number;
  bytes: number;
  sized: number;
  children: Node[];
}

function build(tree: TreeInfo): Node[] {
  const byPath = new Map<string, Node>();
  const roots: Node[] = [];
  for (const d of [...tree.dirs].sort((a, b) => a.path.localeCompare(b.path))) {
    const node: Node = { path: d.path, name: d.path.split('/').pop()!, files: d.files, bytes: d.bytes, sized: d.sizedFiles, children: [] };
    byPath.set(d.path, node);
    const parent = d.path.includes('/') ? byPath.get(d.path.slice(0, d.path.lastIndexOf('/'))) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

/** 選択したディレクトリの合計（入れ子の選択は重複して数えない）。ルート直下のファイルは常に含む。 */
export function selectionTotals(tree: TreeInfo, selected: Set<string>) {
  const top = tree.dirs.filter((d) => !d.path.includes('/'));
  if (selected.size === 0) {
    return {
      files: tree.totalFiles,
      bytes: tree.rootFiles.bytes + top.reduce((a, d) => a + d.bytes, 0),
      sized: tree.rootFiles.sizedFiles + top.reduce((a, d) => a + d.sizedFiles, 0),
      all: true,
    };
  }
  const picked = [...selected].filter((p) => ![...selected].some((q) => q !== p && p.startsWith(`${q}/`)));
  const stat = new Map(tree.dirs.map((d) => [d.path, d]));
  let files = tree.rootFiles.files;
  let bytes = tree.rootFiles.bytes;
  let sized = tree.rootFiles.sizedFiles;
  for (const p of picked) {
    const s = stat.get(p);
    if (!s) continue;
    files += s.files;
    bytes += s.bytes;
    sized += s.sizedFiles;
  }
  return { files, bytes, sized, all: false };
}

function Row({ node, depth, selected, toggle, showSize }: { node: Node; depth: number; selected: Set<string>; toggle: (p: string) => void; showSize: boolean }) {
  const [open, setOpen] = useState(false);
  const covered = [...selected].some((s) => node.path.startsWith(`${s}/`));
  const direct = selected.has(node.path);
  const partial = !direct && !covered && [...selected].some((s) => s.startsWith(`${node.path}/`));
  const checked: boolean | 'indeterminate' = direct || covered ? true : partial ? 'indeterminate' : false;
  const id = `tree-${node.path}`;
  return (
    <li>
      <div className="flex items-center gap-1.5 rounded px-1 py-1 hover:bg-muted" style={{ paddingLeft: depth * 16 + 4 }}>
        <button
          type="button"
          className={`grid size-5 place-items-center rounded text-muted-foreground hover:text-foreground ${node.children.length ? '' : 'invisible'}`}
          onClick={() => setOpen(!open)}
          aria-label={open ? '閉じる' : '開く'}
        >
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
        <Checkbox
          id={id}
          checked={checked}
          disabled={covered}
          title={partial ? 'サブフォルダが選択されています' : undefined}
          onCheckedChange={() => toggle(node.path)}
          data-testid={`tree-check-${node.path}`}
        />
        <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
          <Folder className="size-4 shrink-0 text-accent-foreground" />
          <span className="truncate font-mono text-[13px]">{node.name}/</span>
        </label>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {node.files} files
          {showSize && node.sized > 0 && <> · {humanBytes(node.bytes)} · ~{humanTokens(node.bytes)} tok</>}
        </span>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <Row key={c.path} node={c} depth={depth + 1} selected={selected} toggle={toggle} showSize={showSize} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function SparseTree({ tree, selected, onChange }: { tree: TreeInfo; selected: Set<string>; onChange: (next: Set<string>) => void }) {
  const roots = useMemo(() => build(tree), [tree]);
  const toggle = (p: string) => {
    const next = new Set(selected);
    if (next.has(p)) next.delete(p);
    else {
      next.add(p);
      // 子の選択は親に含まれるので外す
      for (const s of [...next]) if (s.startsWith(`${p}/`)) next.delete(s);
    }
    onChange(next);
  };
  const totals = selectionTotals(tree, selected);
  const sizeNote = {
    github: 'ファイルサイズは GitHub から取得',
    local: 'ファイルサイズは取得済みのみ実測',
    none: 'ファイルサイズは不明（ファイル数のみ）',
  }[tree.sizeSource];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="rounded-md border bg-accent px-3 py-2 text-xs" data-testid="sparse-totals">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-medium">
            {totals.all ? '全体' : `${selected.size} フォルダ選択`}：<b className="tabular-nums">{totals.files}</b> files
          </span>
          {tree.sizeSource !== 'none' && totals.sized > 0 && (
            <span className="text-accent-foreground">
              {humanBytes(totals.bytes)} · 推定 ~{humanTokens(totals.bytes)} tokens{totals.sized < totals.files ? '（一部不明）' : ''}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-muted-foreground">
          {sizeNote}。ルート直下のファイル（{tree.rootFiles.files}）は常に含まれます。
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto rounded-md border p-1" data-testid="sparse-tree">
        {roots.map((n) => (
          <Row key={n.path} node={n} depth={0} selected={selected} toggle={toggle} showSize={tree.sizeSource !== 'none'} />
        ))}
        {roots.length === 0 && <li className="p-2 text-muted-foreground">ディレクトリがありません。</li>}
      </ul>
    </div>
  );
}
