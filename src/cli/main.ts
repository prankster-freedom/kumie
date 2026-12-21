// kumie CLI（ARC-002）。参照系は `--json` で JSON を出す（FR-034）。Node.js で動く。

import * as fs from "node:fs";
import * as path from "node:path";
import {
  type App,
  type BoardSource,
  type DeleteOptions,
  ErrorCode,
  type FormationRoleSpec,
  Kumie,
  KumieError,
  PATTERN_DEFINITIONS,
  Registry,
  SINGLE_AGENT_PRINCIPLE,
  STATUSES,
  type WorktreeMeta,
  appLabel,
  cliOpener,
  DEFAULT_BRANCH,
  findAppExe,
  findProjectRoot,
  initProject,
  isFormationPattern,
  launchTarget,
  parseApp,
  spawnProgram,
  toKumieError,
  versionLabel,
} from "../core/index.ts";
import { gitVersion } from "../core/git.ts";
import { buildOverride, packageVersion } from "../core/version.ts";
import { type Args, UsageError, parseArgs } from "./args.ts";
import { formatBranches, formatRemote, formatTree, formatUsage, formatWorktree, formatWorktrees, table } from "./format.ts";

/** 表示用の版（`AGENTS.md` 1.9） */
export function version(): string {
  return versionLabel(packageVersion(), buildOverride());
}

function help(): string {
  return `kumie — 人間と AI エージェントのための Git Worktree オーケストレーター

使い方: kumie <コマンド> [引数] [オプション]

プロジェクト
  clone <url> [dir]             ベア＋パーシャルクローンしてプロジェクトを作る（--existing [dir] で既存の .bare を取り込む）
  projects [add|remove <dir>]   登録済みプロジェクトの一覧・登録・解除
  fetch                         リモートの最新を取得する
  ui                            ダッシュボード（VS Code 拡張）を開く

Worktree
  list                          Worktree の一覧と状態
  add <name> [--branch B] [--base REF] [--sparse d1,d2] [--assignee A] [--task T] [--note N]
  remove <name> [--force]       Worktree を削除する（未コミット変更があれば --force が必要）
  assign <name> [--assignee A] [--env local|remote] [--task T] [--status S] [--note N] [--formation ID] [--role R]
  show <name>                   1 件の詳細
  open [name] --with vscode|antigravity|claude   Worktree を外部ツールで開く（claude は Claude デスクトップアプリ）

マルチエージェント構成（6 パターン）
  formation patterns            利用可能な 6 パターンの一覧を表示する
  formation list                構成の一覧と所属 Worktree を表示する
  formation show <id>           構成の詳細を表示する
  formation setup <pattern> --name <名前> [--id ID] [--base REF] [--goal G] [--criteria C] [--max-hops N] [--fallback F] [--topic T] [--board FILE] [--board-source local|remote] [--roles JSON]
  formation remove <id>         構成を解除する（Worktree・ボードは保持）

ブランチ
  branch list                   Worktree に紐づいていないローカル・リモートのブランチ（進み・遅れ、使用中の記録）
  branch pull <branch>          リモートの更新を早送りで取り込む（分岐していれば取り込まない）
  branch delete <branch> [--local] [--remote] [--force]   削除する（指定なしはローカルだけ）
  use [branch] [--takeover] / release [branch]   自分を使用中として記録（--takeover で他の使用者の記録を置き換え）・解除する（リモートホワイトボードに push）
  usage                         使用中の記録の一覧（Worktree の作成・削除で自動に記録・解除。KUMIE_NO_USAGE=1 で止める）

エージェント向け（Worktree の中で実行すると名前を省略できる）
  status                        自分の割り当てを表示する
  status set <${STATUSES.join("|")}> [--note N]
  context [name]                作業文脈（.kumie-context.md と同じ内容）

スパースチェックアウト
  sparse tree [name] [--ref REF] [--depth N]   ディレクトリとファイル数・推定トークン
  sparse list [name]
  sparse set <name> <dir...> [--stash] [--force]
  sparse disable <name>

コミュニケーション
  remote                        Worktree に紐づいていないリモートブランチ（90 日以内に更新。担当は名前からの推測）
  board list | show <f> [--branch B]    ローカルとリモートのホワイトボードを両方読む（書き込みは下の 2 つ）
  local-board list | show <f> | post <f> [--text T|--file F] [--overwrite] | append <f> [--text T] [--author A]
  remote-board ...（local-board と同じ）| delete <f> [--branch B]   Orphan ブランチ（既定 remote-board）に書いて push する
  orphan list | orphan show <branch> [path]

共通: --json（機械可読な出力）、--root <dir>（プロジェクトの指定）、--version`;
}

