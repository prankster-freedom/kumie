// 人間向けの表示（ARC-002）。機械向けは `--json` を使う。

import { type BranchWork, type RemoteWork, type TreeInfo, type UsageList, type WorktreeInfo, estimateTokens, who } from "../core/index.ts";

/** 表示幅（全角文字は 2） */
function width(s: string): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    w += c >= 0x3000 && c <= 0xffff ? 2 : 1;
  }
  return w;
}

export function table(rows: string[][]): string {
  if (rows.length === 0) return "";
  const cols = (rows[0] as string[]).length;
  const widths = Array.from({ length: cols }, (_, i) => Math.max(0, ...rows.map((r) => width(r[i] ?? ""))));
  return rows
    .map((r) => r.map((c, i) => (i === r.length - 1 ? c : c + " ".repeat(Math.max(0, (widths[i] ?? 0) - width(c))))).join("  "))
    .join("\n");
}

const dash = (v: string | null | undefined): string => v ?? "-";

export function formatWorktrees(list: WorktreeInfo[]): string {
  if (list.length === 0) return "Worktree はまだありません。`kumie add <name>` で作成します。";
  const rows = [["NAME", "BRANCH", "ASSIGNEE", "STATUS", "CHANGES", "PUSH", "SPARSE", "TASK"]];
  for (const w of list) {
    const m = w.meta;
    rows.push([
      `${w.name}${w.error ? " (unreadable)" : w.missing ? " (missing)" : ""}`,
      w.branch ?? [...w.head].slice(0, 8).join(""),
      dash(m.assignee),
      dash(m.status),
      String(w.dirty),
      w.ahead === null ? "-" : String(w.ahead),
      w.sparse ? w.sparse.join(",") : "(all)",
      dash(m.task),
    ]);
  }
  return table(rows);
}

export function formatWorktree(w: WorktreeInfo): string {
  const m = w.meta;
  const push = w.ahead === null ? "(no upstream)" : `${w.ahead} ahead / ${w.behind ?? 0} behind ${w.upstream ?? ""}`;
  return [
    `name:      ${w.name}`,
    `path:      ${w.path}`,
    `branch:    ${w.branch ?? "(detached)"}`,
    `assignee:  ${dash(m.assignee)}`,
    `env:       ${dash(m.environment)}`,
    `status:    ${dash(m.status)}`,
    `task:      ${dash(m.task)}`,
    `note:      ${dash(m.note)}`,
    `changes:   ${w.dirty}`,
    `push:      ${push}`,
    `sparse:    ${w.sparse ? w.sparse.join(", ") : "(all)"}`,
    ...(w.error ? [`error:     ${w.error}`] : w.missing ? ["error:     folder is missing (remove it with `kumie remove`)"] : []),
  ].join("\n");
}

function human(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatTree(t: TreeInfo, depth: number): string {
  const sizeOf = (bytes: number, sized: number, files: number): string =>
    t.sizeSource === "none" || sized === 0 ? "-" : `${human(bytes)} ~${estimateTokens(bytes)} tok${sized < files ? "+" : ""}`;
  const r = t.rootFiles;
  const rows = [["DIR", "FILES", "SIZE / TOKENS"], ["(root files)", String(r.files), sizeOf(r.bytes, r.sizedFiles, r.files)]];
  for (const d of t.dirs) {
    const parts = d.path.split("/");
    const level = parts.length;
    if (level > depth) continue;
    rows.push([`${"  ".repeat(level - 1)}${parts[parts.length - 1]}/`, String(d.files), sizeOf(d.bytes, d.sizedFiles, d.files)]);
  }
  const src = t.sizeSource === "github" ? "GitHub API" : t.sizeSource === "local" ? "checked-out files only" : "unknown";
  return `${t.ref} (${t.commit.slice(0, 8)})  files: ${t.totalFiles}  size source: ${src}\n${table(rows)}`;
}

/** FR-060 の一覧 */
export function formatBranches(list: BranchWork[]): string {
  if (list.length === 0) return "Worktree に紐づいていないブランチはありません。";
  const rows = [["BRANCH", "WHERE", "AHEAD/BEHIND", "MERGED", "AGENT (推測)", "IN USE", "LAST COMMIT", "SUBJECT"]];
  for (const b of list) {
    const place = b.local && b.remote ? "local+remote" : b.local ? "local" : "remote";
    const ab = b.ahead !== null && b.behind !== null ? `+${b.ahead}/-${b.behind}` : "-";
    const users = b.usage.map(who);
    rows.push([b.branch, place, ab, b.merged ? "yes" : "no", dash(b.agent), users.length ? users.join(",") : "-", b.lastCommitAt, b.subject]);
  }
  return table(rows);
}

/** FR-036 の記録 */
export function formatUsage(u: UsageList): string {
  const me = u.me ? who(u.me) : "（user.name が未設定）";
  let text = `自分: ${me}\n`;
  const branches = Object.keys(u.branches);
  if (branches.length === 0) return `${text}使用中の記録はありません。`;
  const rows = [["BRANCH", "USER@HOST", "WORKTREE", "ASSIGNEE", "SINCE"]];
  for (const b of branches) {
    for (const r of u.branches[b] ?? []) rows.push([b, who(r), dash(r.worktree), dash(r.assignee), r.since]);
  }
  text += table(rows);
  return text;
}

export function formatRemote(list: RemoteWork[]): string {
  if (list.length === 0) return "Worktree に紐づいていないリモートブランチはありません。";
  const rows = [["BRANCH", "AGENT (推測)", "LAST COMMIT", "SUBJECT"]];
  for (const r of list) rows.push([r.branch, dash(r.agent), r.lastCommitAt, r.subject]);
  return table(rows);
}
