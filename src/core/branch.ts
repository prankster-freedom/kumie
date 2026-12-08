// Worktree に紐づいていないブランチの一覧・取り込み・削除（FR-060〜062、ARC-016）。
//
// 一覧は画面が一定間隔で呼ぶため、ネットワークを使わず手元の参照だけで作る。

import { ErrorCode, KumieError } from "./error.ts";
import { git } from "./git.ts";
import type { Project } from "./project.ts";
import { inferAgent, orphanNames, orphanNamesAsync, remoteBranches, remoteBranchesAsync } from "./remote.ts";
import { type BranchWork, type PullResult, type RemoteBranch, compareStr } from "./types.ts";
import { lines, mapLimit, parseTime } from "./util.ts";

/** 最新コミットがこの日数より前の、リモートにだけあるブランチは一覧から除く（FR-060。FR-033 と同じ） */
const STALE_DAYS = 90;

interface LocalBranchInfo extends RemoteBranch {
  upstream: string;
  track: string;
}

const LOCAL_BRANCHES_ARGS = [
  "for-each-ref",
  "--format=%(refname)%09%(committerdate:iso-strict)%09%(upstream:short)%09%(upstream:track,nobracket)%09%(contents:subject)",
  "refs/heads",
];

function parseLocalBranches(out: string): LocalBranchInfo[] {
  const result: LocalBranchInfo[] = [];
  for (const l of lines(out)) {
    const [r = "", date = "", upstream = "", track = "", ...rest] = l.split("\t");
    if (r.startsWith("refs/heads/")) {
      result.push({ branch: r.slice("refs/heads/".length), date, upstream, track, subject: rest.join("\t") });
    }
  }
  return result;
}

/** ローカルブランチ（`refs/heads`）。並びは問わない */
function localBranches(p: Project): LocalBranchInfo[] {
  return parseLocalBranches(p.gitOut(LOCAL_BRANCHES_ARGS));
}

async function localBranchesAsync(p: Project): Promise<LocalBranchInfo[]> {
  return parseLocalBranches(await p.gitOutAsync(LOCAL_BRANCHES_ARGS));
}

function parseMerged(out: string): Set<string> {
  return new Set(lines(out).filter((r) => r.startsWith("refs/heads/")).map((r) => r.slice("refs/heads/".length)));
}

/** `origin/<既定>` に含まれるローカルブランチの名前 */
function mergedIntoDefault(p: Project, def: string): Set<string> {
  const defRef = `refs/remotes/origin/${def}`;
  if (p.gitAllow(["rev-parse", "--verify", "--quiet", defRef]).code !== 0) return new Set();
  return parseMerged(p.gitOut(["for-each-ref", "--format=%(refname)", "--merged", defRef, "refs/heads"]));
}

async function mergedIntoDefaultAsync(p: Project, def: string): Promise<Set<string>> {
  const defRef = `refs/remotes/origin/${def}`;
  if ((await p.gitAllowAsync(["rev-parse", "--verify", "--quiet", defRef])).code !== 0) return new Set();
  return parseMerged(await p.gitOutAsync(["for-each-ref", "--format=%(refname)", "--merged", defRef, "refs/heads"]));
}

/** `upstream:track,nobracket` から [ahead, behind] を読み取る（upstream が `origin/<branch>` のときのみ使う） */
function parseTrack(local: LocalBranchInfo): [number, number] | undefined {
  if (local.upstream !== `origin/${local.branch}`) return undefined;
  const tr = local.track.trim();
  if (tr === "gone") return undefined;
  if (tr === "") return [0, 0];
  const a = /\bahead\s+(\d+)\b/.exec(tr);
  const b = /\bbehind\s+(\d+)\b/.exec(tr);
  if (!a && !b) return undefined;
  return [a ? Number.parseInt(a[1] ?? "0", 10) : 0, b ? Number.parseInt(b[1] ?? "0", 10) : 0];
}

function parseAheadBehind(out: string): [number, number] {
  const [a = "0", b = "0"] = out.split(/\s+/);
  return [Number.parseInt(a, 10) || 0, Number.parseInt(b, 10) || 0];
}

/** ローカルが `origin/<b>` より [進み, 遅れ] */
function aheadBehind(p: Project, branch: string): [number, number] {
  return parseAheadBehind(p.gitOut(["rev-list", "--left-right", "--count", `refs/heads/${branch}...refs/remotes/origin/${branch}`]));
}

async function aheadBehindAsync(p: Project, branch: string): Promise<[number, number]> {
  return parseAheadBehind(await p.gitOutAsync(["rev-list", "--left-right", "--count", `refs/heads/${branch}...refs/remotes/origin/${branch}`]));
}

/** 比べられる時刻（読めない日時は最も古い扱い） */
function timeKey(s: string): number {
  return parseTime(s) ?? Number.NEGATIVE_INFINITY;
}

/** 新しい方の [日時, 件名] */
function newer(a: RemoteBranch, b: RemoteBranch): [string, string] {
  return timeKey(b.date) > timeKey(a.date) ? [b.date, b.subject] : [a.date, a.subject];
}