/** コマンドの結果。`--json` なら `data`、それ以外は `text` を出す */
interface Out {
  data: unknown;
  text: string;
  /** 人間向けの表示で標準エラーに出す警告（`--json` では `data` に含める） */
  warnings: string[];
}

function out(data: unknown, text: string): Out {
  return { data, text, warnings: [] };
}

function kumie(a: Args): Kumie {
  return Kumie.open(a.get("root") ?? process.cwd());
}

function need(args: string[], i: number, what: string): string {
  const v = args[i];
  if (v === undefined) throw KumieError.invalid(`${what} を指定してください（kumie --help）`);
  return v;
}

function metaFrom(a: Args): WorktreeMeta {
  const m: WorktreeMeta = {};
  const set = (k: "assignee" | "environment" | "task" | "status" | "note" | "formationId" | "role", opt: string): void => {
    const v = a.get(opt);
    if (v !== undefined) m[k] = v;
  };
  set("assignee", "assignee");
  set("environment", "env");
  set("task", "task");
  set("status", "status");
  set("note", "note");
  set("formationId", "formation");
  set("role", "role");
  return m;
}

/** 名前の指定がなければカレントディレクトリの Worktree */
function nameOrHere(k: Kumie, name: string | undefined): string {
  return name ?? k.worktreeAt(process.cwd()).name;
}

/** 使用中の自動の記録（FR-036）の失敗を、表示では警告に、`--json` では `usageWarning` にする */
function usageWarning(o: Out, warning: string | undefined): Out {
  if (warning !== undefined) {
    if (typeof o.data === "object" && o.data !== null) o.data = { ...o.data, usageWarning: warning };
    o.warnings.push(warning);
  }
  return o;
}

/** ブランチの指定がなければカレントディレクトリの Worktree のブランチ */
function branchOrHere(k: Kumie, branch: string | undefined): string {
  if (branch !== undefined) return branch;
  const b = k.worktreeAt(process.cwd()).branch;
  if (!b) throw KumieError.invalid("この Worktree はブランチをチェックアウトしていません（detached）");
  return b;
}

function short(s: string): string {
  return s.slice(0, 8);
}

function cmdBranch(a: Args, args: string[]): Out {
  const k = kumie(a);
  const sub = args[0] ?? "list";
  switch (sub) {
    case "list": {
      const list = k.branches();
      return out(list, formatBranches(list));
    }
    case "pull": {
      const branch = need(args, 1, "ブランチ");
      const r = k.pull(branch);
      return out(r, r.updated ? `${branch} を取り込みました（${short(r.from)} → ${short(r.to)}）` : `${branch} は最新です。`);
    }
    case "delete": {
      const branch = need(args, 1, "ブランチ");
      const opts: DeleteOptions = { local: a.flag("local"), remote: a.flag("remote"), force: a.flag("force") };
      const local = Boolean(opts.local) || !opts.remote;
      k.deleteBranch(branch, opts);
      const place = local && opts.remote ? "ローカルとリモート" : opts.remote ? "リモート" : "ローカル";
      return out({ deleted: branch, local, remote: Boolean(opts.remote) }, `${place}の ${branch} を削除しました。`);
    }
    default:
      throw KumieError.invalid(`不明なサブコマンド: branch ${sub}`);
  }
}

