// VS Code 拡張の入口（ARC-003・ARC-004）。
//
// - ダッシュボード: ui/dist を Webview に表示し、画面からの呼び出しをワーカースレッドのコアへ中継する
// - 開く処理: VS Code の API（`vscode.openFolder`・`env.openExternal`）で開く。別のエディタはその実行ファイルを直接起動する
// - CLI: 統合ターミナルの PATH に `kumie` を足す（拡張に同梱した bin/kumie.cmd。VS Code 同梱の Node.js で動かす）
// - URI ハンドラー: `vscode://miyabitones.kumie/open?root=<dir>` でダッシュボードを開く（`kumie ui` が使う）
//
// 実行ファイル（exe）を同梱・生成しない。ウイルス対策ソフトに未署名の実行ファイルとして止められないようにするため（ARC-019）

import * as fs from "node:fs";
import * as path from "node:path";
import { Worker } from "node:worker_threads";
import * as vscode from "vscode";
import { type App, type CommandLane, type Launch, commandLane, spawnProgram, versionLabel } from "../core/index.ts";
import { buildOverride, packageVersion } from "../core/version.ts";
import { conflictingExtensionId } from "./channel.ts";
import type { CallMessage, WorkerInit, WorkerMessage } from "./protocol.ts";
import { webviewHtml } from "./webview-html.ts";

export { conflictingExtensionId };

const VIEW_TYPE = "kumie.dashboard";

/** 拡張が動いているエディタ */
function hostApp(): App | undefined {
  const name = vscode.env.appName.toLowerCase();
  if (name.includes("antigravity")) return "antigravity";
  if (name.includes("visual studio code")) return "vscode";
  return undefined;
}

/** 外部ツール・フォルダを開く（ワーカーから届いた対象） */
async function openLaunch(l: Launch): Promise<void> {
  switch (l.kind) {
    case "host":
      // 同じウィンドウで開くと、そのウィンドウのダッシュボードも閉じる（フォルダが切り替わるため）
      await vscode.commands.executeCommand(
        "vscode.openFolder",
        vscode.Uri.file(l.folder),
        l.newWindow ? { forceNewWindow: true } : { forceReuseWindow: true },
      );
      return;
    case "url":
      await vscode.env.openExternal(vscode.Uri.parse(l.url, true));
      return;
    case "program":
      spawnProgram(l.program, l.args);
      return;
  }
}

const PENDING_REOPEN_KEY = "kumie.pendingReopen";
const PENDING_REOPEN_TTL_MS = 60_000;

interface PendingReopen {
  root: string;
  at: number;
}

function samePath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return process.platform === "win32" ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

/** プロジェクト切り替え時に同じウィンドウでフォルダを開き直し、再読み込み後にダッシュボードを自動で開き直す */
async function switchProjectFolder(context: vscode.ExtensionContext, dir: string): Promise<void> {
  if (samePath(workspaceRoot(), dir)) return;
  await context.globalState.update(PENDING_REOPEN_KEY, { root: dir, at: Date.now() } satisfies PendingReopen);
  try {
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(dir), { forceReuseWindow: true });
  } catch (e) {
    await context.globalState.update(PENDING_REOPEN_KEY, undefined);
    throw e;
  }
}

class Dashboard {
  static current: Dashboard | undefined;

  readonly panel: vscode.WebviewPanel;
  readonly root: string | undefined;
  private readonly context: vscode.ExtensionContext;
  /** 列ごとのワーカー（ARC-012）。通信を待つ変更（net）が、手元の変更（local）や一覧の読み取り（read）を止めないようにする */
  private readonly workers: Record<CommandLane, Worker>;
  private disposed = false;

