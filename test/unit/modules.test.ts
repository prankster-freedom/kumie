// コアの小さな関数の単体テスト（git やファイルを使わない）

import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultGitTimeoutMs, gitSubcommand, isLockError } from "../../src/core/git.ts";
import { claudeLink, exeFromCmd, parseApp } from "../../src/core/launch.ts";
import { isRejected, iso } from "../../src/core/remote-board.ts";
import { type UsageList, KumieError, others, versionLabel } from "../../src/core/index.ts";
import { lines } from "../../src/core/util.ts";
import { parseWorktreeList, validateName } from "../../src/core/worktree.ts";

test("git: ロックの競合の判定・サブコマンド別の既定タイムアウト・行の分割", () => {
  assert.ok(isLockError("fatal: Unable to create '/x/.git/index.lock': File exists."));
  assert.ok(isLockError("Another git process seems to be running in this repository"));
  assert.ok(!isLockError("fatal: not a git repository"));
  assert.equal(gitSubcommand(["-c", "core.quotepath=false", "log", "--oneline"]), "log");
  assert.equal(gitSubcommand(["fetch", "--prune", "origin"]), "fetch");
  assert.equal(defaultGitTimeoutMs(["fetch", "origin"]), 30_000);
  assert.equal(defaultGitTimeoutMs(["push", "origin", "main"]), 30_000);
  assert.equal(defaultGitTimeoutMs(["clone", "--bare", "https://example.com/a.git"]), 180_000);
  assert.equal(defaultGitTimeoutMs(["status"]), 60_000);
  assert.deepEqual(lines("a\r\n\nb\n"), ["a", "b"]);
});

test("launch: リンクのエンコード・ツール名・VS Code 型のバッチからの本体の割り出し", () => {
  assert.equal(claudeLink("C:\\a b\\日"), "claude://code/new?folder=C%3A%5Ca%20b%5C%E6%97%A5");
  assert.equal(parseApp("vscode"), "vscode");
  assert.throws(() => parseApp("emacs"), KumieError);
  const text = '@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0..\\Code - Insiders.exe" "%~dp0..\\resources\\app\\out\\cli.js" %*\r\n';
  assert.equal(exeFromCmd("Z:\\no\\such\\bin\\code-insiders.cmd", text), "Z:\\no\\such\\Code - Insiders.exe");
  assert.equal(exeFromCmd("Z:\\bin\\x.cmd", '"%~dp0..\\resources\\cli.js" %*'), undefined);
});

test("版の表記はビルド時の指定を優先する", () => {
  assert.equal(versionLabel("0.1.0", "0.1.0 (build id: 1)"), "0.1.0 (build id: 1)");
  assert.equal(versionLabel("0.1.0", "  "), "0.1.0");
  assert.equal(versionLabel("0.1.0", undefined), "0.1.0");
});

test("remote-board: push の拒否の判定と UTC への正規化", () => {
  assert.ok(isRejected(" ! [rejected]        abc -> remote-board (fetch first)"));
  assert.ok(isRejected("error: failed to push some refs\nhint: non-fast-forward"));
  assert.ok(!isRejected("fatal: could not read from remote repository"));
  assert.equal(iso("2026-12-05T10:00:00+09:00"), "2026-12-05T01:00:00.000Z");
  assert.equal(iso(""), "");
});

test("usage: 自分以外の使用者", () => {
  const rec = (user: string, host: string) => ({ user, host, since: "x" });
  const list: UsageList = { exists: true, me: { user: "a", host: "pc1" }, branches: { b: [rec("a", "pc1"), rec("a", "pc2"), rec("c", "pc1")] } };
  assert.deepEqual(others(list, "b"), ["a@pc2", "c@pc1"]);
  assert.deepEqual(others(list, "none"), []);
});

test("worktree: porcelain の一覧の解釈と、予約名・不正な名前の拒否", () => {
  const text =
    "worktree /p/.bare\nbare\n\nworktree /p/worktrees/a\nHEAD abc\nbranch refs/heads/feat/x\n\nworktree /p/worktrees/b\nHEAD def\ndetached\nprunable gitdir file points to non-existent location\n";
  const list = parseWorktreeList(text);
  assert.equal(list.length, 2);
  assert.equal(list[0]?.branch, "feat/x");
  assert.equal(list[0]?.head, "abc");
  assert.ok(list[1]?.missing);
  assert.equal(list[1]?.branch, null);
  for (const bad of ["../evil", "-x", "a b", "x.lock", "CON", "nul.txt", "com1", "a.", ""]) assert.throws(() => validateName(bad), KumieError, bad);
  for (const good of ["wt-web", "a.b_c-1", "com0", "console"]) validateName(good);
});