function readText(a: Args): string {
  const t = a.get("text");
  if (t !== undefined) return t;
  const f = a.get("file");
  if (f !== undefined) return fs.readFileSync(f, "utf8");
  if (process.stdin.isTTY) throw KumieError.invalid("--text か --file、または標準入力で本文を渡してください");
  return fs.readFileSync(0, "utf8");
}

function cmdClone(a: Args, args: string[]): Out {
  const existing = a.flag("existing");
  let url: string | undefined;
  let dir: string;
  if (existing) {
    dir = args[0] ?? ".";
  } else {
    url = need(args, 0, "リポジトリ URL");
    if (args[1] !== undefined) dir = args[1];
    else {
      const parts = url.replace(/\/+$/, "").split(/[/:]/);
      const last = parts[parts.length - 1] || "project";
      dir = last.endsWith(".git") ? last.slice(0, -4) : last;
    }
  }
  const [maj, min] = gitVersion();
  if (maj < 2 || (maj === 2 && min < 38)) {
    throw new KumieError(ErrorCode.Unsupported, `Git 2.38 以降が必要です（現在 ${maj}.${min}）`);
  }
  const p = initProject(path.resolve(process.cwd(), dir), url, Registry.fromEnv());
  return out({ root: p.root }, `プロジェクトを作成しました: ${p.root}\n次: cd ${p.root} && kumie add <name> --sparse <dir>`);
}

function cmdProjects(args: string[]): Out {
  const reg = Registry.fromEnv();
  const sub = args[0];
  let list;
  if (sub === "add") list = reg.register(path.resolve(process.cwd(), need(args, 1, "ディレクトリ")));
  else if (sub === "remove") list = reg.unregister(path.resolve(process.cwd(), need(args, 1, "ディレクトリ")));
  else if (sub !== undefined) throw KumieError.invalid(`不明なサブコマンド: projects ${sub}`);
  else list = reg.list();
  const rows = [["ID", "NAME", "ROOT"], ...list.map((p) => [String(p.id), `${p.name}${p.exists ? "" : " (missing)"}`, p.root])];
  return out(list, table(rows));
}

function cmdStatus(a: Args, args: string[]): Out {
  const k = kumie(a);
  const here = k.worktreeAt(process.cwd());
  const sub = args[0];
  if (sub === "set") {
    const status = need(args, 1, "状態");
    const patch: WorktreeMeta = { status };
    const note = a.get("note");
    if (note !== undefined) patch.note = note;
    const wt = k.assign(here.name, patch);
    const n = wt.meta.note !== undefined ? ` — ${wt.meta.note}` : "";
    return out(wt, `${wt.name}: ${wt.meta.status ?? "-"}${n}`);
  }
  if (sub !== undefined) throw KumieError.invalid(`不明なサブコマンド: status ${sub}`);
  return out(here, formatWorktree(here));
}

function cmdSparse(a: Args, args: string[]): Out {
  const k = kumie(a);
  const sub = args[0] ?? "list";
  switch (sub) {
    case "tree": {
      let name = args[1];
      if (name === undefined && a.get("ref") === undefined) {
        try {
          name = k.worktreeAt(process.cwd()).name;
        } catch {
          name = undefined;
        }
      }
      const t = k.tree({ ref: a.get("ref"), worktree: name });
      const d = Number.parseInt(a.get("depth") ?? "", 10);
      return out(t, formatTree(t, Number.isNaN(d) || d < 0 ? 2 : d));
    }
    case "list": {
      const wt = k.get(nameOrHere(k, args[1]));
      return out(wt.sparse, wt.sparse ? wt.sparse.join("\n") : "(all)");
    }
    case "set":
    case "disable": {
      const name = need(args, 1, "Worktree 名");
      const dirs = sub === "set" ? args.slice(2) : [];
      if (sub === "set" && dirs.length === 0) {
        throw KumieError.invalid("ディレクトリを 1 つ以上指定してください（全体に戻すには sparse disable）");
      }
      const wt = k.setSparse(name, dirs, { stash: a.flag("stash"), force: a.flag("force") });
      return out(wt.sparse, `${name}: ${wt.sparse ? wt.sparse.join(", ") : "(all)"}`);
    }
    default:
      throw KumieError.invalid(`不明なサブコマンド: sparse ${sub}`);
  }
}

