import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { makeFixture, type Fixture } from './helpers.js';

// 配布物の API サーバー（dist/server/server.js）を動かす。テスト仕様: doc/4.test_spec/cli-server.md

interface Res {
  status: number;
  body: string;
  json: () => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Record<string, string | string[] | undefined>;
}

function call(port: number, method: string, path: string, opts: { token?: string; host?: string; body?: unknown; type?: string } = {}): Promise<Res> {
  return new Promise((ok, ng) => {
    const data = opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          Host: opts.host ?? `127.0.0.1:${port}`,
          ...(opts.token ? { 'X-Soratree-Token': opts.token } : {}),
          ...(data !== undefined ? { 'Content-Type': opts.type ?? 'application/json' } : {}),
        },
      },
      (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => ok({ status: res.statusCode ?? 0, body, json: () => JSON.parse(body), headers: res.headers }));
      },
    );
    req.on('error', ng);
    req.end(data);
  });
}

describe('API サーバー', () => {
  let f: Fixture;
  let srv: { port: number; token: string; close: () => Promise<void> };
  let t: string;
  let port: number;
  before(async () => {
    f = await makeFixture();
    // 配布物を使う（UI の静的ファイルを含む）
    const mod = (await import(new URL('../../dist/server/server.js', import.meta.url).href)) as typeof import('../src/server/server.js');
    srv = await mod.startServer({ root: f.root });
    t = srv.token;
    port = srv.port;
  });
  after(async () => {
    await srv.close();
    f.cleanup();
  });

  test('TC-SRV-001 トークンのない・誤った要求は 403', async () => {
    assert.equal((await call(port, 'GET', '/api/projects')).status, 403);
    assert.equal((await call(port, 'GET', '/api/projects', { token: 'x'.repeat(48) })).status, 403);
    assert.equal((await call(port, 'GET', '/api/projects', { token: t })).status, 200);
  });

  test('TC-SRV-002 ループバック以外の Host は 421（DNS リバインディング対策）', async () => {
    assert.equal((await call(port, 'GET', '/', { host: `evil.example:${port}` })).status, 421);
    assert.equal((await call(port, 'GET', '/api/projects', { token: t, host: `evil.example:${port}` })).status, 421);
    assert.equal((await call(port, 'GET', '/', { host: `localhost:${port}` })).status, 200);
  });

  test('TC-SRV-003 変更系は application/json 以外を 415 で拒否する（CSRF 対策）', async () => {
    const r = await call(port, 'POST', '/api/p/1/fetch', { token: t, body: 'a=1', type: 'application/x-www-form-urlencoded' });
    assert.equal(r.status, 415);
    assert.equal((await call(port, 'POST', '/api/p/1/fetch', { token: t, body: {} })).status, 200);
  });

  test('TC-SRV-004 UI の HTML にトークンを埋め込み、セキュリティヘッダーを付ける', async () => {
    const r = await call(port, 'GET', '/');
    assert.equal(r.status, 200);
    assert.ok(r.body.includes(`<meta name="soratree-token" content="${t}">`));
    assert.match(String(r.headers['content-security-policy']), /default-src 'self'/);
    assert.equal(r.headers['x-frame-options'], 'DENY');
    const traversal = await call(port, 'GET', '/..%2f..%2fpackage.json');
    assert.ok(!traversal.body.includes('"devDependencies"'), 'UI フォルダの外は配信しない');
  });

  test('TC-SRV-005 Worktree の作成・一覧・割り当て・スパース・削除を API で行える', async () => {
    const created = await call(port, 'POST', '/api/p/1/worktrees', { token: t, body: { name: 'wt-api', sparse: ['docs'], assignee: 'copilot', task: '#3' } });
    assert.equal(created.status, 200, created.body);
    assert.deepEqual(created.json().sparse, ['docs']);
    const list = (await call(port, 'GET', '/api/p/1/worktrees', { token: t })).json();
    assert.deepEqual(list.map((w: { name: string }) => w.name), ['wt-api']);
    const meta = await call(port, 'PUT', '/api/p/1/worktrees/wt-api/meta', { token: t, body: { status: 'review' } });
    assert.equal(meta.json().meta.status, 'review');
    const bad = await call(port, 'PUT', '/api/p/1/worktrees/wt-api/meta', { token: t, body: { status: 1 } });
    assert.equal(bad.status, 400);
    const sparse = await call(port, 'PUT', '/api/p/1/worktrees/wt-api/sparse', { token: t, body: { dirs: ['apps/web', 'docs'] } });
    assert.deepEqual(sparse.json().sparse, ['apps/web', 'docs']);
    const ctx = await call(port, 'GET', '/api/p/1/worktrees/wt-api/context', { token: t });
    assert.match(ctx.json().markdown, /copilot/);
    const tree = await call(port, 'GET', '/api/p/1/tree?worktree=wt-api', { token: t });
    assert.ok(tree.json().totalFiles > 0);
    const dup = await call(port, 'POST', '/api/p/1/worktrees', { token: t, body: { name: 'wt-api' } });
    assert.equal(dup.status, 409);
    const del = await call(port, 'DELETE', '/api/p/1/worktrees/wt-api', { token: t });
    assert.equal(del.status, 200);
  });

  test('TC-SRV-006 未コミット変更の保護は 409 と DIRTY_PATHS とパス一覧で返す', async () => {
    await call(port, 'POST', '/api/p/1/worktrees', { token: t, body: { name: 'wt-d', sparse: ['docs'] } });
    const { writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    writeFileSync(join(f.root, 'worktrees', 'wt-d', 'docs', 'guide.md'), 'x\n');
    const r = await call(port, 'PUT', '/api/p/1/worktrees/wt-d/sparse', { token: t, body: { dirs: ['apps'] } });
    assert.equal(r.status, 409);
    assert.equal(r.json().error.code, 'DIRTY_PATHS');
    assert.deepEqual(r.json().error.details.paths, ['docs/guide.md']);
    assert.equal((await call(port, 'DELETE', '/api/p/1/worktrees/wt-d', { token: t })).status, 409);
    assert.equal((await call(port, 'DELETE', '/api/p/1/worktrees/wt-d?force=1', { token: t })).status, 200);
  });

  test('TC-SRV-007 掲示板の読み書きと、外を指すパスの拒否', async () => {
    const w = await call(port, 'POST', '/api/p/1/board/memo.md', { token: t, body: { text: 'hi', mode: 'append', author: 'tester' } });
    assert.equal(w.status, 200);
    const r = await call(port, 'GET', '/api/p/1/board/memo.md', { token: t });
    assert.match(r.json().text, /tester\n\nhi/);
    const bad = await call(port, 'GET', `/api/p/1/board/${encodeURIComponent('../../x')}`, { token: t });
    assert.equal(bad.status, 400);
  });

  test('TC-SRV-008 リモート作業・Orphan・ブランチ・プロジェクト情報', async () => {
    const remote = (await call(port, 'GET', '/api/p/1/remote', { token: t })).json();
    assert.ok(remote.some((r: { agent: string }) => r.agent === 'claude-code'));
    const orphans = (await call(port, 'GET', '/api/p/1/orphans', { token: t })).json();
    assert.deepEqual(orphans.map((o: { branch: string }) => o.branch), ['agent-board']);
    const file = (await call(port, 'GET', '/api/p/1/orphans/agent-board?path=notes.md', { token: t })).json();
    assert.match(file.text, /hello/);
    const info = (await call(port, 'GET', '/api/p/1/info', { token: t })).json();
    assert.equal(info.defaultBranch, 'main');
    assert.equal((await call(port, 'GET', '/api/p/99/worktrees', { token: t })).status, 404);
    assert.equal((await call(port, 'GET', '/api/nope', { token: t })).status, 404);
  });
});
