import { spawn } from 'node:child_process';
import { SoratreeError } from './errors.js';

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GitOptions {
  cwd: string;
  /** 0 以外の終了コードでも例外にしない */
  allowFail?: boolean;
  /** 標準入力に渡す文字列 */
  input?: string;
  env?: NodeJS.ProcessEnv;
}

/** git がロックファイルの競合で失敗したことを示す標準エラーの形（ARC-011） */
const LOCK_PATTERN = /\.lock['"]?: File exists|Unable to create '.*\.lock'|another git process seems to be running/i;
const LOCK_RETRIES = 5;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** git を 1 回実行する。シェルを介さず引数を配列で渡す（ADS 1.2）。 */
export function spawnGit(args: string[], opts: GitOptions): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      cwd: opts.cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...opts.env },
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.on('error', (e) =>
      reject(new SoratreeError('GIT_FAILED', `git を起動できません: ${e.message}`)),
    );
    child.on('close', (code) =>
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      }),
    );
    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/** git を実行する。ロック競合は待って再試行し、それ以外の失敗は SoratreeError にする。 */
export async function git(args: string[], opts: GitOptions): Promise<GitResult> {
  let result: GitResult | undefined;
  for (let attempt = 0; attempt <= LOCK_RETRIES; attempt++) {
    result = await spawnGit(args, opts);
    if (result.code === 0 || !LOCK_PATTERN.test(result.stderr)) break;
    await sleep(200 * 2 ** attempt);
  }
  const r = result as GitResult;
  if (r.code !== 0 && !opts.allowFail) {
    throw new SoratreeError('GIT_FAILED', `git ${args[0]} に失敗しました: ${r.stderr.trim()}`, {
      args,
      stderr: r.stderr,
    });
  }
  return r;
}

/** git を実行して標準出力（末尾の改行を除く）を返す */
export async function gitOut(args: string[], opts: GitOptions): Promise<string> {
  return (await git(args, opts)).stdout.replace(/\s+$/, '');
}

export function lines(text: string): string[] {
  return text.split(/\r?\n/).filter((l) => l.length > 0);
}

/** `git version` から (major, minor) を返す。NFR-001 の確認に使う。 */
export async function gitVersion(): Promise<[number, number]> {
  const out = await gitOut(['version'], { cwd: process.cwd() });
  const m = /(\d+)\.(\d+)/.exec(out);
  if (!m) throw new SoratreeError('GIT_FAILED', `git の版を読み取れません: ${out}`);
  return [Number(m[1]), Number(m[2])];
}
