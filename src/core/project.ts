import { existsSync, realpathSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { SoratreeError, invalid } from './errors.js';
import { git, gitOut, lines } from './git.js';
import { withLock } from './lock.js';
import { BARE_DIR, BOARD_DIR, CONTEXT_FILE, META_DIR, WORKTREES_DIR, type ProjectEntry } from './types.js';

/** Worktree の中で Git 管理外にするパス（FR-032・041）。.bare/info/exclude に書く。 */
const EXCLUDES = [`/${CONTEXT_FILE}`, `/${BOARD_DIR}`];

/** Soratree が管理するプロジェクト（ルートのディレクトリ構成は SRS core-engine 1 章） */
export class Project {
  readonly root: string;
  readonly bare: string;
  readonly metaDir: string;
  readonly boardDir: string;
  readonly worktreesDir: string;

  constructor(root: string) {
    this.root = realPath(root);
    this.bare = join(this.root, BARE_DIR);
    this.metaDir = join(this.root, META_DIR);
    this.boardDir = join(this.root, BOARD_DIR);
    this.worktreesDir = join(this.root, WORKTREES_DIR);
  }

  get name(): string {
    return basename(this.root);
  }

  /** ベアリポジトリで git を実行する */
  git(args: string[], allowFail = false) {
    return git(args, { cwd: this.bare, allowFail });
  }

  gitOut(args: string[]) {
    return gitOut(args, { cwd: this.bare });
  }

  /** リポジトリ単位の操作を直列化する（ARC-011） */
  async repoLock<T>(fn: () => Promise<T>): Promise<T> {
    await mkdir(this.metaDir, { recursive: true });
    return withLock(join(this.metaDir, 'repo.lock'), fn);
  }

  /** リモートの既定ブランチ名（例: main） */
  async defaultBranch(): Promise<string> {
    const r = await this.git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], true);
    if (r.code === 0 && r.stdout.trim()) return r.stdout.trim().replace(/^origin\//, '');
    const head = await this.git(['symbolic-ref', '--short', 'HEAD'], true);
    if (head.code === 0 && head.stdout.trim()) return head.stdout.trim();
    return 'main';
  }

  /** FR-003 */
  async fetch(): Promise<void> {
    await this.repoLock(() => this.git(['fetch', '--prune', 'origin']).then(() => undefined));
  }

  async remoteUrl(): Promise<string | null> {
    const r = await this.git(['config', '--get', 'remote.origin.url'], true);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  /** ローカルブランチと origin のブランチの一覧（FR-051） */
  async branches(): Promise<{ local: string[]; remote: string[] }> {
    const out = await this.gitOut(['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin']);
    const local: string[] = [];
    const remote: string[] = [];
    for (const ref of lines(out)) {
      if (ref.startsWith('refs/heads/')) local.push(ref.slice('refs/heads/'.length));
      else if (ref !== 'refs/remotes/origin/HEAD') remote.push(ref.slice('refs/remotes/origin/'.length));
    }
    return { local, remote };
  }
}

/**
 * 存在するパスは実パス（シンボリックリンク・Windows の短い名前を解決した形）にする。
 * git が返すパスと比べるため（macOS の /tmp → /private/tmp、Windows の RUNNER~1 など）。
 */
export function realPath(p: string): string {
  const abs = resolve(p);
  try {
    return realpathSync.native(abs);
  } catch {
    return abs;
  }
}

/** start から上位へたどって .bare を持つディレクトリを探す */
export function findProjectRoot(start: string): string | null {
  let dir = realPath(start);
  for (;;) {
    const bare = join(dir, BARE_DIR);
    if (existsSync(bare) && statSync(bare).isDirectory()) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function openProject(start: string): Project {
  const root = findProjectRoot(start);
  if (!root) {
    throw new SoratreeError('NOT_A_PROJECT', `Soratree のプロジェクトが見つかりません: ${resolve(start)}`);
  }
  return new Project(root);
}

async function ensureExcludes(bare: string): Promise<void> {
  const file = join(bare, 'info', 'exclude');
  await mkdir(dirname(file), { recursive: true });
  const current = existsSync(file) ? await readFile(file, 'utf8') : '';
  const have = new Set(current.split(/\r?\n/));
  const add = EXCLUDES.filter((e) => !have.has(e));
  if (add.length === 0) return;
  const sep = current === '' || current.endsWith('\n') ? '' : '\n';
  await writeFile(file, `${current}${sep}# Soratree\n${add.join('\n')}\n`);
}

/** ベアクローン直後の古いローカルブランチを整理し、既定ブランチに上流を設定する */
async function tidyBranches(p: Project): Promise<void> {
  const def = await p.defaultBranch();
  const { local, remote } = await p.branches();
  for (const b of local) {
    if (b !== def && remote.includes(b)) await p.git(['branch', '-D', b], true);
  }
  if (remote.includes(def)) await p.git(['branch', `--set-upstream-to=origin/${def}`, def], true);
}

/** FR-001: url があればクローンし、なければ既存の .bare を取り込む */
export async function initProject(dir: string, url?: string): Promise<Project> {
  const p = new Project(dir);
  if (url) {
    if (existsSync(p.bare)) throw new SoratreeError('ALREADY_EXISTS', `既に存在します: ${p.bare}`);
    await mkdir(p.root, { recursive: true });
    await git(['clone', '--bare', '--filter=blob:none', url, p.bare], { cwd: p.root });
  } else if (!existsSync(p.bare)) {
    throw invalid(`URL の指定がなく、既存の ${BARE_DIR} もありません: ${p.root}`);
  }
  await p.git(['config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*']);
  await p.git(['fetch', '--prune', 'origin']);
  await p.git(['remote', 'set-head', 'origin', '--auto'], true);
  await tidyBranches(p);
  for (const d of [p.metaDir, p.boardDir, p.worktreesDir]) await mkdir(d, { recursive: true });
  const dotGit = join(p.root, '.git');
  if (!existsSync(dotGit)) await writeFile(dotGit, `gitdir: ./${BARE_DIR}\n`);
  await ensureExcludes(p.bare);
  await registerProject(p.root);
  return p;
}

// ---- 登録簿（FR-002） ----

interface Registry {
  projects: { root: string; name: string }[];
}

export function registryPath(): string {
  const home = process.env.SORATREE_HOME || join(homedir(), META_DIR);
  return join(home, 'projects.json');
}

async function readRegistry(): Promise<Registry> {
  try {
    const data = JSON.parse(await readFile(registryPath(), 'utf8')) as Registry;
    return Array.isArray(data.projects) ? data : { projects: [] };
  } catch {
    return { projects: [] };
  }
}

async function writeRegistry(reg: Registry): Promise<void> {
  const file = registryPath();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(reg, null, 2) + '\n');
  await rename(tmp, file);
}

function registryLock<T>(fn: () => Promise<T>): Promise<T> {
  const file = registryPath();
  return mkdir(dirname(file), { recursive: true }).then(() => withLock(`${file}.lock`, fn));
}

export async function listProjects(): Promise<ProjectEntry[]> {
  const reg = await readRegistry();
  return reg.projects.map((p, i) => ({
    id: i + 1,
    name: p.name,
    root: p.root,
    exists: existsSync(join(p.root, BARE_DIR)),
  }));
}

export async function registerProject(root: string): Promise<ProjectEntry[]> {
  const abs = resolve(root);
  if (!existsSync(join(abs, BARE_DIR))) {
    throw new SoratreeError('NOT_A_PROJECT', `${BARE_DIR} がありません: ${abs}`);
  }
  await registryLock(async () => {
    const reg = await readRegistry();
    if (!reg.projects.some((p) => resolve(p.root) === abs)) {
      reg.projects.push({ root: abs, name: basename(abs) });
      await writeRegistry(reg);
    }
  });
  return listProjects();
}

export async function unregisterProject(root: string): Promise<ProjectEntry[]> {
  const abs = resolve(root);
  await registryLock(async () => {
    const reg = await readRegistry();
    reg.projects = reg.projects.filter((p) => resolve(p.root) !== abs);
    await writeRegistry(reg);
  });
  return listProjects();
}
