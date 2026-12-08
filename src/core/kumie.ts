// プロジェクト単位の操作の入口（ARC-001）。CLI と IPC はこのクラスだけを使う。

import * as path from "node:path";
import { Board } from "./board.ts";
import { type DeleteOptions, checkDelete, deleteBranch, listBranches, listBranchesAsync, pullBranch } from "./branch.ts";
import { type ContextInput, type WorktreeContext, renderContext, writeContextFile } from "./context.ts";
import { KumieError } from "./error.ts";
import { type GitHubRepo, parseGithubUrl, taskUrl } from "./github.ts";
import { type App, type Launch, type OpenOptions, type Opener, openWith } from "./launch.ts";
import { MetadataStore, validateMeta } from "./metadata.ts";
import { type Project, openProject } from "./project.ts";
import { RemoteBoard } from "./remote-board.ts";
import {
  inferAgent,
  listOrphans,
  listOrphansAsync,
  orphanFiles,
  orphanFilesAsync,
  orphanShow,
  orphanShowAsync,
  remoteWork,
  remoteWorkAsync,
  suggestAgent,
} from "./remote.ts";
import { type ApplyOptions, applySparse, getTree, getTreeAsync } from "./sparse.ts";
import {
  type BranchWork,
  CONTEXT_FILE,
  type PullResult,
  type RemoteBranch,
  type RemoteWork,
  type TreeInfo,
  type UsageList,
  type WorktreeInfo,
  type WorktreeMeta,
} from "./types.ts";
import { autoDisabled, others, readUsage, readUsageAsync, writeUsage } from "./usage.ts";
import { exists, isWithin, mapLimit, parseTime, realPath } from "./util.ts";
import {
  type GitState,
  type RawWorktree,
  addWorktree,
  gitState,
  gitStateAsync,
  isManaged,
  lastCommitDatesAsync,
  rawWorktrees,
  rawWorktreesAsync,
  removeWorktree,
} from "./worktree.ts";

/** GitHub の補完を使うか（`KUMIE_NO_GITHUB=1` で使わない） */
export function githubEnabledByEnv(): boolean {
  return process.env.KUMIE_NO_GITHUB !== "1";
}

/** 新しい Worktree の作成指定（FR-011） */
export interface NewWorktree {
  name: string;
  branch?: string;
  base?: string;
  sparse?: string[];
  meta?: WorktreeMeta;
}

/** ツリーの対象（FR-020） */
export interface TreeQuery {
  ref?: string;
  worktree?: string;
  /** true のときサイズ取得（GitHub API / ローカル stat）を省き、キャッシュがあればそれだけ使う */
  skipSizes?: boolean;
}

/** プロジェクトの概要（UI の表示用） */
export interface ProjectInfo {
  name: string;
  root: string;
  boardDir: string;
  defaultBranch: string;
  remoteUrl: string | null;
  github: GitHubRepo | null;
}

const EMPTY_STATE: GitState = { dirty: 0, ahead: null, behind: null, upstream: null, sparse: null, lastCommitAt: null };

export class Kumie {
  readonly project: Project;
  readonly meta: MetadataStore;
  readonly board: Board;
  private useGithub: boolean;
  private ghCache: { value: GitHubRepo | undefined } | undefined;

  constructor(project: Project) {
    this.project = project;
    this.meta = new MetadataStore(project.metaDir);
    this.board = new Board(project.boardDir);
    this.useGithub = githubEnabledByEnv();
  }

  static open(start: string): Kumie {
    return new Kumie(openProject(start));
  }

  /** GitHub API によるサイズ補完を使うか */
  withGithub(enabled: boolean): this {
    this.useGithub = enabled;
    return this;
  }

  github(): GitHubRepo | undefined {
    this.ghCache ??= { value: parseGithubUrl(this.project.remoteUrl()) };
    return this.ghCache.value;
  }

