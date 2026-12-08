// Worktree に紐づいていないリモートブランチの一覧（FR-033）と Orphan ブランチの閲覧（FR-042）。

import { KumieError } from "./error.ts";
import type { Project } from "./project.ts";
import type { RemoteBranch, RemoteWork } from "./types.ts";
import { lines, parseTime } from "./util.ts";

/** 最新コミットがこの日数より前のブランチは stale とみなして一覧から除く（FR-033。固定） */
const STALE_DAYS = 90;

/** ブランチ名の接頭辞（小文字で比べる）と推測する作業主体（SRS agent-hub FR-033 の表） */
const AGENT_PREFIXES: [string[], string][] = [
  [["claude/", "feature/claude-code-"], "claude-code"],
  [["antigravity/", "gemini/", "feature/gemini-"], "antigravity"],
  [["copilot/"], "copilot"],
  [["cursor/"], "cursor"],
];

export function inferAgent(branch: string): string | null {
  const b = branch.toLowerCase();
  return AGENT_PREFIXES.find(([prefixes]) => prefixes.some((p) => b.startsWith(p)))?.[1] ?? null;
}

/** Antigravity が Worktree を作る場所（`/` 区切り・小文字）。公式に保証された場所ではない（FR-035 の背景） */
const ANTIGRAVITY_WORKTREES = "/.gemini/antigravity/worktrees/";

/** 担当が未指定の Worktree に提案する作業主体。作成場所を先に見て、次にブランチ名の接頭辞を見る（FR-035） */
export function suggestAgent(wtPath: string, branch: string | null | undefined): string | null {
  if (wtPath.replaceAll("\\", "/").toLowerCase().includes(ANTIGRAVITY_WORKTREES)) return "antigravity";
  return branch ? inferAgent(branch) : null;
}

function parseRemoteBranches(out: string): RemoteBranch[] {
  const result: RemoteBranch[] = [];
  for (const l of lines(out)) {
    const [r = "", date = "", ...rest] = l.split("\t");
    if (!r.startsWith("refs/remotes/origin/")) continue;
    const branch = r.slice("refs/remotes/origin/".length);
    if (branch !== "HEAD") result.push({ branch, date, subject: rest.join("\t") });
  }
  return result;
}

const REMOTE_BRANCHES_ARGS = [
  "for-each-ref",
  "--sort=-committerdate",
  "--format=%(refname)%09%(committerdate:iso-strict)%09%(contents:subject)",
  "refs/remotes/origin",
];

export function remoteBranches(p: Project): RemoteBranch[] {
  return parseRemoteBranches(p.gitOut(REMOTE_BRANCHES_ARGS));
}

export async function remoteBranchesAsync(p: Project): Promise<RemoteBranch[]> {
  return parseRemoteBranches(await p.gitOutAsync(REMOTE_BRANCHES_ARGS));
}

/**
 * Worktree に紐づいていないリモートブランチ（FR-033）。既定ブランチ・Orphan・stale は除く。
 * `checkedOut`: ローカルの Worktree でチェックアウト中のブランチ（除外する）。`now`: stale の基準の時刻（ミリ秒）
 */
export function remoteWork(p: Project, checkedOut: Set<string>, now: number): RemoteWork[] {
  const def = p.defaultBranch();
  const all = remoteBranches(p);
  const orphans = orphanNames(p, def, all);
  const cutoff = now - STALE_DAYS * 24 * 60 * 60 * 1000;
  return (
    all
      .filter((b) => b.branch !== def && !checkedOut.has(b.branch) && !orphans.has(b.branch))
      // 日時が読めないブランチは、隠さずに表示する
      .filter((b) => {
        const t = parseTime(b.date);
        return t === undefined || t >= cutoff;
      })
      .map((b) => ({ branch: b.branch, agent: inferAgent(b.branch), lastCommitAt: b.date, subject: b.subject }))
  );
}

