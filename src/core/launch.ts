// 外部ツールで Worktree を開く（FR-090、ARC-018）。
//
// 「何を開くか」（`plan` が返す `Launch`）と「実際に開く」処理（`Opener`）を分ける。開き方はホストが決める:
// VS Code 拡張は VS Code の API（`vscode.openFolder`・`env.openExternal`・`revealFileInOS`）で開き、CLI は `cliOpener` で開く。

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { ErrorCode, KumieError } from "./error.ts";
import { childEnv } from "./git.ts";
import { isDir, isFile } from "./util.ts";

export const APPS = ["vscode", "antigravity", "claude"] as const;
export type App = (typeof APPS)[number];

const LABELS: Record<App, string> = { vscode: "VS Code", antigravity: "Antigravity", claude: "Claude" };

export function appLabel(app: App): string {
  return LABELS[app];
}

export function parseApp(s: string): App {
  const t = s.trim();
  const app = APPS.find((a) => a === t);
  if (!app) throw KumieError.invalid(`開くツールが不正です: ${s}（vscode・antigravity・claude のどれか）`);
  return app;
}

/** `PATH` で探すコマンド名（Claude はリンクで開くため持たない） */
function command(app: App): string | undefined {
  return app === "vscode" ? "code" : app === "antigravity" ? "antigravity" : undefined;
}

/**
 * 開く対象。`program`: アプリの実行ファイルを、引数を付けて直接起動する。`url`: 既定の関連付けで開く。
 * `host`: 拡張が動いているエディタ自身の API で開く（拡張だけが使う。`newWindow` が false ならダッシュボードと同じウィンドウで開く）。
 * `folder`: 開くフォルダ
 */
export type Launch =
  | { kind: "program"; app: App; program: string; args: string[]; folder: string }
  | { kind: "url"; app: App; url: string; folder: string }
  | { kind: "host"; app: App; folder: string; newWindow: boolean };

/** 結果に載せる表記（実行ファイルのパス、URL、またはエディタの API の名前） */
export function launchTarget(l: Launch): string {
  return l.kind === "program" ? l.program : l.kind === "url" ? l.url : "vscode.openFolder";
}

/** 開き方の指定 */
export interface OpenOptions {
  /** 新しいウィンドウで開く（既定）。false なら、エディタの API で開くときにダッシュボードと同じウィンドウで開く */
  newWindow?: boolean;
}

/** 開く処理（ホストごとに差し替える） */
export interface Opener {
  /** ホスト自身のエディタ（ツールを指定せずに開くときに使う。拡張だけが持つ） */
  hostApp?: App;
  /**
   * 開く対象を自分で決める（任意）。undefined を返すと既定の `plan` に任せる。
   * VS Code 拡張は、自分が動いているエディタで開くときに `host` を返し、PATH のコマンドを要らなくする
   */
  plan?(app: App, folder: string, newWindow: boolean): Launch | undefined;
  /** 外部ツールで開く */
  open(l: Launch): void;
  /** フォルダをエクスプローラーで開く */
  revealFolder(dir: string): void;
  /** エディタのカレントフォルダを切り替える（任意。拡張だけが持つ） */
  switchFolder?(dir: string): void;
}

/**
 * バッチの中身から `"%~dp0<相対パス>.exe"` を探し、バッチのあるフォルダから解決する。
 * VS Code とその派生（Antigravity 等）の `bin\code.cmd` は `"%~dp0..\Code.exe" ...` の形で本体を呼ぶ。
 */
export function exeFromCmd(cmd: string, text: string): string | undefined {
  const re = /"%~dp0([^"%]*\.exe)"/gi;
  for (const m of text.matchAll(re)) {
    const exe = path.win32.resolve(path.win32.dirname(cmd), (m[1] as string).replaceAll("/", "\\"));
    return exe;
  }
  return undefined;
}

