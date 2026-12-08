// git の実行（ADS 1.2）。シェルを介さず引数を配列で渡し、ロック競合は待って再試行する（ARC-011）。

import { spawn, spawnSync } from "node:child_process";
import { ErrorCode, KumieError } from "./error.ts";
import { sleepAsync, sleepSync } from "./util.ts";

const LOCK_RETRIES = 5;
const NETWORK_TIMEOUT_MS = 30_000;
const CLONE_TIMEOUT_MS = 180_000;
const DEFAULT_GIT_TIMEOUT_MS = 60_000;

export interface GitOutput {
  code: number;
  stdout: string;
  stderr: string;
}

/** git に渡す標準入力と追加の環境変数・タイムアウト */
export interface GitIo {
  input?: string | Buffer;
  env?: Record<string, string>;
  timeoutMs?: number;
}

/** 引数配列から git のサブコマンド名（-c k=v 等の先頭オプションを除く）を取り出す */
export function gitSubcommand(args: string[]): string {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "-c" || a === "-C" || a === "--git-dir" || a === "--work-tree") {
      i++;
      continue;
    }
    if (a.startsWith("-")) continue;
    return a;
  }
  return "";
}

/** コマンド種別ごとの既定タイムアウト（ミリ秒）。ハングによるワーカー永久停止を防ぐ */
export function defaultGitTimeoutMs(args: string[]): number {
  const sub = gitSubcommand(args);
  if (sub === "clone") return CLONE_TIMEOUT_MS;
  if (sub === "fetch" || sub === "push" || sub === "ls-remote" || sub === "remote") return NETWORK_TIMEOUT_MS;
  return DEFAULT_GIT_TIMEOUT_MS;
}

/** 子プロセスの環境変数（ELECTRON_RUN_AS_NODE などの実行環境の指定は引き継がない） */
export function childEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return { ...env, ...extra };
}

/** git を 1 回実行する */
function spawnGit(args: string[], cwd: string, io: GitIo): GitOutput {
  const timeoutMs = io.timeoutMs ?? defaultGitTimeoutMs(args);
  const r = spawnSync("git", args, {
    cwd,
    env: childEnv({ GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...io.env }),
    input: io.input,
    timeout: timeoutMs,
    // コンソールのツールなので、アプリから呼ぶたびに窓を開かない（ARC-019）
    windowsHide: true,
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (r.error) {
    const code = (r.error as NodeJS.ErrnoException).code;
    if (code === "ETIMEDOUT") {
      const sec = Math.max(1, Math.round(timeoutMs / 1000));
      const sub = gitSubcommand(args) || args[0] || "";
      throw new KumieError(
        ErrorCode.GitFailed,
        `git ${sub} がタイムアウトしました（${sec} 秒）。ネットワーク接続や認証設定を確認してください`,
        { args, timeoutMs },
      );
    }
    throw new KumieError(ErrorCode.GitFailed, `git を起動できません: ${r.error.message}`);
  }
  return {
    code: r.status ?? 1,
    stdout: r.stdout ? r.stdout.toString("utf8") : "",
    stderr: r.stderr ? r.stderr.toString("utf8") : "",
  };
}

/** git がロックファイルの競合で失敗したことを示す標準エラーの形 */
export function isLockError(stderr: string): boolean {
  const s = stderr.toLowerCase();
  return (
    s.includes(".lock': file exists") ||
    s.includes('.lock": file exists') ||
    s.includes(".lock: file exists") ||
    (s.includes("unable to create '") && s.includes(".lock'")) ||
    s.includes("another git process seems to be running")
  );
}

/** git を実行する。ロック競合は待って再試行する。終了コードが 0 以外でもエラーにしない */
export function gitAllow(args: string[], cwd: string, io: GitIo = {}): GitOutput {
  let result = spawnGit(args, cwd, io);
  for (let attempt = 0; attempt < LOCK_RETRIES; attempt++) {
    if (result.code === 0 || !isLockError(result.stderr)) break;
    sleepSync(200 * 2 ** attempt);
    result = spawnGit(args, cwd, io);
  }
  return result;
}

/** git を実行し、失敗は `GIT_FAILED` にする */
export function git(args: string[], cwd: string, io: GitIo = {}): GitOutput {
  const r = gitAllow(args, cwd, io);
  if (r.code !== 0) {
    throw new KumieError(ErrorCode.GitFailed, `git ${args[0] ?? ""} に失敗しました: ${r.stderr.trim()}`, {
      args,
      stderr: r.stderr,
    });
  }
  return r;
}

/** git を実行して標準出力（末尾の空白を除く）を返す */
export function gitOut(args: string[], cwd: string): string {
  return git(args, cwd).stdout.trimEnd();
}

/** `git version` から [major, minor] を返す。NFR-001 の確認に使う */
export function gitVersion(): [number, number] {
  const out = gitOut(["version"], process.cwd());
  const m = /(\d+)\D+(\d+)/.exec(out);
  if (!m) throw new KumieError(ErrorCode.GitFailed, `git の版を読み取れません: ${out}`);
  return [Number(m[1]), Number(m[2])];
}

function timeoutError(args: string[], timeoutMs: number): KumieError {
  const sec = Math.max(1, Math.round(timeoutMs / 1000));
  const sub = gitSubcommand(args) || args[0] || "";
  return new KumieError(
    ErrorCode.GitFailed,
    `git ${sub} がタイムアウトしました（${sec} 秒）。ネットワーク接続や認証設定を確認してください`,
    { args, timeoutMs },
  );
}

/** git を非同期で 1 回実行する */
function spawnGitAsync(args: string[], cwd: string, io: GitIo): Promise<GitOutput> {
  const timeoutMs = io.timeoutMs ?? defaultGitTimeoutMs(args);
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      env: childEnv({ GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...io.env }),
      stdio: [io.input !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => outChunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => errChunks.push(chunk));

    child.on("error", (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new KumieError(ErrorCode.GitFailed, `git を起動できません: ${err.message}`));
    });

    child.on("close", (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (timedOut) {
        reject(timeoutError(args, timeoutMs));
        return;
      }
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: Buffer.concat(errChunks).toString("utf8"),
      });
    });

    if (io.input !== undefined && child.stdin) {
      child.stdin.end(io.input);
    }
  });
}

/** git を非同期で実行する。ロック競合は待って再試行する。終了コードが 0 以外でもエラーにしない */
export async function gitAllowAsync(args: string[], cwd: string, io: GitIo = {}): Promise<GitOutput> {
  let result = await spawnGitAsync(args, cwd, io);
  for (let attempt = 0; attempt < LOCK_RETRIES; attempt++) {
    if (result.code === 0 || !isLockError(result.stderr)) break;
    await sleepAsync(200 * 2 ** attempt);
    result = await spawnGitAsync(args, cwd, io);
  }
  return result;
}

/** git を非同期で実行し、失敗は `GIT_FAILED` にする */
export async function gitAsync(args: string[], cwd: string, io: GitIo = {}): Promise<GitOutput> {
  const r = await gitAllowAsync(args, cwd, io);
  if (r.code !== 0) {
    throw new KumieError(ErrorCode.GitFailed, `git ${args[0] ?? ""} に失敗しました: ${r.stderr.trim()}`, {
      args,
      stderr: r.stderr,
    });
  }
  return r;
}

/** git を非同期で実行して標準出力（末尾の空白を除く）を返す */
export async function gitOutAsync(args: string[], cwd: string): Promise<string> {
  return (await gitAsync(args, cwd)).stdout.trimEnd();
}