export async function remoteWorkAsync(p: Project, checkedOut: Set<string>, now: number): Promise<RemoteWork[]> {
  const [def, all] = await Promise.all([p.defaultBranchAsync(), remoteBranchesAsync(p)]);
  const orphans = await orphanNamesAsync(p, def, all);
  const cutoff = now - STALE_DAYS * 24 * 60 * 60 * 1000;
  return all
    .filter((b) => b.branch !== def && !checkedOut.has(b.branch) && !orphans.has(b.branch))
    .filter((b) => {
      const t = parseTime(b.date);
      return t === undefined || t >= cutoff;
    })
    .map((b) => ({ branch: b.branch, agent: inferAgent(b.branch), lastCommitAt: b.date, subject: b.subject }));
}

// 既定ブランチの先端 SHA ごとにルートコミット引数をキャッシュする（同じ先端に対して全履歴走査を繰り返さない）
const rootsCache = new Map<string, string[]>();
const rootsInFlight = new Map<string, Promise<string[]>>();

function cacheRoots(key: string, rootsOut: string): string[] {
  const args = lines(rootsOut).flatMap((r) => ["--contains", r]);
  if (rootsCache.size > 100) rootsCache.clear();
  rootsCache.set(key, args);
  return args;
}

function rootsArgs(p: Project, defRef: string): string[] {
  const rev = p.gitAllow(["rev-parse", "--verify", "--quiet", `${defRef}^{commit}`]);
  const sha = rev.code === 0 ? rev.stdout.trim() : "";
  if (sha) {
    const key = `${p.bare}\0${sha}`;
    const cached = rootsCache.get(key);
    if (cached) return cached;
    return cacheRoots(key, p.gitOut(["rev-list", "--max-parents=0", sha]));
  }
  const roots = p.gitOut(["rev-list", "--max-parents=0", defRef]);
  return lines(roots).flatMap((r) => ["--contains", r]);
}

async function rootsArgsAsync(p: Project, defRef: string): Promise<string[]> {
  const rev = await p.gitAllowAsync(["rev-parse", "--verify", "--quiet", `${defRef}^{commit}`]);
  const sha = rev.code === 0 ? rev.stdout.trim() : "";
  if (sha) {
    const key = `${p.bare}\0${sha}`;
    const cached = rootsCache.get(key);
    if (cached) return cached;
    const inflight = rootsInFlight.get(key);
    if (inflight) return inflight;
    const promise = p
      .gitOutAsync(["rev-list", "--max-parents=0", sha])
      .then((out) => cacheRoots(key, out))
      .finally(() => {
        rootsInFlight.delete(key);
      });
    rootsInFlight.set(key, promise);
    return promise;
  }
  const roots = await p.gitOutAsync(["rev-list", "--max-parents=0", defRef]);
  return lines(roots).flatMap((r) => ["--contains", r]);
}

function parseOrphanNames(out: string, all: RemoteBranch[]): Set<string> {
  const related = new Set(
    lines(out)
      .filter((r) => r.startsWith("refs/remotes/origin/"))
      .map((r) => r.slice("refs/remotes/origin/".length)),
  );
  return new Set(all.filter((b) => !related.has(b.branch)).map((b) => b.branch));
}

/**
 * `all` のうち、既定ブランチと共通の祖先を持たないブランチの名前。既定ブランチが origin になければ空。
 * 共通の祖先があるブランチは、既定ブランチの根のコミット（親のないコミット）のどれかを含む。
 * 画面が一定間隔で呼ぶため、ブランチごとに `merge-base` を実行せず、git の実行は 2 回にする。
 */
export function orphanNames(p: Project, def: string, all: RemoteBranch[]): Set<string> {
  if (!all.some((b) => b.branch === def)) return new Set();
  const out = p.gitOut(["for-each-ref", "--format=%(refname)", ...rootsArgs(p, `refs/remotes/origin/${def}`), "refs/remotes/origin"]);
  return parseOrphanNames(out, all);
}

