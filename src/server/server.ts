import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Soratree,
  SoratreeError,
  findProjectRoot,
  initProject,
  listProjects,
  registerProject,
  unregisterProject,
  type WorktreeMeta,
} from '../core/index.js';

// ローカル API サーバー（ARC-003、ARC-012）。

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const MAX_BODY = 1024 * 1024;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

const STATUS_OF: Record<string, number> = {
  INVALID_ARGUMENT: 400,
  NOT_FOUND: 404,
  NOT_A_PROJECT: 404,
  ALREADY_EXISTS: 409,
  DIRTY_PATHS: 409,
  DIRTY_WORKTREE: 409,
  LOCK_TIMEOUT: 423,
  UNSUPPORTED: 400,
};

type Json = Record<string, unknown>;
interface Req {
  method: string;
  params: string[];
  query: URLSearchParams;
  body: Json;
}
type Handler = (r: Req) => Promise<unknown>;

async function soratreeOf(id: string): Promise<Soratree> {
  const p = (await listProjects()).find((x) => String(x.id) === id);
  if (!p) throw new SoratreeError('NOT_FOUND', `プロジェクトが見つかりません: ${id}`);
  return Soratree.open(p.root);
}

function str(body: Json, key: string): string | undefined {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new SoratreeError('INVALID_ARGUMENT', `${key} は文字列で指定してください`);
  return v;
}

function strList(body: Json, key: string): string[] {
  const v = body[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
    throw new SoratreeError('INVALID_ARGUMENT', `${key} は文字列の配列で指定してください`);
  }
  return v as string[];
}

function metaOf(body: Json): WorktreeMeta {
  const m: WorktreeMeta = {};
  for (const k of ['assignee', 'environment', 'task', 'status', 'note'] as const) {
    const v = str(body, k);
    if (v !== undefined) (m as Record<string, string>)[k] = v;
  }
  return m;
}

/** ルート定義（ARC-012 の表と対応） */
const ROUTES: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/projects$/, () => listProjects()],
  ['POST', /^\/api\/projects$/, async ({ body }) => {
    const dir = str(body, 'dir');
    if (!dir) throw new SoratreeError('INVALID_ARGUMENT', 'dir を指定してください');
    const url = str(body, 'url');
    if (url) await initProject(resolve(dir), url);
    else await registerProject(resolve(dir));
    return listProjects();
  }],
  ['DELETE', /^\/api\/projects\/(\d+)$/, async ({ params }) => {
    const p = (await listProjects()).find((x) => String(x.id) === params[0]);
    if (!p) throw new SoratreeError('NOT_FOUND', 'プロジェクトが見つかりません');
    return unregisterProject(p.root);
  }],
  ['POST', /^\/api\/p\/(\d+)\/fetch$/, async ({ params }) => {
    await (await soratreeOf(params[0])).project.fetch();
    return { ok: true };
  }],
  ['GET', /^\/api\/p\/(\d+)\/info$/, async ({ params }) => {
    const s = await soratreeOf(params[0]);
    return {
      root: s.project.root,
      boardDir: s.project.boardDir,
      defaultBranch: await s.project.defaultBranch(),
      remoteUrl: await s.project.remoteUrl(),
      github: await s.github(),
      platform: process.platform,
    };
  }],
  ['GET', /^\/api\/p\/(\d+)\/worktrees$/, async ({ params }) => (await soratreeOf(params[0])).list()],
  ['POST', /^\/api\/p\/(\d+)\/worktrees$/, async ({ params, body }) => {
    const name = str(body, 'name');
    if (!name) throw new SoratreeError('INVALID_ARGUMENT', 'name を指定してください');
    return (await soratreeOf(params[0])).add({
      name,
      branch: str(body, 'branch'),
      base: str(body, 'base'),
      sparse: strList(body, 'sparse'),
      linkBoard: body.linkBoard === true,
      meta: metaOf(body),
    });
  }],
  ['DELETE', /^\/api\/p\/(\d+)\/worktrees\/([^/]+)$/, async ({ params, query }) => {
    await (await soratreeOf(params[0])).remove(params[1], query.get('force') === '1');
    return { removed: params[1] };
  }],
  ['PUT', /^\/api\/p\/(\d+)\/worktrees\/([^/]+)\/meta$/, async ({ params, body }) =>
    (await soratreeOf(params[0])).assign(params[1], metaOf(body))],
  ['GET', /^\/api\/p\/(\d+)\/worktrees\/([^/]+)\/context$/, async ({ params }) =>
    (await soratreeOf(params[0])).context(params[1])],
  ['PUT', /^\/api\/p\/(\d+)\/worktrees\/([^/]+)\/sparse$/, async ({ params, body }) =>
    (await soratreeOf(params[0])).setSparse(params[1], strList(body, 'dirs'), {
      stash: body.stash === true,
      force: body.force === true,
    })],
  ['GET', /^\/api\/p\/(\d+)\/branches$/, async ({ params }) => (await soratreeOf(params[0])).project.branches()],
  ['GET', /^\/api\/p\/(\d+)\/tree$/, async ({ params, query }) =>
    (await soratreeOf(params[0])).tree({ ref: query.get('ref') ?? undefined, worktree: query.get('worktree') ?? undefined })],
  ['GET', /^\/api\/p\/(\d+)\/remote$/, async ({ params }) => (await soratreeOf(params[0])).remote()],
  ['GET', /^\/api\/p\/(\d+)\/board$/, async ({ params }) => (await soratreeOf(params[0])).board.list()],
  ['GET', /^\/api\/p\/(\d+)\/board\/(.+)$/, async ({ params }) => {
    const s = await soratreeOf(params[0]);
    return { name: params[1], text: await s.board.show(params[1]) };
  }],
  ['POST', /^\/api\/p\/(\d+)\/board\/(.+)$/, async ({ params, body }) => {
    const s = await soratreeOf(params[0]);
    const text = str(body, 'text') ?? '';
    if (body.mode === 'post') return s.board.post(params[1], text, body.overwrite === true);
    return s.board.append(params[1], text, str(body, 'author') || 'human');
  }],
  ['GET', /^\/api\/p\/(\d+)\/orphans$/, async ({ params }) => (await soratreeOf(params[0])).orphans()],
  ['GET', /^\/api\/p\/(\d+)\/orphans\/(.+)$/, async ({ params, query }) => {
    const s = await soratreeOf(params[0]);
    const path = query.get('path');
    if (path) return { branch: params[1], path, text: await s.orphanShow(params[1], path) };
    return s.orphanFiles(params[1]);
  }],
];

