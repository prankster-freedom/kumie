// コアを動かすワーカースレッド（ARC-004）。メインスレッドから { id, cmd, args } を受け、結果を返す。
// 拡張は列（read・net・local。ipc.ts の commandLane）ごとにワーカーを 1 つずつ動かす。read は並列に、
// net と local は 1 件ずつ順に処理する（コアは同期処理のため、通信を待つ変更が手元の変更や読み取りを止めないよう、スレッドを分ける）。

import * as fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { type IpcContext, type Launch, READ_COMMANDS, Registry, dispatchSafeAsync, findProjectRoot, githubEnabledByEnv } from "../core/index.ts";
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
    switchFolder(dir) {
      post({ type: "switchFolder", dir });
    },
  },
};

// 調べるとき用: 環境変数 KUMIE_IPC_LOG にファイルを指定すると、呼び出しごとに列・コマンド名・成否・順番待ちの時間・
// 実行時間（ミリ秒）を追記する（引数は書かない）。待ち時間の原因の切り分けに使う
const logFile = process.env.KUMIE_IPC_LOG;
const lane = init.lane ?? "all";

async function handle(m: CallMessage, receivedAt: number): Promise<void> {
  const startedAt = Date.now();
  const result = await dispatchSafeAsync(ctx, m.cmd, m.args);
  if (logFile) {
    const done = Date.now();
    try {
      fs.appendFileSync(
        logFile,
        `${new Date(done).toISOString()} ${lane} ${m.cmd} ${result.ok ? "ok" : result.error.code} wait=${startedAt - receivedAt}ms run=${done - startedAt}ms\n`,
      );
    } catch {
      // 記録できなくても処理は続ける
    }
  }
  post({ type: "result", id: m.id, result });
}

// 変更系のコマンドは直列化して同じ列の git 操作を並べない（列をまたぐ排他はコアのロックが受け持つ）
let writeChain: Promise<void> = Promise.resolve();

port.on("message", (m: CallMessage) => {
  const receivedAt = Date.now();
  if (READ_COMMANDS.has(m.cmd)) {
    void handle(m, receivedAt);
    return;
  }
  writeChain = writeChain.then(() => handle(m, receivedAt));
});
