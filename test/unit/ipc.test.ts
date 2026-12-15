// テスト仕様: doc/4.test_spec/cli-ipc.md の TC-IPC-*（UI と同じ形でコマンドを呼ぶ）

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, test } from "node:test";
import { COMMANDS, ErrorCode, type IpcContext, KumieError, type Launch, commandLane, dispatch, dispatchSafe, dispatchSafeAsync } from "../../src/core/index.ts";
import { webviewCsp, webviewHtml } from "../../src/extension/webview-html.ts";
import { type Fixture, MAIN_FILES, cleanup, makeFixture, sh } from "./common.ts";

after(cleanup);

type J = Record<string, unknown> & { [k: string]: unknown };

function ctx(f: Fixture, opened: Launch[] = []): IpcContext {
  return {
    registry: f.registry,
    initialRoot: f.root,
    version: "9.9.9-test",
    useGithub: false,
    opener: {
      open(l) {
        opened.push(l);
      },
      revealFolder() {},
    },
  };
}

// IPC の結果は JSON で UI に渡すため、JSON にした形で比べる
function call(c: IpcContext, cmd: string, args: unknown = {}): any {
  const r = dispatchSafe(c, cmd, args);
  if (!r.ok) assert.fail(`${cmd}: ${JSON.stringify(r.error)}`);
  return r.value;
}

function fail(c: IpcContext, cmd: string, args: unknown = {}): KumieError {
  try {
    dispatch(c, cmd, args);
  } catch (e) {
    assert.ok(e instanceof KumieError, String(e));
    return e;
  }
  assert.fail(`${cmd} はエラーになるはず`);
}

test("TC-IPC-001 未知のコマンド・型の誤り・引数の欠落と app.info", () => {
  const f = makeFixture();
  const c = ctx(f);
  assert.equal(fail(c, "nope").code, ErrorCode.InvalidArgument);
  assert.equal(fail(c, "worktrees.list", { project: "one" }).code, ErrorCode.InvalidArgument);
  assert.equal(fail(c, "worktrees.assign", { project: 1, name: "x", meta: { status: 3 } }).code, ErrorCode.InvalidArgument);
  assert.equal(fail(c, "worktrees.add", { project: 1 }).code, ErrorCode.InvalidArgument);
  assert.deepEqual(call(c, "app.info", null), { version: "9.9.9-test", initialProject: 1 });
  const r = dispatchSafe(c, "nope", {});
  assert.ok(!r.ok);
  assert.equal(r.error.code, "INVALID_ARGUMENT");
  assert.ok(r.error.message.includes("nope"));
  // 一覧に載せたコマンドは、すべて振り分けがある（未知のコマンドとして拒否されない）
  for (const cmd of COMMANDS) {
    try {
      dispatch(c, cmd, {});
    } catch (e) {
      assert.ok(!(e instanceof Error && e.message.includes("不明なコマンド")), cmd);
    }
  }
});

test("TC-IPC-002 Worktree の一連の操作", () => {
  const f = makeFixture();
  const c = ctx(f);
  const wt = call(c, "worktrees.add", { project: 1, name: "wt-ui", sparse: ["apps/web"], meta: { assignee: "antigravity", task: "#3" } });
  assert.deepEqual(wt.sparse, ["apps/web"]);
  assert.equal(wt.meta.assignee, "antigravity");
  assert.equal(wt.meta.status, "active");
  const list = call(c, "worktrees.list", { project: 1 });
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "wt-ui");
  const assigned = call(c, "worktrees.assign", { project: 1, name: "wt-ui", meta: { status: "review", note: "見て" } });
  assert.equal(assigned.meta.status, "review");
  assert.equal(assigned.meta.assignee, "antigravity");
  assert.equal(fail(c, "worktrees.assign", { project: 1, name: "wt-ui", meta: { status: "done" } }).code, ErrorCode.InvalidArgument);
  const sp = call(c, "worktrees.sparse", { project: 1, name: "wt-ui", dirs: ["apps/web", "docs"] });
  assert.deepEqual(sp.sparse, ["apps/web", "docs"]);
  const ctxv = call(c, "worktrees.context", { project: 1, name: "wt-ui" });
  assert.ok(ctxv.markdown.includes("`docs/`"));
  assert.equal(ctxv.meta.note, "見て");
  const tree = call(c, "tree", { project: 1, worktree: "wt-ui" });
  assert.equal(tree.sizeSource, "local");
  assert.equal(tree.totalFiles, MAIN_FILES.length);
  assert.equal(call(c, "tree", { project: 1, ref: "origin/main" }).ref, "origin/main");
  assert.equal(fail(c, "worktrees.add", { project: 1, name: "wt-ui" }).code, ErrorCode.AlreadyExists);
  assert.deepEqual(call(c, "worktrees.remove", { project: 1, name: "wt-ui" }), { removed: "wt-ui" });
  assert.equal(call(c, "worktrees.list", { project: 1 }).length, 0);
});

