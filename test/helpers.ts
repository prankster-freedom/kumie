import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { initProject, Soratree } from '../src/core/index.js';

// テスト専用のリポジトリを作る（利用者向けのサンプルには依存しない）。

process.env.GIT_AUTHOR_NAME = 'Soratree Test';
process.env.GIT_AUTHOR_EMAIL = 'test@example.invalid';
process.env.GIT_COMMITTER_NAME = 'Soratree Test';
process.env.GIT_COMMITTER_EMAIL = 'test@example.invalid';
process.env.SORATREE_NO_GITHUB = '1';
// Windows の既定（core.autocrlf=true）で改行が変わると、サイズの期待値がずれるため無効にする
process.env.GIT_CONFIG_COUNT = '1';
process.env.GIT_CONFIG_KEY_0 = 'core.autocrlf';
process.env.GIT_CONFIG_VALUE_0 = 'false';

export function sh(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function write(root: string, files: Record<string, string>): void {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
}

/** ソースリポジトリの構成。ファイル数の期待値はこの定義から数える。 */
export const MAIN_FILES: Record<string, string> = {
  'README.md': '# fixture\n',
  'package.json': '{}\n',
  'apps/README.md': 'apps\n',
  'apps/web/index.ts': 'export const web = 1;\n',
  'apps/web/src/app.ts': 'export const app = 2;\n',
  'apps/web/src/view.ts': 'export const view = 3;\n',
  'apps/api/main.go': 'package main\n',
  'apps/api/handler/h.go': 'package handler\n',
  'packages/types/index.ts': 'export type T = 1;\n',
  'docs/guide.md': '# guide\n',
};

export interface Fixture {
  tmp: string;
  src: string;
  root: string;
  url: string;
  s: Soratree;
  cleanup(): void;
}

export function makeSource(tmp: string): string {
  const src = join(tmp, 'src');
  mkdirSync(src, { recursive: true });
  sh(src, 'init', '-q', '-b', 'main');
  sh(src, 'config', 'uploadpack.allowFilter', 'true');
  sh(src, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  write(src, MAIN_FILES);
  sh(src, 'add', '.');
  sh(src, 'commit', '-qm', 'init');
  for (const [b, file] of [
    ['claude/fix-login', 'apps/web/login.ts'],
    ['copilot/add-tests', 'apps/api/test.go'],
    ['feature/plain', 'docs/plain.md'],
  ]) {
    sh(src, 'switch', '-q', '-c', b);
    write(src, { [file]: `${b}\n` });
    sh(src, 'add', '.');
    sh(src, 'commit', '-qm', `work on ${b}`);
    sh(src, 'switch', '-q', 'main');
  }
  sh(src, 'switch', '-q', '--orphan', 'agent-board');
  write(src, { 'notes.md': '# Board\n\nhello from orphan\n', 'logs/day1.txt': 'log\n' });
  sh(src, 'add', 'notes.md', 'logs/day1.txt');
  sh(src, 'commit', '-qm', 'board');
  sh(src, 'switch', '-q', 'main');
  return src;
}

/** 一時ディレクトリ（実パス。git が返すパスと比べられるように） */
export function tempDir(prefix = 'soratree-test-'): string {
  return realpathSync.native(mkdtempSync(join(process.env.SORATREE_TEST_TMP || tmpdir(), prefix)));
}

/** ソースを作り、プロジェクトを初期化する。登録簿もテストごとに分ける。 */
export async function makeFixture(): Promise<Fixture> {
  const tmp = tempDir();
  process.env.SORATREE_HOME = join(tmp, 'home');
  const src = makeSource(tmp);
  const url = pathToFileURL(src).href;
  const root = join(tmp, 'proj');
  await initProject(root, url);
  return {
    tmp,
    src,
    root,
    url,
    s: Soratree.open(root),
    cleanup: () => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }),
  };
}

/** ベアリポジトリで中身（Blob）が未取得のオブジェクト数（NFR-002 の確認） */
export function missingBlobs(root: string): number {
  const out = sh(join(root, '.bare'), 'rev-list', '--objects', '--all', '--missing=print');
  return out.split('\n').filter((l) => l.startsWith('?')).length;
}