  info(): ProjectInfo {
    return {
      name: this.project.name(),
      root: this.project.root,
      boardDir: this.project.boardDir,
      defaultBranch: this.project.defaultBranch(),
      remoteUrl: this.project.remoteUrl() ?? null,
      github: this.github() ?? null,
    };
  }

  async infoAsync(): Promise<ProjectInfo> {
    const [defaultBranch, remoteUrl] = await Promise.all([this.project.defaultBranchAsync(), this.project.remoteUrlAsync()]);
    return {
      name: this.project.name(),
      root: this.project.root,
      boardDir: this.project.boardDir,
      defaultBranch,
      remoteUrl: remoteUrl ?? null,
      github: parseGithubUrl(remoteUrl) ?? null,
    };
  }

  private toWorktreeInfo(w: RawWorktree, st: GitState, metaFile: ReturnType<MetadataStore["read"]>): WorktreeInfo {
    const name = path.basename(w.path);
    const meta = metaFile.worktrees[name] ?? {};
    let lastUpdatedAt: string | null = null;
    let best = Number.NEGATIVE_INFINITY;
    for (const t of [st.lastCommitAt, meta.updatedAt]) {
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
      managed: isManaged(this.project, w.path),
      missing: w.missing,
      dirty: st.dirty,
      ahead: st.ahead,
      behind: st.behind,
      upstream: st.upstream,
      sparse: st.sparse,
      lastCommitAt: st.lastCommitAt,
      lastUpdatedAt,
      meta,
      suggestedAssignee: meta.assignee === undefined ? suggestAgent(w.path, w.branch) : null,
      contextFile: path.join(w.path, CONTEXT_FILE),
    };
  }

  /** FR-010 */
  list(): WorktreeInfo[] {
    const raws = rawWorktrees(this.project);
    const metaFile = this.meta.read();
    return raws.map((w) => this.toWorktreeInfo(w, w.missing ? EMPTY_STATE : gitState(w.path), metaFile));
  }

  async listAsync(): Promise<WorktreeInfo[]> {
    const raws = await rawWorktreesAsync(this.project);
    const metaFile = this.meta.read();
    const activeHeads = raws.filter((w) => !w.missing).map((w) => w.head);
    const commitDates = await lastCommitDatesAsync(this.project, activeHeads);
    const states = await mapLimit(raws, 6, async (w) => {
      if (w.missing) return EMPTY_STATE;
      const preloaded = commitDates.get(w.head);
      return gitStateAsync(w.path, preloaded !== undefined ? preloaded : undefined);
    });
    return raws.map((w, i) => this.toWorktreeInfo(w, states[i] ?? EMPTY_STATE, metaFile));
  }

  get(name: string): WorktreeInfo {
    const wt = this.list().find((w) => w.name === name);
    if (!wt) throw KumieError.notFound(`Worktree が見つかりません: ${name}`);
    return wt;
  }

  /** `dir` を含む Worktree（FR-031: エージェントが自分の Worktree を特定する） */
  worktreeAt(dir: string): WorktreeInfo {
    const abs = realPath(dir);
    const hits = this.list().filter((w) => isWithin(w.path, abs));
    if (hits.length === 0) throw KumieError.notFound(`Worktree の中ではありません: ${abs}`);
    return hits.reduce((a, b) => (b.path.length >= a.path.length ? b : a));
  }

  /** FR-011 */
  add(opts: NewWorktree): WorktreeInfo {
    // 作業主体の指定がなければ、ブランチ名から推測する（FR-033 と同じ規則）。推測できなければ未指定
    // （空文字の指定は「未指定」の指定なので、推測しない）
    const branchOrName = opts.branch?.trim() || opts.name;
    const given = opts.meta ?? {};
    const meta: WorktreeMeta = {
      assignee: given.assignee ?? inferAgent(branchOrName) ?? undefined,
      environment: given.environment ?? "local",
      task: given.task,
      status: given.status ?? "active",
      note: given.note,
    };
    validateMeta(meta);
    addWorktree(this.project, { name: opts.name, branch: opts.branch, base: opts.base, sparse: opts.sparse ?? [] });
    this.meta.update(opts.name, meta);
    this.refreshContext(opts.name);
    return this.get(opts.name);
  }

