// ブランチの使用中の記録（FR-036、ARC-017）。
//
// リモートホワイトボードの既定のブランチの `.kumie/branch-usage.json` に置く。書き込みは `remote-board.ts` の
// 書き込み（取得し直し・当て直し）を使い、読み取りは手元の `origin/remote-board` だけを見る。

import { createHash } from "node:crypto";
import * as os from "node:os";
import { ErrorCode, KumieError } from "./error.ts";
import type { Project } from "./project.ts";
import { DEFAULT_BRANCH, RemoteBoard } from "./remote-board.ts";
import { type UsageFile, type UsageIdentity, type UsageList, type UsageRecord, compareStr, sortedRecord, who } from "./types.ts";
import { isoNow } from "./util.ts";

/** 記録のファイルのパス（リモートホワイトボードの中） */
export const USAGE_PATH = ".kumie/branch-usage.json";

function rawHostName(): string {
  for (const k of ["COMPUTERNAME", "HOSTNAME"]) {
    const v = process.env[k]?.trim();
    if (v) return v;
  }
  return os.hostname().trim() || "unknown";
}

/** 生のホスト名をそのまま出さないための短い匿名 ID（`pc-xxxxxx`） */
export function anonymousHostId(raw: string): string {
  return `pc-${createHash("sha256").update(`kumie-host:${raw}`).digest("hex").slice(0, 6)}`;
}

/**
 * PC の識別ラベル。生のホスト名をリモートに出さないため、
 * 環境変数 `KUMIE_HOST` または `git config kumie.host` の明示指定があればそれを使い、
 * 未指定なら短い匿名 ID（`pc-xxxxxx`）を使う。
 */
export function hostName(p?: Project): string {
  const env = process.env.KUMIE_HOST?.trim();
  if (env) return env;
  if (p) {
    const r = p.gitAllow(["config", "--get", "kumie.host"]);
    const cfg = r.stdout.trim();
    if (r.code === 0 && cfg) return cfg;
  }
  return anonymousHostId(rawHostName());
}

/**
 * 自分（`user.name` と PC の識別ラベル）。未設定なら null。
 * git がコミットの作成者を決めるのと同じく、環境変数 `GIT_AUTHOR_NAME` があればそれを先に使う
 */
export function identity(p: Project): UsageIdentity | null {
  let user = process.env.GIT_AUTHOR_NAME?.trim();
  if (!user) {
    const r = p.gitAllow(["config", "--get", "user.name"]);
    user = r.stdout.trim();
    if (r.code !== 0 || !user) return null;
  }
  return { user, host: hostName(p) };
}

function requireIdentity(p: Project): UsageIdentity {
  const me = identity(p);
  if (!me) {
    throw KumieError.invalid('Git の user.name が設定されていないため、使用中の記録を書けません（git config --global user.name "<名前>"）');
  }
  return me;
}

/** 記録の属性の順（user・host・worktree・assignee・since）。値のない属性は書かない */
function orderedRecord(r: UsageRecord): UsageRecord {
  return {
    user: r.user,
    host: r.host,
    ...(r.worktree !== undefined && r.worktree !== null ? { worktree: r.worktree } : {}),
    ...(r.assignee !== undefined && r.assignee !== null ? { assignee: r.assignee } : {}),
    since: r.since,
  };
}

function parse(text: string): UsageFile {
  const fail = (why: string): KumieError =>
    new KumieError(ErrorCode.IoFailed, `使用中の記録（${USAGE_PATH}）を読めません。JSON が壊れています: ${why}`);
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw fail(e instanceof Error ? e.message : String(e));
  }
  if (typeof v !== "object" || v === null || typeof (v as UsageFile).version !== "number") throw fail("version がありません");
  const branches: Record<string, UsageRecord[]> = {};
  for (const [b, list] of Object.entries((v as UsageFile).branches ?? {})) {
    if (!Array.isArray(list)) throw fail(`${b} が配列ではありません`);
    branches[b] = list.map((r) => {
      if (typeof r?.user !== "string" || typeof r?.host !== "string" || typeof r?.since !== "string") throw fail(`${b} の記録の形が不正です`);
      return orderedRecord(r);
    });
  }
  return { version: (v as UsageFile).version, branches };
}

