#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  SoratreeError,
  Soratree,
  STATUSES,
  gitVersion,
  initProject,
  listProjects,
  registerProject,
  unregisterProject,
  type WorktreeMeta,
  type WorkStatus,
} from '../core/index.js';
import { formatRemote, formatTree, formatWorktree, formatWorktrees, table } from './format.js';

// soratree CLI（ARC-002）。参照系は --json で JSON を出す（FR-034）。

const OPTIONS = {
  json: { type: 'boolean' },
  root: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  branch: { type: 'string', short: 'b' },
  base: { type: 'string' },
  sparse: { type: 'string' },
  assignee: { type: 'string', short: 'a' },
  env: { type: 'string' },
  task: { type: 'string', short: 't' },
  status: { type: 'string', short: 's' },
  note: { type: 'string', short: 'n' },
  'link-board': { type: 'boolean' },
  force: { type: 'boolean', short: 'f' },
  stash: { type: 'boolean' },
  ref: { type: 'string' },
  depth: { type: 'string' },
  text: { type: 'string' },
  file: { type: 'string' },
  author: { type: 'string' },
  overwrite: { type: 'boolean' },
  port: { type: 'string' },
  open: { type: 'boolean' },
} as const;

type Values = ReturnType<typeof parse>['values'];

function parse(argv: string[]) {
  return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
}

/** 表示用の版。リリースビルドでは dist/version.json の `X.Y.Z (build id: <run_id>)`、それ以外は package.json の版。 */
export function packageVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  try {
    const stamped = JSON.parse(readFileSync(join(here, '..', 'version.json'), 'utf8')) as { version?: unknown };
    if (typeof stamped.version === 'string' && stamped.version) return stamped.version;
  } catch {
    // version.json がない（開発中のビルド）ときは package.json の版を使う
  }
  const pkg = JSON.parse(readFileSync(join(here, '..', '..', 'package.json'), 'utf8')) as { version: string };
  return pkg.version;
}

const HELP = `soratree — 人間と AI エージェントのための Git Worktree オーケストレーター

使い方: soratree <コマンド> [引数] [オプション]

プロジェクト
  init <url> [dir]              ベア＋パーシャルクローンしてプロジェクトを作る（url 省略で既存の .bare を取り込む）
  projects [add|remove <dir>]   登録済みプロジェクトの一覧・登録・解除
  fetch                         リモートの最新を取得する
  ui [--port N] [--open]        ダッシュボード（ローカル Web UI）を起動する

Worktree
  list                          Worktree の一覧と状態
  add <name> [--branch B] [--base REF] [--sparse d1,d2] [--assignee A] [--task T] [--note N] [--link-board]
  remove <name> [--force]       Worktree を削除する（未コミット変更があれば --force が必要）
  assign <name> [--assignee A] [--env local|remote] [--task T] [--status S] [--note N]
  show <name>                   1 件の詳細

エージェント向け（Worktree の中で実行すると名前を省略できる）
  status                        自分の割り当てを表示する
  status set <${STATUSES.join('|')}> [--note N]
  context [name]                作業文脈（.soratree-context.md と同じ内容）

スパースチェックアウト
  sparse tree [name] [--ref REF] [--depth N]   ディレクトリとファイル数・推定トークン
  sparse list [name]
  sparse set <name> <dir...> [--stash] [--force]
  sparse disable <name>

コミュニケーション
  remote                        エージェントのリモートブランチ（推測）
  board list | show <f> | post <f> [--text T|--file F] | append <f> [--text T] [--author A]
  orphan list | orphan show <branch> [path]

共通: --json（機械可読な出力）、--root <dir>（プロジェクトの指定）、--version`;

interface Ctx {
  v: Values;
  args: string[];
  out: (data: unknown, text?: string) => void;
}

function soratree(v: Values): Soratree {
  return Soratree.open(v.root ?? process.cwd());
}