  /** FR-012 */
  remove(name: string, force: boolean): void {
    const wt = this.get(name);
    removeWorktree(this.project, wt.path, force);
    this.meta.remove(name);
  }

  /** FR-030・031 */
  assign(name: string, patch: WorktreeMeta): WorktreeInfo {
    validateMeta(patch);
    this.get(name);
    this.meta.update(name, patch);
    this.refreshContext(name);
    return this.get(name);
  }

  private contextInput(wt: WorktreeInfo): ContextInput {
    return {
      name: wt.name,
      path: wt.path,
      branch: wt.branch,
      sparse: wt.sparse,
      meta: wt.meta,
      taskUrl: taskUrl(wt.meta.task, this.github()) ?? null,
      boardDir: this.project.boardDir,
      projectRoot: this.project.root,
    };
  }

  /** FR-032 */
  context(name: string): WorktreeContext {
    const input = this.contextInput(this.get(name));
    return { ...input, markdown: renderContext(input) };
  }

  refreshContext(name: string): void {
    const wt = this.get(name);
    if (!wt.missing && exists(wt.path)) writeContextFile(this.contextInput(wt));
  }

  /** FR-020・021: `worktree` があればその Worktree の HEAD、なければ `ref`（既定は origin の既定ブランチ） */
  tree(q: TreeQuery): TreeInfo {
    const opts = q.skipSizes ? { skipSizes: true } : undefined;
    if (q.worktree) {
      const wt = rawWorktrees(this.project).find((w) => path.basename(w.path) === q.worktree);
      if (!wt) throw KumieError.notFound(`Worktree が見つかりません: ${q.worktree}`);
      return getTree(this.project, wt.head, wt.path, this.useGithub, opts);
    }
    const reference = q.ref || `refs/remotes/origin/${this.project.defaultBranch()}`;
    return getTree(this.project, reference, undefined, this.useGithub, opts);
  }

  async treeAsync(q: TreeQuery): Promise<TreeInfo> {
    const opts = q.skipSizes ? { skipSizes: true } : undefined;
    if (q.worktree) {
      const wt = (await rawWorktreesAsync(this.project)).find((w) => path.basename(w.path) === q.worktree);
      if (!wt) throw KumieError.notFound(`Worktree が見つかりません: ${q.worktree}`);
      return getTreeAsync(this.project, wt.head, wt.path, this.useGithub, opts);
    }
    const reference = q.ref || `refs/remotes/origin/${await this.project.defaultBranchAsync()}`;
    return getTreeAsync(this.project, reference, undefined, this.useGithub, opts);
  }

  /** FR-022・023 */
  setSparse(name: string, dirs: readonly string[], opts: ApplyOptions): WorktreeInfo {
    const wt = this.get(name);
    applySparse(wt.path, dirs, opts);
    this.refreshContext(name);
    return this.get(name);
  }

  /** FR-033。`now`: stale の基準の時刻（テスト用にも使う） */
  remote(now: number = Date.now()): RemoteWork[] {
    const checkedOut = new Set(this.list().flatMap((w) => (w.branch ? [w.branch] : [])));
    return remoteWork(this.project, checkedOut, now);
  }

  async remoteAsync(now: number = Date.now()): Promise<RemoteWork[]> {
    const checkedOut = await this.checkedOutAsync();
    return remoteWorkAsync(this.project, checkedOut, now);
  }

  /** リモートホワイトボード（FR-092）。`branch` が空なら既定の `remote-board` */
  remoteBoard(branch?: string): RemoteBoard {
    return new RemoteBoard(this.project, branch);
  }

  orphans(): RemoteBranch[] {
    return listOrphans(this.project);
  }

  orphansAsync(): Promise<RemoteBranch[]> {
    return listOrphansAsync(this.project);
  }

  orphanFiles(branch: string): string[] {
    return orphanFiles(this.project, branch);
  }

