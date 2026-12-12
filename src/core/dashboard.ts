// ダッシュボードの高速初回表示（スナップショットキャッシュと超軽量骨格ロード）。
//
// 初回表示で重い git status・全履歴走査（rev-list --max-parents=0）・到達性計算（--contains / --merged）・
// パーシャルクローンの blob 取得を待たず、ローカル参照とキャッシュから即座に画面を描画するための層。

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { type GitHubRepo, parseGithubUrl } from "./github.ts";
import type { MetadataStore } from "./metadata.ts";
import type { Project } from "./project.ts";
import { DEFAULT_BRANCH as DEFAULT_REMOTE_BOARD } from "./remote-board.ts";
import { inferAgent, suggestAgent } from "./remote.ts";
import { type BranchWork, CONTEXT_FILE, type UsageList, type WorktreeInfo, compareStr } from "./types.ts";
import { exists, isoNow, lines, parseTime, writeAtomic } from "./util.ts";
import { type RawWorktree, isManaged, rawWorktrees, rawWorktreesAsync } from "./worktree.ts";

const CACHE_VERSION = 1;
const CACHE_FILE = "dashboard-cache.json";
const STALE_DAYS = 90;

export interface DashboardProjectInfo {
  name: string;
  root: string;
  boardDir: string;
  defaultBranch: string;
  remoteUrl: string | null;
  github: GitHubRepo | null;
}

/** `.kumie/dashboard-cache.json` に保存する前回スナップショット */
export interface DashboardCache {
  version: number;
  savedAt: string;
  info?: DashboardProjectInfo;
  worktrees?: WorktreeInfo[];
  branches?: BranchWork[];
  usage?: UsageList;
  orphans?: string[];
}

/** `dashboard.fast` が返す初回表示用の骨格データ */
export interface DashboardFastSnapshot {
  info: DashboardProjectInfo;
  worktrees: WorktreeInfo[];
  branches: BranchWork[];
  usage: UsageList | null;
}

function cachePath(p: Project): string {
  return path.join(p.metaDir, CACHE_FILE);
}

/** 保存済みのダッシュボードスナップショットを読む（git を呼ばない。読めなければ null） */
export function readDashboardCache(p: Project): DashboardCache | null {
  try {
    const raw = JSON.parse(fs.readFileSync(cachePath(p), "utf8")) as Partial<DashboardCache>;
    if (raw?.version !== CACHE_VERSION) return null;
    return {
      version: CACHE_VERSION,
      savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
      ...(raw.info ? { info: raw.info } : {}),
      ...(Array.isArray(raw.worktrees) ? { worktrees: raw.worktrees } : {}),
      ...(Array.isArray(raw.branches) ? { branches: raw.branches } : {}),
      ...(raw.usage ? { usage: raw.usage } : {}),
      ...(Array.isArray(raw.orphans) ? { orphans: raw.orphans.filter((s): s is string => typeof s === "string") } : {}),
    };
  } catch {
    return null;
  }
}

/** ダッシュボードスナップショットを部分更新して保存する（失敗しても処理は止めない） */
export function writeDashboardCache(p: Project, patch: Partial<Omit<DashboardCache, "version" | "savedAt">>): void {
  try {
    const cur = readDashboardCache(p);
    const next: DashboardCache = {
      ...(cur ?? {}),
      ...patch,
      version: CACHE_VERSION,
      savedAt: isoNow(),
    };
    writeAtomic(cachePath(p), JSON.stringify(next));
  } catch {
    // キャッシュ保存に失敗しても動作は継続する
  }
}

interface FastRef {
  branch: string;
  sha: string;
  date: string;
  subject: string;
}

// グラフ探索（upstream:track 等）を含まない純粋な参照メタデータ読み取り（1 回でローカル＋リモートを取得）
const FAST_REFS_ARGS = [
  "for-each-ref",
  "--sort=-committerdate",
  "--format=%(refname)%09%(objectname)%09%(committerdate:iso-strict)%09%(contents:subject)",
  "refs/heads",
  "refs/remotes/origin",
];

