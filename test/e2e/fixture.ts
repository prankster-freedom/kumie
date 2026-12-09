import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

// E2E 用のテスト専用プロジェクトと、IPC の中継（test/e2e/bridge.ts）を用意する。
// CLI と中継は TypeScript のソースを Node.js でそのまま動かす。画面（ui/dist）は前段（pretest:e2e）がビルドする。

const CLI_ENTRY = resolve('src/cli/bin.ts');
const BRIDGE_ENTRY = resolve('test/e2e/bridge.ts');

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
    KUMIE_HOST: 'PC-E2E',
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

/** ソースリポジトリの構成（test/unit/common.ts と同じ） */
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
  ] as const) {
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
    const r = spawnSync(process.execPath, [CLI_ENTRY, ...args], { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`kumie ${args.join(' ')} failed (${r.status}): ${r.stderr}${r.error ?? ''}`);
    return r.stdout;
  };
  const cli = (cwd: string, ...args: string[]): string => cliEnv({}, cwd, ...args);
  cli(tmp, 'clone', pathToFileURL(src).href, root);

  const bridge: ChildProcess = spawn(process.execPath, [BRIDGE_ENTRY, '--root', root, '--ui', resolve('ui/dist')], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = await new Promise<string>((ok, ng) => {
    const rl = createInterface({ input: bridge.stdout! });
    rl.once('line', (line) => ok(line.replace(/^listening\s+/, '').trim()));
    bridge.once('error', ng);
    bridge.once('exit', (code) => ng(new Error(`中継（bridge.ts）が終了しました: ${code}`)));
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
 * 画面の読み込み前に入れる、VS Code の Webview の差し替え。
 * 画面（ui/src/api.ts）が `acquireVsCodeApi().postMessage({ id, cmd, args })` で送った呼び出しを中継の `POST /ipc` へ送り、
 * 拡張と同じ形 `{ id, result }` の message イベントで返す。
 */
export const VSCODE_SHIM = `
window.acquireVsCodeApi = () => ({
  postMessage: async (m) => {
    let result;
    try {
      const res = await fetch('/ipc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd: m.cmd, args: m.args }) });
      result = await res.json();
    } catch (e) {
      result = { ok: false, error: { code: 'IPC_FAILED', message: String(e) } };
    }
    window.dispatchEvent(new MessageEvent('message', { data: { id: m.id, result } }));
  },
  getState: () => undefined,
  setState: () => undefined,
});
`;