/** ローカルホワイトボードの投稿者名（FR-040）。担当が未指定の Worktree の中では、指定がなければ引数の誤りにする */
function defaultAuthor(k: Kumie, a: Args): string {
  const au = a.get("author")?.trim();
  if (au) return au;
  const env = process.env.KUMIE_AUTHOR;
  if (env?.trim()) return env;
  let wt;
  try {
    wt = k.worktreeAt(process.cwd());
  } catch {
    return "human";
  }
  if (wt.meta.assignee !== undefined) return `${wt.meta.assignee} @ ${wt.name}`;
  throw KumieError.invalid(
    `担当が未指定の Worktree です。--author（または KUMIE_AUTHOR）で投稿者名を指定するか、kumie assign ${wt.name} --assignee で担当を設定してください`,
  );
}

function cmdBoard(a: Args, args: string[]): Out {
  const k = kumie(a);
  const sub = args[0] ?? "list";
  switch (sub) {
    case "list": {
      const list = k.board.list();
      const text = list.length
        ? table([["FILE", "SIZE", "MODIFIED"], ...list.map((e) => [e.name, e.size === undefined ? "" : String(e.size), e.modifiedAt])])
        : `ローカルホワイトボードは空です: ${k.board.dir}`;
      return out(list, text);
    }
    case "show": {
      const name = need(args, 1, "ファイル名");
      const text = k.board.show(name);
      return out({ name, text }, text);
    }
    case "post":
    case "append": {
      const name = need(args, 1, "ファイル名");
      const text = readText(a);
      const e = sub === "post" ? k.board.post(name, text, a.flag("overwrite")) : k.board.append(name, text, defaultAuthor(k, a));
      return out(e, `${sub === "post" ? "作成" : "追記"}しました: ${path.join(k.board.dir, e.name)}`);
    }
    default:
      throw KumieError.invalid(`不明なサブコマンド: local-board ${sub}`);
  }
}

function cmdRemoteBoard(a: Args, args: string[]): Out {
  const k = kumie(a);
  const board = k.remoteBoard(a.get("branch"));
  const b = board.branch;
  const sub = args[0] ?? "list";
  switch (sub) {
    case "list": {
      const list = board.list();
      const text = !list.exists
        ? `リモートホワイトボード（${b}）はまだありません。最初の post か append で作られます。`
        : list.entries.length === 0
          ? `リモートホワイトボード（${b}）は空です。`
          : table([["FILE", "MODIFIED"], ...list.entries.map((e) => [e.name, e.modifiedAt])]);
      return out(list, text);
    }
    case "show": {
      const name = need(args, 1, "ファイル名");
      const text = board.show(name);
      return out({ branch: b, name, text }, text);
    }
    case "post":
    case "append": {
      const name = need(args, 1, "ファイル名");
      const text = readText(a);
      const e = sub === "post" ? board.post(name, text, a.flag("overwrite")) : board.append(name, text, defaultAuthor(k, a));
      return out({ branch: b, entry: e }, `${sub === "post" ? "作成" : "追記"}して push しました: ${b}:${e.name}`);
    }
    case "delete":
    case "rm": {
      const name = need(args, 1, "ファイル名");
      const deleted = board.delete(name);
      return out({ branch: b, deleted }, `削除して push しました: ${b}:${deleted}`);
    }
    default:
      throw KumieError.invalid(`不明なサブコマンド: remote-board ${sub}`);
  }
}