interface BranchCandidate {
  name: string;
  local: LocalBranchInfo | undefined;
  remote: RemoteBranch | undefined;
  lastCommitAt: string;
  subject: string;
  ab: [number, number] | undefined;
}

function collectCandidates(
  def: string,
  remotes: RemoteBranch[],
  orphans: Set<string>,
  locals: LocalBranchInfo[],
  checkedOut: Set<string>,
  now: number,
): BranchCandidate[] {
  const cutoff = now - STALE_DAYS * 24 * 60 * 60 * 1000;
  const remoteMap = new Map(remotes.map((b) => [b.branch, b] as const));
  const localMap = new Map(locals.map((b) => [b.branch, b] as const));
  const names = [...new Set([...remotes, ...locals].map((b) => b.branch))].sort(compareStr);

  const out: BranchCandidate[] = [];
  for (const name of names) {
    if (checkedOut.has(name) || orphans.has(name)) continue;
    const local = localMap.get(name);
    const remote = remoteMap.get(name);
    let lastCommitAt: string;
    let subject: string;
    if (local && remote) [lastCommitAt, subject] = newer(local, remote);
    else {
      const b = (local ?? remote) as RemoteBranch;
      [lastCommitAt, subject] = [b.date, b.subject];
    }
    const t = parseTime(lastCommitAt);
    if (name !== def && !local && t !== undefined && t < cutoff) continue;
    const ab = local && remote ? parseTrack(local) : undefined;
    out.push({ name, local, remote, lastCommitAt, subject, ab });
  }
  return out;
}

function buildBranchList(candidates: BranchCandidate[], merged: Set<string>): BranchWork[] {
  const result: BranchWork[] = candidates.map((c) => {
    const ahead = c.ab ? c.ab[0] : null;
    const behind = c.ab ? c.ab[1] : null;
    // 手元にしかないコミットがなければ取り込み済み。ローカルがなければ対象外（true）
    const isMerged = !c.local || merged.has(c.name) || ahead === 0;
    return {
      branch: c.name,
      local: c.local !== undefined,
      remote: c.remote !== undefined,
      ahead,
      behind,
      merged: isMerged,
      agent: inferAgent(c.name),
      lastCommitAt: c.lastCommitAt,
      subject: c.subject,
      usage: [],
    };
  });
  return result.sort((a, b) => timeKey(b.lastCommitAt) - timeKey(a.lastCommitAt) || compareStr(a.branch, b.branch));
}

/** FR-060。`checkedOut`: Worktree でチェックアウト中のブランチ。`now`: stale の基準の時刻（ミリ秒） */
export function listBranches(p: Project, checkedOut: Set<string>, now: number): BranchWork[] {
  const def = p.defaultBranch();
  const remotes = remoteBranches(p);
  const orphans = orphanNames(p, def, remotes);
  const locals = localBranches(p);
  const merged = mergedIntoDefault(p, def);
  const candidates = collectCandidates(def, remotes, orphans, locals, checkedOut, now);
  for (const c of candidates) {
    if (c.local && c.remote && !c.ab) c.ab = aheadBehind(p, c.name);
  }
  return buildBranchList(candidates, merged);
}

/** `listBranches` の非同期版 */
export async function listBranchesAsync(p: Project, checkedOut: Set<string>, now: number): Promise<BranchWork[]> {
  const [def, remotes, locals] = await Promise.all([p.defaultBranchAsync(), remoteBranchesAsync(p), localBranchesAsync(p)]);
  const [orphans, merged] = await Promise.all([orphanNamesAsync(p, def, remotes), mergedIntoDefaultAsync(p, def)]);
  const candidates = collectCandidates(def, remotes, orphans, locals, checkedOut, now);
  const missingAb = candidates.filter((c) => c.local && c.remote && !c.ab);
  await mapLimit(missingAb, 6, async (c) => {
    c.ab = await aheadBehindAsync(p, c.name);
  });
  return buildBranchList(candidates, merged);
}

function refId(p: Project, r: string): string | undefined {
  const out = p.gitAllow(["rev-parse", "--verify", "--quiet", `${r}^{commit}`]);
  return out.code === 0 ? out.stdout.trim() : undefined;
}

function isAncestor(p: Project, a: string, b: string): boolean {
  return p.gitAllow(["merge-base", "--is-ancestor", a, b]).code === 0;
}

/** ブランチ名の形を確かめる（`-` で始まる名前は git のオプションと取り違えるため拒否する） */
function checkName(p: Project, branch: string): void {
  if (!branch || branch.startsWith("-") || p.gitAllow(["check-ref-format", `refs/heads/${branch}`]).code !== 0) {
    throw KumieError.invalid(`ブランチ名が不正です: ${branch}`);
  }
}

