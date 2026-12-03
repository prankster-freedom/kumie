import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
  Board,
  SoratreeError,
  initProject,
  inferAgent,
  listProjects,
  normalizeDirs,
  outsideCone,
  parseGitHubUrl,
  taskUrl,
} from '../src/core/index.js';
import { withLock } from '../src/core/lock.js';
import { MAIN_FILES, makeFixture, missingBlobs, sh, tempDir, type Fixture } from './helpers.js';

// テスト仕様: doc/4.test_spec/core.md

function code(e: unknown): string | undefined {
  return e instanceof SoratreeError ? e.code : undefined;
}

describe('REPO: プロジェクト', () => {
  let f: Fixture;
  before(async () => (f = await makeFixture()));
  after(() => f.cleanup());

  test('TC-REPO-001 init でディレクトリ構成・追跡設定・除外設定・登録が行われ、Blob は取得されない', async () => {
    for (const d of ['.bare', '.shared-board', '.soratree', 'worktrees']) assert.ok(existsSync(join(f.root, d)), d);
    assert.match(readFileSync(join(f.root, '.git'), 'utf8'), /gitdir: \.\/\.bare/);
    assert.equal(sh(join(f.root, '.bare'), 'config', 'remote.origin.fetch'), '+refs/heads/*:refs/remotes/origin/*');
    assert.ok(sh(join(f.root, '.bare'), 'rev-parse', '--verify', 'refs/remotes/origin/claude/fix-login'));
    const exclude = readFileSync(join(f.root, '.bare', 'info', 'exclude'), 'utf8');
    assert.match(exclude, /\/\.soratree-context\.md/);
    assert.match(exclude, /\/\.shared-board/);
    assert.equal(missingBlobs(f.root), Object.keys(MAIN_FILES).length + 3 + 2, 'すべての Blob が未取得');
    const projects = await listProjects();
    assert.equal(projects.length, 1);
    assert.equal(projects[0].root, f.root);
  });

  test('TC-REPO-002 init は既定ブランチ以外の古いローカルブランチを残さず、既定ブランチに上流を付ける', async () => {
    const heads = sh(join(f.root, '.bare'), 'for-each-ref', '--format=%(refname:short)', 'refs/heads');
    assert.deepEqual(heads.split('\n'), ['main']);
    assert.equal(sh(join(f.root, '.bare'), 'rev-parse', '--abbrev-ref', 'main@{upstream}'), 'origin/main');
  });

  test('TC-REPO-003 URL なしの init は既存の .bare を取り込み、.bare がなければ拒否する', async () => {
    await assert.doesNotReject(initProject(f.root));
    const empty = tempDir();
    await assert.rejects(initProject(empty), (e) => code(e) === 'INVALID_ARGUMENT');
  });

  test('TC-REPO-004 fetch でリモートの新しいブランチが origin/* に入る', async () => {
    sh(f.src, 'branch', 'antigravity/new-ui');
    await f.s.project.fetch();
    const { remote } = await f.s.project.branches();
    assert.ok(remote.includes('antigravity/new-ui'));
  });
});