/** ローカルとリモートのホワイトボードを両方読む（FR-092）。リモートを読めなければ警告にしてローカルの結果を返す */
function cmdBothBoards(a: Args, args: string[]): Out {
  const k = kumie(a);
  const branch = a.get("branch")?.trim() || DEFAULT_BRANCH;
  const warnings: string[] = [];
  const warn = (e: unknown): void => {
    warnings.push(`リモートホワイトボード（${branch}）を読めませんでした: ${toKumieError(e).message}`);
  };
  const remote = () => k.remoteBoard(branch);
  const sub = args[0] ?? "list";
  switch (sub) {
    case "list": {
      const items: { source: BoardSource; name: string; size?: number; modifiedAt: string }[] = [];
      for (const e of k.board.list()) items.push({ source: "local", name: e.name, size: e.size, modifiedAt: e.modifiedAt });
      try {
        for (const e of remote().list().entries) items.push({ source: "remote", name: e.name, modifiedAt: e.modifiedAt });
      } catch (e) {
        warn(e);
      }
      // 新しい順（どちらも UTC の同じ形なので文字列で比べられる）
      const order = items.map((_, i) => i);
      order.sort((x, y) => {
        const ix = items[x] as (typeof items)[number];
        const iy = items[y] as (typeof items)[number];
        return iy.modifiedAt < ix.modifiedAt ? -1 : iy.modifiedAt > ix.modifiedAt ? 1 : ix.name < iy.name ? -1 : ix.name > iy.name ? 1 : 0;
      });
      const sorted = order.map((i) => items[i] as (typeof items)[number]);
      const text = sorted.length
        ? table([["SOURCE", "FILE", "MODIFIED"], ...sorted.map((e) => [e.source, e.name, e.modifiedAt])])
        : "ホワイトボードは空です（ローカル・リモートとも）。";
      return { data: { remoteBranch: branch, entries: sorted, warnings }, text, warnings };
    }
    case "show": {
      const name = need(args, 1, "ファイル名");
      const results: { source: BoardSource; text: string }[] = [];
      try {
        results.push({ source: "local", text: k.board.show(name) });
      } catch (e) {
        if (toKumieError(e).code !== ErrorCode.NotFound) throw e;
      }
      try {
        results.push({ source: "remote", text: remote().show(name) });
      } catch (e) {
        if (toKumieError(e).code !== ErrorCode.NotFound) warn(e);
      }
      if (results.length === 0) {
        throw KumieError.notFound([`ホワイトボードのファイルがありません（ローカル・リモートとも）: ${name}`, ...warnings].join("\n"));
      }
      const label = (s: BoardSource): string => (s === "local" ? "local" : `remote（${branch}）`);
      const text = results.length === 1 ? (results[0] as (typeof results)[number]).text : results.map((r) => `==> ${label(r.source)}: ${name} <==\n${r.text}`).join("\n");
      return { data: { name, remoteBranch: branch, results, warnings }, text, warnings };
    }
    case "post":
    case "append":
    case "delete":
    case "rm":
      throw KumieError.invalid(
        "kumie board では書き込めません。書き先を選んで kumie local-board（この PC だけ）か kumie remote-board（origin に push）を使ってください",
      );
    default:
      throw KumieError.invalid(`不明なサブコマンド: board ${sub}`);
  }
}

function cmdOrphan(a: Args, args: string[]): Out {
  const k = kumie(a);
  const sub = args[0] ?? "list";
  if (sub === "list") {
    const list = k.orphans();
    const text = list.length ? table([["BRANCH", "LAST COMMIT", "SUBJECT"], ...list.map((b) => [b.branch, b.date, b.subject])]) : "Orphan ブランチはありません。";
    return out(list, text);
  }
  if (sub === "show") {
    const branch = need(args, 1, "ブランチ");
    const file = args[2];
    if (file !== undefined) {
      const text = k.orphanShow(branch, file);
      return out({ branch, path: file, text }, text);
    }
    const files = k.orphanFiles(branch);
    return out(files, files.join("\n"));
  }
  throw KumieError.invalid(`不明なサブコマンド: orphan ${sub}`);
}

/** 正式版 VS Code 拡張の識別子（`<publisher>.<name>`、package.json と同じ） */
export const EXTENSION_ID = "miyabitones.kumie";
/** Canary 版 VS Code 拡張の識別子 */
export const CANARY_EXTENSION_ID = "miyabitones.kumie-canary";

