// IPC 窓口（ARC-005・ARC-012）。VS Code 拡張の画面（Webview）から、コマンド名と JSON の引数で呼ばれる。
//
// 拡張は画面からのメッセージをここへ委譲するだけにし、取り決めをここで集中して検査する。

import type { DeleteOptions } from "./branch.ts";
import { dashboardFast, dashboardFastAsync, dashboardStamp, readDashboardCache, writeDashboardCache } from "./dashboard.ts";
import { ErrorCode, KumieError, toKumieError } from "./error.ts";
import { PATTERN_DEFINITIONS, SINGLE_AGENT_PRINCIPLE, isFormationPattern } from "./formation.ts";
import { Kumie } from "./kumie.ts";
import { type Opener, launchTarget, parseApp } from "./launch.ts";
import { Project, initProject } from "./project.ts";
import type { Registry } from "./registry.ts";
import type { BoardSource, FormationConfig, FormationRoleSpec, FormationSetupInput, WorktreeMeta } from "./types.ts";

/** IPC の実行環境（拡張の起動時に作る） */
export interface IpcContext {
  registry: Registry;
  /** 最初に開くプロジェクトのルート（拡張では開いているフォルダ） */
  initialRoot?: string;
  /** 画面に出す版の表記 */
  version: string;
  /** GitHub API によるサイズ補完を使うか */
  useGithub: boolean;
  /** 外部ツール・フォルダの開き方（ホストが決める） */
  opener: Opener;
}

/** UI が呼べるコマンドの一覧（未知のコマンドを拒否するため、ここに載っていないものは受け付けない） */
export const COMMANDS = [
  "app.info",
  "projects.list",
  "projects.add",
  "projects.init",
  "projects.remove",
  "projects.open",
  "project.info",
  "dashboard.cache",
  "dashboard.fast",
  "dashboard.stamp",
  "fetch",
  "worktrees.list",
  "worktrees.add",
  "worktrees.remove",
  "worktrees.assign",
  "worktrees.context",
  "worktrees.sparse",
  "branches",
  "tree",
  "remote",
  "localBoard.list",
  "localBoard.show",
  "localBoard.post",
  "localBoard.append",
  "localBoard.open",
  "remoteBoard.list",
  "remoteBoard.show",
  "remoteBoard.post",
  "remoteBoard.append",
  "remoteBoard.delete",
  "orphans.list",
  "orphans.files",
  "orphans.show",
  "branches.list",
  "branches.pull",
  "branches.delete",
  "usage.list",
  "usage.use",
  "usage.release",
  "formations.patterns",
  "formations.list",
  "formations.setup",
  "formations.remove",
  "worktrees.open",
] as const;

type Obj = Record<string, unknown>;

/** 引数の検査（型が違えば INVALID_ARGUMENT） */
class Args {
  private readonly v: Obj;

  constructor(args: unknown) {
    if (args === null || args === undefined) this.v = {};
    else if (typeof args === "object" && !Array.isArray(args)) this.v = args as Obj;
    else throw KumieError.invalid("引数が不正です: オブジェクトではありません");
  }

  private bad(key: string, why: string): KumieError {
    return KumieError.invalid(`引数が不正です: ${key} ${why}`);
  }

  id(key = "project"): number {
    const x = this.v[key];
    if (x === undefined || x === null) throw this.bad(key, "がありません");
    if (typeof x !== "number" || !Number.isSafeInteger(x) || x < 0) throw this.bad(key, "は 0 以上の整数にしてください");
    return x;
  }

  str(key: string): string {
    const x = this.v[key];
    if (x === undefined || x === null) throw this.bad(key, "がありません");
    if (typeof x !== "string") throw this.bad(key, "は文字列にしてください");
    return x;
  }

  optStr(key: string): string | undefined {
    const x = this.v[key];
    if (x === undefined || x === null) return undefined;
    if (typeof x !== "string") throw this.bad(key, "は文字列にしてください");
    return x;
  }

  optNum(key: string): number | undefined {
    const x = this.v[key];
    if (x === undefined || x === null) return undefined;
    if (typeof x !== "number" || !Number.isFinite(x)) throw this.bad(key, "は数値にしてください");
    return x;
  }

  bool(key: string, fallback = false): boolean {
    const x = this.v[key];
    if (x === undefined || x === null) return fallback;
    if (typeof x !== "boolean") throw this.bad(key, "は真偽値にしてください");
    return x;
  }