test("TC-IPC-003 保護（対象外の未コミット変更・未コミット変更のある Worktree）", () => {
  const f = makeFixture();
  const c = ctx(f);
  call(c, "worktrees.add", { project: 1, name: "wt-p", sparse: ["apps/web", "docs"] });
  fs.writeFileSync(path.join(f.wtPath("wt-p"), "docs", "guide.md"), "edited\n");
  const r = dispatchSafe(c, "worktrees.sparse", { project: 1, name: "wt-p", dirs: ["apps/web"] });
  assert.ok(!r.ok);
  assert.equal(r.error.code, ErrorCode.DirtyPaths);
  assert.deepEqual(r.error.details, { paths: ["docs/guide.md"] });
  assert.equal(fail(c, "worktrees.remove", { project: 1, name: "wt-p" }).code, ErrorCode.DirtyWorktree);
  assert.ok(fs.existsSync(f.wtPath("wt-p")));
  call(c, "worktrees.remove", { project: 1, name: "wt-p", force: true });
  assert.ok(!fs.existsSync(f.wtPath("wt-p")));
});

test("TC-IPC-004 ホワイトボードの追記・閲覧と外を指す名前", () => {
  const f = makeFixture();
  const c = ctx(f);
  call(c, "localBoard.post", { project: 1, file: "plan.md", text: "# Plan\n" });
  const e = call(c, "localBoard.append", { project: 1, file: "plan.md", text: "UI から追記", author: "human @ ui" });
  assert.equal(e.name, "plan.md");
  const text: string = call(c, "localBoard.show", { project: 1, file: "plan.md" }).text;
  assert.ok(text.startsWith("# Plan\n\n## "));
  assert.ok(text.includes(" — human @ ui\n\nUI から追記\n"));
  assert.equal(call(c, "localBoard.list", { project: 1 })[0].name, "plan.md");
  for (const bad of ["../x.md", "C:/x", "/etc/passwd"]) {
    assert.equal(fail(c, "localBoard.show", { project: 1, file: bad }).code, ErrorCode.InvalidArgument, bad);
  }
});

test("TC-IPC-008 リモートホワイトボードの作成・追記・一覧・閲覧", () => {
  const f = makeFixture();
  const c = ctx(f);
  assert.deepEqual(call(c, "remoteBoard.list", { project: 1 }), { branch: "remote-board", exists: false, entries: [] });
  call(c, "remoteBoard.post", { project: 1, file: "plan.md", text: "# Plan\n" });
  const e = call(c, "remoteBoard.append", { project: 1, file: "plan.md", text: "UI から追記" });
  assert.equal(e.name, "plan.md");
  assert.ok(!("size" in e), "サイズは持たない");
  const shown = call(c, "remoteBoard.show", { project: 1, file: "plan.md" });
  assert.equal(shown.branch, "remote-board");
  assert.ok(shown.text.includes(" — human\n\nUI から追記\n"), "投稿者の指定がなければ人間");
  const list = call(c, "remoteBoard.list", { project: 1 });
  assert.equal(list.exists, true);
  assert.equal(list.entries[0].name, "plan.md");
  assert.equal(sh(f.src, ["show", "remote-board:plan.md"]), shown.text.trimEnd());
  // 別の Orphan ブランチを指定でき、Orphan でないブランチは拒否する
  assert.ok(call(c, "remoteBoard.show", { project: 1, branch: "agent-board", file: "notes.md" }).text.includes("hello from orphan"));
  assert.equal(fail(c, "remoteBoard.append", { project: 1, branch: "feature/plain", file: "x.md", text: "x" }).code, ErrorCode.InvalidArgument);
  assert.equal(fail(c, "remoteBoard.show", { project: 1, file: "../x" }).code, ErrorCode.InvalidArgument);
  // 削除できる（存在しないファイル・不正なパスはエラー）
  assert.deepEqual(call(c, "remoteBoard.delete", { project: 1, file: "plan.md" }), { branch: "remote-board", deleted: "plan.md" });
  assert.deepEqual(call(c, "remoteBoard.list", { project: 1 }).entries, []);
  assert.equal(fail(c, "remoteBoard.delete", { project: 1, file: "plan.md" }).code, ErrorCode.NotFound);
  assert.equal(fail(c, "remoteBoard.delete", { project: 1, file: ".kumie/branch-usage.json" }).code, ErrorCode.InvalidArgument);
  call(c, "remoteBoard.post", { project: 1, branch: "agent-board", file: "tmp.md", text: "tmp\n" });
  assert.deepEqual(call(c, "remoteBoard.delete", { project: 1, branch: "agent-board", file: "tmp.md" }), { branch: "agent-board", deleted: "tmp.md" });
});