/**
 * `kumie ui` が開く URI ハンドラーの宛先拡張 ID を解決する。
 * 統合ターミナルから渡される `KUMIE_EXTENSION_ID` を優先し、未指定時は版表記に `-canary` が含まれるかで判定する。
 */
export function resolveExtensionId(envExtensionId: string | undefined = process.env.KUMIE_EXTENSION_ID, ver: string = version()): string {
  const fromEnv = envExtensionId?.trim();
  if (fromEnv) return fromEnv;
  return ver.includes("-canary") ? CANARY_EXTENSION_ID : EXTENSION_ID;
}

/**
 * ダッシュボード（VS Code 拡張）を開く（FR-053、ARC-014）。`PATH` の VS Code に、拡張の URI を渡して起動する。
 * `KUMIE_CODE` で VS Code の実行ファイルを差し替えられる（テスト用）
 */
function cmdUi(a: Args): Out {
  const root = findProjectRoot(a.get("root") ?? process.cwd()) ?? null;
  // 拡張が足したターミナル（KUMIE_NODE・KUMIE_URI_SCHEME あり）では、そのエディタ自身で開く。
  // それ以外は KUMIE_CODE、なければ PATH の `code` から VS Code の実行ファイルを割り出す
  const inEditor = process.env.KUMIE_NODE && process.env.KUMIE_URI_SCHEME;
  const code = process.env.KUMIE_CODE || (inEditor ? process.env.KUMIE_NODE : undefined) || findAppExe("code", process.env.PATH ?? process.env.Path);
  if (!code) {
    throw new KumieError(ErrorCode.Unsupported, "VS Code が見つかりません。`code` コマンドが PATH にありません（VS Code を入れ、Kumie の拡張を入れてください）");
  }
  if (!fs.existsSync(code)) throw new KumieError(ErrorCode.Unsupported, `VS Code が見つかりません: ${code}`);
  const scheme = (inEditor && !process.env.KUMIE_CODE ? process.env.KUMIE_URI_SCHEME : undefined) ?? "vscode";
  const query = root ? `?root=${encodeURIComponent(root)}` : "";
  const uri = `${scheme}://${resolveExtensionId()}/open${query}`;
  spawnProgram(code, ["--open-url", "--", uri]);
  return out({ app: code, root, uri }, `Kumie のダッシュボードを開きます: ${uri}`);
}

