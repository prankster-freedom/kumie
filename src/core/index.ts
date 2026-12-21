// Kumie のコアエンジン（ARC-001）。CLI（src/cli）と VS Code 拡張（src/extension）の両方から使う唯一の実装。

export * from "./board.ts";
export * from "./branch.ts";
export * from "./context.ts";
export * from "./dashboard.ts";
export * from "./error.ts";
export * from "./formation.ts";
export * from "./github.ts";
export * from "./ipc.ts";
export * from "./kumie.ts";
export * from "./launch.ts";
export * from "./project.ts";
export * from "./registry.ts";
export * from "./remote-board.ts";
export { inferAgent, suggestAgent } from "./remote.ts";
export * from "./sparse.ts";
export * from "./types.ts";
export * from "./usage.ts";
export { parseTime } from "./util.ts";
export { validateName } from "./worktree.ts";

/**
 * 表示用の版の表記（`AGENTS.md` 1.9）。
 * リリースビルドでは CI がビルド時に `KUMIE_VERSION_OVERRIDE` へ `X.Y.Z (build id: <run_id>)` を渡す。
 * 指定がない（空を含む）ときはパッケージの版 `X.Y.Z`。
 */
export function versionLabel(packageVersion: string, buildOverride: string | undefined): string {
  const v = buildOverride?.trim();
  return v ? v : packageVersion;
}