/** FR-061。`worktree`: そのブランチをチェックアウト中の Worktree のパス */
export function pullBranch(p: Project, branch: string, worktree: string | undefined): PullResult {
  checkName(p, branch);
  const localRef = `refs/heads/${branch}`;
  const remoteRef = `refs/remotes/origin/${branch}`;
  return p.repoLock(() => {
    const old = refId(p, localRef);
    if (old === undefined) throw KumieError.notFound(`ローカルブランチがありません: ${branch}`);
    const r = p.gitAllow(["fetch", "--no-tags", "origin", `+refs/heads/${branch}:${remoteRef}`]);
    if (r.code !== 0) {
      if (r.stderr.includes("couldn't find remote ref")) {
        p.gitAllow(["update-ref", "-d", remoteRef]);
        throw KumieError.notFound(`origin にブランチがありません: ${branch}`);
      }
      throw new KumieError(ErrorCode.GitFailed, `${branch} を取得できません: ${r.stderr.trim()}`);
    }
    const next = refId(p, remoteRef);
    if (next === undefined) throw KumieError.notFound(`origin にブランチがありません: ${branch}`);
    const wt = worktree ?? null;
    if (old === next || isAncestor(p, next, old)) {
      // 同じか、ローカルの方が進んでいる（取り込むものがない）
      return { branch, updated: false, worktree: wt, from: old, to: old };
    }
    if (!isAncestor(p, old, next)) {
      throw new KumieError(
        ErrorCode.NotFastForward,
        `${branch} はローカルとリモートが分岐しているため、取り込めません（Worktree の中で Git を使って解決してください）`,
      );
    }
    if (worktree !== undefined) {
      try {
        git(["merge", "--ff-only", "--quiet", remoteRef], worktree);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        throw new KumieError(ErrorCode.GitFailed, `${branch} を取り込めません（Worktree の変更とぶつかる可能性があります）: ${msg}`);
      }
    } else {
      p.git(["update-ref", "-m", "kumie: pull (fast-forward)", localRef, next, old]);
    }
    return { branch, updated: true, worktree: wt, from: old, to: next };
  });
}

/** 削除の指定（FR-062） */
export interface DeleteOptions {
  local?: boolean;
  remote?: boolean;
  force?: boolean;
}

/** 削除できるか確かめる（保護に当たれば失敗）。`othersUsing`: 自分以外の使用中の記録（`user@host`） */
export function checkDelete(p: Project, branch: string, checkedOut: Set<string>, othersUsing: string[], opts: DeleteOptions): void {
  checkName(p, branch);
  const def = p.defaultBranch();
  if (branch === def) throw KumieError.invalid(`既定ブランチ ${branch} は削除できません`);
  if (checkedOut.has(branch)) {
    throw KumieError.invalid(`${branch} は Worktree でチェックアウト中のため削除できません（先に Worktree を削除してください）`);
  }
  const localRef = `refs/heads/${branch}`;
  const remoteRef = `refs/remotes/origin/${branch}`;
  const local = refId(p, localRef);
  const remote = refId(p, remoteRef);
  if (opts.local && local === undefined) throw KumieError.notFound(`ローカルブランチがありません: ${branch}`);
  if (opts.remote) {
    if (remote === undefined) throw KumieError.notFound(`origin にブランチがありません: ${branch}`);
    if (orphanNames(p, def, remoteBranches(p)).has(branch)) {
      throw KumieError.invalid(`${branch} は Orphan ブランチのため削除できません（リモートホワイトボードを失わないため）`);
    }
  }
  if (opts.force) return;
  const defRef = `refs/remotes/origin/${def}`;
  const hasDef = refId(p, defRef) !== undefined;
  const contained = (r: string, others: string[]): boolean => (hasDef && isAncestor(p, r, defRef)) || others.some((o) => isAncestor(p, r, o));
  const reasons: string[] = [];
  if (opts.local && !contained(localRef, remote !== undefined ? [remoteRef] : [])) {
    reasons.push(`ローカルの ${branch} に、既定ブランチにもリモートにもないコミットがあります`);
  }
  if (opts.remote && !contained(remoteRef, [])) {
    reasons.push(`origin の ${branch} に、既定ブランチに取り込まれていないコミットがあります`);
  }
  if (reasons.length > 0) {
    throw new KumieError(ErrorCode.UnmergedBranch, `${reasons.join("。")}（削除するには --force）`, { reasons });
  }
  if (othersUsing.length > 0) {
    throw new KumieError(ErrorCode.BranchInUse, `${branch} は ${othersUsing.join("、")} が使用中として記録しています（削除するには --force）`, {
      users: othersUsing,
    });
  }
}

/** 削除を行う（`checkDelete` の後に呼ぶ）。リモートを先に消し、成功したらローカルを消す */
export function deleteBranch(p: Project, branch: string, opts: DeleteOptions): void {
  p.repoLock(() => {
    if (opts.remote) {
      const r = p.gitAllow(["push", "origin", "--delete", branch]);
      if (r.code !== 0) throw new KumieError(ErrorCode.GitFailed, `origin の ${branch} を削除できません: ${r.stderr.trim()}`);
      p.gitAllow(["update-ref", "-d", `refs/remotes/origin/${branch}`]);
    }
    if (opts.local) p.git(["branch", "-D", branch]);
  });
}
