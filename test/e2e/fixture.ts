import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

// E2E 用のテスト専用プロジェクトと、IPC の中継（crates/kumie-core/examples/ipc_bridge.rs）を用意する。
// 実行ファイルは `npm run test:e2e` の前段（pretest:e2e）が cargo でビルドする。

const EXE = process.platform === 'win32' ? '.exe' : '';
const TARGET = resolve(process.env.CARGO_TARGET_DIR || 'target', 'debug');
export const KUMIE_BIN = join(TARGET, `kumie${EXE}`);
export const BRIDGE_BIN = join(TARGET, 'examples', `ipc_bridge${EXE}`);

/** 子プロセスに渡す環境（作者名の固定、改行変換の無効化、GitHub API を使わない） */
function testEnv(home: string): NodeJS.ProcessEnv {
  const { KUMIE_AUTHOR: _ignored, ...rest } = process.env;
  return {
    ...rest,
    GIT_AUTHOR_NAME: 'Kumie Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Kumie Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.autocrlf',
    GIT_CONFIG_VALUE_0: 'false',
    KUMIE_HOME: home,
    KUMIE_NO_GITHUB: '1',
    // 使用中の自動の記録（FR-036）は止める。リモートホワイトボードが未作成である前提のケースがあるため。
    // 画面からの登録・解除は止めずに確かめる（TC-UI-015）
    KUMIE_NO_USAGE: '1',
    COMPUTERNAME: 'PC-E2E',
  };
}

function git(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]): void {
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
}

function write(root: string, files: Record<string, string>): void {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
}

/** ソースリポジトリの構成（crates/kumie-core/tests/common/mod.rs と同じ） */
const MAIN_FILES: Record<string, string> = {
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

function makeSource(tmp: string, env: NodeJS.ProcessEnv): string {
  const src = join(tmp, 'src');
  mkdirSync(src, { recursive: true });
  git(src, env, 'init', '-q', '-b', 'main');
  git(src, env, 'config', 'uploadpack.allowFilter', 'true');
  git(src, env, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  write(src, MAIN_FILES);
  git(src, env, 'add', '.');
  git(src, env, 'commit', '-qm', 'init');
  for (const [b, file] of [
    ['claude/fix-login', 'apps/web/login.ts'],
    ['copilot/add-tests', 'apps/api/test.go'],
    ['feature/plain', 'docs/plain.md'],
  ]) {
    git(src, env, 'switch', '-q', '-c', b);
    write(src, { [file]: `${b}\n` });
    git(src, env, 'add', '.');
    git(src, env, 'commit', '-qm', `work on ${b}`);
    git(src, env, 'switch', '-q', 'main');
  }
  git(src, env, 'switch', '-q', '--orphan', 'agent-board');
  write(src, { 'notes.md': '# Board\n\nhello from orphan\n', 'logs/day1.txt': 'log\n' });
  git(src, env, 'add', 'notes.md', 'logs/day1.txt');
  git(src, env, 'commit', '-qm', 'board');
  git(src, env, 'switch', '-q', 'main');
  return src;
}

export interface Fixture {
  root: string;
  /** origin（テスト専用のソースリポジトリ） */
  src: string;
  url: string;
  /** 実行ファイル kumie を cwd で動かし、標準出力を返す（エージェントや人の CLI 操作に相当） */
  cli(cwd: string, ...args: string[]): string;
  /** 環境変数を足して kumie を動かす（別の使用者に相当） */
  cliEnv(extra: NodeJS.ProcessEnv, cwd: string, ...args: string[]): string;
  /** テスト用の環境で git を動かす */
  git(cwd: string, ...args: string[]): void;
  /** `--json` を付けて実行し、結果を読む */
  json<T = unknown>(cwd: string, ...args: string[]): T;
  close(): Promise<void>;
}

export async function makeFixture(): Promise<Fixture> {
  const tmp = realpathSync.native(mkdtempSync(join(process.env.KUMIE_TEST_TMP || tmpdir(), 'kumie-e2e-')));
  const env = testEnv(join(tmp, 'home'));
  const src = makeSource(tmp, env);
  const root = join(tmp, 'proj');
  const cliEnv = (extra: NodeJS.ProcessEnv, cwd: string, ...args: string[]): string => {
    const r = spawnSync(KUMIE_BIN, args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`kumie ${args.join(' ')} failed (${r.status}): ${r.stderr}${r.error ?? ''}`);
    return r.stdout;
  };
  const cli = (cwd: string, ...args: string[]): string => cliEnv({}, cwd, ...args);
  cli(tmp, 'init', pathToFileURL(src).href, root);

  const bridge: ChildProcess = spawn(BRIDGE_BIN, ['--root', root], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise<string>((ok, ng) => {
    const rl = createInterface({ input: bridge.stdout! });
    rl.once('line', (line) => ok(line.replace(/^listening\s+/, '').trim()));
    bridge.once('error', ng);
    bridge.once('exit', (code) => ng(new Error(`ipc_bridge が終了しました: ${code}`)));
  });

  return {
    root,
    src,
    url,
    cli,
    cliEnv,
    git: (cwd: string, ...args: string[]) => git(cwd, env, ...args),
    json: <T>(cwd: string, ...args: string[]) => JSON.parse(cli(cwd, ...args, '--json')) as T,
    close: async () => {
      if (bridge.exitCode === null) {
        const done = new Promise((r) => bridge.once('exit', r));
        bridge.kill();
        await done;
      }
      rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}

/**
 * 画面の読み込み前に入れる、Tauri の IPC の差し替え。
 * `@tauri-apps/api` の invoke が呼ぶ `window.__TAURI_INTERNALS__.invoke` を中継の `POST /ipc` へ送る。
 */
export const TAURI_SHIM = `
window.__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
  transformCallback: (cb) => { const id = Math.floor(Math.random() * 1e9); window['_' + id] = cb; return id; },
  invoke: async (cmd, args) => {
    if (cmd !== 'kumie') throw { code: 'INVALID_ARGUMENT', message: 'unknown command: ' + cmd };
    const res = await fetch('/ipc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd: args.cmd, args: args.args }) });
    const data = await res.json();
    if (data.ok) return data.value;
    throw data.error;
  },
};
`;
