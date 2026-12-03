import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { makeSource, tempDir } from './helpers.js';

// 配布物（dist/cli/main.js）を別プロセスで動かす。テスト仕様: doc/4.test_spec/cli-server.md

const CLI = resolve('dist/cli/main.js');

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

function run(cwd: string, args: string[], input?: string): Promise<Run> {
  return new Promise((ok) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: process.env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => ok({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
}

async function json<T>(cwd: string, args: string[]): Promise<T> {
  const r = await run(cwd, [...args, '--json']);
  assert.equal(r.code, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout) as T;
}

describe('CLI', () => {
  let tmp: string;
  let root: string;
  before(() => {
    tmp = tempDir();
    process.env.SORATREE_HOME = join(tmp, 'home');
  });
  after(() => {
    /* 一時ディレクトリは OS に任せる（Windows で git の子プロセスが残る場合に備える） */
  });

  test('TC-CLI-001 --version は package.json の版、--help は使い方、引数なしは終了コード 2', async () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    assert.equal((await run(tmp, ['--version'])).stdout.trim(), pkg.version);
    assert.match((await run(tmp, ['--help'])).stdout, /soratree <コマンド>/);
    assert.equal((await run(tmp, [])).code, 2);
    assert.equal((await run(tmp, ['nope'])).code, 2);
    assert.equal((await run(tmp, ['list', '--bogus'])).code, 2);
  });

  test('TC-CLI-002 init → add → list の流れと JSON 出力', async () => {
    const src = makeSource(tmp);
    root = join(tmp, 'proj');
    const r = await run(tmp, ['init', pathToFileURL(src).href, root]);
    assert.equal(r.code, 0, r.stderr);
    const wt = await json<{ name: string; sparse: string[]; meta: { assignee: string; task: string } }>(root, [
      'add', 'wt-a', '--sparse', 'apps/web,docs', '--assignee', 'antigravity', '--task', '#9', '--note', '画面を作る',
    ]);
    assert.deepEqual(wt.sparse, ['apps/web', 'docs']);
    assert.equal(wt.meta.assignee, 'antigravity');
    const list = await json<{ name: string }[]>(join(root, 'worktrees'), ['list']);
    assert.deepEqual(list.map((w) => w.name), ['wt-a']);
    const text = await run(root, ['list']);
    assert.match(text.stdout, /wt-a\s+wt-a\s+antigravity\s+active/);
  });

  test('TC-CLI-003 Worktree の中から名前なしで状態を申告・文脈を取得できる（FR-031・032）', async () => {
    const inside = join(root, 'worktrees', 'wt-a', 'apps', 'web');
    const r = await run(inside, ['status', 'set', 'blocked', '--note', 'API 待ち']);
    assert.equal(r.code, 0, r.stderr);
    const me = await json<{ name: string; meta: { status: string; note: string } }>(inside, ['status']);
    assert.equal(me.meta.status, 'blocked');
    assert.equal(me.meta.note, 'API 待ち');
    const ctx = await json<{ markdown: string }>(inside, ['context']);
    assert.match(ctx.markdown, /状態: blocked/);
    assert.equal((await run(inside, ['status', 'set', 'done'])).code, 2);
    assert.equal((await run(root, ['status'])).code, 4, 'Worktree の外では見つからない');
  });

  test('TC-CLI-004 sparse の tree・set と、未コミット変更での終了コード 3', async () => {
    const wtDir = join(root, 'worktrees', 'wt-a');
    const tree = await json<{ totalFiles: number; dirs: { path: string }[] }>(wtDir, ['sparse', 'tree']);
    assert.ok(tree.totalFiles > 0);
    assert.ok(tree.dirs.some((d) => d.path === 'apps/api'));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(wtDir, 'docs', 'guide.md'), 'edited\n');
    const r = await run(root, ['sparse', 'set', 'wt-a', 'apps/web']);
    assert.equal(r.code, 3);
    assert.match(r.stderr, /docs\/guide\.md/);
    const j = await run(root, ['sparse', 'set', 'wt-a', 'apps/web', '--json']);
    assert.equal(JSON.parse(j.stdout).error.code, 'DIRTY_PATHS');
    assert.deepEqual(await json<string[]>(root, ['sparse', 'set', 'wt-a', 'apps/web', '--stash']), ['apps/web']);
    assert.ok(!existsSync(join(wtDir, 'docs')));
  });

  test('TC-CLI-005 board の post・append（標準入力）・show・list', async () => {
    assert.equal((await run(root, ['board', 'post', 'plan.md', '--text', '# Plan'])).code, 0);
    const inside = join(root, 'worktrees', 'wt-a');
    assert.equal((await run(inside, ['board', 'append', 'plan.md'], '標準入力からの追記\n')).code, 0);
    const shown = await run(root, ['board', 'show', 'plan.md']);
    assert.match(shown.stdout, /antigravity @ wt-a\n\n標準入力からの追記/);
    const list = await json<{ name: string }[]>(root, ['board', 'list']);
    assert.deepEqual(list.map((e) => e.name), ['plan.md']);
    assert.equal((await run(root, ['board', 'show', '../x'])).code, 2);
  });

  test('TC-CLI-006 remote・orphan・projects・remove', async () => {
    const remote = await json<{ branch: string; agent: string }[]>(root, ['remote']);
    assert.deepEqual(remote.map((r) => r.agent).sort(), ['claude-code', 'copilot']);
    assert.deepEqual((await json<{ branch: string }[]>(root, ['orphan', 'list'])).map((b) => b.branch), ['agent-board']);
    assert.match((await run(root, ['orphan', 'show', 'agent-board', 'notes.md'])).stdout, /hello from orphan/);
    const projects = await json<{ root: string }[]>(tmp, ['projects']);
    assert.deepEqual(projects.map((p) => p.root), [root]);
    assert.equal((await run(root, ['remove', 'wt-a'])).code, 0);
    assert.equal((await run(root, ['remove', 'wt-a'])).code, 4);
    assert.equal((await run(tmp, ['list'])).code, 4, 'プロジェクトの外');
  });

  test('TC-CLI-007 リリースビルドの版の表記（build id）の埋め込みと、開発ビルドでの解除', async () => {
    // dist を一時ディレクトリへ写し、そこへ埋め込む（作業ツリーの dist は変えない）
    const copy = join(tmp, 'stamped');
    cpSync('dist', join(copy, 'dist'), { recursive: true });
    copyFileSync('package.json', join(copy, 'package.json'));
    const cli = join(copy, 'dist', 'cli', 'main.js');
    const stamp = (override?: string) => {
      const env = { ...process.env };
      delete env.SORATREE_VERSION_OVERRIDE;
      if (override) env.SORATREE_VERSION_OVERRIDE = override;
      const r = spawnSync(process.execPath, [resolve('tools/stamp-version.cjs'), join(copy, 'dist')], { env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    };
    const version = () => spawnSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).stdout.trim();
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

    stamp(`${pkg.version} (build id: 12345)`);
    assert.equal(version(), `${pkg.version} (build id: 12345)`);
    stamp();
    assert.equal(existsSync(join(copy, 'dist', 'version.json')), false);
    assert.equal(version(), pkg.version);
  });
});