async function readText(v: Values): Promise<string> {
  if (v.text !== undefined) return v.text;
  if (v.file) return readFile(resolve(v.file), 'utf8');
  if (process.stdin.isTTY) throw new SoratreeError('INVALID_ARGUMENT', '--text か --file、または標準入力で本文を渡してください');
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function need(args: string[], i: number, what: string): string {
  const a = args[i];
  if (!a) throw new SoratreeError('INVALID_ARGUMENT', `${what} を指定してください（soratree --help）`);
  return a;
}

function metaFrom(v: Values): WorktreeMeta {
  return {
    assignee: v.assignee as WorktreeMeta['assignee'],
    environment: v.env as WorktreeMeta['environment'],
    task: v.task,
    status: v.status as WorkStatus | undefined,
    note: v.note,
  };
}

/** 名前の指定がなければカレントディレクトリの Worktree */
async function nameOrHere(s: Soratree, name: string | undefined): Promise<string> {
  return name ?? (await s.worktreeAt(process.cwd())).name;
}

const commands: Record<string, (c: Ctx) => Promise<void>> = {
  async init({ args, out }) {
    const url = args[0];
    const dir = resolve(args[1] ?? (url ? url.replace(/\/+$/, '').split(/[/:]/).pop()!.replace(/\.git$/, '') : '.'));
    const [maj, min] = await gitVersion();
    if (maj < 2 || (maj === 2 && min < 38)) throw new SoratreeError('UNSUPPORTED', `Git 2.38 以降が必要です（現在 ${maj}.${min}）`);
    const p = await initProject(dir, url);
    out({ root: p.root }, `プロジェクトを作成しました: ${p.root}\n次: cd ${p.root} && soratree add <name> --sparse <dir>`);
  },
  async projects({ args, out }) {
    const sub = args[0];
    let list;
    if (sub === 'add') list = await registerProject(need(args, 1, 'ディレクトリ'));
    else if (sub === 'remove') list = await unregisterProject(need(args, 1, 'ディレクトリ'));
    else list = await listProjects();
    out(list, table([['ID', 'NAME', 'ROOT'], ...list.map((p) => [String(p.id), p.name + (p.exists ? '' : ' (missing)'), p.root])]));
  },
  async fetch({ v, out }) {
    await soratree(v).project.fetch();
    out({ ok: true }, 'フェッチしました。');
  },
  async list({ v, out }) {
    const list = await soratree(v).list();
    out(list, formatWorktrees(list));
  },
  async show({ v, args, out }) {
    const s = soratree(v);
    const wt = await s.get(await nameOrHere(s, args[0]));
    out(wt, formatWorktree(wt));
  },
  async add({ v, args, out }) {
    const wt = await soratree(v).add({
      name: need(args, 0, 'Worktree 名'),
      branch: v.branch,
      base: v.base,
      sparse: v.sparse ? v.sparse.split(',') : [],
      linkBoard: v['link-board'],
      meta: Object.fromEntries(Object.entries(metaFrom(v)).filter(([, x]) => x !== undefined)),
    });
    const warn = v['link-board'] && process.platform === 'win32' ? '\n注意: Windows では掲示板へのリンクを作りません（文脈ファイルの絶対パスを使ってください）。' : '';
    out(wt, `Worktree を作成しました: ${wt.path}\n文脈ファイル: ${wt.contextFile}${warn}`);
  },
  async remove({ v, args, out }) {
    const name = need(args, 0, 'Worktree 名');
    await soratree(v).remove(name, v.force);
    out({ removed: name }, `削除しました: ${name}`);
  },
  async assign({ v, args, out }) {
    const wt = await soratree(v).assign(need(args, 0, 'Worktree 名'), metaFrom(v));
    out(wt, formatWorktree(wt));
  },
  async status({ v, args, out }) {
    const s = soratree(v);
    const here = await s.worktreeAt(process.cwd());
    if (args[0] === 'set') {
      const status = need(args, 1, '状態') as WorkStatus;
      const wt = await s.assign(here.name, { status, note: v.note });
      out(wt, `${wt.name}: ${wt.meta.status}${wt.meta.note ? ` — ${wt.meta.note}` : ''}`);
      return;
    }
    if (args[0]) throw new SoratreeError('INVALID_ARGUMENT', `不明なサブコマンド: status ${args[0]}`);
    out(here, formatWorktree(here));
  },
  async context({ v, args, out }) {
    const s = soratree(v);
    const c = await s.context(await nameOrHere(s, args[0]));
    out(c, c.markdown);
  },
  sparse: sparseCommand,
  async remote({ v, out }) {
    const list = await soratree(v).remote();
    out(list, formatRemote(list));
  },
  board: boardCommand,
  orphan: orphanCommand,
  async ui({ v, out }) {
    const { startServer, openBrowser } = await import('../server/server.js');
    const srv = await startServer({ port: v.port ? Number(v.port) : 0, root: v.root });
    out({ url: srv.url }, `Soratree UI: ${srv.url}\n（Ctrl+C で終了）`);
    if (v.open) openBrowser(srv.url);
    await new Promise(() => undefined);
  },
};

async function sparseCommand({ v, args, out }: Ctx): Promise<void> {
  const s = soratree(v);
  const sub = args[0] ?? 'list';
  if (sub === 'tree') {
    const name = args[1] ?? (v.ref ? undefined : await s.worktreeAt(process.cwd()).then((w) => w.name).catch(() => undefined));
    const t = await s.tree({ ref: v.ref, worktree: name });
    out(t, formatTree(t, v.depth ? Number(v.depth) : 2));
  } else if (sub === 'list') {
    const wt = await s.get(await nameOrHere(s, args[1]));
    out(wt.sparse, wt.sparse ? wt.sparse.join('\n') : '(all)');
  } else if (sub === 'set' || sub === 'disable') {
    const name = need(args, 1, 'Worktree 名');
    const dirs = sub === 'set' ? args.slice(2) : [];
    if (sub === 'set' && dirs.length === 0) throw new SoratreeError('INVALID_ARGUMENT', 'ディレクトリを 1 つ以上指定してください（全体に戻すには sparse disable）');
    const wt = await s.setSparse(name, dirs, { stash: v.stash, force: v.force });
    out(wt.sparse, `${name}: ${wt.sparse ? wt.sparse.join(', ') : '(all)'}`);
  } else {
    throw new SoratreeError('INVALID_ARGUMENT', `不明なサブコマンド: sparse ${sub}`);
  }
}

async function defaultAuthor(s: Soratree, v: Values): Promise<string> {
  if (v.author) return v.author;
  if (process.env.SORATREE_AUTHOR) return process.env.SORATREE_AUTHOR;
  try {
    const wt = await s.worktreeAt(process.cwd());
    return `${wt.meta.assignee ?? 'human'} @ ${wt.name}`;
  } catch {
    return 'human';
  }
}

async function boardCommand({ v, args, out }: Ctx): Promise<void> {
  const s = soratree(v);
  const sub = args[0] ?? 'list';
  if (sub === 'list') {
    const list = await s.board.list();
    out(list, list.length ? table([['FILE', 'SIZE', 'MODIFIED'], ...list.map((e) => [e.name, String(e.size), e.modifiedAt])]) : `掲示板は空です: ${s.board.dir}`);
  } else if (sub === 'show') {
    const name = need(args, 1, 'ファイル名');
    const text = await s.board.show(name);
    out({ name, text }, text);
  } else if (sub === 'post' || sub === 'append') {
    const name = need(args, 1, 'ファイル名');
    const text = await readText(v);
    const e = sub === 'post' ? await s.board.post(name, text, v.overwrite) : await s.board.append(name, text, await defaultAuthor(s, v));
    out(e, `${sub === 'post' ? '作成' : '追記'}しました: ${join(s.board.dir, e.name)}`);
  } else {
    throw new SoratreeError('INVALID_ARGUMENT', `不明なサブコマンド: board ${sub}`);
  }
}

async function orphanCommand({ v, args, out }: Ctx): Promise<void> {
  const s = soratree(v);
  const sub = args[0] ?? 'list';
  if (sub === 'list') {
    const list = await s.orphans();
    out(list, list.length ? table([['BRANCH', 'LAST COMMIT', 'SUBJECT'], ...list.map((b) => [b.branch, b.date, b.subject])]) : 'Orphan ブランチはありません。');
  } else if (sub === 'show') {
    const branch = need(args, 1, 'ブランチ');
    if (args[2]) {
      const text = await s.orphanShow(branch, args[2]);
      out({ branch, path: args[2], text }, text);
    } else {
      const files = await s.orphanFiles(branch);
      out(files, files.join('\n'));
    }
  } else {
    throw new SoratreeError('INVALID_ARGUMENT', `不明なサブコマンド: orphan ${sub}`);
  }
}

const EXIT: Partial<Record<string, number>> = { INVALID_ARGUMENT: 2, DIRTY_PATHS: 3, DIRTY_WORKTREE: 3, NOT_FOUND: 4, NOT_A_PROJECT: 4 };

export async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parse(argv);
  } catch (e) {
    process.stderr.write(`${(e as Error).message}\n`);
    return 2;
  }
  const { values: v, positionals } = parsed;
  if (v.version) {
    process.stdout.write(`${packageVersion()}\n`);
    return 0;
  }
  const [cmd, ...args] = positionals;
  if (v.help || !cmd) {
    process.stdout.write(`${HELP}\n`);
    return cmd || v.help ? 0 : 2;
  }
  const handler = commands[cmd];
  const out = (data: unknown, text?: string) =>
    process.stdout.write(v.json ? `${JSON.stringify(data, null, 2)}\n` : `${text ?? JSON.stringify(data, null, 2)}\n`);
  try {
    if (!handler) throw new SoratreeError('INVALID_ARGUMENT', `不明なコマンド: ${cmd}（soratree --help）`);
    await handler({ v, args, out });
    return 0;
  } catch (e) {
    const err = e instanceof SoratreeError ? e : new SoratreeError('GIT_FAILED', (e as Error).message);
    if (v.json) process.stdout.write(`${JSON.stringify({ error: err.toJSON() }, null, 2)}\n`);
    else {
      process.stderr.write(`エラー: ${err.message}\n`);
      const paths = (err.details as { paths?: string[] } | undefined)?.paths;
      if (paths) process.stderr.write(`${paths.map((p) => `  ${p}`).join('\n')}\n--stash で退避して適用、--force で強制適用できます。\n`);
    }
    return EXIT[err.code] ?? 1;
  }
}

/** 直接実行されたとき（npm の bin のシンボリックリンク経由を含む）だけ main を動かす。テストからは main を呼ぶ。 */
function invokedDirectly(): boolean {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
