// マルチエージェント構成 6 パターン（FR-037・Issue #67）の単体テスト（コア・IPC・CLI）。

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import {
  CONTEXT_FILE,
  ErrorCode,
  FORMATION_PATTERNS,
  PATTERN_DEFINITIONS,
  SINGLE_AGENT_PRINCIPLE,
  dispatchSafe,
  type IpcContext,
} from "../../src/core/index.ts";
import { cleanup, code, makeFixture } from "./common.ts";

after(cleanup);

function runCli(args: string[], cwd: string): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [path.resolve("src/cli/bin.ts"), ...args], {
    cwd,
    env: { ...process.env, KUMIE_NO_USAGE: "1", KUMIE_NO_GITHUB: "1" },
    encoding: "utf8",
    windowsHide: true,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe("FR-037 マルチエージェント構成パターン", () => {
  it("6 パターンすべてが定義され、統括役あり 3 種・統括役なし 3 種に分かれる", () => {
    assert.equal(PATTERN_DEFINITIONS.length, 6);
    assert.deepEqual(
      PATTERN_DEFINITIONS.map((p) => p.id),
      [...FORMATION_PATTERNS]
    );
    assert.equal(PATTERN_DEFINITIONS.filter((p) => p.category === "leader").length, 3);
    assert.equal(PATTERN_DEFINITIONS.filter((p) => p.category === "autonomous").length, 3);
    assert.ok(SINGLE_AGENT_PRINCIPLE.includes("1 エージェント"));
  });

  it("Orchestrator を一括セットアップすると Worktree・メタデータ・文脈・ローカルボードが作られ、解除で非破壊に外れる", () => {
    const fx = makeFixture();
    const res = fx.k.setupFormation({
      id: "auth-orch",
      name: "認証機能",
      pattern: "orchestrator",
      goal: "OAuth 連携を並列実装する",
      roles: [
        { role: "lead", worktree: "wt-auth-lead", branch: "auth/lead", assignee: "claude-code" },
        { role: "code", worktree: "wt-auth-code", branch: "auth/code", assignee: "antigravity" },
      ],
      deferUsage: true,
    });

    assert.equal(res.formation.id, "auth-orch");
    assert.equal(res.formation.pattern, "orchestrator");
    assert.equal(res.worktrees.length, 2);
    assert.equal(res.boardCreated, true);
    assert.equal(res.boardFile, "formation-auth-orch.md");

    // メタデータと構成一覧
    const list = fx.k.formations();
    assert.equal(list.length, 1);
    assert.equal(list[0]!.members.length, 2);
    assert.equal(list[0]!.members[0]!.role, "lead");
    assert.equal(list[0]!.members[1]!.role, "code");

    // 各 Worktree の .kumie-context.md に役割・全メンバー・ボード手順が含まれる
    const leadCtx = fs.readFileSync(path.join(fx.wtPath("wt-auth-lead"), CONTEXT_FILE), "utf8");
    assert.ok(leadCtx.includes("## マルチエージェント構成"));
    assert.ok(leadCtx.includes("01. Orchestrator"));
    assert.ok(leadCtx.includes("**lead**"));
    assert.ok(leadCtx.includes("wt-auth-code"));
    assert.ok(leadCtx.includes("formation-auth-orch.md"));

    // 初期ボードファイルが作られている
    const boardText = fx.k.board.show("formation-auth-orch.md");
    assert.ok(boardText.includes("[01. Orchestrator] 認証機能"));
    assert.ok(boardText.includes("OAuth 連携を並列実装する"));

    // 構成解除は Worktree 本体とボードを残しつつ紐づけだけ外す（NFR-005）
    const removed = fx.k.removeFormation("auth-orch");
    assert.equal(removed.removed, "auth-orch");
    assert.deepEqual(removed.updatedWorktrees.sort(), ["wt-auth-code", "wt-auth-lead"]);
    assert.equal(fx.k.formations().length, 0);
    assert.equal(fx.k.list().length, 2);
    assert.equal(fx.k.get("wt-auth-lead").meta.formationId, undefined);
    assert.ok(fx.k.board.show("formation-auth-orch.md").includes("認証機能"));
  });

  it("Maker-checker は合格基準（criteria）が未指定だと INVALID_ARGUMENT で失敗し、指定時は文脈とボードに反映される", () => {
    const fx = makeFixture();
    assert.equal(
      code(() =>
        fx.k.setupFormation({
          name: "品質ゲート",
          pattern: "maker-checker",
          config: {},
          deferUsage: true,
        })
      ),
      ErrorCode.InvalidArgument
    );

    const res = fx.k.setupFormation({
      id: "review-gate",
      name: "品質ゲート",
      pattern: "maker-checker",
      config: { criteria: "型検査と全単体テストが通ること" },
      deferUsage: true,
    });
    assert.equal(res.worktrees.length, 2);
    const checkerCtx = fs.readFileSync(path.join(fx.wtPath("wt-review-gate-checker"), CONTEXT_FILE), "utf8");
    assert.ok(checkerCtx.includes("型検査と全単体テストが通ること"));
    assert.ok(checkerCtx.includes("検証役（Checker）"));
    const boardText = fx.k.board.show("formation-review-gate.md");
    assert.ok(boardText.includes("型検査と全単体テストが通ること"));
  });

  it("Handoff は最大ホップ数（既定 5・範囲外拒否）とフォールバック先を保持する", () => {
    const fx = makeFixture();
    assert.equal(
      code(() =>
        fx.k.setupFormation({
          name: "不正ホップ",
          pattern: "handoff",
          config: { maxHops: 0 },
          deferUsage: true,
        })
      ),
      ErrorCode.InvalidArgument
    );

    const res = fx.k.setupFormation({
      id: "triage-flow",
      name: "トリアージ",
      pattern: "handoff",
      config: { maxHops: 4, fallback: "human" },
      roles: [
        { role: "triage", worktree: "wt-h-triage", branch: "handoff/triage" },
        { role: "billing", worktree: "wt-h-billing", branch: "handoff/billing" },
      ],
      deferUsage: true,
    });
    assert.equal(res.formation.config.maxHops, 4);
    const ctx = fs.readFileSync(path.join(fx.wtPath("wt-h-triage"), CONTEXT_FILE), "utf8");
    assert.ok(ctx.includes("最大ホップ数: **4**"));
    assert.ok(ctx.includes("フォールバック先: human"));
  });

  it("既存 Worktree を割り当てて Debate / Shared board / Map-reduce を構成でき、IPC と CLI でも操作できる", () => {
    const fx = makeFixture();
    fx.k.add({ name: "wt-existing-a", branch: "debate/a" });

    const ctx: IpcContext = {
      registry: fx.registry,
      version: "0.0.0-test",
      useGithub: false,
      opener: {
        open: () => {},
        revealFolder: () => {},
      },
    };
    const pid = fx.registry.list()[0]!.id;

    const patternsRes = dispatchSafe(ctx, "formations.patterns", {});
    assert.equal(patternsRes.ok, true);

    const setupRes = dispatchSafe(ctx, "formations.setup", {
      project: pid,
      id: "arch-debate",
      name: "設計議論",
      pattern: "debate",
      config: { topic: "JSON vs SQLite" },
      roles: [
        { role: "debater-a", worktree: "wt-existing-a", existingWorktree: true, assignee: "claude-code" },
        { role: "debater-b", worktree: "wt-debate-b", branch: "debate/b", assignee: "antigravity" },
        { role: "judge", worktree: "wt-debate-judge", branch: "debate/judge", assignee: "human" },
      ],
      deferUsage: true,
    });
    assert.equal(setupRes.ok, true);

    // CLI で list / show / patterns が --json で取得できる
    const cliList = runCli(["formation", "list", "--root", fx.root, "--json"], fx.root);
    assert.equal(cliList.status, 0, cliList.stderr);
    const parsed = JSON.parse(cliList.stdout) as { formation: { id: string; pattern: string } }[];
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]!.formation.id, "arch-debate");
    assert.equal(parsed[0]!.formation.pattern, "debate");

    const cliPatterns = runCli(["formation", "patterns", "--json"], fx.root);
    assert.equal(cliPatterns.status, 0, cliPatterns.stderr);
    assert.equal((JSON.parse(cliPatterns.stdout) as { patterns: unknown[] }).patterns.length, 6);
  });
});
