// E2E 用の IPC の中継。ui/dist を配信し、`POST /ipc` の { cmd, args } を拡張と同じコア（src/core/ipc.ts の dispatchSafe）へ渡す。
// 画面からは、VS Code の Webview の代わりに fixture.ts の VSCODE_SHIM がここへ送る。
// 使い方: node test/e2e/bridge.ts --root <プロジェクト> [--ui <ui/dist>] [--port <番号>]
// 起動したら標準出力に `listening http://127.0.0.1:<port>` を 1 行出す。

import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { type IpcContext, KumieError, ErrorCode, Registry, dispatchSafe, findProjectRoot, githubEnabledByEnv, versionLabel } from "../../src/core/index.ts";
import { buildOverride, packageVersion } from "../../src/core/version.ts";

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const uiDir = path.resolve(option("ui") ?? "ui/dist");
const port = Number(option("port") ?? "0");
const registry = Registry.fromEnv();
const rootArg = option("root");
const initialRoot = rootArg ? findProjectRoot(rootArg) : undefined;
if (initialRoot) registry.register(initialRoot);

const ctx: IpcContext = {
  registry,
  initialRoot,
  version: versionLabel(packageVersion(), buildOverride()),
  useGithub: githubEnabledByEnv(),
  // テストでは外部ツールを起動しない（画面のテストは `worktrees.open` を差し替えて確かめる）
  opener: {
    open() {
      throw new KumieError(ErrorCode.Unsupported, "E2E の中継では外部ツールを開きません");
    },
    revealFolder() {
      // 何もしない
    },
  },
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function serveFile(urlPath: string, res: http.ServerResponse): void {
  const rel = decodeURIComponent(urlPath.split("?")[0] ?? "/").replace(/^\/+/, "") || "index.html";
  const file = path.resolve(uiDir, rel);
  if (!file.startsWith(uiDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  res.end(fs.readFileSync(file));
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/ipc") {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      let body: { cmd?: unknown; args?: unknown };
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { cmd?: unknown; args?: unknown };
      } catch {
        body = {};
      }
      const result = dispatchSafe(ctx, typeof body.cmd === "string" ? body.cmd : "", body.args ?? {});
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
    });
    return;
  }
  serveFile(req.url ?? "/", res);
});

server.listen(port, "127.0.0.1", () => {
  const addr = server.address();
  const p = typeof addr === "object" && addr ? addr.port : port;
  process.stdout.write(`listening http://127.0.0.1:${p}\n`);
});
