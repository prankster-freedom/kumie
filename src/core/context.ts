// 作業文脈ファイル（FR-032）。エージェントが最初に読むことを想定した Markdown。

import * as fs from "node:fs";
import * as path from "node:path";
import { type FormationMemberInfo, renderFormationContextSection } from "./formation.ts";
import { DEFAULT_BRANCH } from "./remote-board.ts";
import { CONTEXT_FILE, type Formation, type WorktreeMeta } from "./types.ts";

export interface ContextFormationInput {
  formation: Formation;
  role: string;
  members: FormationMemberInfo[];
}

export interface ContextInput {
  name: string;
  path: string;
  branch: string | null;
  sparse: string[] | null;
  meta: WorktreeMeta;
  taskUrl: string | null;
  boardDir: string;
  projectRoot: string;
  formation?: ContextFormationInput;
}

export interface WorktreeContext extends ContextInput {
  markdown: string;
}

function q(s: string): string {
  return /[\s"']/.test(s) ? `"${s.replaceAll('"', '\\"')}"` : s;
}

export function renderContext(c: ContextInput): string {
  const m = c.meta;
  const task = m.task === undefined ? "（未設定）" : c.taskUrl && c.taskUrl !== m.task ? `${m.task}（${c.taskUrl}）` : m.task;
  const scope: string[] = [];
  if (c.sparse) {
    scope.push("次のディレクトリだけがチェックアウトされている（Cone モードのスパースチェックアウト）。");
    scope.push("ルート直下と、これらの祖先ディレクトリの直下のファイルも見える。それ以外は意図的に除外している。");
    scope.push("除外された場所のファイルが必要なら、推測で作らず、ローカルホワイトボードか担当者に相談すること。");
    scope.push("");
    scope.push(...c.sparse.map((d) => `- \`${d}/\``));
  } else {
    scope.push("リポジトリ全体がチェックアウトされている。");
  }
  const note = m.note?.replaceAll("\r\n", " / ").replaceAll("\n", " / ");
  // 担当が未指定の Worktree からの追記は、投稿者名の指定が要る（FR-040）
  const author = m.assignee === undefined ? " --author <投稿者名>" : "";
  const formationLines = c.formation
    ? [...renderFormationContextSection(c.formation.formation, c.formation.role, c.formation.members), ""]
    : [];
  const out: string[] = [
    `# Kumie 作業文脈: ${c.name}`,
    "",
    "このファイルは Kumie が生成する（Git 管理外）。手で編集せず、`kumie assign` 等で更新する。",
    "",
    "## 割り当て",
    "",
    `- Worktree: \`${c.path}\``,
    `- ブランチ: \`${c.branch ?? "(detached)"}\``,
    `- 担当: ${m.assignee ?? "（未指定）"}`,
    `- 実行環境: ${m.environment ?? "local"}`,
    `- タスク: ${task}`,
    `- 状態: ${m.status ?? "（未設定）"}`,
    `- メモ: ${note ? note : "（なし）"}`,
    "",
    ...formationLines,
    "## 見えている範囲",
    "",
    ...scope,
    "",
    "## ホワイトボード",
    "",
    "単に「ボード（board）」と言われたら、読むときは両方を読む（`kumie board list`・`kumie board show <ファイル名>`）。書くときは、ローカルとリモートのどちらに書くかを指示した人に確認する。",
    "",
    `ローカルホワイトボード: この PC の全 Worktree 共通、Git 管理外。場所は \`${c.boardDir}\``,
    "",
    "- 一覧: `kumie local-board list`",
    "- 読む: `kumie local-board show <ファイル名>`",
    `- 追記: \`kumie local-board append <ファイル名> --text ${q("本文")}${author}\``,
    "",
    `リモートホワイトボード: origin の Orphan ブランチ \`${DEFAULT_BRANCH}\`。他の PC とも共有され、書くたびにコミットして push される。`,
    "",
    "- 一覧: `kumie remote-board list`",
    "- 読む: `kumie remote-board show <ファイル名>`",
    `- 追記: \`kumie remote-board append <ファイル名> --text ${q("本文")}${author}\``,
    "",
    "## 状態の申告",
    "",
    "この Worktree の中で実行すると、自分の割り当てが更新される。",
    "",
    '- 作業中: `kumie status set active --note "いまやっていること"`',
    "- 確認待ち: `kumie status set review`",
    '- 詰まった: `kumie status set blocked --note "理由"`',
    "",
  ];
  return out.join("\n");
}

export function writeContextFile(c: ContextInput): void {
  fs.writeFileSync(path.join(c.path, CONTEXT_FILE), renderContext(c));
}