  strs(key: string, required: boolean): string[] {
    const x = this.v[key];
    if (x === undefined || x === null) {
      if (required) throw this.bad(key, "がありません");
      return [];
    }
    if (!Array.isArray(x) || x.some((s) => typeof s !== "string")) throw this.bad(key, "は文字列の配列にしてください");
    return x as string[];
  }

  raw(key: string): unknown {
    return this.v[key];
  }

  meta(key: string, required: boolean): WorktreeMeta {
    const x = this.v[key];
    if (x === undefined || x === null) {
      if (required) throw this.bad(key, "がありません");
      return {};
    }
    if (typeof x !== "object" || Array.isArray(x)) throw this.bad(key, "はオブジェクトにしてください");
    const m = new Args(x);
    const out: WorktreeMeta = {};
    for (const k of ["assignee", "environment", "task", "status", "note", "formationId", "role"] as const) {
      const s = m.optStr(k);
      if (s !== undefined) out[k] = s;
    }
    const order = m.optNum("roleOrder");
    if (order !== undefined) out.roleOrder = order;
    return out;
  }
}

/** 使用中の自動の記録（FR-036）に失敗したとき、結果に `usageWarning` を加える */
function withUsageWarning(v: Obj, warning: string | undefined): Obj {
  return warning === undefined ? v : { ...v, usageWarning: warning };
}

/** 画面からの追記の投稿者。指定がなければ人間とする（FR-040） */
function uiAuthor(author: string | undefined): string {
  return author?.trim() || "human";
}

/** 登録簿の番号からプロジェクトを開く */
function open(ctx: IpcContext, id: number): Kumie {
  const entry = ctx.registry.get(id);
  if (!entry.exists) throw KumieError.notFound(`プロジェクトが見つかりません: ${entry.root}`);
  return new Kumie(new Project(entry.root)).withGithub(ctx.useGithub);
}

function initialProject(ctx: IpcContext): number | null {
  if (!ctx.initialRoot) return null;
  return ctx.registry.find(ctx.initialRoot)?.id ?? null;
}