function run(a: Args): Out {
  const [cmd, ...args] = a.positionals as [string, ...string[]];
  switch (cmd) {
    case "clone":
      return cmdClone(a, args);
    case "projects":
      return cmdProjects(args);
    case "fetch":
      kumie(a).project.fetch();
      return out({ ok: true }, "フェッチしました。");
    case "list": {
      const list = kumie(a).list();
      return out(list, formatWorktrees(list));
    }
    case "show": {
      const k = kumie(a);
      const wt = k.get(nameOrHere(k, args[0]));
      return out(wt, formatWorktree(wt));
    }
    case "add": {
      const name = need(args, 0, "Worktree 名");
      const sparse = a.get("sparse")?.split(",") ?? [];
      const [wt, warning] = kumie(a).addWithUsage({ name, branch: a.get("branch"), base: a.get("base"), sparse, meta: metaFrom(a) });
      return usageWarning(out(wt, `Worktree を作成しました: ${wt.path}\n文脈ファイル: ${wt.contextFile}`), warning);
    }
    case "remove": {
      const name = need(args, 0, "Worktree 名");
      const warning = kumie(a).removeWithUsage(name, a.flag("force"));
      return usageWarning(out({ removed: name }, `削除しました: ${name}`), warning);
    }
    case "open": {
      const k = kumie(a);
      const name = nameOrHere(k, args[0]);
      const w = a.get("with");
      if (w === undefined) throw KumieError.invalid("--with に vscode・antigravity・claude のどれかを指定してください");
      const app: App = parseApp(w);
      const l = k.openIn(name, app, cliOpener);
      return out({ name, app, target: launchTarget(l) }, `${appLabel(app)} で開きました: ${name}`);
    }
    case "branch":
      return cmdBranch(a, args);
    case "use":
    case "release": {
      const k = kumie(a);
      const branch = branchOrHere(k, args[0]);
      const takeover = cmd === "use" && a.flag("takeover");
      const list = cmd === "use" ? k.useBranch(branch, { takeover }) : k.releaseBranch(branch);
      const msg =
        cmd === "release"
          ? "使用中の記録を解除しました"
          : takeover
            ? "使用者を自分に変更しました"
            : "使用中として記録しました";
      return out(list, `${msg}: ${branch}`);
    }
    case "usage": {
      const list = kumie(a).usage();
      const o = out(list, formatUsage(list));
      o.warnings.push(...(list.warnings ?? []));
      return o;
    }
    case "assign": {
      const wt = kumie(a).assign(need(args, 0, "Worktree 名"), metaFrom(a));
      return out(wt, formatWorktree(wt));
    }
    case "status":
      return cmdStatus(a, args);
    case "context": {
      const k = kumie(a);
      const c = k.context(nameOrHere(k, args[0]));
      return out(c, c.markdown);
    }
    case "sparse":
      return cmdSparse(a, args);
    case "remote": {
      const list = kumie(a).remote();
      return out(list, formatRemote(list));
    }
    case "local-board":
      return cmdBoard(a, args);
    case "remote-board":
      return cmdRemoteBoard(a, args);
    case "board":
      return cmdBothBoards(a, args);
    case "orphan":
      return cmdOrphan(a, args);
    case "formation":
      return cmdFormation(a, args);
    case "ui":
      return cmdUi(a);
    default:
      throw KumieError.invalid(`不明なコマンド: ${cmd}（kumie --help）`);
  }
}

