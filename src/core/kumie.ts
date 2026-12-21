// プロジェクト単位の操作の入口（ARC-001）。CLI と IPC はこのクラスだけを使う。

import * as path from "node:path";
import { Board } from "./board.ts";
import { type DeleteOptions, checkDelete, deleteBranch, listBranches, listBranchesAsync, pullBranch } from "./branch.ts";
import { type ContextInput, type WorktreeContext, renderContext, writeContextFile } from "./context.ts";
import { ErrorCode, KumieError } from "./error.ts";
import {
  type FormationMemberInfo,
  getPatternDefinition,
  renderFormationBoardTemplate,
  slugifyFormationId,
  validateFormationConfig,
  validateFormationId,
} from "./formation.ts";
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
  type BoardSource,
  type BranchWork,
  CONTEXT_FILE,
  type Formation,
  type FormationRoleSpec,
  type FormationSetupInput,
  type FormationSummary,
  type PullResult,
  type RemoteBranch,
  type RemoteWork,
  type TreeInfo,
  type UsageList,
  type WorktreeInfo,
  type WorktreeMeta,
} from "./types.ts";
import { autoDisabled, others, readUsage, readUsageAsync, writeUsage } from "./usage.ts";
import { exists, isoNow, isWithin, mapLimit, parseTime, realPath } from "./util.ts";
import {
  type GitState,
  type RawWorktree,
  addWorktree,
  gitState,
  unreadableState,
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
      ...(st.error !== undefined
        ? { error: st.error }
        : w.missing && exists(w.path)
          ? { error: "フォルダはありますが、Git の管理情報（.git）が見つかりません" }
          : {}),
      meta,
      suggestedAssignee: meta.assignee === undefined ? suggestAgent(w.path, w.branch) : null,
      contextFile: path.join(w.path, CONTEXT_FILE),
    };
  }

  /** 1 つの Worktree の状態。読めないときは一覧全体を止めず、その Worktree だけを「読めない」とする */
  private stateOf(w: RawWorktree): GitState {
    if (w.missing) return EMPTY_STATE;
    try {
      return gitState(w.path);
    } catch (e) {
      return unreadableState(e);
    }
  }

  /** FR-010 */
  list(): WorktreeInfo[] {
    const raws = rawWorktrees(this.project);
    const metaFile = this.meta.read();
    return raws.map((w) => this.toWorktreeInfo(w, this.stateOf(w), metaFile));
  }

  /** 名前で Worktree の登録を探す（Git の状態は読まない） */
  private raw(name: string): RawWorktree {
    const w = rawWorktrees(this.project).find((r) => path.basename(r.path) === name);
    if (!w) throw KumieError.notFound(`Worktree が見つかりません: ${name}`);
    return w;
  }

  /** 登録 1 件の状態だけを読んで一覧の 1 行を作る（全 Worktree の `git status` を避ける） */
  private infoOf(w: RawWorktree): WorktreeInfo {
    return this.toWorktreeInfo(w, this.stateOf(w), this.meta.read());
  }

  async listAsync(): Promise<WorktreeInfo[]> {
    const raws = await rawWorktreesAsync(this.project);
    const metaFile = this.meta.read();
    const activeHeads = raws.filter((w) => !w.missing).map((w) => w.head);
    const commitDates = await lastCommitDatesAsync(this.project, activeHeads);
    const states = await mapLimit(raws, 6, async (w) => {
      if (w.missing) return EMPTY_STATE;
      const preloaded = commitDates.get(w.head);
      try {
        return await gitStateAsync(w.path, preloaded !== undefined ? preloaded : undefined);
      } catch (e) {
        return unreadableState(e);
      }
    });
    return raws.map((w, i) => this.toWorktreeInfo(w, states[i] ?? EMPTY_STATE, metaFile));
  }

  get(name: string): WorktreeInfo {
    return this.infoOf(this.raw(name));
  }

  /** `dir` を含む Worktree（FR-031: エージェントが自分の Worktree を特定する） */
  worktreeAt(dir: string): WorktreeInfo {
    const abs = realPath(dir);
    const hits = rawWorktrees(this.project).filter((w) => isWithin(w.path, abs));
    if (hits.length === 0) throw KumieError.notFound(`Worktree の中ではありません: ${abs}`);
    return this.infoOf(hits.reduce((a, b) => (b.path.length >= a.path.length ? b : a)));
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
      formationId: given.formationId,
      role: given.role,
      roleOrder: given.roleOrder,
    };
    validateMeta(meta);
    addWorktree(this.project, { name: opts.name, branch: opts.branch, base: opts.base, sparse: opts.sparse ?? [] });
    // 同じ名前の Worktree が Kumie の外で消されていた場合の古い値を引き継がない
    this.meta.update(opts.name, meta, true);
    const wt = this.get(opts.name);
    this.writeContext(wt);
    return wt;
  }

  /** FR-012。Kumie の外で既に外された Worktree は、残ったメタデータを片付けてから `NOT_FOUND` を返す */
  remove(name: string, force: boolean): void {
    let w: RawWorktree;
    try {
      w = this.raw(name);
    } catch (e) {
      this.meta.remove(name);
      throw e;
    }
    removeWorktree(this.project, w.path, force);
    this.meta.remove(name);
  }

  /** 作成と使用中の記録（FR-011・036）のうち、作成だけを行う。記録が要るブランチを返す（要らなければ null） */
  addUsagePending(opts: NewWorktree): [WorktreeInfo, string | null] {
    const wt = this.add(opts);
    return [wt, this.autoUsage(wt.branch) ? wt.branch : null];
  }

  /** FR-030・031 */
  assign(name: string, patch: WorktreeMeta): WorktreeInfo {
    validateMeta(patch);
    const w = this.raw(name);
    this.meta.update(name, patch);
    const wt = this.infoOf(w);
    this.writeContext(wt);
    return wt;
  }

  private contextInput(wt: WorktreeInfo): ContextInput {
    let formationCtx: ContextInput["formation"];
    if (wt.meta.formationId) {
      const f = this.meta.getFormation(wt.meta.formationId);
      if (f) {
        const metaFile = this.meta.read();
        const raws = rawWorktrees(this.project);
        const branchByName = new Map(raws.map((r) => [path.basename(r.path), r.branch]));
        const members: FormationMemberInfo[] = Object.entries(metaFile.worktrees)
          .filter(([, m]) => m.formationId === f.id)
          .sort((a, b) => (a[1].roleOrder ?? 999) - (b[1].roleOrder ?? 999) || a[0].localeCompare(b[0]))
          .map(([wName, m]) => ({
            worktree: wName,
            role: m.role ?? wName,
            branch: branchByName.get(wName) ?? null,
            assignee: m.assignee,
            status: m.status,
            note: m.note,
          }));
        formationCtx = { formation: f, role: wt.meta.role ?? wt.name, members };
      }
    }
    return {
      name: wt.name,
      path: wt.path,
      branch: wt.branch,
      sparse: wt.sparse,
      meta: wt.meta,
      taskUrl: taskUrl(wt.meta.task, this.github()) ?? null,
      boardDir: this.project.boardDir,
      projectRoot: this.project.root,
      ...(formationCtx ? { formation: formationCtx } : {}),
    };
  }

  /** FR-032 */
  context(name: string): WorktreeContext {
    const input = this.contextInput(this.get(name));
    return { ...input, markdown: renderContext(input) };
  }

  refreshContext(name: string): void {
    this.writeContext(this.get(name));
  }

  /** 文脈ファイルを書く。フォルダがない Worktree には書かない */
  private writeContext(wt: WorktreeInfo): void {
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
    const w = this.raw(name);
    if (w.missing) throw KumieError.notFound(`Worktree のフォルダがありません: ${w.path}`);
    applySparse(w.path, dirs, opts);
    const wt = this.infoOf(w);
    this.writeContext(wt);
    return wt;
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

  /** FR-036: 自分を使用中として記録する。この PC でそのブランチを使う Worktree があれば、名前と担当も記録する。`takeover` 指定時は他の使用者の記録を置き換える */
  useBranch(branch: string, opts: { takeover?: boolean } = {}): UsageList {
    // 名前と担当だけが要るので、Git の状態（全 Worktree の status）は読まない
    const w = rawWorktrees(this.project).find((r) => r.branch === branch);
    const name = w ? path.basename(w.path) : undefined;
    const assignee = name ? this.meta.get(name).assignee : undefined;
    writeUsage(this.project, branch, { worktree: name, assignee }, opts);
    return this.usage();
  }

  /** 使用中の記録の要否（自動の記録を止めていない、かつブランチがある） */
  autoUsage(branch: string | null): branch is string {
    return Boolean(branch) && !autoDisabled();
  }

  /** FR-036: 自分の記録を消す */
  releaseBranch(branch: string): UsageList {
    writeUsage(this.project, branch, null);
    return this.usage();
  }

  /** 自分（この PC の利用者）の使用中の記録のうち、Worktree `name` を指すもののブランチ（手元の追跡用参照だけを読む） */
  myUsageOf(name: string): string[] {
    const u = this.usage();
    const me = u.me;
    if (!me) return [];
    return Object.entries(u.branches)
      .filter(([, list]) => list.some((r) => r.user === me.user && r.host === me.host && r.worktree === name))
      .map(([b]) => b);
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
    const branch = this.removeUsagePending(name, force);
    if (branch !== null) {
      try {
        this.releaseBranch(branch);
      } catch (e) {
        return `使用中の記録を解除できませんでした: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return undefined;
  }

  /**
   * FR-012: 削除して、記録の解除が要るブランチを返す（解除はしない。画面は削除の完了を先に示し、解除を後から行う）。
   * 要らなければ null
   */
  removeUsagePending(name: string, force: boolean): string | null {
    let branch: string | null;
    try {
      branch = this.raw(name).branch;
    } catch (e) {
      // Kumie の外で既に外されていた。メタデータと、この Worktree を指す自分の使用中の記録を片付けてから知らせる
      this.meta.remove(name);
      if (!autoDisabled()) {
        for (const b of this.myUsageOf(name)) {
          try {
            this.releaseBranch(b);
          } catch {
            // 記録の片付けは補助なので、失敗しても元の NOT_FOUND を返す
          }
        }
      }
      throw e;
    }
    this.remove(name, force);
    return this.autoUsage(branch) ? branch : null;
  }

  /** FR-090。`opener` はホストの開き方 */
  openIn(name: string, app: App, opener: Pick<Opener, "open" | "plan">, opts: OpenOptions = {}): Launch {
    // 開くのに Git の状態は要らないため、登録だけを見る
    const w = this.raw(name);
    if (w.missing) throw KumieError.notFound(`Worktree のフォルダがありません: ${w.path}`);
    return openWith(app, w.path, opener, opts);
  }

  /** FR-037: マルチエージェント構成の一覧 */
  formations(): FormationSummary[] {
    const metaFile = this.meta.read();
    const formations = metaFile.formations ?? {};
    const raws = rawWorktrees(this.project);
    const rawByName = new Map(raws.map((r) => [path.basename(r.path), r]));
    return Object.values(formations)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((formation) => {
        const members = Object.entries(metaFile.worktrees)
          .filter(([, m]) => m.formationId === formation.id)
          .sort((a, b) => (a[1].roleOrder ?? 999) - (b[1].roleOrder ?? 999) || a[0].localeCompare(b[0]))
          .map(([wtName, m], idx) => {
            const raw = rawByName.get(wtName);
            return {
              worktree: wtName,
              role: m.role ?? wtName,
              roleOrder: m.roleOrder ?? idx,
              branch: raw?.branch ?? null,
              assignee: m.assignee,
              status: m.status,
              missing: !raw || raw.missing,
            };
          });
        return { formation, members };
      });
  }

  /** FR-037: 指定 ID のマルチエージェント構成 */
  formation(id: string): FormationSummary {
    const found = this.formations().find((f) => f.formation.id === id);
    if (!found) throw KumieError.notFound(`構成が見つかりません: ${id}`);
    return found;
  }

  /** FR-037: 6 パターンに沿って Worktree・メタデータ・文脈・ボードを一括セットアップする */
  setupFormation(input: FormationSetupInput): {
    formation: Formation;
    worktrees: WorktreeInfo[];
    boardFile: string;
    boardCreated: boolean;
    usagePending?: string[];
    usageWarnings?: string[];
  } {
    const name = input.name.trim();
    if (!name) throw KumieError.invalid("構成名を指定してください");
    const def = getPatternDefinition(input.pattern);
    const id = (input.id?.trim() || slugifyFormationId(name, def.id)).trim();
    validateFormationId(id);
    if (this.meta.getFormation(id)) {
      throw new KumieError(ErrorCode.AlreadyExists, `同じ ID の構成が既にあります: ${id}`);
    }
    const config = validateFormationConfig(def.id, input.config);
    const boardSource: BoardSource = input.boardSource ?? "local";
    const boardFile = (input.boardFile?.trim() || `formation-${id}.md`).trim();

    const roles: FormationRoleSpec[] =
      input.roles && input.roles.length > 0
        ? input.roles
        : def.defaultRoles.map((r) => ({
            role: r.role,
            worktree: `wt-${id}-${r.role}`,
            branch: `${id}/${r.role}`,
            note: r.defaultNote,
          }));

    if (roles.length === 0) {
      throw KumieError.invalid("少なくとも 1 つのロールを指定してください");
    }
    const seenWorktrees = new Set<string>();
    for (const r of roles) {
      if (!r.role.trim()) throw KumieError.invalid("ロール名が空です");
      if (!r.worktree.trim()) throw KumieError.invalid(`ロール ${r.role} の Worktree 名が空です`);
      if (seenWorktrees.has(r.worktree)) {
        throw KumieError.invalid(`Worktree 名が重複しています: ${r.worktree}`);
      }
      seenWorktrees.add(r.worktree);
      if (r.existingWorktree) {
        this.raw(r.worktree);
      }
    }

    const now = isoNow();
    const formation: Formation = {
      id,
      name,
      pattern: def.id,
      ...(input.goal?.trim() ? { goal: input.goal.trim() } : {}),
      boardFile,
      boardSource,
      config,
      createdAt: now,
      updatedAt: now,
    };
    this.meta.saveFormation(formation);

    const worktrees: WorktreeInfo[] = [];
    const usagePending: string[] = [];
    const usageWarnings: string[] = [];

    for (let i = 0; i < roles.length; i++) {
      const r = roles[i]!;
      const roleName = r.role.trim();
      const wtName = r.worktree.trim();
      if (r.existingWorktree) {
        const patch: WorktreeMeta = {
          formationId: id,
          role: roleName,
          roleOrder: i,
          ...(r.assignee !== undefined ? { assignee: r.assignee } : {}),
          ...(r.note !== undefined ? { note: r.note } : {}),
        };
        const wt = this.assign(wtName, patch);
        worktrees.push(wt);
      } else {
        const opts: NewWorktree = {
          name: wtName,
          branch: r.branch?.trim() || undefined,
          base: input.base?.trim() || undefined,
          sparse: r.sparse ?? [],
          meta: {
            assignee: r.assignee !== undefined && r.assignee !== "" ? r.assignee : undefined,
            note: r.note,
            formationId: id,
            role: roleName,
            roleOrder: i,
          },
        };
        if (input.deferUsage) {
          const [wt, pending] = this.addUsagePending(opts);
          worktrees.push(wt);
          if (pending) usagePending.push(pending);
        } else {
          const [wt, warning] = this.addWithUsage(opts);
          worktrees.push(wt);
          if (warning) usageWarnings.push(warning);
        }
      }
    }

    // 全メンバーが揃った状態で各 Worktree の `.kumie-context.md` を再生成する
    for (const wt of worktrees) {
      this.writeContext(wt);
    }

    const memberInfos: FormationMemberInfo[] = worktrees.map((wt, i) => ({
      worktree: wt.name,
      role: roles[i]?.role.trim() || wt.meta.role || wt.name,
      branch: wt.branch,
      assignee: wt.meta.assignee,
      status: wt.meta.status,
      note: wt.meta.note,
    }));
    const template = renderFormationBoardTemplate(formation, memberInfos);
    let boardCreated = false;
    try {
      if (boardSource === "remote") {
        this.remoteBoard().post(boardFile, template, false);
      } else {
        this.board.post(boardFile, template, false);
      }
      boardCreated = true;
    } catch (e) {
      // 同名のボードファイルが既にある場合は上書きせず保持する（非破壊）
      if (!(e instanceof KumieError && e.code === "ALREADY_EXISTS")) {
        usageWarnings.push(`ボードテンプレートの作成をスキップしました: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    return {
      formation,
      worktrees,
      boardFile,
      boardCreated,
      ...(usagePending.length > 0 ? { usagePending } : {}),
      ...(usageWarnings.length > 0 ? { usageWarnings } : {}),
    };
  }

  /** FR-037: 構成を解除する（Worktree 本体とボードファイルは消さない） */
  removeFormation(id: string): { removed: string; updatedWorktrees: string[] } {
    const updatedWorktrees = this.meta.removeFormation(id);
    for (const wtName of updatedWorktrees) {
      try {
        this.refreshContext(wtName);
      } catch {
        // 既にフォルダがない Worktree は無視する
      }
    }
    return { removed: id, updatedWorktrees };
  }
}
