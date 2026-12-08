// tools/check-ci-changes.cjs の単体テスト

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const mod = require("../../tools/check-ci-changes.cjs") as {
  isDocPath: (filePath: string) => boolean;
  isCheckRunsAllPassed: (checkRuns: unknown) => boolean;
  evaluateTest: (opts: {
    base?: string;
    head?: string;
    before?: string;
    repo?: string;
    token?: string;
  }) => Promise<{ test: boolean; reason: string }>;
};

test("check-ci-changes: ドキュメント対象パスの判定（workflows は除外しない）", () => {
  for (const p of [
    "doc/1.SRS.md",
    "doc/2.ARCHITECTURE.md",
    ".claude/skills/branch-strategy/SKILL.md",
    ".agent/rules/agents.md",
    ".github/dependabot.yml",
    ".github/ISSUE_TEMPLATE/bug_report.md",
    "README.md",
    "release-notes.en.md",
    "AGENTS.repo.md",
  ]) {
    assert.equal(mod.isDocPath(p), true, `${p} should be treated as doc`);
  }

  for (const p of [
    ".github/workflows/ci.yml",
    ".github/workflows/release.yml",
    "src/core/git.ts",
    "ui/src/App.tsx",
    "tools/check-ci-changes.cjs",
    "package.json",
    "package-lock.json",
    "test/unit/core.test.ts",
    "bin/kumie.cmd",
  ]) {
    assert.equal(mod.isDocPath(p), false, `${p} should NOT be treated as doc`);
  }
});

test("check-ci-changes: 直前コミットの check-runs 判定", () => {
  assert.equal(mod.isCheckRunsAllPassed([{ name: "test", status: "completed", conclusion: "success" }]), true);
  assert.equal(mod.isCheckRunsAllPassed([{ name: "test", status: "completed", conclusion: "failure" }]), false);
  assert.equal(mod.isCheckRunsAllPassed([{ name: "test", status: "in_progress", conclusion: null }]), false);
  assert.equal(mod.isCheckRunsAllPassed([{ name: "lint", status: "completed", conclusion: "success" }]), false);
  assert.equal(mod.isCheckRunsAllPassed([]), false);
  assert.equal(mod.isCheckRunsAllPassed(null), false);
});

test("check-ci-changes: BASE または HEAD 未指定時は安全側（test=true）に倒す", async () => {
  const res = await mod.evaluateTest({ base: "", head: "" });
  assert.equal(res.test, true);
  assert.equal(res.reason, "missing-base-or-head");
});
