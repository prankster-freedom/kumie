// コアを動かすワーカースレッド（ARC-004）。メインスレッドから { id, cmd, args } を受け、結果を返す。
// 呼び出しは 1 件ずつ順に処理する（コアは同期処理で、同じプロジェクトへの git 操作を並べない）。

import * as fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { type IpcContext, type Launch, Registry, dispatchSafe, findProjectRoot, githubEnabledByEnv } from "../core/index.ts";
import type { CallMessage, WorkerInit, WorkerMessage } from "./protocol.ts";

const port = parentPort;
if (!port) throw new Error("ワーカースレッドとして起動してください");
const init = workerData as WorkerInit;

function post(m: WorkerMessage): void {
  port?.postMessage(m);
}

// 最初に開くフォルダが Kumie のプロジェクトなら登録して、画面がそれを開くようにする
const registry = Registry.fromEnv();
const initialRoot = init.initialRoot ? findProjectRoot(init.initialRoot) : undefined;
if (initialRoot) {
  try {
    registry.register(initialRoot);
  } catch {
    // 登録できなくても画面は開ける（一覧から選ぶ）
  }
}

const ctx: IpcContext = {
  registry,
  initialRoot,
  version: init.version,
  useGithub: githubEnabledByEnv(),
  opener: {
    hostApp: init.hostApp,
    plan(app, folder, newWindow): Launch | undefined {
      // 自分が動いているエディタで開くときは、エディタの API で開く（PATH のコマンドは要らない）
      return app === init.hostApp ? { kind: "host", app, folder, newWindow } : undefined;
    },
    open(launch) {
      post({ type: "open", launch });
    },
    revealFolder(dir) {
      post({ type: "reveal", dir });
    },
  },
};

// 調べるとき用: 環境変数 KUMIE_IPC_LOG にファイルを指定すると、呼び出しのコマンド名と成否を追記する（引数は書かない）
const logFile = process.env.KUMIE_IPC_LOG;

port.on("message", (m: CallMessage) => {
  const result = dispatchSafe(ctx, m.cmd, m.args);
  if (logFile) {
    try {
      fs.appendFileSync(logFile, `${new Date().toISOString()} ${m.cmd} ${result.ok ? "ok" : result.error.code}\n`);
    } catch {
      // 記録できなくても処理は続ける
    }
  }
  post({ type: "result", id: m.id, result });
});
