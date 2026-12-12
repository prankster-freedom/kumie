// 拡張の本体（拡張ホストのメインスレッド）とワーカーの間のメッセージ（ARC-004）。
//
// コアは同期処理で git を呼ぶため、拡張ホストを止めないようにワーカースレッドで動かす。外部ツール・フォルダを開く処理は
// VS Code の API が要るため、ワーカーは開く対象（Launch）をメインスレッドへ送り、メインスレッドが開く。

import type { App, CommandLane, IpcResult, Launch } from "../core/index.ts";

/** ワーカーの起動時に渡す値 */
export interface WorkerInit {
  /** 拡張が動いているエディタ（このエディタで開くときは PATH のコマンドを使わない） */
  hostApp: App | undefined;
  /** 最初に開くプロジェクトのルート */
  initialRoot: string | undefined;
  version: string;
  /** このワーカーが受け持つ列（ログの表示用。省けば全部） */
  lane?: CommandLane;
}

/** メインスレッド → ワーカー */
export interface CallMessage {
  id: number;
  cmd: string;
  args: unknown;
}

/** ワーカー → メインスレッド */
export type WorkerMessage =
  | { type: "result"; id: number; result: IpcResult }
  | { type: "open"; launch: Launch }
  | { type: "reveal"; dir: string }
  | { type: "switchFolder"; dir: string };