/** `PATH` の各フォルダから `<name>.cmd` を探して本体の実行ファイルを割り出す。なければ `<name>.exe` を探す */
export function findAppExe(name: string, pathVar: string | undefined): string | undefined {
  const dirs = (pathVar ?? "").split(path.delimiter).filter((d) => d !== "");
  for (const d of dirs) {
    const cmd = path.join(d, `${name}.cmd`);
    if (isFile(cmd)) {
      let text = "";
      try {
        text = fs.readFileSync(cmd, "utf8");
      } catch {
        // 読めなければ次へ
      }
      const exe = exeFromCmd(cmd, text);
      if (exe !== undefined && isFile(exe)) return exe;
    }
  }
  return dirs.map((d) => path.join(d, `${name}.exe`)).find(isFile);
}

/** URL のクエリ値として使えるようにパーセントエンコードする（英数字と `-._~` 以外） */
export function percentEncode(s: string): string {
  let out = "";
  for (const b of Buffer.from(s, "utf8")) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9\-._~]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

/** Claude デスクトップアプリで開くリンク（公式サポート記事「Open Claude Desktop with a link」の形） */
export function claudeLink(folder: string): string {
  return `claude://code/new?folder=${percentEncode(folder)}`;
}

/** 開く対象を決める。`pathVar`: 環境変数 `PATH` */
export function plan(app: App, folderIn: string, pathVar: string | undefined): Launch {
  // Claude 等は区切りが `/` のパスを正しく扱わない場合がある
  const folder = folderIn.replaceAll("/", "\\");
  const name = command(app);
  if (name === undefined) return { kind: "url", app, url: claudeLink(folder), folder };
  const program = findAppExe(name, pathVar);
  if (program === undefined) {
    throw new KumieError(
      ErrorCode.Unsupported,
      `${appLabel(app)} を開けません。\`${name}\` コマンドが PATH にありません（${appLabel(app)} を入れ、PATH に追加してください）`,
    );
  }
  return { kind: "program", app, program, args: [folder], folder };
}

/** アプリの実行ファイルを直接起動する（終了を待たない。GUI のアプリなので窓は隠さない） */
export function spawnProgram(program: string, args: string[]): void {
  // ELECTRON_RUN_AS_NODE を引き継ぐと VS Code 等が Node として動き、エディタとして開かない
  const child = spawn(program, args, { detached: true, stdio: "ignore", env: childEnv() });
  child.on("error", () => {
    // 起動の失敗は呼び出し側が事前に存在を確かめている。ここでは握りつぶして異常終了を防ぐ
  });
  child.unref();
}

/**
 * CLI の開き方。アプリは直接起動し、URL とフォルダは Windows のエクスプローラーに渡して既定の関連付けで開く。
 * Node.js からはシェルの API を直接呼べないため、エクスプローラーを使う（コマンドシェル・PowerShell は使わない。ARC-019）
 */
export const cliOpener: Opener = {
  open(l) {
    if (l.kind === "program") spawnProgram(l.program, l.args);
    else if (l.kind === "url") openWithExplorer(l.url);
    else throw new KumieError(ErrorCode.Unsupported, "CLI からはエディタの API で開けません");
  },
  revealFolder(dir) {
    openWithExplorer(dir);
  },
};

function openWithExplorer(target: string): void {
  if (process.platform !== "win32") throw new KumieError(ErrorCode.Unsupported, "Windows 以外では開けません");
  spawnProgram("explorer.exe", [target]);
}

/** フォルダをツールで開く。`opener` で開く処理を差し替えられる（ホスト・テスト用） */
export function openWith(app: App, folder: string, opener: Pick<Opener, "open" | "plan">, opts: OpenOptions = {}): Launch {
  if (!isDir(folder)) throw KumieError.notFound(`フォルダがありません: ${folder}`);
  const newWindow = opts.newWindow ?? true;
  const l = opener.plan?.(app, folder.replaceAll("/", "\\"), newWindow) ?? plan(app, folder, process.env.PATH ?? process.env.Path);
  try {
    opener.open(l);
  } catch (e) {
    if (e instanceof KumieError) throw e;
    const reason = e instanceof Error ? e.message : String(e);
    // リンクで開くアプリ（Claude）は、関連付けがないと開けない。入れるべきアプリを知らせる
    const hint = l.kind === "url" ? `（claude:// のリンクを扱うアプリがなければ、Claude デスクトップアプリを入れてください）` : "";
    throw new KumieError(ErrorCode.Unsupported, `${appLabel(app)} を起動できません: ${reason}${hint}`);
  }
  return l;
}