  orphanFilesAsync(branch: string): Promise<string[]> {
    return orphanFilesAsync(this.project, branch);
  }

  orphanShow(branch: string, file: string): string {
    return orphanShow(this.project, branch, file);
  }

  orphanShowAsync(branch: string, file: string): Promise<string> {
    return orphanShowAsync(this.project, branch, file);
  }

  private checkedOut(): Set<string> {
    return new Set(rawWorktrees(this.project).flatMap((w) => (w.branch ? [w.branch] : [])));
  }

  private async checkedOutAsync(): Promise<Set<string>> {
    return new Set((await rawWorktreesAsync(this.project)).flatMap((w) => (w.branch ? [w.branch] : [])));
  }

  /** FR-060（使用中の記録 FR-036 を合わせる）。`now`: stale の基準の時刻 */
  branches(now: number = Date.now()): BranchWork[] {
    const list = listBranches(this.project, this.checkedOut(), now);
    const usage = readUsage(this.project);
    for (const b of list) b.usage = usage.branches[b.branch] ?? [];
    return list;
  }

  async branchesAsync(now: number = Date.now()): Promise<BranchWork[]> {
    const checkedOut = await this.checkedOutAsync();
    const [list, usage] = await Promise.all([listBranchesAsync(this.project, checkedOut, now), readUsageAsync(this.project)]);
    for (const b of list) b.usage = usage.branches[b.branch] ?? [];
    return list;
  }

  /** FR-061 */
  pull(branch: string): PullResult {
    const wt = rawWorktrees(this.project).find((w) => w.branch === branch && !w.missing);
    return pullBranch(this.project, branch, wt?.path);
  }

  /** FR-062 */
  deleteBranch(branch: string, optsIn: DeleteOptions): void {
    const opts = { ...optsIn };
    if (!opts.local && !opts.remote) opts.local = true;
    const usage = readUsage(this.project);
    checkDelete(this.project, branch, this.checkedOut(), others(usage, branch), opts);
    deleteBranch(this.project, branch, opts);
  }

  /** FR-036 */
  usage(): UsageList {
    return readUsage(this.project);
  }

  usageAsync(): Promise<UsageList> {
    return readUsageAsync(this.project);
  }

  /** FR-036: 自分を使用中として記録する。この PC でそのブランチを使う Worktree があれば、名前と担当も記録する */
  useBranch(branch: string): UsageList {
    const wt = this.list().find((w) => w.branch === branch);
    writeUsage(this.project, branch, { worktree: wt?.name, assignee: wt?.meta.assignee });
    return this.usage();
  }

  /** FR-036: 自分の記録を消す */
  releaseBranch(branch: string): UsageList {
    writeUsage(this.project, branch, null);
    return this.usage();
  }

  /** FR-011・036: 作成して、そのブランチを使用中として記録する。記録の失敗は警告として返す */
  addWithUsage(opts: NewWorktree): [WorktreeInfo, string | undefined] {
    const wt = this.add(opts);
    let warning: string | undefined;
    if (wt.branch && !autoDisabled()) {
      try {
        this.useBranch(wt.branch);
      } catch (e) {
        warning = `使用中の記録ができませんでした: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return [wt, warning];
  }

  /** FR-012・036: 削除して、自分の記録を消す。記録の失敗は警告として返す */
  removeWithUsage(name: string, force: boolean): string | undefined {
    const branch = this.get(name).branch;
    this.remove(name, force);
    if (branch && !autoDisabled()) {
      try {
        this.releaseBranch(branch);
      } catch (e) {
        return `使用中の記録を解除できませんでした: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return undefined;
  }

  /** FR-090。`opener` はホストの開き方 */
  openIn(name: string, app: App, opener: Pick<Opener, "open" | "plan">, opts: OpenOptions = {}): Launch {
    const wt = this.get(name);
    if (wt.missing) throw KumieError.notFound(`Worktree のフォルダがありません: ${wt.path}`);
    return openWith(app, wt.path, opener, opts);
  }
}