describe('WT・SPC・AGT: Worktree とスパース', () => {
  let f: Fixture;
  before(async () => (f = await makeFixture()));
  after(() => f.cleanup());

  test('TC-WT-001 スパース指定つき作成で、対象外のファイルを書き出さず Blob も取得しない', async () => {
    const before = missingBlobs(f.root);
    const wt = await f.s.add({ name: 'wt-web', sparse: ['apps/web'], meta: { assignee: 'claude-code', task: '#5' } });
    assert.ok(existsSync(join(wt.path, 'apps/web/src/app.ts')));
    assert.ok(existsSync(join(wt.path, 'README.md')), 'ルート直下は常に対象');
    assert.ok(existsSync(join(wt.path, 'apps/README.md')), '祖先ディレクトリ直下は対象');
    assert.ok(!existsSync(join(wt.path, 'apps/api')));
    assert.ok(!existsSync(join(wt.path, 'packages')));
    assert.deepEqual(wt.sparse, ['apps/web']);
    assert.equal(wt.branch, 'wt-web');
    assert.equal(wt.upstream, null, '新しいブランチには上流を付けない');
    assert.equal(wt.meta.assignee, 'claude-code');
    assert.equal(wt.meta.status, 'active');
    const fetched = before - missingBlobs(f.root);
    const expected = ['README.md', 'package.json', 'apps/README.md', 'apps/web/index.ts', 'apps/web/src/app.ts', 'apps/web/src/view.ts'].length;
    assert.equal(fetched, expected, '取得した Blob はチェックアウトした分だけ');
  });

  test('TC-WT-002 リモートだけにあるブランチは追跡ブランチとして作り、作業主体をブランチ名から推測する', async () => {
    const wt = await f.s.add({ name: 'wt-login', branch: 'claude/fix-login' });
    assert.equal(wt.branch, 'claude/fix-login');
    assert.equal(wt.upstream, 'origin/claude/fix-login');
    assert.equal(wt.ahead, 0);
    assert.equal(wt.meta.assignee, 'claude-code');
    assert.equal(wt.sparse, null);
    assert.ok(existsSync(join(wt.path, 'apps/web/login.ts')));
  });

  test('TC-WT-003 --base 指定で任意の参照から新しいブランチを作る。存在しないベースは拒否する', async () => {
    const wt = await f.s.add({ name: 'wt-base', branch: 'feat/x', base: 'origin/feature/plain' });
    assert.ok(existsSync(join(wt.path, 'docs/plain.md')));
    await assert.rejects(f.s.add({ name: 'wt-bad', base: 'origin/nope' }), (e) => code(e) === 'NOT_FOUND');
    assert.ok(!existsSync(join(f.root, 'worktrees', 'wt-bad')), '失敗時は作りかけを残さない');
  });

  test('TC-WT-004 不正な名前・重複・不正な作業主体は拒否する', async () => {
    await assert.rejects(f.s.add({ name: '../evil' }), (e) => code(e) === 'INVALID_ARGUMENT');
    await assert.rejects(f.s.add({ name: 'wt-web' }), (e) => code(e) === 'ALREADY_EXISTS');
    await assert.rejects(f.s.add({ name: 'wt-z', meta: { assignee: 'robot' as never } }), (e) => code(e) === 'INVALID_ARGUMENT');
  });

  test('TC-WT-005 一覧に未コミット変更数・Push 待ち数・最終更新が出る', async () => {
    const path = join(f.root, 'worktrees', 'wt-login');
    writeFileSync(join(path, 'apps/web/login.ts'), 'changed\n');
    writeFileSync(join(path, 'new.txt'), 'x\n');
    const list = await f.s.list();
    const wt = list.find((w) => w.name === 'wt-login')!;
    assert.equal(wt.dirty, 2);
    sh(path, 'add', '.');
    sh(path, 'commit', '-qm', 'local');
    const after1 = await f.s.get('wt-login');
    assert.equal(after1.dirty, 0);
    assert.equal(after1.ahead, 1);
    assert.ok(after1.lastUpdatedAt && Date.parse(after1.lastUpdatedAt) > 0);
    assert.ok(list.every((w) => w.managed));
  });

  test('TC-SPC-001 ツリーとファイル数を Blob を取得せずに集計する', async () => {
    const before = missingBlobs(f.root);
    const t = await f.s.tree({ ref: 'origin/main' });
    assert.equal(missingBlobs(f.root), before);
    const files = Object.keys(MAIN_FILES);
    const count = (dir: string) => files.filter((p) => p.startsWith(`${dir}/`)).length;
    const stat = (p: string) => t.dirs.find((d) => d.path === p)!;
    assert.equal(t.totalFiles, files.length);
    assert.equal(t.rootFiles.files, files.filter((p) => !p.includes('/')).length);
    for (const d of ['apps', 'apps/web', 'apps/web/src', 'apps/api', 'apps/api/handler', 'packages/types', 'docs']) {
      assert.equal(stat(d).files, count(d), d);
    }
    assert.equal(t.sizeSource, 'none');
  });

  test('TC-SPC-002 Worktree のツリーはチェックアウト済みのファイルだけ実サイズを測る', async () => {
    const t = await f.s.tree({ worktree: 'wt-web' });
    assert.equal(t.sizeSource, 'local');
    const web = t.dirs.find((d) => d.path === 'apps/web')!;
    const bytes = ['apps/web/index.ts', 'apps/web/src/app.ts', 'apps/web/src/view.ts'].reduce((a, p) => a + Buffer.byteLength(MAIN_FILES[p]), 0);
    assert.equal(web.bytes, bytes);
    assert.equal(web.sizedFiles, web.files);
    const api = t.dirs.find((d) => d.path === 'apps/api')!;
    assert.equal(api.sizedFiles, 0, '未取得部分はサイズ不明');
  });

  test('TC-SPC-003 対象外になるパスに変更があれば適用を止め、パスを返す', async () => {
    const path = join(f.root, 'worktrees', 'wt-web');
    writeFileSync(join(path, 'apps/web/src/app.ts'), 'edited\n');
    writeFileSync(join(path, 'apps/README.md'), 'edited\n');
    await assert.rejects(f.s.setSparse('wt-web', ['packages/types']), (e) => {
      assert.equal(code(e), 'DIRTY_PATHS');
      assert.deepEqual((e as SoratreeError).details, { paths: ['apps/README.md', 'apps/web/src/app.ts'] });
      return true;
    });
    assert.deepEqual((await f.s.get('wt-web')).sparse, ['apps/web'], '止めたときは変更しない');
  });

  test('TC-SPC-004 --stash で退避してから適用し、対象を広げる適用は止めない', async () => {
    const path = join(f.root, 'worktrees', 'wt-web');
    const wt = await f.s.setSparse('wt-web', ['apps/web', 'packages/types']);
    assert.deepEqual(wt.sparse, ['apps/web', 'packages/types']);
    assert.ok(existsSync(join(path, 'packages/types/index.ts')));
    const after1 = await f.s.setSparse('wt-web', ['packages/types'], { stash: true });
    assert.deepEqual(after1.sparse, ['packages/types']);
    assert.ok(!existsSync(join(path, 'apps/web')));
    assert.match(sh(path, 'stash', 'list'), /soratree: sparse apply/);
    assert.match(readFileSync(join(path, '.soratree-context.md'), 'utf8'), /`packages\/types\/`/, '文脈ファイルも更新');
  });

  test('TC-SPC-005 空の指定で全体に戻す', async () => {
    const wt = await f.s.setSparse('wt-web', []);
    assert.equal(wt.sparse, null);
    assert.ok(existsSync(join(wt.path, 'apps/api/main.go')));
  });

  test('TC-SPC-006 ディレクトリ指定の正規化と不正な指定の拒否', () => {
    assert.deepEqual(normalizeDirs(['./apps/web/', 'apps\\web', ' docs ', '']), ['apps/web', 'docs']);
    for (const bad of ['../x', 'a/../b', '-rf', 'C:/x']) assert.throws(() => normalizeDirs([bad]), (e) => code(e) === 'INVALID_ARGUMENT', bad);
  });

  test('TC-SPC-007 Cone モードの対象判定（ルート直下・祖先の直下・配下）', () => {
    const paths = ['a.txt', 'apps/x.ts', 'apps/web/y.ts', 'apps/api/z.go', 'docs/d.md', 'apps/webx/q.ts'];
    assert.deepEqual(outsideCone(paths, ['apps/web']), ['apps/api/z.go', 'docs/d.md', 'apps/webx/q.ts']);
    assert.deepEqual(outsideCone(paths, []), []);
  });

  test('TC-AGT-001 割り当ての更新・空文字での削除・不正値の拒否', async () => {
    const wt = await f.s.assign('wt-web', { status: 'review', note: '確認して', task: 'https://example.com/t/1' });
    assert.equal(wt.meta.status, 'review');
    assert.equal(wt.meta.assignee, 'claude-code', '指定しない属性は保つ');
    const cleared = await f.s.assign('wt-web', { note: '' });
    assert.equal(cleared.meta.note, undefined);
    await assert.rejects(f.s.assign('wt-web', { status: 'done' as never }), (e) => code(e) === 'INVALID_ARGUMENT');
    await assert.rejects(f.s.assign('nope', { status: 'idle' }), (e) => code(e) === 'NOT_FOUND');
    const custom = await f.s.assign('wt-web', { assignee: 'custom:my-bot' });
    assert.equal(custom.meta.assignee, 'custom:my-bot');
  });

  test('TC-AGT-002 同時に更新しても書き込みが失われない（プロセス内・ロック）', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => f.s.meta.update(`concurrent-${i}`, { note: String(i) })));
    const data = await f.s.meta.read();
    for (let i = 0; i < 12; i++) assert.equal(data.worktrees[`concurrent-${i}`]?.note, String(i));
  });

  test('TC-AGT-003 サブディレクトリから自分の Worktree を特定できる', async () => {
    const wt = await f.s.worktreeAt(join(f.root, 'worktrees', 'wt-web', 'apps', 'api'));
    assert.equal(wt.name, 'wt-web');
    await assert.rejects(f.s.worktreeAt(f.root), (e) => code(e) === 'NOT_FOUND');
  });

  test('TC-AGT-004 文脈ファイルの内容と、Git の変更として現れないこと', async () => {
    await f.s.assign('wt-login', { task: '#42', note: 'ログイン修正' });
    const ctx = await f.s.context('wt-login');
    const file = readFileSync(join(f.root, 'worktrees', 'wt-login', '.soratree-context.md'), 'utf8');
    assert.equal(file, ctx.markdown);
    for (const s of ['claude/fix-login', 'claude-code', '#42', 'ログイン修正', f.s.project.boardDir, 'リポジトリ全体', 'soratree status set']) {
      assert.ok(file.includes(s), s);
    }
    assert.equal((await f.s.get('wt-login')).dirty, 0);
  });

  test('TC-AGT-005 リモート作業の推測は接頭辞の表に従い、チェックアウト済みのブランチを除く', async () => {
    assert.equal(inferAgent('claude/x'), 'claude-code');
    assert.equal(inferAgent('feature/Claude-Code-mvp'), 'claude-code');
    assert.equal(inferAgent('Gemini/x'), 'antigravity');
    assert.equal(inferAgent('feature/gemini-y'), 'antigravity');
    assert.equal(inferAgent('copilot/z'), 'copilot');
    assert.equal(inferAgent('cursor/z'), 'cursor');
    assert.equal(inferAgent('feature/plain'), null);
    const remote = await f.s.remote();
    assert.deepEqual(remote.map((r) => [r.branch, r.agent]), [['copilot/add-tests', 'copilot']]);
    assert.equal(remote[0].subject, 'work on copilot/add-tests');
  });

  test('TC-AGT-006 GitHub の URL 解析とタスク URL の組み立て', () => {
    for (const u of ['https://github.com/o/r.git', 'git@github.com:o/r.git', 'ssh://git@github.com/o/r', 'https://github.com/o/r/']) {
      assert.deepEqual(parseGitHubUrl(u), { owner: 'o', repo: 'r' }, u);
    }
    assert.equal(parseGitHubUrl('https://gitlab.com/o/r.git'), null);
    const gh = { owner: 'o', repo: 'r' };
    assert.equal(taskUrl('#12', gh), 'https://github.com/o/r/issues/12');
    assert.equal(taskUrl('12', gh), 'https://github.com/o/r/issues/12');
    assert.equal(taskUrl('#12', null), null);
    assert.equal(taskUrl('https://x.test/1', null), 'https://x.test/1');
  });

  test('TC-BRD-001 掲示板リンクは macOS・Linux だけで作り、削除時にリンク先を消さない', async () => {
    writeFileSync(join(f.root, '.shared-board', 'keep.md'), 'keep\n');
    const wt = await f.s.add({ name: 'wt-link', sparse: ['docs'], linkBoard: true });
    const link = join(wt.path, '.shared-board');
    if (process.platform === 'win32') {
      assert.ok(!existsSync(link), 'Windows ではリンクを作らない');
    } else {
      assert.ok(lstatSync(link).isSymbolicLink());
      assert.equal(readFileSync(join(link, 'keep.md'), 'utf8'), 'keep\n');
      assert.equal(wt.dirty, 0, 'リンクは Git の変更として現れない');
    }
    await f.s.remove('wt-link');
    assert.ok(existsSync(join(f.root, '.shared-board', 'keep.md')));
  });

  test('TC-WT-006 未コミット変更のある Worktree は force なしで削除せず、削除時はメタデータも消す', async () => {
    const path = join(f.root, 'worktrees', 'wt-web');
    writeFileSync(join(path, 'dirty.txt'), 'x\n');
    await assert.rejects(f.s.remove('wt-web'), (e) => code(e) === 'DIRTY_WORKTREE');
    assert.ok(existsSync(path));
    await f.s.remove('wt-web', true);
    assert.ok(!existsSync(path));
    assert.equal((await f.s.meta.read()).worktrees['wt-web'], undefined);
    assert.ok(!(await f.s.list()).some((w) => w.name === 'wt-web'));
  });
});