function cmdFormation(a: Args, args: string[]): Out {
  const sub = args[0] ?? "list";
  switch (sub) {
    case "patterns": {
      const data = { principle: SINGLE_AGENT_PRINCIPLE, patterns: PATTERN_DEFINITIONS };
      const rows = [["#", "PATTERN", "CATEGORY", "FLOW", "SUMMARY"], ...PATTERN_DEFINITIONS.map((p) => [p.number, p.id, p.categoryLabel, p.flow, p.summary])];
      return out(data, `${SINGLE_AGENT_PRINCIPLE}\n\n${table(rows)}`);
    }
    case "list": {
      const list = kumie(a).formations();
      if (list.length === 0) return out(list, "マルチエージェント構成はまだありません。");
      const rows = [
        ["ID", "PATTERN", "NAME", "MEMBERS", "BOARD"],
        ...list.map((f) => [
          f.formation.id,
          f.formation.pattern,
          f.formation.name,
          `${f.members.length} 件`,
          `${f.formation.boardSource}:${f.formation.boardFile}`,
        ]),
      ];
      return out(list, table(rows));
    }
    case "show": {
      const id = need(args, 1, "構成 ID");
      const f = kumie(a).formation(id);
      const lines = [
        `${f.formation.name} (${f.formation.id})`,
        `パターン: ${f.formation.pattern}`,
        ...(f.formation.goal ? [`目的: ${f.formation.goal}`] : []),
        `ボード: ${f.formation.boardSource}:${f.formation.boardFile}`,
        "",
        table([
          ["ROLE", "WORKTREE", "BRANCH", "ASSIGNEE", "STATUS"],
          ...f.members.map((m) => [m.role, m.worktree, m.branch ?? "-", m.assignee ?? "未指定", m.status ?? "-"]),
        ]),
      ];
      return out(f, lines.join("\n"));
    }
    case "setup": {
      const pattern = need(args, 1, "パターン");
      if (!isFormationPattern(pattern)) {
        throw KumieError.invalid(`不明なパターンです: ${pattern}`);
      }
      const name = a.get("name")?.trim();
      if (!name) throw KumieError.invalid("--name で構成名を指定してください");
      const boardSourceRaw = a.get("board-source");
      let boardSource: BoardSource | undefined;
      if (boardSourceRaw !== undefined) {
        if (boardSourceRaw !== "local" && boardSourceRaw !== "remote") {
          throw KumieError.invalid("--board-source は local または remote にしてください");
        }
        boardSource = boardSourceRaw;
      }
      const maxHopsRaw = a.get("max-hops");
      let maxHops: number | undefined;
      if (maxHopsRaw !== undefined) {
        const n = Number(maxHopsRaw);
        if (!Number.isSafeInteger(n)) throw KumieError.invalid("--max-hops は整数にしてください");
        maxHops = n;
      }
      const rolesRaw = a.get("roles");
      let roles: FormationRoleSpec[] | undefined;
      if (rolesRaw !== undefined) {
        try {
          const parsed = JSON.parse(rolesRaw);
          if (!Array.isArray(parsed)) throw new Error("配列ではありません");
          roles = parsed as FormationRoleSpec[];
        } catch (e) {
          throw KumieError.invalid(`--roles の JSON が不正です: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      const res = kumie(a).setupFormation({
        id: a.get("id"),
        name,
        pattern,
        base: a.get("base"),
        goal: a.get("goal"),
        boardFile: a.get("board"),
        boardSource,
        config: {
          criteria: a.get("criteria"),
          maxHops,
          fallback: a.get("fallback"),
          topic: a.get("topic"),
          notes: a.get("note"),
        },
        roles,
      });
      const o = out(
        res,
        `構成を作成しました: ${res.formation.name} (${res.formation.id}, ${res.worktrees.length} Worktree, ボード: ${res.boardFile})`
      );
      if (res.usageWarnings) o.warnings.push(...res.usageWarnings);
      return o;
    }
    case "remove": {
      const id = need(args, 1, "構成 ID");
      const res = kumie(a).removeFormation(id);
      return out(res, `構成を解除しました: ${res.removed}（Worktree ${res.updatedWorktrees.length} 件の紐づけを解除）`);
    }
    default:
      throw KumieError.invalid(`不明なサブコマンドです: formation ${sub}（patterns / list / show / setup / remove）`);
  }
}

export function exitCode(code: ErrorCode): number {
  switch (code) {
    case ErrorCode.InvalidArgument:
      return 2;
    case ErrorCode.DirtyPaths:
    case ErrorCode.DirtyWorktree:
    case ErrorCode.UnmergedBranch:
    case ErrorCode.BranchInUse:
      return 3;
    case ErrorCode.NotFound:
    case ErrorCode.NotAProject:
      return 4;
    default:
      return 1;
  }
}

function print(s: string): void {
  process.stdout.write(`${s}\n`);
}

function pretty(v: unknown): string {
  return JSON.stringify(v, null, 2);
}

/** CLI の本体。終了コードを返す */
export function main(argv: string[]): number {
  let a: Args;
  try {
    a = parseArgs(argv);
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`${e.message}\n`);
      return 2;
    }
    throw e;
  }
  if (a.flag("version")) {
    print(version());
    return 0;
  }
  if (a.flag("help") || a.positionals.length === 0) {
    print(help());
    return a.flag("help") ? 0 : 2;
  }
  const json = a.flag("json");
  try {
    const o = run(a);
    print(json ? pretty(o.data ?? null) : o.text);
    if (!json) for (const w of o.warnings) process.stderr.write(`警告: ${w}\n`);
    return 0;
  } catch (err) {
    const e = toKumieError(err);
    if (json) print(pretty({ error: e.toJSON() }));
    else {
      process.stderr.write(`エラー: ${e.message}\n`);
      const paths = (e.details as { paths?: unknown } | undefined)?.paths;
      if (Array.isArray(paths)) {
        for (const p of paths) process.stderr.write(`  ${String(p)}\n`);
        process.stderr.write("--stash で退避して適用、--force で強制適用できます。\n");
      }
    }
    return exitCode(e.code);
  }
}