export async function orphanNamesAsync(p: Project, def: string, all: RemoteBranch[]): Promise<Set<string>> {
  if (!all.some((b) => b.branch === def)) return new Set();
  const args = await rootsArgsAsync(p, `refs/remotes/origin/${def}`);
  const out = await p.gitOutAsync(["for-each-ref", "--format=%(refname)", ...args, "refs/remotes/origin"]);
  return parseOrphanNames(out, all);
}

/** origin の `branch` が既定ブランチ `def` と共通の祖先を持つか（`orphanNames` と同じ判定）。既定ブランチが origin になければ false */
export function sharesHistory(p: Project, def: string, branch: string): boolean {
  const defRef = `refs/remotes/origin/${def}`;
  if (p.gitAllow(["rev-parse", "--verify", "--quiet", defRef]).code !== 0) return false;
  const target = `refs/remotes/origin/${branch}`;
  const out = p.gitOut(["for-each-ref", "--format=%(refname)", ...rootsArgs(p, defRef), target]);
  return lines(out).includes(target);
}

export async function sharesHistoryAsync(p: Project, def: string, branch: string): Promise<boolean> {
  const defRef = `refs/remotes/origin/${def}`;
  if ((await p.gitAllowAsync(["rev-parse", "--verify", "--quiet", defRef])).code !== 0) return false;
  const target = `refs/remotes/origin/${branch}`;
  const args = await rootsArgsAsync(p, defRef);
  const out = await p.gitOutAsync(["for-each-ref", "--format=%(refname)", ...args, target]);
  return lines(out).includes(target);
}

/** 既定ブランチと共通の祖先を持たない origin のブランチ */
export function listOrphans(p: Project): RemoteBranch[] {
  const def = p.defaultBranch();
  const all = remoteBranches(p);
  const orphans = orphanNames(p, def, all);
  return all.filter((b) => orphans.has(b.branch));
}

export async function listOrphansAsync(p: Project): Promise<RemoteBranch[]> {
  const [def, all] = await Promise.all([p.defaultBranchAsync(), remoteBranchesAsync(p)]);
  const orphans = await orphanNamesAsync(p, def, all);
  return all.filter((b) => orphans.has(b.branch));
}

function assertOrphan(p: Project, branch: string): void {
  if (!listOrphans(p).some((b) => b.branch === branch)) {
    throw KumieError.notFound(`Orphan ブランチが見つかりません: ${branch}`);
  }
}

async function assertOrphanAsync(p: Project, branch: string): Promise<void> {
  if (!(await listOrphansAsync(p)).some((b) => b.branch === branch)) {
    throw KumieError.notFound(`Orphan ブランチが見つかりません: ${branch}`);
  }
}

export function orphanFiles(p: Project, branch: string): string[] {
  assertOrphan(p, branch);
  return p
    .git(["ls-tree", "-r", "-z", "--name-only", `refs/remotes/origin/${branch}`])
    .stdout.split("\0")
    .filter((s) => s !== "");
}

export async function orphanFilesAsync(p: Project, branch: string): Promise<string[]> {
  await assertOrphanAsync(p, branch);
  return (await p.gitAsync(["ls-tree", "-r", "-z", "--name-only", `refs/remotes/origin/${branch}`])).stdout
    .split("\0")
    .filter((s) => s !== "");
}

/** ファイルの内容（パーシャルクローンではこのファイルの中身だけが取得される） */
export function orphanShow(p: Project, branch: string, file: string): string {
  if (!orphanFiles(p, branch).includes(file)) throw KumieError.notFound(`ファイルが見つかりません: ${branch}:${file}`);
  return p.git(["show", `refs/remotes/origin/${branch}:${file}`]).stdout;
}

export async function orphanShowAsync(p: Project, branch: string, file: string): Promise<string> {
  if (!(await orphanFilesAsync(p, branch)).includes(file)) throw KumieError.notFound(`ファイルが見つかりません: ${branch}:${file}`);
  return (await p.gitAsync(["show", `refs/remotes/origin/${branch}:${file}`])).stdout;
}