/** コマンドを実行して結果を返す。失敗は `KumieError`（UI へは `{code, message, details}`） */
export function dispatch(ctx: IpcContext, cmd: string, args: unknown): unknown {
  const a = new Args(args);
  switch (cmd) {
    case "app.info":
      return { version: ctx.version, initialProject: initialProject(ctx) };
    case "projects.list":
      return ctx.registry.list();
    case "projects.add": {
      const root = a.str("root");
      const projects = ctx.registry.register(root);
      return { projects, project: ctx.registry.find(root) };
    }
    case "projects.init": {
      const dir = a.str("dir");
      const url = a.optStr("url")?.trim() || undefined;
      const p = initProject(dir, url, ctx.registry);
      return { projects: ctx.registry.list(), project: ctx.registry.find(p.root) };
    }
    case "projects.remove":
      return ctx.registry.unregister(a.str("root"));
    case "projects.open": {
      const entry = ctx.registry.get(a.id());
      if (!entry.exists) throw KumieError.notFound(`プロジェクトが見つかりません: ${entry.root}`);
      ctx.opener.switchFolder?.(entry.root);
      return { ok: true, root: entry.root };
    }
    case "project.info":
      return open(ctx, a.id()).info();
    case "dashboard.cache":
      return readDashboardCache(open(ctx, a.id()).project);
    case "dashboard.fast": {
      const k = open(ctx, a.id());
      return dashboardFast(k.project, k.meta);
    }
    case "dashboard.stamp": {
      const k = open(ctx, a.id());
      return { stamp: dashboardStamp(k.project, k.meta.file) };
    }
    case "fetch":
      open(ctx, a.id()).project.fetch();
      return { ok: true };
    case "worktrees.list":
      return open(ctx, a.id()).list();
    case "worktrees.add": {
      const k = open(ctx, a.id());
      const opts = {
        name: a.str("name"),
        branch: a.optStr("branch"),
        base: a.optStr("base"),
        sparse: a.strs("sparse", false),
        meta: a.meta("meta", false),
      };
      // deferUsage: 使用中の記録（fetch と push）を待たずに返し、記録が要るブランチを usagePending で示す（画面が後から usage.use を呼ぶ）
      if (a.bool("deferUsage")) {
        const [wt, pending] = k.addUsagePending(opts);
        return pending === null ? { ...wt } : { ...wt, usagePending: pending };
      }
      const [wt, warning] = k.addWithUsage(opts);
      return withUsageWarning({ ...wt }, warning);
    }
    case "worktrees.remove": {
      const name = a.str("name");
      const k = open(ctx, a.id());
      if (a.bool("deferUsage")) {
        const pending = k.removeUsagePending(name, a.bool("force"));
        return pending === null ? { removed: name } : { removed: name, usagePending: pending };
      }
      const warning = k.removeWithUsage(name, a.bool("force"));
      return withUsageWarning({ removed: name }, warning);
    }
    case "worktrees.open": {
      const k = open(ctx, a.id());
      const name = a.str("name");
      // ツールを省くと、ダッシュボードを動かしているエディタで開く（カードのダブルクリック）
      const appArg = a.optStr("app");
      const app = appArg === undefined ? ctx.opener.hostApp : parseApp(appArg);
      if (app === undefined) throw new KumieError(ErrorCode.Unsupported, "ダッシュボードを動かしているエディタが分からないため、ツールを指定してください");
      const newWindow = a.bool("newWindow", true);
      const l = k.openIn(name, app, ctx.opener, { newWindow });
      return { app, target: launchTarget(l) };
    }
    case "branches.list":
      return open(ctx, a.id()).branches();
    case "branches.pull":
      return open(ctx, a.id()).pull(a.str("branch"));
    case "branches.delete": {
      const k = open(ctx, a.id());
      const branch = a.str("branch");
      const opts: DeleteOptions = { local: a.bool("local"), remote: a.bool("remote"), force: a.bool("force") };
      k.deleteBranch(branch, opts);
      return { deleted: branch, local: Boolean(opts.local) || !opts.remote, remote: Boolean(opts.remote) };
    }
    case "usage.list":
      return open(ctx, a.id()).usage();
    case "usage.use":
      return open(ctx, a.id()).useBranch(a.str("branch"), { takeover: a.bool("takeover") });
    case "usage.release":
      return open(ctx, a.id()).releaseBranch(a.str("branch"));
    case "formations.patterns":
      return { principle: SINGLE_AGENT_PRINCIPLE, patterns: PATTERN_DEFINITIONS };
    case "formations.list":
      return open(ctx, a.id()).formations();
    case "formations.setup": {
      const k = open(ctx, a.id());
      const pattern = a.str("pattern");
      if (!isFormationPattern(pattern)) {
        throw KumieError.invalid(`不明なパターンです: ${pattern}`);
      }
      const boardSourceRaw = a.optStr("boardSource");
      let boardSource: BoardSource | undefined;
      if (boardSourceRaw !== undefined) {
        if (boardSourceRaw !== "local" && boardSourceRaw !== "remote") {
          throw KumieError.invalid("引数が不正です: boardSource は local または remote にしてください");
        }
        boardSource = boardSourceRaw;
      }
      const configRaw = a.raw("config");
      let config: FormationConfig | undefined;
      if (configRaw !== undefined && configRaw !== null) {
        if (typeof configRaw !== "object" || Array.isArray(configRaw)) {
          throw KumieError.invalid("引数が不正です: config はオブジェクトにしてください");
        }
        const c = new Args(configRaw);
        config = {
          criteria: c.optStr("criteria"),
          maxHops: c.optNum("maxHops"),
          fallback: c.optStr("fallback"),
          topic: c.optStr("topic"),
          notes: c.optStr("notes"),
        };
      }
      const rolesRaw = a.raw("roles");
      let roles: FormationRoleSpec[] | undefined;
      if (rolesRaw !== undefined && rolesRaw !== null) {
        if (!Array.isArray(rolesRaw)) {
          throw KumieError.invalid("引数が不正です: roles は配列にしてください");
        }
        roles = rolesRaw.map((item) => {
          const r = new Args(item);
          return {
            role: r.str("role"),
            worktree: r.str("worktree"),
            branch: r.optStr("branch"),
            existingWorktree: r.bool("existingWorktree", false),
            assignee: r.optStr("assignee"),
            sparse: r.strs("sparse", false),
            note: r.optStr("note"),
          };
        });
      }
      const input: FormationSetupInput = {
        id: a.optStr("id"),
        name: a.str("name"),
        pattern,
        base: a.optStr("base"),
        goal: a.optStr("goal"),
        boardFile: a.optStr("boardFile"),
        boardSource,
        config,
        roles,
        deferUsage: a.bool("deferUsage", false),
      };
      return k.setupFormation(input);
    }
    case "formations.remove":
      return open(ctx, a.id()).removeFormation(a.str("id"));
    case "worktrees.assign": {
      const k = open(ctx, a.id());
      return k.assign(a.str("name"), a.meta("meta", true));
    }
    case "worktrees.context": {
      const k = open(ctx, a.id());
      return k.context(a.str("name"));
    }
    case "worktrees.sparse": {
      const k = open(ctx, a.id());
      return k.setSparse(a.str("name"), a.strs("dirs", true), { stash: a.bool("stash"), force: a.bool("force") });
    }
    case "branches":
      return open(ctx, a.id()).project.branches();
    case "tree": {
      const k = open(ctx, a.id());
      return k.tree({ ref: a.optStr("ref"), worktree: a.optStr("worktree"), skipSizes: a.bool("skipSizes") });
    }
    case "remote":
      return open(ctx, a.id()).remote();
    case "localBoard.list":
      return open(ctx, a.id()).board.list();
    case "localBoard.show": {
      const k = open(ctx, a.id());
      const file = a.str("file");
      return { name: file, text: k.board.show(file) };
    }
    case "localBoard.post": {
      const k = open(ctx, a.id());
      return k.board.post(a.str("file"), a.str("text"), a.bool("overwrite"));
    }
    case "localBoard.append": {
      const k = open(ctx, a.id());
      return k.board.append(a.str("file"), a.str("text"), uiAuthor(a.optStr("author")));
    }
    case "localBoard.open":
      open(ctx, a.id()).board.openFolderWith((dir) => ctx.opener.revealFolder(dir));
      return { ok: true };
    case "remoteBoard.list":
      return open(ctx, a.id()).remoteBoard(a.optStr("branch")).list({ fetch: a.bool("fetch", true) });
    case "remoteBoard.show": {
      const board = open(ctx, a.id()).remoteBoard(a.optStr("branch"));
      const file = a.str("file");
      return { branch: board.branch, name: file, text: board.show(file, { fetch: a.bool("fetch", true) }) };
    }
    case "remoteBoard.post": {
      const board = open(ctx, a.id()).remoteBoard(a.optStr("branch"));
      return board.post(a.str("file"), a.str("text"), a.bool("overwrite"));
    }
    case "remoteBoard.append": {
      const board = open(ctx, a.id()).remoteBoard(a.optStr("branch"));
      return board.append(a.str("file"), a.str("text"), uiAuthor(a.optStr("author")));
    }
    case "remoteBoard.delete": {
      const board = open(ctx, a.id()).remoteBoard(a.optStr("branch"));
      const deleted = board.delete(a.str("file"));
      return { branch: board.branch, deleted };
    }
    case "orphans.list":
      return open(ctx, a.id()).orphans();
    case "orphans.files":
      return open(ctx, a.id()).orphanFiles(a.str("branch"));
    case "orphans.show": {
      const k = open(ctx, a.id());
      const branch = a.str("branch");
      const file = a.str("path");
      return { branch, path: file, text: k.orphanShow(branch, file) };
    }
    default:
      throw new KumieError(ErrorCode.InvalidArgument, `不明なコマンドです: ${cmd}`);
  }
}