function render(file: UsageFile): string {
  return `${JSON.stringify({ version: file.version, branches: sortedRecord(file.branches) }, null, 2)}\n`;
}

/** 手元の `origin/remote-board` から記録を読む（ネットワークを使わない） */
export function readUsage(p: Project): UsageList {
  const me = identity(p);
  const empty = (warnings: string[]): UsageList => (warnings.length ? { exists: false, me, branches: {}, warnings } : { exists: false, me, branches: {} });
  const r = p.gitAllow(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${DEFAULT_BRANCH}^{commit}`]);
  if (r.code !== 0) return empty([]);
  const text = new RemoteBoard(p).read(r.stdout.trim(), USAGE_PATH);
  if (text === undefined) return empty([]);
  try {
    return { exists: true, me, branches: sortedRecord(parse(text).branches) };
  } catch (e) {
    return empty([e instanceof Error ? e.message : String(e)]);
  }
}

/** 非同期の読み取りで promisor fetch が長引いても一覧全体を止めないための上限（ミリ秒） */
const USAGE_READ_TIMEOUT_MS = 8_000;

export async function readUsageAsync(p: Project): Promise<UsageList> {
  const me = identity(p);
  const empty = (warnings: string[]): UsageList => (warnings.length ? { exists: false, me, branches: {}, warnings } : { exists: false, me, branches: {} });
  const r = await p.gitAllowAsync(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${DEFAULT_BRANCH}^{commit}`]);
  if (r.code !== 0) return empty([]);
  try {
    const text = await new RemoteBoard(p).readAsync(r.stdout.trim(), USAGE_PATH, { timeoutMs: USAGE_READ_TIMEOUT_MS });
    if (text === undefined) return empty([]);
    return { exists: true, me, branches: sortedRecord(parse(text).branches) };
  } catch (e) {
    return empty([e instanceof Error ? e.message : String(e)]);
  }
}

/** 自分の記録を加える・更新する（record あり）か消す（null）。`takeover` 指定時は他の使用者の記録も消して自分だけにする */
export function writeUsage(
  p: Project,
  branch: string,
  record: { worktree?: string; assignee?: string } | null,
  opts: { takeover?: boolean } = {},
): void {
  if (!branch || branch.startsWith("-") || p.gitAllow(["check-ref-format", `refs/heads/${branch}`]).code !== 0) {
    throw KumieError.invalid(`ブランチ名が不正です: ${branch}`);
  }
  const me = requireIdentity(p);
  const board = new RemoteBoard(p);
  const takeover = Boolean(record && opts.takeover);
  const action = takeover ? "takeover" : record ? "use" : "release";
  const message = `usage: ${action} ${branch} (${me.user}@${me.host})`;
  const now = isoNow();
  board.write(USAGE_PATH, message, (cur) => {
    const file = cur === undefined ? { version: 1, branches: {} } : parse(cur);
    const mine = (r: UsageRecord): boolean => r.user === me.user && r.host === me.host;
    let list = file.branches[branch] ?? [];
    const since = list.find(mine)?.since;
    list = takeover ? [] : list.filter((r) => !mine(r));
    if (record) {
      list.push(orderedRecord({ user: me.user, host: me.host, worktree: record.worktree, assignee: record.assignee, since: since ?? now }));
      list.sort((a, b) => compareStr(a.since, b.since) || compareStr(who(a), who(b)));
    }
    if (list.length === 0) delete file.branches[branch];
    else file.branches[branch] = list;
    return render(file);
  });
}

/** 自分以外の記録の使用者（`user@host`） */
export function others(list: UsageList, branch: string): string[] {
  return (list.branches[branch] ?? []).filter((r) => !list.me || r.user !== list.me.user || r.host !== list.me.host).map(who);
}

/** 自動の記録を止めているか（`KUMIE_NO_USAGE=1`） */
export function autoDisabled(): boolean {
  return process.env.KUMIE_NO_USAGE === "1";
}
