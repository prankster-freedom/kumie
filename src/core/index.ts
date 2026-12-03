import { existsSync } from 'node:fs';
import { basename, relative, resolve, isAbsolute } from 'node:path';
import { Board } from './board.js';
import { renderContext, writeContextFile, type ContextInput, type WorktreeContext } from './context.js';
import { SoratreeError } from './errors.js';
import { parseGitHubUrl, taskUrl, type GitHubRepo } from './github.js';
import { MetadataStore, validateMeta } from './metadata.js';
import { Project, openProject, realPath } from './project.js';
import { inferAgent, listOrphans, orphanFiles, orphanShow, remoteWork } from './remote.js';
import { applySparse, getTree, type ApplyOptions } from './sparse.js';
import type { RemoteWork, TreeInfo, WorktreeInfo, WorktreeMeta } from './types.js';
import { CONTEXT_FILE } from './types.js';
import { addWorktree, gitState, isManaged, linkBoard, rawWorktrees, removeWorktree, type AddOptions } from './worktree.js';

export * from './types.js';
export { SoratreeError } from './errors.js';
export { Board } from './board.js';
export { Project, findProjectRoot, initProject, listProjects, registerProject, unregisterProject } from './project.js';
export { inferAgent } from './remote.js';
export { normalizeDirs, outsideCone } from './sparse.js';
export { gitVersion } from './git.js';
export { taskUrl, parseGitHubUrl } from './github.js';
export type { WorktreeContext } from './context.js';

/** プロジェクト単位の操作の入口（ARC-001）。CLI とサーバーはこのクラスだけを使う。 */
export class Soratree {
  readonly meta: MetadataStore;
  readonly board: Board;
  private ghCache: GitHubRepo | null | undefined;

  constructor(readonly project: Project) {
    this.meta = new MetadataStore(project.metaDir);
    this.board = new Board(project.boardDir);
  }

  static open(start: string): Soratree {
    return new Soratree(openProject(start));
  }

  async github(): Promise<GitHubRepo | null> {
    if (this.ghCache === undefined) this.ghCache = parseGitHubUrl(await this.project.remoteUrl());
    return this.ghCache;
  }

  /** FR-010 */
  async list(): Promise<WorktreeInfo[]> {
    const [raws, metaFile] = await Promise.all([rawWorktrees(this.project), this.meta.read()]);
    return Promise.all(
      raws.map(async (w): Promise<WorktreeInfo> => {
        const name = basename(w.path);
        const meta = metaFile.worktrees[name] ?? {};
        const st = w.missing
          ? { dirty: 0, ahead: null, behind: null, upstream: null, sparse: null, lastCommitAt: null }
          : await gitState(w.path);
        const times = [st.lastCommitAt, meta.updatedAt].filter((t): t is string => !!t);
        times.sort((a, b) => Date.parse(b) - Date.parse(a));
        return {
          name,
          path: w.path,
          branch: w.branch,
          head: w.head,
          managed: isManaged(this.project, w.path),
          missing: w.missing,
          ...st,
          lastUpdatedAt: times[0] ?? null,
          meta,
          contextFile: resolve(w.path, CONTEXT_FILE),
        };
      }),
    );
  }

  async get(name: string): Promise<WorktreeInfo> {
    const wt = (await this.list()).find((w) => w.name === name);
    if (!wt) throw new SoratreeError('NOT_FOUND', `Worktree が見つかりません: ${name}`);
    return wt;
  }

  /** dir を含む Worktree（FR-031: エージェントが自分の Worktree を特定する） */
  async worktreeAt(dir: string): Promise<WorktreeInfo> {
    const abs = realPath(dir);
    const hit = (await this.list())
      .filter((w) => {
        const rel = relative(w.path, abs);
        return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
      })
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (!hit) throw new SoratreeError('NOT_FOUND', `Worktree の中ではありません: ${abs}`);
    return hit;
  }

  /** FR-011 */
  async add(opts: AddOptions): Promise<WorktreeInfo> {
    // 作業主体の指定がなければ、ブランチ名から推測する（FR-033 と同じ規則）。推測できなければ human
    const inferred = inferAgent(opts.branch?.trim() || opts.name) ?? 'human';
    const meta: WorktreeMeta = { assignee: inferred, environment: 'local', status: 'active', ...opts.meta };
    validateMeta(meta);
    await addWorktree(this.project, opts);
    await this.meta.update(opts.name, meta);
    await this.refreshContext(opts.name);
    return this.get(opts.name);
  }

  /** FR-012 */
  async remove(name: string, force = false): Promise<void> {
    const wt = await this.get(name);
    await removeWorktree(this.project, wt.path, force);
    await this.meta.remove(name);
  }

  /** FR-030・031 */
  async assign(name: string, patch: WorktreeMeta): Promise<WorktreeInfo> {
    await this.get(name);
    await this.meta.update(name, patch);
    await this.refreshContext(name);
    return this.get(name);
  }

  async linkBoard(name: string): Promise<boolean> {
    return linkBoard(this.project, (await this.get(name)).path);
  }

  private async contextInput(wt: WorktreeInfo): Promise<ContextInput> {
    return {
      name: wt.name,
      path: wt.path,
      branch: wt.branch,
      sparse: wt.sparse,
      meta: wt.meta,
      taskUrl: taskUrl(wt.meta.task, await this.github()),
      boardDir: this.project.boardDir,
      projectRoot: this.project.root,
    };
  }

  /** FR-032 */
  async context(name: string): Promise<WorktreeContext> {
    const input = await this.contextInput(await this.get(name));
    return { ...input, markdown: renderContext(input) };
  }

  async refreshContext(name: string): Promise<void> {
    const wt = await this.get(name);
    if (!wt.missing && existsSync(wt.path)) await writeContextFile(await this.contextInput(wt));
  }

  /** FR-020・021: name があればその Worktree の HEAD、なければ ref（既定は origin の既定ブランチ） */
  async tree(opts: { ref?: string; worktree?: string } = {}): Promise<TreeInfo> {
    if (opts.worktree) {
      const wt = await this.get(opts.worktree);
      return getTree(this.project, wt.head, wt.path);
    }
    const ref = opts.ref || `refs/remotes/origin/${await this.project.defaultBranch()}`;
    return getTree(this.project, ref);
  }

  /** FR-022・023 */
  async setSparse(name: string, dirs: string[], opts: ApplyOptions = {}): Promise<WorktreeInfo> {
    const wt = await this.get(name);
    await applySparse(wt.path, dirs, opts);
    await this.refreshContext(name);
    return this.get(name);
  }

  /** FR-033 */
  async remote(): Promise<RemoteWork[]> {
    const checkedOut = new Set((await this.list()).map((w) => w.branch).filter((b): b is string => !!b));
    return remoteWork(this.project, checkedOut);
  }

  orphans() {
    return listOrphans(this.project);
  }

  orphanFiles(branch: string) {
    return orphanFiles(this.project, branch);
  }

  orphanShow(branch: string, path: string) {
    return orphanShow(this.project, branch, path);
  }
}