/** 読み取り専用のコマンド（ワーカー内で他の読み取りコマンドと並列に実行できる） */
export const READ_COMMANDS = new Set<string>([
  "app.info",
  "projects.list",
  "project.info",
  "dashboard.cache",
  "dashboard.fast",
  "dashboard.stamp",
  "worktrees.list",
  "branches.list",
  "usage.list",
  "formations.patterns",
  "formations.list",
  "branches",
  "tree",
  "remote",
  "localBoard.list",
  "localBoard.show",
  "remoteBoard.list",
  "remoteBoard.show",
  "orphans.list",
  "orphans.files",
  "orphans.show",
]);

/**
 * ネットワークを使う変更系のコマンド。手元だけの変更（担当の保存・作成・削除など）を、通信の待ちの後ろに並べないため別の列で実行する。
 * どの列でも、同じリポジトリへの git 操作とメタデータの書き込みはコアのロックで直列化される（NFR-003）
 */
export const NETWORK_COMMANDS = new Set<string>([
  "projects.init",
  "fetch",
  "branches.pull",
  "branches.delete",
  "remoteBoard.post",
  "remoteBoard.append",
  "remoteBoard.delete",
  "usage.use",
  "usage.release",
]);

/** 実行する列。read は並列、net と local はそれぞれ 1 件ずつ順に実行する */
export type CommandLane = "read" | "net" | "local";