function parseFastRefs(out: string): { locals: Map<string, FastRef>; remotes: Map<string, FastRef>; shaDates: Map<string, string> } {
  const locals = new Map<string, FastRef>();
  const remotes = new Map<string, FastRef>();
  const shaDates = new Map<string, string>();
  for (const l of lines(out)) {
    const [ref = "", sha = "", date = "", ...rest] = l.split("\t");
    const subject = rest.join("\t");
    if (sha && date && !shaDates.has(sha)) shaDates.set(sha, date);
    if (ref.startsWith("refs/heads/")) {
      const branch = ref.slice("refs/heads/".length);
      locals.set(branch, { branch, sha, date, subject });
    } else if (ref.startsWith("refs/remotes/origin/")) {
      const branch = ref.slice("refs/remotes/origin/".length);
      if (branch !== "HEAD") remotes.set(branch, { branch, sha, date, subject });
    }
  }
  return { locals, remotes, shaDates };
}

function timeKey(s: string): number {
  return parseTime(s) ?? Number.NEGATIVE_INFINITY;
}

function buildFastSnapshot(
  p: Project,
  metaStore: MetadataStore,
  raws: RawWorktree[],
  refsOut: string,
  defaultBranch: string,
  remoteUrl: string | undefined,
  now: number,
): DashboardFastSnapshot {
  const cache = readDashboardCache(p);
  const metaFile = metaStore.read();
  const { locals, remotes, shaDates } = parseFastRefs(refsOut);

  const cachedWtByPath = new Map((cache?.worktrees ?? []).map((w) => [w.path, w] as const));
  const cachedBrByName = new Map((cache?.branches ?? []).map((b) => [b.branch, b] as const));
  const cachedOrphans = new Set<string>([DEFAULT_REMOTE_BOARD, ...(cache?.orphans ?? [])]);
  const usageMap = cache?.usage?.branches ?? {};

  const checkedOut = new Set<string>();
  const worktrees: WorktreeInfo[] = raws.map((w) => {
    if (w.branch) checkedOut.add(w.branch);
    const name = path.basename(w.path);
    const meta = metaFile.worktrees[name] ?? {};
    const prev = cachedWtByPath.get(w.path);
    const sameHead = prev !== undefined && prev.head === w.head && !w.missing;
    const refDate = (w.branch ? locals.get(w.branch)?.date : undefined) ?? shaDates.get(w.head) ?? (sameHead ? prev.lastCommitAt : null);
    let lastUpdatedAt: string | null = null;
    let best = Number.NEGATIVE_INFINITY;
    for (const t of [refDate, meta.updatedAt]) {
      const d = t ? parseTime(t) : undefined;
      if (t && d !== undefined && d >= best) {
        best = d;
        lastUpdatedAt = t;
      }
    }
    return {
      name,
      path: w.path,
      branch: w.branch,
      head: w.head,
      managed: isManaged(p, w.path),
      missing: w.missing,
      dirty: w.missing ? 0 : sameHead ? prev.dirty : 0,
      ahead: w.missing ? null : sameHead ? prev.ahead : null,
      behind: w.missing ? null : sameHead ? prev.behind : null,
      upstream: w.missing ? null : sameHead ? prev.upstream : null,
      sparse: w.missing ? null : sameHead ? prev.sparse : null,
      lastCommitAt: w.missing ? null : refDate,
      lastUpdatedAt,
      meta,
      suggestedAssignee: meta.assignee === undefined ? suggestAgent(w.path, w.branch) : null,
      contextFile: path.join(w.path, CONTEXT_FILE),
    };
  });

  const cutoff = now - STALE_DAYS * 24 * 60 * 60 * 1000;
  const names = [...new Set([...locals.keys(), ...remotes.keys()])].sort(compareStr);
  const branches: BranchWork[] = [];
  for (const name of names) {
    if (checkedOut.has(name) || cachedOrphans.has(name)) continue;
    const local = locals.get(name);
    const remote = remotes.get(name);
    let lastCommitAt: string;
    let subject: string;
    if (local && remote) {
      if (timeKey(remote.date) > timeKey(local.date)) [lastCommitAt, subject] = [remote.date, remote.subject];
      else [lastCommitAt, subject] = [local.date, local.subject];
    } else {
      const b = (local ?? remote) as FastRef;
      [lastCommitAt, subject] = [b.date, b.subject];
    }
    const t = parseTime(lastCommitAt);
    if (name !== defaultBranch && !local && t !== undefined && t < cutoff) continue;

    const prev = cachedBrByName.get(name);
    let ahead: number | null = null;
    let behind: number | null = null;
    if (local && remote) {
      if (local.sha === remote.sha) {
        ahead = 0;
        behind = 0;
      } else if (prev && prev.local && prev.remote) {
        ahead = prev.ahead;
        behind = prev.behind;
      }
    }
    const merged = !local || ahead === 0 || (prev?.merged ?? false);
    branches.push({
      branch: name,
      local: local !== undefined,
      remote: remote !== undefined,
      ahead,
      behind,
      merged,
      agent: inferAgent(name),
      lastCommitAt,
      subject,
      usage: usageMap[name] ?? prev?.usage ?? [],
    });
  }
  branches.sort((a, b) => timeKey(b.lastCommitAt) - timeKey(a.lastCommitAt) || compareStr(a.branch, b.branch));

  const info: DashboardProjectInfo = {
    name: p.name(),
    root: p.root,
    boardDir: p.boardDir,
    defaultBranch,
    remoteUrl: remoteUrl ?? null,
    github: parseGithubUrl(remoteUrl) ?? null,
  };

  return { info, worktrees, branches, usage: cache?.usage ?? null };
}