test("TC-IPC-007 フォルダのないホワイトボードを開いても作らない", () => {
  const f = makeFixture();
  const c = ctx(f);
  const dir = path.join(f.root, ".shared-board");
  fs.rmSync(dir, { recursive: true });
  const e = fail(c, "localBoard.open", { project: 1 });
  assert.equal(e.code, ErrorCode.NotFound);
  assert.ok(e.message.includes("未作成"), e.message);
  assert.ok(!fs.existsSync(dir));
});

test("TC-IPC-005 参照系のコマンドと、存在しないプロジェクト", () => {
  const f = makeFixture();
  const c = ctx(f);
  const pairs = (call(c, "remote", { project: 1 }) as J[]).map((r) => [r.branch, r.agent]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  assert.deepEqual(pairs, [
    ["claude/fix-login", "claude-code"],
    ["copilot/add-tests", "copilot"],
    ["feature/plain", null],
  ]);
  assert.equal(call(c, "orphans.list", { project: 1 })[0].branch, "agent-board");
  assert.deepEqual([...call(c, "orphans.files", { project: 1, branch: "agent-board" })].sort(), ["logs/day1.txt", "notes.md"]);
  assert.ok(call(c, "orphans.show", { project: 1, branch: "agent-board", path: "notes.md" }).text.includes("hello from orphan"));
  const info = call(c, "project.info", { project: 1 });
  assert.equal(info.root, f.root);
  assert.equal(info.defaultBranch, "main");
  assert.equal(info.boardDir, path.join(f.root, ".shared-board"));
  assert.ok(call(c, "branches", { project: 1 }).remote.includes("claude/fix-login"));
  assert.equal(call(c, "projects.list").length, 1);
  assert.equal(fail(c, "worktrees.list", { project: 9 }).code, ErrorCode.NotFound);
  assert.equal(fail(c, "orphans.files", { project: 1, branch: "feature/plain" }).code, ErrorCode.NotFound);
  assert.equal(fail(c, "worktrees.context", { project: 1, name: "nope" }).code, ErrorCode.NotFound);
});

test("TC-IPC-009 ブランチ・使用中の記録・外部ツールで開く", () => {
  const f = makeFixture();
  const opened: Launch[] = [];
  const c = ctx(f, opened);
  const bare = path.join(f.root, ".bare");
  // 作成で使用中を記録する（失敗していなければ usageWarning はない）
  const wt = call(c, "worktrees.add", { project: 1, name: "wt-login", branch: "claude/fix-login" });
  assert.ok(!("usageWarning" in wt), JSON.stringify(wt));
  const usage = call(c, "usage.list", { project: 1 });
  assert.equal(usage.exists, true);
  assert.equal(usage.me.user, "Kumie Test");
  assert.equal(usage.branches["claude/fix-login"][0].worktree, "wt-login");
  assert.ok(!("claude/fix-login" in call(c, "usage.release", { project: 1, branch: "claude/fix-login" }).branches));
  assert.equal(call(c, "usage.use", { project: 1, branch: "feature/plain" }).branches["feature/plain"][0].user, "Kumie Test");
  const prevAuthor = process.env.GIT_AUTHOR_NAME;
  try {
    process.env.GIT_AUTHOR_NAME = "Other";
    call(c, "usage.use", { project: 1, branch: "feature/plain" });
  } finally {
    if (prevAuthor === undefined) delete process.env.GIT_AUTHOR_NAME;
    else process.env.GIT_AUTHOR_NAME = prevAuthor;
  }
  assert.equal(call(c, "usage.list", { project: 1 }).branches["feature/plain"].length, 2);
  const taken = call(c, "usage.use", { project: 1, branch: "feature/plain", takeover: true });
  assert.deepEqual(
    taken.branches["feature/plain"].map((r: { user: string }) => r.user),
    ["Kumie Test"],
  );
  // 一覧は使用中の記録を含む
  sh(bare, ["branch", "feature/plain", "refs/remotes/origin/feature/plain"]);
  const list = call(c, "branches.list", { project: 1 }) as J[];
  const plain = list.find((b) => b.branch === "feature/plain") as any;
  assert.deepEqual([plain.local, plain.remote, plain.ahead], [true, true, 0]);
  assert.equal(plain.usage[0].user, "Kumie Test");
  assert.ok(!list.some((b) => b.branch === "claude/fix-login"), "チェックアウト中");
  // pull と delete
  assert.equal(call(c, "branches.pull", { project: 1, branch: "feature/plain" }).updated, false);
  assert.equal(fail(c, "branches.pull", { project: 1, branch: "copilot/add-tests" }).code, ErrorCode.NotFound);
  const e = fail(c, "branches.delete", { project: 1, branch: "feature/plain", remote: true });
  assert.equal(e.code, ErrorCode.UnmergedBranch);
  assert.equal((e.details as { reasons: unknown[] }).reasons.length, 1);
  assert.deepEqual(call(c, "branches.delete", { project: 1, branch: "feature/plain", local: true }), { deleted: "feature/plain", local: true, remote: false });
  assert.equal(fail(c, "branches.delete", { project: 1, branch: "main" }).code, ErrorCode.InvalidArgument);
  // open: 不正なツールは INVALID_ARGUMENT、存在しない Worktree は NOT_FOUND。開く処理はホスト（opener）に渡す
  assert.equal(fail(c, "worktrees.open", { project: 1, name: "wt-login", app: "emacs" }).code, ErrorCode.InvalidArgument);
  assert.equal(fail(c, "worktrees.open", { project: 1, name: "nope", app: "vscode" }).code, ErrorCode.NotFound);
  const r = call(c, "worktrees.open", { project: 1, name: "wt-login", app: "claude" });
  assert.equal(r.app, "claude");
  assert.ok(String(r.target).startsWith("claude://code/new?folder="));
  assert.equal(opened.length, 1);
  // ツールを省くと、ホストのエディタで開く（カードのダブルクリック）。`newWindow` の既定は新しいウィンドウ
  assert.equal(fail(c, "worktrees.open", { project: 1, name: "wt-login" }).code, ErrorCode.Unsupported, "ホストのエディタがない");
  const hosted: Launch[] = [];
  const hc: IpcContext = {
    ...c,
    opener: {
      hostApp: "vscode",
      plan: (app, folder, newWindow) => ({ kind: "host", app, folder, newWindow }),
      open(l) {
        hosted.push(l);
      },
      revealFolder() {},
    },
  };
  assert.deepEqual(call(hc, "worktrees.open", { project: 1, name: "wt-login", newWindow: false }), { app: "vscode", target: "vscode.openFolder" });
  call(hc, "worktrees.open", { project: 1, name: "wt-login" });
  assert.deepEqual(
    hosted.map((l) => l.kind === "host" && l.newWindow),
    [false, true],
  );
  assert.equal(fail(hc, "worktrees.open", { project: 1, name: "wt-login", newWindow: "yes" }).code, ErrorCode.InvalidArgument);
  // プロジェクト切り替え（switchFolder の呼び出しと存在しないプロジェクトの拒否）
  const switched: string[] = [];
  const sc: IpcContext = {
    ...c,
    opener: { ...c.opener, switchFolder: (dir) => switched.push(dir) },
  };
  assert.deepEqual(call(sc, "projects.open", { project: 1 }), { ok: true, root: f.root });
  assert.deepEqual(switched, [f.root]);
  assert.equal(fail(sc, "projects.open", { project: 999 }).code, ErrorCode.NotFound);
  // 削除で自分の記録を消す
  call(c, "usage.use", { project: 1, branch: "claude/fix-login" });
  const removed = call(c, "worktrees.remove", { project: 1, name: "wt-login" });
  assert.ok(!("usageWarning" in removed), JSON.stringify(removed));
  assert.ok(!("claude/fix-login" in call(c, "usage.list", { project: 1 }).branches));
});

test("TC-IPC-010 使用中の記録の後回し・変化の目印・実行の列", () => {
  const f = makeFixture();
  const c = ctx(f);
  const bare = path.join(f.root, ".bare");
  const stamp = () => call(c, "dashboard.stamp", { project: 1 }).stamp as string;

  // deferUsage: 作成は記録を待たずに返し、記録が要るブランチを示す（記録はまだない）
  const s0 = stamp();
  const wt = call(c, "worktrees.add", { project: 1, name: "wt-login", branch: "claude/fix-login", deferUsage: true });
  assert.equal(wt.usagePending, "claude/fix-login");
  assert.ok(!("claude/fix-login" in call(c, "usage.list", { project: 1 }).branches), "記録はまだしない");
  call(c, "usage.use", { project: 1, branch: "claude/fix-login" });
  // 目印: 作成（登録・メタデータ）で変わり、何もしなければ変わらない
  const s1 = stamp();
  assert.notEqual(s1, s0);
  assert.equal(stamp(), s1);
  // Kumie の外でフォルダを消すと変わる
  fs.rmSync(wt.path, { recursive: true, force: true });
  const s2 = stamp();
  assert.notEqual(s2, s1);
  // ブランチを作ると変わる
  sh(bare, ["branch", "feature/stamp", "refs/remotes/origin/feature/plain"]);
  assert.notEqual(stamp(), s2);
  // deferUsage の削除: 解除が要るブランチを示す。フォルダのない Worktree も片付く
  assert.deepEqual(call(c, "worktrees.remove", { project: 1, name: "wt-login", deferUsage: true }), { removed: "wt-login", usagePending: "claude/fix-login" });
  assert.ok("claude/fix-login" in call(c, "usage.list", { project: 1 }).branches, "解除はまだしない");

  // 実行の列: 読み取りは read、通信を伴う変更は net、手元の変更は local
  assert.deepEqual(
    ["worktrees.list", "dashboard.stamp", "fetch", "usage.use", "remoteBoard.post", "remoteBoard.delete", "worktrees.add", "worktrees.assign", "localBoard.post"].map(commandLane),
    ["read", "read", "net", "net", "net", "net", "local", "local", "local"],
  );
  for (const cmd of COMMANDS) assert.ok(["read", "net", "local"].includes(commandLane(cmd)));
});

test("TC-IPC-011 リモートホワイトボードの読み取りは非同期の取得で、書き込みと同じ内容を返す", async () => {
  const f = makeFixture();
  const c = ctx(f);
  call(c, "remoteBoard.post", { project: 1, branch: "remote-board", file: "notes/a.md", text: "hello\n" });
  const listed = await dispatchSafeAsync(c, "remoteBoard.list", { project: 1, branch: "remote-board", fetch: true });
  assert.ok(listed.ok, JSON.stringify(listed));
  assert.ok((listed.value as { entries: { name: string }[] }).entries.some((e) => e.name === "notes/a.md"));
  const shown = await dispatchSafeAsync(c, "remoteBoard.show", { project: 1, branch: "remote-board", file: "notes/a.md", fetch: true });
  assert.ok(shown.ok && (shown.value as { text: string }).text === "hello\n", JSON.stringify(shown));
  const none = await dispatchSafeAsync(c, "remoteBoard.list", { project: 1, branch: "no-such-board", fetch: true });
  assert.ok(none.ok && (none.value as { exists: boolean }).exists === false, JSON.stringify(none));
});

test("TC-IPC-006 Webview の CSP と拡張の構成", () => {
  const csp = webviewCsp("https://file+.vscode-resource.vscode-cdn.net");
  for (const d of ["default-src 'none'", "script-src https://file+.vscode-resource.vscode-cdn.net"]) assert.ok(csp.includes(d), d);
  // 同梱ファイル（cspSource）以外の外部・eval・インラインスクリプトを許さない
  const rest = csp.replaceAll("https://file+.vscode-resource.vscode-cdn.net", "");
  assert.ok(!rest.includes("http:") && !rest.includes("https:") && !rest.includes("unsafe-eval"), csp);
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), csp);
  const html = webviewHtml(
    '<!doctype html><html><head><title>K</title><script type="module" crossorigin src="./assets/i.js"></script></head></html>',
    "vscode-src",
    "https://x/ui/dist",
  );
  assert.ok(html.includes('<head><meta http-equiv="Content-Security-Policy"') && html.includes('<base href="https://x/ui/dist/">'), html);
  assert.ok(html.includes('<script type="module" src="./assets/i.js">') && !html.includes("crossorigin"), html);

  const root = path.resolve(import.meta.dirname, "../..");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.name, "kumie");
  assert.equal(pkg.publisher, "miyabitones");
  assert.equal(pkg.main, "./dist/extension.cjs");
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.ok(!("dependencies" in pkg), "実行時の依存を持たない（すべてバンドルする）");
  // Marketplace 向けの NLS ファイルが揃っていること
  for (const nls of ["package.nls.json", "package.nls.ja.json"]) {
    const data = JSON.parse(fs.readFileSync(path.join(root, nls), "utf8"));
    assert.ok(data["extension.description"] && data["command.openDashboard.title"], nls);
  }
  // 配布物に実行ファイル（exe）を入れない（ARC-019）
  const ignore = fs.readFileSync(path.join(root, ".vscodeignore"), "utf8");
  assert.ok(!/\.exe\b/i.test(ignore), ignore);
  for (const req of ["!package.nls.json", "!package.nls.ja.json", "!CHANGELOG.md"]) {
    assert.ok(ignore.includes(req), `${req} が .vscodeignore に含まれる`);
  }
  for (const wf of ["release.yml", "canary-release.yml", "ci.yml"]) {
    const text = fs.readFileSync(path.join(root, ".github", "workflows", wf), "utf8");
    assert.ok(!/cargo|\.exe\b/.test(text), `${wf} は exe を作らない`);
  }
  const relWf = fs.readFileSync(path.join(root, ".github", "workflows", "release.yml"), "utf8");
  assert.ok(
    relWf.includes("id-token: write") &&
      relWf.includes("vsce publish --oidc") &&
      relWf.includes("ovsx publish") &&
      relWf.includes("--trusted-publishing") &&
      relWf.includes("republish_tag") &&
      relWf.includes("id: publish_release") &&
      !relWf.includes("--skip-duplicate") &&
      !relWf.includes("OVSX_PAT"),
    "release.yml が Marketplace・Open VSX の両方へ OIDC 公開し、republish_tag と publish_release ID を備える",
  );
  const canaryWf = fs.readFileSync(path.join(root, ".github", "workflows", "canary-release.yml"), "utf8");
  assert.ok(
    canaryWf.includes("id-token: write") &&
      canaryWf.includes("vsce publish --oidc") &&
      canaryWf.includes("ovsx publish") &&
      canaryWf.includes("--trusted-publishing") &&
      canaryWf.includes("kumie-canary-") &&
      canaryWf.includes('TAG="${UNIT}-canary-v${VERSION}"') &&
      canaryWf.includes("gh release list") &&
      !canaryWf.includes("--cleanup-tag") &&
      canaryWf.includes("workflow_run:") &&
      !canaryWf.includes("--pre-release") &&
      !canaryWf.includes("--skip-duplicate") &&
      !canaryWf.includes("OVSX_PAT"),
    "canary-release.yml が別拡張 kumie-canary を OIDC 公開し、版付きタグで作って旧 Canary を消し、--pre-release や OVSX_PAT を使わない",
  );
});
