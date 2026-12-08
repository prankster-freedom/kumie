// Kumie が管理するプロジェクト（ルートのディレクトリ構成は SRS core-engine 1 章）。

import * as fs from "node:fs";
import * as path from "node:path";
import { ErrorCode, KumieError } from "./error.ts";
import { type GitIo, type GitOutput, git, gitAllow, gitAllowAsync, gitAsync, gitOut, gitOutAsync } from "./git.ts";
import { DEFAULT_TIMEOUT_MS, withLock } from "./lock.ts";
import type { Registry } from "./registry.ts";
import { BARE_DIR, BOARD_DIR, type Branches, CONTEXT_FILE, META_DIR, WORKTREES_DIR } from "./types.ts";
import { exists, isDir, lines, realPath } from "./util.ts";

/** ネットワークを伴う fetch の既定タイムアウト（ミリ秒）。ハングでワーカーが止まらないようにする */
const FETCH_TIMEOUT_MS = 30_000;

export class Project {
  readonly root: string;
  readonly bare: string;
  readonly metaDir: string;
  readonly boardDir: string;
  readonly worktreesDir: string;

  constructor(root: string) {
    this.root = realPath(root);
    this.bare = path.join(this.root, BARE_DIR);
    this.metaDir = path.join(this.root, META_DIR);
    this.boardDir = path.join(this.root, BOARD_DIR);
    this.worktreesDir = path.join(this.root, WORKTREES_DIR);
  }

  name(): string {
    return path.basename(this.root);
  }

  /** ベアリポジトリで git を実行する */
  git(args: string[], io?: GitIo): GitOutput {
    return git(args, this.bare, io);
  }

  gitAllow(args: string[], io?: GitIo): GitOutput {
    return gitAllow(args, this.bare, io);
  }

  gitOut(args: string[]): string {
    return gitOut(args, this.bare);
  }

  /** ベアリポジトリで git を非同期実行する */
  gitAsync(args: string[], io?: GitIo): Promise<GitOutput> {
    return gitAsync(args, this.bare, io);
  }

  gitAllowAsync(args: string[], io?: GitIo): Promise<GitOutput> {
    return gitAllowAsync(args, this.bare, io);
  }

  gitOutAsync(args: string[]): Promise<string> {
    return gitOutAsync(args, this.bare);
  }

  /** リポジトリ単位の操作を直列化する（ARC-011） */
  repoLock<T>(f: () => T): T {
    fs.mkdirSync(this.metaDir, { recursive: true });
    return withLock(path.join(this.metaDir, "repo.lock"), DEFAULT_TIMEOUT_MS, f);
  }

  /** リモートの既定ブランチ名（例: main） */
  defaultBranch(): string {
    const r = this.gitAllow(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    const s = r.stdout.trim();
    if (r.code === 0 && s) return s.startsWith("origin/") ? s.slice("origin/".length) : s;
    const head = this.gitAllow(["symbolic-ref", "--short", "HEAD"]);
    const h = head.stdout.trim();
    if (head.code === 0 && h) return h;
    return "main";
  }

  async defaultBranchAsync(): Promise<string> {
    const r = await this.gitAllowAsync(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    const s = r.stdout.trim();
    if (r.code === 0 && s) return s.startsWith("origin/") ? s.slice("origin/".length) : s;
    const head = await this.gitAllowAsync(["symbolic-ref", "--short", "HEAD"]);
    const h = head.stdout.trim();
    if (head.code === 0 && h) return h;
    return "main";
  }

  /** FR-003 */
  fetch(): void {
    this.repoLock(() => this.git(["fetch", "--prune", "origin"], { timeoutMs: FETCH_TIMEOUT_MS }));
  }

  remoteUrl(): string | undefined {
    try {
      const r = this.gitAllow(["config", "--get", "remote.origin.url"]);
      return r.code === 0 ? r.stdout.trim() : undefined;
    } catch {
      return undefined;
    }
  }

  async remoteUrlAsync(): Promise<string | undefined> {
    try {
      const r = await this.gitAllowAsync(["config", "--get", "remote.origin.url"]);
      return r.code === 0 ? r.stdout.trim() : undefined;
    } catch {
      return undefined;
    }
  }

  /** ローカルブランチと origin のブランチの一覧（FR-051） */
  branches(): Branches {
    const out = this.gitOut(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"]);
    const local: string[] = [];
    const remote: string[] = [];
    for (const r of lines(out)) {
      if (r.startsWith("refs/heads/")) local.push(r.slice("refs/heads/".length));
      else if (r !== "refs/remotes/origin/HEAD" && r.startsWith("refs/remotes/origin/")) {
        remote.push(r.slice("refs/remotes/origin/".length));
      }
    }
    return { local, remote };
  }
}

/** `start` から上位へたどって `.bare` を持つディレクトリを探す */
export function findProjectRoot(start: string): string | undefined {
  let dir = realPath(start);
  for (;;) {
    if (isDir(path.join(dir, BARE_DIR))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export function openProject(start: string): Project {
  const root = findProjectRoot(start);
  if (root === undefined) {
    throw new KumieError(ErrorCode.NotAProject, `Kumie のプロジェクトが見つかりません: ${realPath(start)}`);
  }
  return new Project(root);
}

/** Worktree の中で Git 管理外にするパス（FR-032・041）。`.bare/info/exclude` に書く */
function ensureExcludes(bare: string): void {
  const excludes = [`/${CONTEXT_FILE}`, `/${BOARD_DIR}`];
  const file = path.join(bare, "info", "exclude");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let current = "";
  try {
    current = fs.readFileSync(file, "utf8");
  } catch {
    // まだない
  }
  const have = current.split(/\r?\n/);
  const add = excludes.filter((e) => !have.includes(e));
  if (add.length === 0) return;
  const sep = current === "" || current.endsWith("\n") ? "" : "\n";
  fs.writeFileSync(file, `${current}${sep}# Kumie\n${add.join("\n")}\n`);
}

/** ベアクローン直後の古いローカルブランチを整理し、既定ブランチに上流を設定する */
function tidyBranches(p: Project): void {
  const def = p.defaultBranch();
  const { local, remote } = p.branches();
  for (const b of local) {
    if (b !== def && remote.includes(b)) p.gitAllow(["branch", "-D", b]);
  }
  if (remote.includes(def)) p.gitAllow(["branch", `--set-upstream-to=origin/${def}`, def]);
}

/** FR-001: `url` があればクローンし、なければ既存の `.bare` を取り込む */
export function initProject(dir: string, url: string | undefined, registry: Registry): Project {
  const root = realPath(dir);
  const bare = path.join(root, BARE_DIR);
  if (url !== undefined) {
    if (exists(bare)) throw new KumieError(ErrorCode.AlreadyExists, `既に存在します: ${bare}`);
    fs.mkdirSync(root, { recursive: true });
    git(["clone", "--bare", "--filter=blob:none", url, bare], root);
  } else if (!exists(bare)) {
    throw KumieError.invalid(`URL の指定がなく、既存の ${BARE_DIR} もありません: ${root}`);
  }
  const p = new Project(root);
  p.git(["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]);
  p.git(["fetch", "--prune", "origin"]);
  p.gitAllow(["remote", "set-head", "origin", "--auto"]);
  tidyBranches(p);
  for (const d of [p.metaDir, p.boardDir, p.worktreesDir]) fs.mkdirSync(d, { recursive: true });
  const dotGit = path.join(p.root, ".git");
  if (!exists(dotGit)) fs.writeFileSync(dotGit, `gitdir: ./${BARE_DIR}\n`);
  ensureExcludes(p.bare);
  registry.register(p.root);
  return p;
}