  private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext, root: string | undefined) {
    this.panel = panel;
    this.context = context;
    this.root = root;
    const script = vscode.Uri.joinPath(context.extensionUri, "dist", "worker.cjs").fsPath;
    const start = (lane: CommandLane): Worker => {
      const init: WorkerInit = { hostApp: hostApp(), initialRoot: root, version: versionLabel(packageVersion(), buildOverride()), lane };
      const w = new Worker(script, { workerData: init });
      w.on("message", (m: WorkerMessage) => this.onWorker(m));
      w.on("error", (e) => {
        void vscode.window.showErrorMessage(`Kumie のコアが停止しました（${lane}）: ${e.message}`);
      });
      return w;
    };
    this.workers = { read: start("read"), net: start("net"), local: start("local") };
    panel.webview.onDidReceiveMessage((m: CallMessage) => {
      if (m && typeof m.id === "number" && typeof m.cmd === "string") this.workers[commandLane(m.cmd)].postMessage(m);
    });
    panel.onDidDispose(() => this.dispose());
    panel.webview.html = this.html();
  }

  static show(context: vscode.ExtensionContext, root: string | undefined): void {
    const cur = Dashboard.current;
    if (cur && (root === undefined || cur.root === root)) {
      cur.panel.reveal();
      return;
    }
    cur?.panel.dispose();
    const dist = vscode.Uri.joinPath(context.extensionUri, "ui", "dist");
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, "Kumie", vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [dist],
    });
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "assets", "icon.png");
    Dashboard.current = new Dashboard(panel, context, root);
  }

  private onWorker(m: WorkerMessage): void {
    if (this.disposed) return;
    if (m.type === "result") {
      void this.panel.webview.postMessage({ id: m.id, result: m.result });
      return;
    }
    const opening =
      m.type === "open"
        ? openLaunch(m.launch)
        : m.type === "switchFolder"
          ? switchProjectFolder(this.context, m.dir)
          : vscode.env.openExternal(vscode.Uri.file(m.dir));
    Promise.resolve(opening).catch((e: unknown) => {
      void vscode.window.showErrorMessage(`開けませんでした: ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  /** ui/dist/index.html を Webview 用に書き換える（同梱ファイルだけを読み込む CSP と基準 URL） */
  private html(): string {
    const webview = this.panel.webview;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, "ui", "dist");
    let text: string;
    try {
      text = fs.readFileSync(path.join(dist.fsPath, "index.html"), "utf8");
    } catch {
      return "<!doctype html><p>画面のファイル（ui/dist）がありません。拡張を入れ直してください。</p>";
    }
    return webviewHtml(text, webview.cspSource, webview.asWebviewUri(dist).toString());
  }

  private dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const w of Object.values(this.workers)) void w.terminate();
    if (Dashboard.current === this) Dashboard.current = undefined;
  }
}

/** 開いているフォルダ（最初の 1 つ） */
function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

export function activate(context: vscode.ExtensionContext): void {
  // Canary 拡張が正式版と同時に有効なときは、コマンド・URI ハンドラー・PATH 登録の前に警告して中断する（vscode-publishing.md 1 章）
  const formalId = conflictingExtensionId(context.extension.id);
  if (formalId && vscode.extensions.getExtension(formalId)) {
    void vscode.window.showWarningMessage(
      "Kumie の正式版と Canary 版が同時に有効になっています。どちらか片方を無効にしてからウィンドウを再読み込みしてください。",
    );
    return;
  }

  context.subscriptions.push(
    vscode.commands.registerCommand("kumie.openDashboard", () => Dashboard.show(context, workspaceRoot())),
    vscode.window.registerUriHandler({
      handleUri(uri: vscode.Uri) {
        if (uri.path !== "/open") return;
        const root = new URLSearchParams(uri.query).get("root") || undefined;
        Dashboard.show(context, root ?? workspaceRoot());
      },
    }),
  );

  // 統合ターミナルで `kumie` を使えるようにする。VS Code 同梱の Node.js（拡張ホストの実行ファイル）で動かす
  const env = context.environmentVariableCollection;
  env.description = "Kumie の CLI（kumie）を使えるようにします";
  env.prepend("PATH", `${vscode.Uri.joinPath(context.extensionUri, "bin").fsPath}${path.delimiter}`);
  env.replace("KUMIE_NODE", process.execPath);
  env.replace("KUMIE_URI_SCHEME", vscode.env.uriScheme);
  env.replace("KUMIE_EXTENSION_ID", context.extension.id);

  // プロジェクト切り替えによるウィンドウ再読み込み後なら、ダッシュボードを自動で開き直す
  const pending = context.globalState.get<PendingReopen>(PENDING_REOPEN_KEY);
  if (pending) {
    void context.globalState.update(PENDING_REOPEN_KEY, undefined);
    if (Date.now() - pending.at < PENDING_REOPEN_TTL_MS && samePath(workspaceRoot(), pending.root)) {
      Dashboard.show(context, workspaceRoot());
    }
  }
}

export function deactivate(): void {
  Dashboard.current?.panel.dispose();
}