function statKey(file: string): string {
  try {
    const s = fs.statSync(file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return "-";
  }
}

function walkRefs(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkRefs(full, out);
    else out.push(`${full}=${statKey(full)}`);
  }
}

/**
 * 一覧に関わる状態の目印（git を呼ばず、ファイルの更新日時と大きさだけで作る）。
 * 画面は定期的にこれだけを取り、変わったときに一覧を取り直す。対象: 参照（ブランチ・origin・fetch の結果）、
 * Worktree の登録（HEAD・index・フォルダの有無）、メタデータ。未ステージの編集は含まないため、画面は長めの間隔でも取り直す
 */
export function dashboardStamp(p: Project, metaFile: string): string {
  const parts: string[] = [];
  for (const f of ["HEAD", "packed-refs", "FETCH_HEAD"]) parts.push(`${f}=${statKey(path.join(p.bare, f))}`);
  walkRefs(path.join(p.bare, "refs", "heads"), parts);
  walkRefs(path.join(p.bare, "refs", "remotes"), parts);
  parts.push(`meta=${statKey(metaFile)}`);
  const wtAdmin = path.join(p.bare, "worktrees");
  let names: string[] = [];
  try {
    names = fs.readdirSync(wtAdmin).sort(compareStr);
  } catch {
    // Worktree がない
  }
  for (const n of names) {
    const admin = path.join(wtAdmin, n);
    let gitdir = "";
    try {
      gitdir = fs.readFileSync(path.join(admin, "gitdir"), "utf8").trim();
    } catch {
      // 壊れた登録も目印に含める（有無の変化で取り直す）
    }
    const folder = gitdir ? exists(gitdir) : false;
    parts.push(`wt:${n}=${statKey(path.join(admin, "HEAD"))}|${statKey(path.join(admin, "index"))}|${folder ? 1 : 0}`);
  }
  return createHash("sha1").update(parts.join("\n")).digest("hex");
}

/** 同期版（`dispatch` テスト用） */
export function dashboardFast(p: Project, metaStore: MetadataStore, now: number = Date.now()): DashboardFastSnapshot {
  const raws = rawWorktrees(p);
  const refsOut = p.gitOut(FAST_REFS_ARGS);
  const defaultBranch = p.defaultBranch();
  const remoteUrl = p.remoteUrl();
  return buildFastSnapshot(p, metaStore, raws, refsOut, defaultBranch, remoteUrl, now);
}

/** 非同期版（4 本の超軽量ローカル git コマンドのみを並列実行して即座に返す） */
export async function dashboardFastAsync(p: Project, metaStore: MetadataStore, now: number = Date.now()): Promise<DashboardFastSnapshot> {
  const [raws, refsOut, defaultBranch, remoteUrl] = await Promise.all([
    rawWorktreesAsync(p),
    p.gitOutAsync(FAST_REFS_ARGS),
    p.defaultBranchAsync(),
    p.remoteUrlAsync(),
  ]);
  return buildFastSnapshot(p, metaStore, raws, refsOut, defaultBranch, remoteUrl, now);
}