describe('BRD: 掲示板と Orphan ブランチ', () => {
  let f: Fixture;
  before(async () => (f = await makeFixture()));
  after(() => f.cleanup());

  test('TC-BRD-002 投稿・追記・一覧・閲覧', async () => {
    const b = f.s.board;
    await b.post('handoff.md', '# Handoff\n');
    await assert.rejects(b.post('handoff.md', 'x'), (e) => code(e) === 'ALREADY_EXISTS');
    await b.append('handoff.md', '最初のメモ', 'claude-code @ wt-a', new Date(2026, 11, 3, 9, 5));
    await b.append('notes/day.md', '新規ファイルへの追記', 'human');
    const text = await b.show('handoff.md');
    assert.match(text, /^# Handoff\n\n## 2026-12-03 09:05 [+-]\d\d:\d\d — claude-code @ wt-a\n\n最初のメモ\n$/);
    const names = (await b.list()).map((e) => e.name).sort();
    assert.deepEqual(names, ['handoff.md', 'notes/day.md']);
    await assert.rejects(b.show('none.md'), (e) => code(e) === 'NOT_FOUND');
  });

  test('TC-BRD-003 掲示板の外を指すファイル名を拒否する', async () => {
    const b = new Board(join(f.root, '.shared-board'));
    for (const bad of ['../x.md', '..\\x.md', '/etc/passwd', 'C:/x', 'a/../../x', '']) {
      await assert.rejects(b.show(bad), (e) => code(e) === 'INVALID_ARGUMENT', bad);
      await assert.rejects(b.post(bad, 'x'), (e) => code(e) === 'INVALID_ARGUMENT', bad);
    }
  });

  test('TC-BRD-004 Orphan ブランチの一覧・ファイル一覧・内容', async () => {
    const orphans = await f.s.orphans();
    assert.deepEqual(orphans.map((o) => o.branch), ['agent-board']);
    assert.deepEqual((await f.s.orphanFiles('agent-board')).sort(), ['logs/day1.txt', 'notes.md']);
    assert.match(await f.s.orphanShow('agent-board', 'notes.md'), /hello from orphan/);
    await assert.rejects(f.s.orphanFiles('feature/plain'), (e) => code(e) === 'NOT_FOUND');
    await assert.rejects(f.s.orphanShow('agent-board', '../x'), (e) => code(e) === 'NOT_FOUND');
    assert.equal((await f.s.list()).length, 0, 'Worktree を作らない');
  });
});

describe('LCK: 排他制御', () => {
  test('TC-LCK-001 ロックは同時実行を直列化し、所有プロセスのいない古いロックを取り除く', async () => {
    const dir = tempDir();
    const lock = join(dir, 'x.lock');
    let running = 0;
    let max = 0;
    await Promise.all(
      Array.from({ length: 5 }, () =>
        withLock(lock, async () => {
          running++;
          max = Math.max(max, running);
          await new Promise((r) => setTimeout(r, 20));
          running--;
        }),
      ),
    );
    assert.equal(max, 1);
    mkdirSync(dir, { recursive: true });
    writeFileSync(lock, JSON.stringify({ pid: 2 ** 22 + 12345, at: Date.now() }));
    const r = await withLock(lock, async () => 'ok', 3000);
    assert.equal(r, 'ok');
    writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
    await assert.rejects(withLock(lock, async () => 'x', 300), (e) => code(e) === 'LOCK_TIMEOUT');
  });
});