function send(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<Json> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new SoratreeError('INVALID_ARGUMENT', '要求が大きすぎます');
    chunks.push(c as Buffer);
  }
  if (size === 0) return {};
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new SoratreeError('INVALID_ARGUMENT', 'JSON オブジェクトを送ってください');
  return data as Json;
}

function tokenOk(given: string | undefined, token: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL, token: string): Promise<void> {
  if (!tokenOk(req.headers['x-soratree-token'] as string | undefined, token)) {
    send(res, 403, { error: { code: 'FORBIDDEN', message: 'トークンが一致しません' } });
    return;
  }
  const method = req.method ?? 'GET';
  // 本文を持つ変更系は JSON に限る。DELETE は本文を持たず、独自ヘッダー（トークン）の必須でプリフライトが必ず起きる
  if ((method === 'POST' || method === 'PUT') && !(req.headers['content-type'] ?? '').startsWith('application/json')) {
    send(res, 415, { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'application/json で送ってください' } });
    return;
  }
  for (const [m, re, handler] of ROUTES) {
    const match = re.exec(url.pathname);
    if (!match || m !== method) continue;
    try {
      const params = match.slice(1).map((s) => decodeURIComponent(s));
      const body = method === 'GET' ? {} : await readBody(req);
      send(res, 200, (await handler({ method, params, query: url.searchParams, body })) ?? null);
    } catch (e) {
      const err = e instanceof SoratreeError ? e : new SoratreeError('GIT_FAILED', (e as Error).message);
      send(res, STATUS_OF[err.code] ?? 500, { error: err.toJSON() });
    }
    return;
  }
  send(res, 404, { error: { code: 'NOT_FOUND', message: `API がありません: ${method} ${url.pathname}` } });
}

async function serveStatic(res: ServerResponse, pathname: string, token: string): Promise<void> {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  let file = resolve(UI_DIR, rel || 'index.html');
  if (!file.startsWith(UI_DIR + sep) && file !== UI_DIR) file = join(UI_DIR, 'index.html');
  if (!existsSync(file) || extname(file) === '') file = join(UI_DIR, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('UI がビルドされていません（npm run build）');
    return;
  }
  let data: Buffer | string = await readFile(file);
  if (file.endsWith('index.html')) {
    data = data.toString('utf8').replace('</head>', `<meta name="soratree-token" content="${token}"></head>`);
  }
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
  });
  res.end(data);
}

export interface StartOptions {
  port?: number;
  /** 起動時に登録するプロジェクト（省略時はカレントディレクトリから探す） */
  root?: string;
  token?: string;
}

export interface RunningServer {
  url: string;
  port: number;
  token: string;
  server: Server;
  close(): Promise<void>;
}

export async function startServer(opts: StartOptions = {}): Promise<RunningServer> {
  const root = findProjectRoot(opts.root ?? process.cwd());
  if (root) await registerProject(root);
  const token = opts.token ?? randomBytes(24).toString('hex');
  let port = 0;
  const server = createServer((req, res) => {
    const host = req.headers.host ?? '';
    // DNS リバインディング対策: ループバックの名前以外の Host を拒否する（ARC-012）
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
      res.writeHead(421, { 'Content-Type': 'text/plain' });
      res.end('Misdirected Request');
      return;
    }
    const url = new URL(req.url ?? '/', `http://${host}`);
    const work = url.pathname.startsWith('/api/') ? handleApi(req, res, url, token) : serveStatic(res, url.pathname, token);
    work.catch((e: Error) => {
      if (!res.headersSent) send(res, 500, { error: { code: 'INTERNAL', message: e.message } });
      else res.end();
    });
  });
  await new Promise<void>((ok, ng) => {
    server.once('error', ng);
    server.listen(opts.port ?? 0, '127.0.0.1', () => ok());
  });
  port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    token,
    server,
    close: () => new Promise((ok) => server.close(() => ok())),
  };
}

/** 既定のブラウザで開く。失敗しても無視する（URL は表示済み）。 */
export function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    spawn(cmd, args as string[], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => undefined).unref();
  } catch {
    // 無視
  }
}
