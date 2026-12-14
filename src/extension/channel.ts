// VS Code 拡張のチャネル（正式版 / Canary）判定（release スキルの vscode-publishing.md 1 章）。
// 拡張ホスト（vscode モジュール）に依存しない純粋関数として切り出し、単体テスト可能に保つ。

const CANARY_SUFFIX = "-canary";

/**
 * Canary 拡張が正式版拡張と同時に有効になっていないか調べるための相手側拡張 ID を返す。
 * 末尾が `-canary` のときはそれを除いた正式版 ID（例: `miyabitones.kumie`）を返し、
 * 正式版自身や `-canary` 以外の ID のときは `null` を返す。
 */
export function conflictingExtensionId(extensionId: string): string | null {
  const id = extensionId.trim();
  if (!id.endsWith(CANARY_SUFFIX) || id.length <= CANARY_SUFFIX.length) return null;
  const formal = id.slice(0, -CANARY_SUFFIX.length);
  return formal.endsWith(".") ? null : formal;
}