export function commandLane(cmd: string): CommandLane {
  if (READ_COMMANDS.has(cmd)) return "read";
  if (NETWORK_COMMANDS.has(cmd)) return "net";
  return "local";
}

/** コマンドを非同期で実行して結果を返す（読み取り系は並列実行向けの非同期版を使う） */
export async function dispatchAsync(ctx: IpcContext, cmd: string, args: unknown): Promise<unknown> {
  const a = new Args(args);
  switch (cmd) {
    case "project.info": {
      const k = open(ctx, a.id());
      const info = await k.infoAsync();
      writeDashboardCache(k.project, { info });
      return info;
    }
    case "dashboard.cache":
      return readDashboardCache(open(ctx, a.id()).project);
    case "dashboard.fast": {
      const k = open(ctx, a.id());
      return dashboardFastAsync(k.project, k.meta);
    }
    case "worktrees.list": {
      const k = open(ctx, a.id());
      const worktrees = await k.listAsync();
      writeDashboardCache(k.project, { worktrees });
      return worktrees;
    }
    case "branches.list": {
      const k = open(ctx, a.id());
      const branches = await k.branchesAsync();
      writeDashboardCache(k.project, { branches });
      return branches;
    }
    case "usage.list": {
      const k = open(ctx, a.id());
      const usage = await k.usageAsync();
      writeDashboardCache(k.project, { usage });
      return usage;
    }
    case "tree": {
      const k = open(ctx, a.id());
      return k.treeAsync({ ref: a.optStr("ref"), worktree: a.optStr("worktree"), skipSizes: a.bool("skipSizes") });
    }
    case "remote":
      return open(ctx, a.id()).remoteAsync();
    case "remoteBoard.list":
      return open(ctx, a.id()).remoteBoard(a.optStr("branch")).listAsync({ fetch: a.bool("fetch", true) });
    case "remoteBoard.show": {
      const board = open(ctx, a.id()).remoteBoard(a.optStr("branch"));
      const file = a.str("file");
      return { branch: board.branch, name: file, text: await board.showAsync(file, { fetch: a.bool("fetch", true) }) };
    }
    case "orphans.list": {
      const k = open(ctx, a.id());
      const orphans = await k.orphansAsync();
      writeDashboardCache(k.project, { orphans: orphans.map((o) => o.branch) });
      return orphans;
    }
    case "orphans.files":
      return open(ctx, a.id()).orphanFilesAsync(a.str("branch"));
    case "orphans.show": {
      const k = open(ctx, a.id());
      const branch = a.str("branch");
      const file = a.str("path");
      return { branch, path: file, text: await k.orphanShowAsync(branch, file) };
    }
    default:
      return dispatch(ctx, cmd, args);
  }
}

/** IPC の結果（成功か失敗か） */
export type IpcResult = { ok: true; value: unknown } | { ok: false; error: { code: ErrorCode; message: string; details?: unknown } };

/** 例外を投げずに結果を返す `dispatch`（拡張・テスト用の中継が使う） */
export function dispatchSafe(ctx: IpcContext, cmd: string, args: unknown): IpcResult {
  try {
    // JSON にして返す（undefined の属性を落とし、UI が受け取る形にそろえる）
    return { ok: true, value: JSON.parse(JSON.stringify(dispatch(ctx, cmd, args) ?? null)) };
  } catch (e) {
    return { ok: false, error: toKumieError(e).toJSON() };
  }
}

/** `dispatchSafe` の非同期版 */
export async function dispatchSafeAsync(ctx: IpcContext, cmd: string, args: unknown): Promise<IpcResult> {
  try {
    return { ok: true, value: JSON.parse(JSON.stringify((await dispatchAsync(ctx, cmd, args)) ?? null)) };
  } catch (e) {
    return { ok: false, error: toKumieError(e).toJSON() };
  }
}
