import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONTEXT_FILE, type WorktreeMeta } from './types.js';

// 作業文脈ファイル（FR-032）。エージェントが最初に読むことを想定した Markdown。

export interface ContextInput {
  name: string;
  path: string;
  branch: string | null;
  sparse: string[] | null;
  meta: WorktreeMeta;
  taskUrl: string | null;
  boardDir: string;
  projectRoot: string;
}

export interface WorktreeContext extends ContextInput {
  markdown: string;
}

function q(s: string): string {
  return /[\s"']/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

export function renderContext(c: ContextInput): string {
  const m = c.meta;
  const task = m.task ? (c.taskUrl && c.taskUrl !== m.task ? `${m.task}（${c.taskUrl}）` : m.task) : '（未設定）';
  const scope = c.sparse
    ? [
        '次のディレクトリだけがチェックアウトされている（Cone モードのスパースチェックアウト）。',
        'ルート直下と、これらの祖先ディレクトリの直下のファイルも見える。それ以外は意図的に除外している。',
        '除外された場所のファイルが必要なら、推測で作らず、掲示板か担当者に相談すること。',
        '',
        ...c.sparse.map((d) => `- \`${d}/\``),
      ]
    : ['リポジトリ全体がチェックアウトされている。'];
  return [
    `# Soratree 作業文脈: ${c.name}`,
    '',
    'このファイルは Soratree が生成する（Git 管理外）。手で編集せず、`soratree assign` 等で更新する。',
    '',
    '## 割り当て',
    '',
    `- Worktree: \`${c.path}\``,
    `- ブランチ: \`${c.branch ?? '(detached)'}\``,
    `- 担当: ${m.assignee ?? '（未設定）'}`,
    `- 実行環境: ${m.environment ?? 'local'}`,
    `- タスク: ${task}`,
    `- 状態: ${m.status ?? '（未設定）'}`,
    `- メモ: ${m.note ? m.note.replace(/\r?\n/g, ' / ') : '（なし）'}`,
    '',
    '## 見えている範囲',
    '',
    ...scope,
    '',
    '## 共有掲示板',
    '',
    `- 場所: \`${c.boardDir}\`（全 Worktree 共通、Git 管理外）`,
    `- 一覧: \`soratree board list\``,
    `- 読む: \`soratree board show <ファイル名>\``,
    `- 追記: \`soratree board append <ファイル名> --text ${q('本文')}\``,
    '',
    '## 状態の申告',
    '',
    'この Worktree の中で実行すると、自分の割り当てが更新される。',
    '',
    '- 作業中: `soratree status set active --note "いまやっていること"`',
    '- 確認待ち: `soratree status set review`',
    '- 詰まった: `soratree status set blocked --note "理由"`',
    '',
  ].join('\n');
}

export async function writeContextFile(c: ContextInput): Promise<string> {
  const file = join(c.path, CONTEXT_FILE);
  await writeFile(file, renderContext(c));
  return file;
}
