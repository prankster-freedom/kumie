// テスト仕様: doc/4.test_spec/core.md（テスト名の先頭が TC ID）

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, test } from "node:test";
import {
  type BranchWork,
  type IpcContext,
  type Launch,
  type NewWorktree,
  type ProjectEntry,
  type WorktreeInfo,
  type WorktreeMeta,
  Board,
  ErrorCode,
  Kumie,
  dashboardFastAsync,
  dispatch,
  identity,
  inferAgent,
  initProject,
  normalizeDirs,
  others,
  outsideCone,
  parseGithubUrl,
  parseTime,
  plan,
  readDashboardCache,
  suggestAgent,
  taskUrl,
  writeDashboardCache,
} from "../../src/core/index.ts";
import { withLock } from "../../src/core/lock.ts";
import {
  AGENT_BRANCHES,
  DAY_MS,
  type Fixture,
  MAIN_FILES,
  ORPHAN_FILES,
  cleanup,
  code,
  configureBare,
  error,
  makeFixture,
  missingBlobs,
  sh,
  shStatus,
  tempDir,
  write,
} from "./common.ts";

after(cleanup);

const CHILD = path.resolve(import.meta.dirname, "child.ts");

function meta(assignee?: string, task?: string): WorktreeMeta {
  const m: WorktreeMeta = {};
  if (assignee !== undefined) m.assignee = assignee;
  if (task !== undefined) m.task = task;
  return m;
}

function add(f: Fixture, name: string, branch?: string, base?: string, sparse: string[] = [], m: WorktreeMeta = {}): WorktreeInfo {
  const o: NewWorktree = { name, sparse, meta: m };
  if (branch !== undefined) o.branch = branch;
  if (base !== undefined) o.base = base;
  return f.k.add(o);
}

/** `apps/web` だけを対象にした Worktree（多くのケースの前提） */
const addWeb = (f: Fixture) => add(f, "wt-web", undefined, undefined, ["apps/web"], meta("claude-code", "#5"));
const addLogin = (f: Fixture) => add(f, "wt-login", "claude/fix-login");
const sparseOf = (f: Fixture, name: string) => f.k.get(name).sparse;
const exists = (...p: string[]) => fs.existsSync(path.join(...p));
const sorted = (v: string[]) => [...v].sort();

/** 子プロセスを並べて動かし、すべての終了を待つ */
function runChildren(argsList: string[][]): Promise<void> {
  return Promise.all(
    argsList.map(
      (args) =>
        new Promise<void>((ok, ng) => {
          const c = spawn(process.execPath, [CHILD, ...args], { stdio: ["ignore", "ignore", "inherit"] });
          c.on("error", ng);
          c.on("exit", (status) => (status === 0 ? ok() : ng(new Error(`child exited ${status}`))));
        }),
    ),
  ).then(() => undefined);
}

/** ローカル時刻の時差（`+09:00` の形） */
function offsetOf(d: Date): string {
  const off = -d.getTimezoneOffset();
  const a = Math.abs(off);
  return `${off >= 0 ? "+" : "-"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

// ---- REPO ----

test("TC-REPO-001 init はレイアウト・追跡・除外・登録を作り、Blob を取得しない", () => {
  const f = makeFixture();
  for (const d of [".bare", ".shared-board", ".kumie", "worktrees"]) assert.ok(exists(f.root, d), d);
  assert.ok(fs.readFileSync(path.join(f.root, ".git"), "utf8").includes("gitdir: ./.bare"));
  const bare = path.join(f.root, ".bare");
  assert.equal(sh(bare, ["config", "remote.origin.fetch"]), "+refs/heads/*:refs/remotes/origin/*");
  assert.ok(sh(bare, ["rev-parse", "--verify", "refs/remotes/origin/claude/fix-login"]) !== "");
  const exclude = fs.readFileSync(path.join(bare, "info", "exclude"), "utf8");
  assert.ok(exclude.includes("/.kumie-context.md"));
  assert.ok(exclude.includes("/.shared-board"));
  const blobs = MAIN_FILES.length + AGENT_BRANCHES.length + ORPHAN_FILES.length;
  assert.equal(missingBlobs(f.root), blobs, "すべての Blob が未取得");
  const projects = f.registry.list();
  assert.equal(projects.length, 1);
  assert.equal(projects[0]?.root, f.root);
});

test("TC-REPO-002 init は既定ブランチだけをローカルに作り、上流を付ける", () => {
  const f = makeFixture();
  const bare = path.join(f.root, ".bare");
  assert.equal(sh(bare, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]), "main");
  assert.equal(sh(bare, ["rev-parse", "--abbrev-ref", "main@{upstream}"]), "origin/main");
});

test("TC-REPO-003 URL なしの init は既存を取り込み、空のフォルダは拒む", () => {
  const f = makeFixture();
  initProject(f.root, undefined, f.registry);
  const empty = tempDir();
  assert.equal(
    code(() => initProject(empty, undefined, f.registry)),
    ErrorCode.InvalidArgument,
  );
});

test("TC-REPO-004 fetch で新しいリモートブランチが入る", () => {
  const f = makeFixture();
  sh(f.src, ["branch", "antigravity/new-ui"]);
  f.k.project.fetch();
  assert.ok(f.k.project.branches().remote.includes("antigravity/new-ui"));
});

// ---- WT ----

test("TC-WT-001 スパースで作るとコーンだけを書き出し、その Blob だけを取得する", () => {
  const f = makeFixture();
  const before = missingBlobs(f.root);
  const wt = addWeb(f);
  assert.ok(exists(wt.path, "apps/web/src/app.ts"));
  assert.ok(exists(wt.path, "README.md"), "ルート直下は常に対象");
  assert.ok(exists(wt.path, "apps/README.md"), "祖先ディレクトリ直下は対象");
  assert.ok(!exists(wt.path, "apps/api"));
  assert.ok(!exists(wt.path, "packages"));
  assert.deepEqual(wt.sparse, ["apps/web"]);
  assert.equal(wt.branch, "wt-web");
  assert.equal(wt.upstream, null, "新しいブランチには上流を付けない");
  assert.equal(wt.meta.assignee, "claude-code");
  assert.equal(wt.meta.status, "active");
  const checkedOut = ["README.md", "package.json", "apps/README.md", "apps/web/index.ts", "apps/web/src/app.ts", "apps/web/src/view.ts"];
  assert.equal(before - missingBlobs(f.root), checkedOut.length, "取得した Blob はチェックアウトした分だけ");
});

test("TC-WT-002 リモートにだけあるブランチは追跡し、担当を推測する", () => {
  const f = makeFixture();
  const wt = addLogin(f);
  assert.equal(wt.branch, "claude/fix-login");
  assert.equal(wt.upstream, "origin/claude/fix-login");
  assert.equal(wt.ahead, 0);
  assert.equal(wt.meta.assignee, "claude-code");
  assert.equal(wt.sparse, null);
  assert.ok(exists(wt.path, "apps/web/login.ts"));
});

test("TC-WT-002 ベースを指定してもリモートのブランチを追跡する", () => {
  const f = makeFixture();
  const wt = add(f, "wt-login-base", "claude/fix-login", "origin/feature/plain");
  assert.equal(wt.upstream, "origin/claude/fix-login");
  assert.equal(wt.ahead, 0);
  assert.ok(exists(wt.path, "apps/web/login.ts"), "ベースではなくリモートのブランチの内容");
});

test("TC-WT-003 ベースの指定と、ベースがないときの後始末", () => {
  const f = makeFixture();
  const wt = add(f, "wt-base", "feat/x", "origin/feature/plain");
  assert.ok(exists(wt.path, "docs/plain.md"));
  assert.equal(
    code(() => add(f, "wt-bad", undefined, "origin/nope")),
    ErrorCode.NotFound,
  );
  assert.ok(!fs.existsSync(f.wtPath("wt-bad")), "失敗時は作りかけを残さない");
});

test("TC-WT-007 手がかりがなければ担当は未指定のまま", () => {
  const f = makeFixture();
  const plain = add(f, "wt-plain", undefined, undefined, ["docs"]);
  assert.equal(plain.meta.assignee, undefined, "推測できなければ未指定");
  const ctx = fs.readFileSync(plain.contextFile, "utf8");
  assert.ok(ctx.includes("担当: （未指定）") && ctx.includes("--author"), ctx);
  const cleared = add(f, "wt-login", "claude/fix-login", undefined, [], meta(""));
  assert.equal(cleared.meta.assignee, undefined, "空文字の指定は未指定で、推測しない");
});

test("TC-WT-004 不正な名前・重複・不正な担当を拒む", () => {
  const f = makeFixture();
  addWeb(f);
  assert.equal(
    code(() => add(f, "../evil")),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => add(f, "wt-web")),
    ErrorCode.AlreadyExists,
  );
  assert.equal(
    code(() => add(f, "wt-z", undefined, undefined, [], meta("robot"))),
    ErrorCode.InvalidArgument,
  );
  assert.ok(!fs.existsSync(f.wtPath("wt-z")));
});

test("TC-WT-005 一覧に変更数・push 数・最終更新が出る", () => {
  const f = makeFixture();
  addWeb(f);
  addLogin(f);
  const p = f.wtPath("wt-login");
  fs.writeFileSync(path.join(p, "apps/web/login.ts"), "changed\n");
  fs.writeFileSync(path.join(p, "new.txt"), "x\n");
  const list = f.k.list();
  assert.equal(list.find((w) => w.name === "wt-login")?.dirty, 2);
  assert.ok(list.every((w) => w.managed));
  sh(p, ["add", "."]);
  sh(p, ["commit", "-qm", "local"]);
  const afterCommit = f.k.get("wt-login");
  assert.equal(afterCommit.dirty, 0);
  assert.equal(afterCommit.ahead, 1);
  assert.ok(afterCommit.lastUpdatedAt !== null && parseTime(afterCommit.lastUpdatedAt) !== undefined);
});

test("TC-WT-006 未コミット変更があれば --force が要り、メタデータも消える", () => {
  const f = makeFixture();
  addWeb(f);
  const p = f.wtPath("wt-web");
  fs.writeFileSync(path.join(p, "dirty.txt"), "x\n");
  assert.equal(
    code(() => f.k.remove("wt-web", false)),
    ErrorCode.DirtyWorktree,
  );
  assert.ok(fs.existsSync(p));
  f.k.remove("wt-web", true);
  assert.ok(!fs.existsSync(p));
  assert.ok(!("wt-web" in f.k.meta.read().worktrees));
  assert.ok(!f.k.list().some((w) => w.name === "wt-web"));
});

test("削除後に空フォルダだけ残っていても同名の Worktree を作り直せる（中身があれば拒む）", () => {
  const f = makeFixture();
  const emptyDir = f.wtPath("wt-empty");
  fs.mkdirSync(emptyDir, { recursive: true });
  const wt = add(f, "wt-empty");
  assert.ok(exists(wt.path, "apps/web/src/app.ts"));

  const nonEmptyDir = f.wtPath("wt-nonempty");
  fs.mkdirSync(nonEmptyDir, { recursive: true });
  fs.writeFileSync(path.join(nonEmptyDir, "keep.txt"), "keep");
  const e = error(() => add(f, "wt-nonempty"));
  assert.equal(e.code, ErrorCode.AlreadyExists);
  assert.match(e.message, /Git に登録されていないフォルダ/, "登録のない残りのフォルダだと分かる");
});

test("TC-WT-009 Kumie の外でフォルダだけを消した Worktree は、フォルダなしと示し、同じ名前・ブランチで作り直せて、削除で片付く", () => {
  const f = makeFixture();
  const first = addLogin(f);
  fs.rmSync(first.path, { recursive: true, force: true });

  const listed = f.k.list().find((w) => w.name === "wt-login");
  assert.ok(listed?.missing, "フォルダなしとして一覧に残る");
  assert.equal(listed?.error, undefined);
  assert.equal(f.k.get("wt-login").missing, true);
  assert.equal(code(() => f.k.setSparse("wt-login", ["apps/web"], {})), ErrorCode.NotFound);

  // 同じ名前（同じ場所）と同じブランチで作り直せる（残った登録を外してから作る）
  const again = addLogin(f);
  assert.equal(again.missing, false);
  assert.equal(again.branch, "claude/fix-login");

  // フォルダだけを消した Worktree は削除で登録とメタデータが片付く
  const other = add(f, "wt-other", undefined, undefined, [], meta("human"));
  fs.rmSync(other.path, { recursive: true, force: true });
  f.k.remove("wt-other", false);
  assert.ok(!f.k.list().some((w) => w.name === "wt-other"));
  assert.ok(!("wt-other" in f.k.meta.read().worktrees));
});

test("TC-WT-010 Kumie の外で外した Worktree は、削除で NOT_FOUND を返して割り当てを片付け、同じ名前で作り直しても古い割り当てを引き継がない", () => {
  const f = makeFixture();
  const wt = add(f, "wt-ext", undefined, undefined, [], meta("claude-code", "#7"));
  sh(path.join(f.root, ".bare"), ["worktree", "remove", "--force", wt.path]);
  assert.ok(!f.k.list().some((w) => w.name === "wt-ext"), "一覧から消える");
  assert.ok("wt-ext" in f.k.meta.read().worktrees, "前提: 割り当てが残っている");

  assert.equal(code(() => f.k.removeWithUsage("wt-ext", false)), ErrorCode.NotFound);
  assert.ok(!("wt-ext" in f.k.meta.read().worktrees), "残っていた割り当てを片付ける");

  // 割り当てを片付ける前に同じ名前で作り直した場合も、古いタスクを引き継がない
  const wt2 = add(f, "wt-ext2", undefined, undefined, [], meta(undefined, "#8"));
  sh(path.join(f.root, ".bare"), ["worktree", "remove", "--force", wt2.path]);
  const again = add(f, "wt-ext2");
  assert.equal(again.meta.task, undefined, "古いタスクを引き継がない");
});

test("TC-WT-011 .git が壊れた Worktree があっても一覧は止まらず、削除は強制の指定が要る", async () => {
  const f = makeFixture();
  addWeb(f);
  const broken = add(f, "wt-broken");
  fs.writeFileSync(path.join(broken.path, "keep.txt"), "keep\n");
  fs.rmSync(path.join(broken.path, ".git"), { force: true });

  for (const list of [f.k.list(), await f.k.listAsync()]) {
    assert.ok(list.some((w) => w.name === "wt-web" && !w.error), "他の Worktree は読める");
    const b = list.find((w) => w.name === "wt-broken");
    assert.ok(b?.error, "壊れた Worktree は理由つきで示す");
  }
  assert.equal(code(() => f.k.remove("wt-broken", false)), ErrorCode.DirtyWorktree, "変更を確かめられないので強制が要る");
  assert.ok(exists(broken.path, "keep.txt"), "中身は残る");
  f.k.remove("wt-broken", true);
  assert.ok(!fs.existsSync(broken.path));
  assert.ok(!f.k.list().some((w) => w.name === "wt-broken"));
});

test("TC-WT-012 1 件の操作は対象の Worktree だけを読み、使用中の記録を後回しにできる", () => {
  const f = makeFixture();
  addWeb(f);
  const login = addLogin(f);
  // 他の Worktree を壊しても、対象の 1 件の操作は影響を受けない（全件の git status を読まない）
  fs.rmSync(path.join(f.wtPath("wt-web"), ".git"), { force: true });
  fs.mkdirSync(path.join(f.wtPath("wt-web"), ".git"));
  const assigned = f.k.assign("wt-login", meta("copilot"));
  assert.equal(assigned.meta.assignee, "copilot");
  assert.equal(f.k.get("wt-login").path, login.path);

  const [created, pending] = f.k.addUsagePending({ name: "wt-new", sparse: [], meta: {} });
  assert.equal(pending, created.branch, "記録が要るブランチを返す");
  assert.equal(f.k.removeUsagePending("wt-new", false), "wt-new");
});

// ---- SPC ----

test("TC-SPC-001 ツリーは Blob を取得せずにファイル数を数える", () => {
  const f = makeFixture();
  const before = missingBlobs(f.root);
  const t = f.k.tree({ ref: "origin/main" });
  assert.equal(missingBlobs(f.root), before);
  const files = MAIN_FILES.map(([p]) => p);
  const count = (dir: string) => files.filter((p) => p.startsWith(`${dir}/`)).length;
  assert.equal(t.totalFiles, files.length);
  assert.equal(t.rootFiles.files, files.filter((p) => !p.includes("/")).length);
  for (const d of ["apps", "apps/web", "apps/web/src", "apps/api", "apps/api/handler", "packages/types", "docs"]) {
    assert.equal(t.dirs.find((x) => x.path === d)?.files, count(d), d);
  }
  assert.equal(t.sizeSource, "none");
});

test("TC-SPC-002 Worktree のツリーはチェックアウトしたファイルだけを測る", () => {
  const f = makeFixture();
  addWeb(f);
  const t = f.k.tree({ worktree: "wt-web" });
  assert.equal(t.sizeSource, "local");
  const web = t.dirs.find((d) => d.path === "apps/web");
  const bytes = MAIN_FILES.filter(([p]) => p.startsWith("apps/web/")).reduce((s, [, c]) => s + Buffer.byteLength(c), 0);
  assert.equal(web?.bytes, bytes);
  assert.equal(web?.sizedFiles, web?.files);
  assert.equal(t.dirs.find((d) => d.path === "apps/api")?.sizedFiles, 0, "未取得部分はサイズ不明");
});

test("TC-SPC-003 新しいコーンの外の未コミット変更があれば適用を止める", () => {
  const f = makeFixture();
  addWeb(f);
  const p = f.wtPath("wt-web");
  fs.writeFileSync(path.join(p, "apps/web/src/app.ts"), "edited\n");
  fs.writeFileSync(path.join(p, "apps/README.md"), "edited\n");
  const e = error(() => f.k.setSparse("wt-web", ["packages/types"], {}));
  assert.equal(e.code, ErrorCode.DirtyPaths);
  assert.deepEqual(e.details, { paths: ["apps/README.md", "apps/web/src/app.ts"] });
  assert.deepEqual(sparseOf(f, "wt-web"), ["apps/web"], "止めたときは変更しない");
});

test("TC-SPC-004 広げるときは止めず、退避を選べば狭められる", () => {
  const f = makeFixture();
  addWeb(f);
  const p = f.wtPath("wt-web");
  fs.writeFileSync(path.join(p, "apps/web/src/app.ts"), "edited\n");
  const wt = f.k.setSparse("wt-web", ["apps/web", "packages/types"], {});
  assert.deepEqual(wt.sparse, ["apps/web", "packages/types"]);
  assert.ok(exists(p, "packages/types/index.ts"));
  const narrowed = f.k.setSparse("wt-web", ["packages/types"], { stash: true, force: false });
  assert.deepEqual(narrowed.sparse, ["packages/types"]);
  assert.ok(!exists(p, "apps/web"));
  assert.ok(sh(p, ["stash", "list"]).includes("kumie: sparse apply"));
  const ctx = fs.readFileSync(path.join(p, ".kumie-context.md"), "utf8");
  assert.ok(ctx.includes("`packages/types/`"), "文脈ファイルも更新");
});

test("TC-SPC-005 空の指定で全体のチェックアウトに戻す", () => {
  const f = makeFixture();
  addWeb(f);
  const wt = f.k.setSparse("wt-web", [], {});
  assert.equal(wt.sparse, null);
  assert.ok(exists(wt.path, "apps/api/main.go"));
});

test("TC-SPC-006 フォルダの指定を正規化し、不正なものを拒む", () => {
  assert.deepEqual(normalizeDirs(["./apps/web/", "apps\\web", " docs ", ""]), ["apps/web", "docs"]);
  for (const bad of ["../x", "a/../b", "-rf", "C:/x"]) {
    assert.equal(
      code(() => normalizeDirs([bad])),
      ErrorCode.InvalidArgument,
      bad,
    );
  }
});

test("TC-SPC-007 コーンモードの所属の判定", () => {
  const paths = ["a.txt", "apps/x.ts", "apps/web/y.ts", "apps/api/z.go", "docs/d.md", "apps/webx/q.ts"];
  assert.deepEqual(outsideCone(paths, ["apps/web"]), ["apps/api/z.go", "docs/d.md", "apps/webx/q.ts"]);
  assert.deepEqual(outsideCone(paths, []), []);
});

// ---- AGT ----

test("TC-AGT-001 割り当ての部分更新・消去・検査", () => {
  const f = makeFixture();
  addWeb(f);
  const wt = f.k.assign("wt-web", { status: "review", note: "確認して", task: "https://example.com/t/1" });
  assert.equal(wt.meta.status, "review");
  assert.equal(wt.meta.assignee, "claude-code", "指定しない属性は保つ");
  const cleared = f.k.assign("wt-web", { note: "" });
  assert.equal(cleared.meta.note, undefined);
  assert.equal(
    code(() => f.k.assign("wt-web", { status: "done" })),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => f.k.assign("nope", { status: "idle" })),
    ErrorCode.NotFound,
  );
  const custom = f.k.assign("wt-web", meta("custom:my-bot"));
  assert.equal(custom.meta.assignee, "custom:my-bot");
});

test("TC-AGT-002 並行した更新を失わない", async () => {
  const f = makeFixture();
  await runChildren(Array.from({ length: 12 }, (_, i) => ["meta", f.k.project.metaDir, `concurrent-${i}`, String(i)]));
  const data = f.k.meta.read();
  for (let i = 0; i < 12; i++) assert.equal(data.worktrees[`concurrent-${i}`]?.note, String(i));
});

test("TC-AGT-003 サブフォルダから自分の Worktree を見つける", () => {
  const f = makeFixture();
  addWeb(f);
  const wt = f.k.worktreeAt(path.join(f.wtPath("wt-web"), "apps", "web"));
  assert.equal(wt.name, "wt-web");
  assert.equal(
    code(() => f.k.worktreeAt(f.root)),
    ErrorCode.NotFound,
  );
});

test("TC-AGT-004 文脈ファイルの内容と、Git の変更にならないこと", () => {
  const f = makeFixture();
  addLogin(f);
  f.k.assign("wt-login", { task: "#42", note: "ログイン修正" });
  const ctx = f.k.context("wt-login");
  const file = fs.readFileSync(path.join(f.wtPath("wt-login"), ".kumie-context.md"), "utf8");
  assert.equal(file, ctx.markdown);
  for (const s of ["claude/fix-login", "claude-code", "#42", "ログイン修正", f.k.project.boardDir, "リポジトリ全体", "kumie status set"]) {
    assert.ok(file.includes(s), s);
  }
  assert.equal(f.k.get("wt-login").dirty, 0);
});

test("TC-AGT-005 リモートの作業は接頭辞の表に従い、チェックアウト済みを除く", () => {
  assert.equal(inferAgent("claude/x"), "claude-code");
  assert.equal(inferAgent("feature/Claude-Code-mvp"), "claude-code");
  assert.equal(inferAgent("Gemini/x"), "antigravity");
  assert.equal(inferAgent("antigravity/x"), "antigravity");
  assert.equal(inferAgent("feature/gemini-y"), "antigravity");
  assert.equal(inferAgent("copilot/z"), "copilot");
  assert.equal(inferAgent("cursor/z"), "cursor");
  assert.equal(inferAgent("feature/plain"), null);
  const f = makeFixture();
  addLogin(f);
  const remote = f.k.remote();
  // チェックアウト済み（claude/fix-login）・既定ブランチ（main）・Orphan（agent-board）は出ない
  const pairs = remote.map((r) => [r.branch, r.agent] as const).sort((a, b) => a[0].localeCompare(b[0]));
  assert.deepEqual(pairs, [
    ["copilot/add-tests", "copilot"],
    ["feature/plain", null],
  ]);
  for (const r of remote) assert.equal(r.subject, `work on ${r.branch}`);
});

test("TC-AGT-007 90 日を超えたブランチは除く", () => {
  const f = makeFixture();
  const all = f.k.remote();
  for (const branch of ["claude/fix-login", "feature/plain"]) {
    const date = all.find((r) => r.branch === branch)?.lastCommitAt ?? "";
    const committed = parseTime(date);
    assert.ok(committed !== undefined);
    const shown = (now: number) => f.k.remote(now).some((r) => r.branch === branch);
    assert.ok(shown(committed + 90 * DAY_MS), `${branch}: 90 日ちょうどは表示する`);
    assert.ok(!shown(committed + 90 * DAY_MS + 1000), `${branch}: 90 日を超えたら除く`);
  }
});

test("TC-AGT-008 担当を場所、次にブランチ名から提案する", () => {
  // 場所が先。区切り文字と大文字小文字は区別しない
  const ag = "C:/Users/u/.gemini/antigravity/worktrees/Repo/plain_name";
  assert.equal(suggestAgent(ag, "plain_name"), "antigravity");
  assert.equal(suggestAgent("C:\\Users\\u\\.Gemini\\Antigravity\\Worktrees\\Repo\\x", null), "antigravity");
  assert.equal(suggestAgent(ag, "claude/x"), "antigravity");
  assert.equal(suggestAgent("C:/p/worktrees/wt-a", "claude/x"), "claude-code");
  assert.equal(suggestAgent("C:/p/worktrees/wt-a", "plain"), null);
  assert.equal(suggestAgent("C:/u/.gemini/antigravity-cli/worktrees/x", null), null);

  // Kumie の外で作った Worktree: 提案だけを返し、保存はしない。割り当てると提案は消える
  const f = makeFixture();
  const outside = tempDir();
  const dir = path.join(outside, ".gemini/antigravity/worktrees/repo/plain_name");
  sh(path.join(f.root, ".bare"), ["worktree", "add", "-b", "plain_name", dir, "main"]);
  const wt = f.k.get("plain_name");
  assert.equal(wt.meta.assignee, undefined);
  assert.equal(wt.suggestedAssignee, "antigravity");
  const assigned = f.k.assign("plain_name", meta("antigravity"));
  assert.equal(assigned.meta.assignee, "antigravity");
  assert.equal(assigned.suggestedAssignee, null);
  assert.equal(assigned.dirty, 0, "文脈ファイルは Git の管理対象外");
});

test("TC-AGT-006 GitHub の URL の解釈とタスクの URL", () => {
  const gh = { owner: "o", repo: "r" };
  for (const u of ["https://github.com/o/r.git", "git@github.com:o/r.git", "ssh://git@github.com/o/r", "https://github.com/o/r/"]) {
    assert.deepEqual(parseGithubUrl(u), gh, u);
  }
  assert.equal(parseGithubUrl("https://gitlab.com/o/r.git"), undefined);
  assert.equal(taskUrl("#12", gh), "https://github.com/o/r/issues/12");
  assert.equal(taskUrl("12", gh), "https://github.com/o/r/issues/12");
  assert.equal(taskUrl("#12", undefined), undefined);
  assert.equal(taskUrl("https://x.test/1", undefined), "https://x.test/1");
});

// ---- BRD ----

test("TC-BRD-001 ホワイトボードはリンクを作らず絶対パスで届く", () => {
  const f = makeFixture();
  fs.writeFileSync(path.join(f.root, ".shared-board", "keep.md"), "keep\n");
  const wt = add(f, "wt-link", undefined, undefined, ["docs"]);
  assert.ok(!exists(wt.path, ".shared-board"), "Worktree にリンクを作らない");
  const ctx = fs.readFileSync(wt.contextFile, "utf8");
  assert.ok(ctx.includes(f.k.project.boardDir), "掲示板の絶対パス");
  f.k.remove("wt-link", false);
  assert.ok(exists(f.root, ".shared-board", "keep.md"));
});

test("TC-BRD-002 作成・追記・一覧・閲覧", () => {
  const f = makeFixture();
  const b = f.k.board;
  b.post("handoff.md", "# Handoff\n", false);
  assert.equal(
    code(() => b.post("handoff.md", "x", false)),
    ErrorCode.AlreadyExists,
  );
  const at = new Date(2026, 11, 3, 9, 5, 0);
  b.append("handoff.md", "最初のメモ", "claude-code @ wt-a", at);
  b.append("notes/day.md", "新規ファイルへの追記", "human");
  assert.equal(b.show("handoff.md"), `# Handoff\n\n## 2026-12-03 09:05 ${offsetOf(at)} — claude-code @ wt-a\n\n最初のメモ\n`);
  assert.deepEqual(sorted(b.list().map((e) => e.name)), ["handoff.md", "notes/day.md"]);
  assert.equal(
    code(() => b.show("none.md")),
    ErrorCode.NotFound,
  );
});

test("TC-BRD-003 ホワイトボードの外を指す名前を拒む", () => {
  const f = makeFixture();
  const b = new Board(path.join(f.root, ".shared-board"));
  for (const bad of ["../x.md", "..\\x.md", "/etc/passwd", "C:/x", "a/../../x", ""]) {
    assert.equal(
      code(() => b.show(bad)),
      ErrorCode.InvalidArgument,
      bad,
    );
    assert.equal(
      code(() => b.post(bad, "x", false)),
      ErrorCode.InvalidArgument,
      bad,
    );
  }
});

test("TC-BRD-005 フォルダがあるときだけホワイトボードのフォルダを開く", () => {
  const f = makeFixture();
  const dir = path.join(f.root, ".shared-board");
  const b = new Board(dir);
  let opened: string | undefined;
  b.openFolderWith((p) => {
    opened = p;
  });
  assert.ok(opened !== undefined && opened.endsWith("\\.shared-board") && !opened.includes("/"), opened);
  fs.rmSync(dir, { recursive: true });
  assert.equal(
    code(() =>
      b.openFolderWith(() => {
        throw new Error("起動しない");
      }),
    ),
    ErrorCode.NotFound,
  );
  assert.ok(!fs.existsSync(dir), "作成しない");
});

test("TC-BRD-004 Orphan ブランチの一覧・ファイル・閲覧", () => {
  const f = makeFixture();
  assert.deepEqual(
    f.k.orphans().map((o) => o.branch),
    ["agent-board"],
  );
  assert.deepEqual(sorted(f.k.orphanFiles("agent-board")), ["logs/day1.txt", "notes.md"]);
  assert.ok(f.k.orphanShow("agent-board", "notes.md").includes("hello from orphan"));
  assert.equal(
    code(() => f.k.orphanFiles("feature/plain")),
    ErrorCode.NotFound,
  );
  assert.equal(
    code(() => f.k.orphanShow("agent-board", "../x")),
    ErrorCode.NotFound,
  );
  assert.equal(f.k.list().length, 0, "Worktree を作らない");
});

test("TC-BRD-006 リモートホワイトボードは Orphan を作り、push しながら追記する", () => {
  const f = makeFixture();
  const rb = f.k.remoteBoard();
  assert.equal(rb.branch, "remote-board");
  const empty = rb.list();
  assert.ok(!empty.exists && empty.entries.length === 0, "まだなければ空として扱う");
  assert.equal(
    code(() => rb.show("handoff.md")),
    ErrorCode.NotFound,
  );
  rb.post("handoff.md", "# Handoff\n", false);
  assert.equal(
    code(() => rb.post("handoff.md", "x", false)),
    ErrorCode.AlreadyExists,
  );
  const at = new Date(2026, 11, 3, 9, 5, 0);
  rb.append("handoff.md", "最初のメモ", "claude-code @ wt-a", at);
  rb.append("notes/日本語.md", "新規ファイルへの追記", "human");
  assert.equal(rb.show("handoff.md"), `# Handoff\n\n## 2026-12-03 09:05 ${offsetOf(at)} — claude-code @ wt-a\n\n最初のメモ\n`);
  const list = rb.list();
  assert.ok(list.exists);
  assert.deepEqual(sorted(list.entries.map((e) => e.name)), ["handoff.md", "notes/日本語.md"]);
  assert.ok(list.entries.every((e) => e.size === undefined && parseTime(e.modifiedAt) !== undefined));
  // origin に push され、作成者は利用者の git の設定。既定ブランチと履歴を共有しない
  const log = sh(f.src, ["log", "--format=%an|%s", "remote-board"]).split("\n");
  assert.equal(log.length, 3, log.join("\n"));
  assert.ok(
    log.every((l) => l.startsWith("Kumie Test|board: ")),
    log.join("\n"),
  );
  assert.equal(shStatus(f.src, ["merge-base", "main", "remote-board"]), 1, "共通の祖先がない");
  assert.ok(
    f.k.orphans().some((o) => o.branch === "remote-board"),
    "Orphan ブランチとして閲覧できる",
  );
  assert.equal(f.k.list().length, 0, "Worktree を作らない");
  // 既存の Orphan ブランチも --branch で指定できる
  f.k.remoteBoard("agent-board").append("notes.md", "追記した", "human");
  const notes = sh(f.src, ["show", "agent-board:notes.md"]);
  assert.ok(notes.startsWith("# Board\n\nhello from orphan") && notes.includes("— human\n\n追記した"), notes);
});

test("TC-BRD-007 リモートホワイトボードは Orphan でないブランチと不正な名前を拒む", () => {
  const f = makeFixture();
  assert.equal(
    code(() => f.k.remoteBoard("main")),
    ErrorCode.InvalidArgument,
    "既定ブランチ",
  );
  assert.equal(
    code(() => f.k.remoteBoard("a..b")),
    ErrorCode.InvalidArgument,
    "ブランチ名の形",
  );
  const before = sh(f.src, ["rev-parse", "feature/plain"]);
  const plain = f.k.remoteBoard("feature/plain");
  assert.equal(
    code(() => plain.list()),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => plain.append("x.md", "x", "human")),
    ErrorCode.InvalidArgument,
  );
  assert.equal(sh(f.src, ["rev-parse", "feature/plain"]), before, "書き込まない");
  const rb = f.k.remoteBoard();
  for (const bad of ["../x.md", "..\\x.md", "/etc/passwd", "C:/x", "a/../../x", "a//b", ""]) {
    assert.equal(
      code(() => rb.show(bad)),
      ErrorCode.InvalidArgument,
      bad,
    );
    assert.equal(
      code(() => rb.post(bad, "x", false)),
      ErrorCode.InvalidArgument,
      bad,
    );
  }
});

test("TC-BRD-008 push が拒まれたら強制せずにやり直す", () => {
  const f = makeFixture();
  const rb = f.k.remoteBoard();
  rb.post("a.md", "# A\n", false);
  // 別の作業者の書き込み（まだ push していない）を用意し、Kumie の push の直前に push させる
  const other = path.join(f.tmp, "other");
  sh(f.tmp, ["clone", "-q", "-b", "remote-board", f.url, other]);
  write(other, [["b.md", "# B\n"]]);
  sh(other, ["add", "b.md"]);
  sh(other, ["commit", "-qm", "other writer"]);
  const marker = path.join(f.tmp, "hook-ran");
  const m = marker.replaceAll("\\", "/");
  const o = other.replaceAll("\\", "/");
  const hook = `#!/bin/sh\n[ -f '${m}' ] && exit 0\ntouch '${m}'\nunset GIT_DIR\ngit -C '${o}' push -q origin HEAD:remote-board\nexit 0\n`;
  fs.writeFileSync(path.join(f.root, ".bare", "hooks", "pre-push"), hook);
  rb.append("a.md", "割り込まれた追記", "human");
  assert.ok(fs.existsSync(marker), "割り込みが起きた");
  // 相手の書き込みを消さずに、その上に当て直している（強制 push しない）
  assert.deepEqual(sh(f.src, ["log", "--format=%s", "remote-board"]).split("\n"), ["board: append a.md", "other writer", "board: post a.md"]);
  assert.equal(sh(f.src, ["show", "remote-board:b.md"]), "# B");
  assert.ok(rb.show("a.md").includes("割り込まれた追記"));
});

test("TC-BRD-009 リモートホワイトボードの一覧ではファイルの中身を取得しない", () => {
  const f = makeFixture();
  f.k.remoteBoard().post("big.md", "# 中身\n", false);
  // 別の PC に相当するプロジェクトから読む
  const root2 = path.join(f.tmp, "proj2");
  initProject(root2, f.url, f.registry);
  configureBare(root2);
  const rb2 = Kumie.open(root2).withGithub(false).remoteBoard();
  const before = missingBlobs(root2);
  assert.equal(rb2.list().entries[0]?.name, "big.md");
  const listed = missingBlobs(root2);
  assert.equal(listed, before, "一覧ではファイルの中身を取得しない");
  assert.ok(listed > 0);
  assert.equal(rb2.show("big.md"), "# 中身\n");
  assert.equal(missingBlobs(root2), listed - 1, "閲覧したファイルだけを取得する");
});

test("TC-BRD-010 リモートホワイトボードのファイルを削除でき、予約領域と不正な指定は拒む", () => {
  const f = makeFixture();
  const rb = f.k.remoteBoard();
  // 未作成ブランチからの削除は NOT_FOUND
  assert.equal(
    code(() => rb.delete("missing.md")),
    ErrorCode.NotFound,
  );
  rb.post("a.md", "# A\n", false);
  rb.post("sub/b.md", "# B\n", false);
  // .kumie/branch-usage.json を作っておき、他ファイル削除で壊れないことを確認する
  f.k.useBranch("feature/plain");
  assert.equal(rb.delete("sub/b.md"), "sub/b.md");
  assert.deepEqual(
    rb.list().entries.map((e) => e.name),
    ["a.md"],
  );
  assert.equal(shStatus(f.src, ["show", "remote-board:sub/b.md"]), 128, "origin からも消えている");
  assert.ok(sh(f.src, ["show", "remote-board:.kumie/branch-usage.json"]).includes("feature/plain"), ".kumie/ は保持される");
  // 最後の 1 ファイルを削除してもブランチ自体は残り空になる
  assert.equal(rb.delete("a.md"), "a.md");
  const empty = rb.list();
  assert.equal(empty.exists, true);
  assert.deepEqual(empty.entries, []);
  // 既に消えたファイルの再削除は NOT_FOUND
  assert.equal(
    code(() => rb.delete("a.md")),
    ErrorCode.NotFound,
  );
  // 予約領域・不正なパス・Orphan でないブランチは INVALID_ARGUMENT
  assert.equal(
    code(() => rb.delete(".kumie/branch-usage.json")),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => rb.delete("../x.md")),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => f.k.remoteBoard("feature/plain").delete("README.md")),
    ErrorCode.InvalidArgument,
  );
  // 別の Orphan ブランチ（agent-notes 等）のファイルも削除できる
  const notes = f.k.remoteBoard("agent-board");
  notes.post("temp.md", "# Temp\n", false);
  assert.equal(notes.delete("temp.md"), "temp.md");
  assert.deepEqual(
    notes.list().entries.map((e) => e.name).sort(),
    ["logs/day1.txt", "notes.md"],
  );
});

// ---- BR ----

/** 一覧から 1 件を探す */
const branchOf = (f: Fixture, name: string): BranchWork | undefined => f.k.branches().find((b) => b.branch === name);

/** ソースのブランチに 1 コミット足す（リモートが進んだ状態を作る） */
function commitOnSource(f: Fixture, branch: string, file: string): void {
  sh(f.src, ["switch", "-q", branch]);
  write(f.src, [[file, "more\n"]]);
  sh(f.src, ["add", "."]);
  sh(f.src, ["commit", "-qm", `more on ${branch}`]);
  sh(f.src, ["switch", "-q", "main"]);
}

const bare = (f: Fixture) => path.join(f.root, ".bare");

/** ローカルにしかないコミットを持つブランチ local-only を作る */
function localOnlyWithCommit(f: Fixture): void {
  const wt = f.k.add({ name: "wt-only", branch: "local-only" });
  write(wt.path, [["new.txt", "x\n"]]);
  sh(wt.path, ["add", "."]);
  sh(wt.path, ["commit", "-qm", "local work"]);
  f.k.remove("wt-only", false);
}

test("TC-BR-004 ローカル・リモートのブランチ（既定含む）を進み・遅れつきで一覧する", () => {
  const f = makeFixture();
  addLogin(f);
  // ローカルだけ（push していない）・両方（遅れ）・両方（進み）を作る
  sh(bare(f), ["branch", "local-only", "refs/remotes/origin/main"]);
  sh(bare(f), ["branch", "feature/plain", "refs/remotes/origin/feature/plain"]);
  sh(bare(f), ["branch", "copilot/add-tests", "refs/remotes/origin/copilot/add-tests"]);
  commitOnSource(f, "feature/plain", "docs/more.md");
  f.k.project.fetch();
  const list = f.k.branches();
  const names = list.map((b) => b.branch);
  // チェックアウト中（claude/fix-login）・Orphan は出ない。既定ブランチ（main）はチェックアウトされていなければ出る
  assert.ok(!names.includes("claude/fix-login") && !names.includes("agent-board"), names.join(","));
  assert.ok(names.includes("main"), names.join(","));
  const only = branchOf(f, "local-only");
  assert.ok(only && only.local && !only.remote && only.ahead === null && only.merged);
  const plain = branchOf(f, "feature/plain");
  assert.ok(plain && plain.local && plain.remote);
  assert.deepEqual([plain.ahead, plain.behind], [0, 1]);
  assert.ok(plain.merged, "遅れているだけなら取り込み済み");
  assert.equal(plain.subject, "more on feature/plain", "新しい方のコミット");
  const tests = branchOf(f, "copilot/add-tests");
  assert.deepEqual([tests?.ahead, tests?.behind], [0, 0]);
  assert.equal(tests?.agent, "copilot");
  // ローカルにしかないコミットがあれば取り込み済みではない
  localOnlyWithCommit(f);
  assert.ok(!branchOf(f, "local-only")?.merged);
  // リモートにだけあり 90 日を超えたものは出ないが、ローカルにあるもの・既定ブランチは出る
  const later = (parseTime(plain.lastCommitAt) ?? 0) + 91 * DAY_MS;
  const old = f.k.branches(later).map((b) => b.branch);
  assert.ok(old.includes("local-only") && old.includes("feature/plain") && old.includes("main"), old.join(","));
  assert.ok(!old.includes("claude/fix-login"));
  // remote と既定ブランチ以外の対象（リモートにあるもの）が一致する
  assert.deepEqual(sorted(f.k.remote().map((r) => r.branch)), sorted(list.filter((b) => b.remote && b.branch !== "main").map((b) => b.branch)));
});

test("TC-BR-002 Pull はブランチと Worktree を早送りし、分岐していれば取り込まない", () => {
  const f = makeFixture();
  // Worktree のないローカルブランチ
  sh(bare(f), ["branch", "feature/plain", "refs/remotes/origin/feature/plain"]);
  commitOnSource(f, "feature/plain", "docs/more.md");
  const r = f.k.pull("feature/plain");
  assert.ok(r.updated && r.worktree === null);
  assert.equal(sh(bare(f), ["rev-parse", "refs/heads/feature/plain"]), sh(f.src, ["rev-parse", "feature/plain"]));
  assert.ok(!f.k.pull("feature/plain").updated, "最新なら何もしない");
  // Worktree でチェックアウト中のブランチ（未コミット変更があっても、ぶつからなければ取り込む）
  const wt = addLogin(f);
  fs.writeFileSync(path.join(wt.path, "README.md"), "changed\n");
  commitOnSource(f, "claude/fix-login", "apps/web/more.ts");
  const r2 = f.k.pull("claude/fix-login");
  assert.ok(r2.updated && r2.worktree !== null);
  assert.ok(exists(wt.path, "apps/web/more.ts"));
  assert.equal(fs.readFileSync(path.join(wt.path, "README.md"), "utf8"), "changed\n", "変更はそのまま");
  // 分岐していれば取り込まない
  write(wt.path, [["local.txt", "x\n"]]);
  sh(wt.path, ["add", "local.txt"]);
  sh(wt.path, ["commit", "-qm", "local"]);
  commitOnSource(f, "claude/fix-login", "apps/web/more2.ts");
  const head = sh(wt.path, ["rev-parse", "HEAD"]);
  assert.equal(
    code(() => f.k.pull("claude/fix-login")),
    ErrorCode.NotFastForward,
  );
  assert.equal(sh(wt.path, ["rev-parse", "HEAD"]), head);
  // ローカルにない・リモートにないブランチ
  assert.equal(
    code(() => f.k.pull("copilot/add-tests")),
    ErrorCode.NotFound,
  );
  sh(bare(f), ["branch", "local-only", "refs/remotes/origin/main"]);
  assert.equal(
    code(() => f.k.pull("local-only")),
    ErrorCode.NotFound,
  );
  assert.equal(
    code(() => f.k.pull("-x")),
    ErrorCode.InvalidArgument,
  );
});

/** 同じ origin を使う別のプロジェクト（別の PC 相当）。`user` は使用者名 */
function secondPc(f: Fixture, user: string): Kumie {
  const root2 = path.join(f.tmp, `proj-${user.replaceAll(" ", "-")}`);
  initProject(root2, f.url, f.registry);
  configureBare(root2);
  sh(path.join(root2, ".bare"), ["config", "user.name", user]);
  return Kumie.open(root2).withGithub(false);
}

test("TC-BR-003 削除は既定・チェックアウト中・Orphan・未取り込み・使用中を守る", () => {
  const f = makeFixture();
  const del = (b: string, local: boolean, remote: boolean, force: boolean) => f.k.deleteBranch(b, { local, remote, force });
  addLogin(f);
  assert.equal(
    code(() => del("main", true, false, false)),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => del("claude/fix-login", true, false, false)),
    ErrorCode.InvalidArgument,
    "チェックアウト中",
  );
  assert.equal(
    code(() => del("agent-board", false, true, false)),
    ErrorCode.InvalidArgument,
    "Orphan",
  );
  assert.equal(
    code(() => del("copilot/add-tests", true, false, false)),
    ErrorCode.NotFound,
    "ローカルにない",
  );
  // 取り込み済みのローカルは消せる（指定なしはローカルだけ）
  sh(bare(f), ["branch", "feature/plain", "refs/remotes/origin/feature/plain"]);
  f.k.deleteBranch("feature/plain", {});
  assert.ok(branchOf(f, "feature/plain")?.remote, "リモートは残る");
  assert.ok(!branchOf(f, "feature/plain")?.local);
  // 既定ブランチに取り込まれていないリモートは --force が要る
  assert.equal(error(() => del("feature/plain", false, true, false)).code, ErrorCode.UnmergedBranch);
  assert.ok(sh(f.src, ["branch", "--list", "feature/plain"]).includes("feature/plain"));
  del("feature/plain", false, true, true);
  assert.equal(sh(f.src, ["branch", "--list", "feature/plain"]), "", "origin から消える");
  assert.equal(branchOf(f, "feature/plain"), undefined);
  // ローカルにしかないコミットは --force が要る
  sh(bare(f), ["branch", "local-only", "refs/remotes/origin/main"]);
  localOnlyWithCommit(f);
  assert.equal(
    code(() => del("local-only", true, false, false)),
    ErrorCode.UnmergedBranch,
  );
  del("local-only", true, false, true);
  // 他の人の使用中の記録があれば --force が要る
  secondPc(f, "Other Person").useBranch("copilot/add-tests");
  f.k.project.fetch();
  sh(bare(f), ["branch", "copilot/add-tests", "refs/remotes/origin/copilot/add-tests"]);
  const e = error(() => del("copilot/add-tests", true, false, false));
  assert.equal(e.code, ErrorCode.BranchInUse);
  assert.ok(e.message.includes("Other Person@"), e.message);
  del("copilot/add-tests", true, false, true);
});

test("TC-AGT-009 使用中の記録をリモートホワイトボードで共有する", () => {
  const f = makeFixture();
  const me = identity(f.k.project);
  assert.ok(me);
  assert.equal(me.user, "Kumie Test");
  assert.ok(!f.k.usage().exists, "記録がなければ空");
  // 作成で自動に記録し、Worktree 名と担当も残す
  const [wt, warning] = f.k.addWithUsage({ name: "wt-login", branch: "claude/fix-login" });
  assert.equal(warning, undefined, warning);
  const recs = f.k.usage().branches["claude/fix-login"] ?? [];
  assert.equal(recs.length, 1);
  assert.deepEqual([recs[0]?.user, recs[0]?.host], [me.user, me.host]);
  assert.equal(recs[0]?.worktree, "wt-login");
  assert.equal(recs[0]?.assignee, "claude-code");
  const since = recs[0]?.since;
  // origin の remote-board に JSON で push され、Orphan のまま。ホワイトボードの一覧には出ない
  const pushed = JSON.parse(sh(f.src, ["show", "remote-board:.kumie/branch-usage.json"])) as {
    version: number;
    branches: Record<string, Array<{ user: string }>>;
  };
  assert.equal(pushed.version, 1);
  assert.equal(pushed.branches["claude/fix-login"]?.[0]?.user, "Kumie Test");
  const rb = f.k.remoteBoard();
  assert.equal(rb.list().entries.length, 0);
  assert.equal(
    code(() => rb.show(".kumie/branch-usage.json")),
    ErrorCode.InvalidArgument,
  );
  assert.equal(
    code(() => rb.append(".kumie/x.md", "x", "human")),
    ErrorCode.InvalidArgument,
  );
  assert.equal(f.k.orphans().filter((b) => b.branch === "remote-board").length, 1);
  // 記録し直しても開始日時は変わらず、内容が同じならコミットしない
  const commits = sh(f.src, ["rev-list", "--count", "remote-board"]);
  f.k.useBranch("claude/fix-login");
  assert.equal(f.k.usage().branches["claude/fix-login"]?.[0]?.since, since);
  assert.equal(sh(f.src, ["rev-list", "--count", "remote-board"]), commits);
  // 別の PC の記録は、Fetch で見える。並んだ記録は競合として扱える
  const other = secondPc(f, "Other Person");
  other.useBranch("claude/fix-login");
  other.useBranch("feature/plain");
  assert.equal(f.k.usage().branches["claude/fix-login"]?.length, 1, "Fetch するまで手元は古いまま");
  f.k.project.fetch();
  assert.deepEqual(others(f.k.usage(), "claude/fix-login"), [`Other Person@${me.host}`]);
  assert.equal(branchOf(f, "feature/plain")?.usage[0]?.user, "Other Person");
  // takeover で他の使用者の記録を消して自分のみにする（自分の since は維持）
  const taken = f.k.useBranch("claude/fix-login", { takeover: true }).branches["claude/fix-login"] ?? [];
  assert.equal(taken.length, 1);
  assert.deepEqual([taken[0]?.user, taken[0]?.host, taken[0]?.since], [me.user, me.host, since]);
  // 他の使用者が再度記録したあと、削除で自分の記録だけを消す
  other.useBranch("claude/fix-login");
  f.k.project.fetch();
  assert.equal(f.k.removeWithUsage(wt.name, false), undefined);
  const u = f.k.usage().branches["claude/fix-login"] ?? [];
  assert.equal(u.length, 1);
  assert.equal(u[0]?.user, "Other Person");
  assert.equal(
    code(() => f.k.releaseBranch("-bad")),
    ErrorCode.InvalidArgument,
  );
  // 生のホスト名ではなく短い匿名 ID になり、git config kumie.host / KUMIE_HOST で明示指定できる
  const prevHost = process.env.KUMIE_HOST;
  try {
    delete process.env.KUMIE_HOST;
    assert.match(identity(f.k.project)?.host ?? "", /^pc-[0-9a-f]{6}$/);
    sh(bare(f), ["config", "kumie.host", "home-pc"]);
    assert.equal(identity(f.k.project)?.host, "home-pc");
    process.env.KUMIE_HOST = "env-pc";
    assert.equal(identity(f.k.project)?.host, "env-pc");
  } finally {
    if (prevHost === undefined) delete process.env.KUMIE_HOST;
    else process.env.KUMIE_HOST = prevHost;
  }
});

test("TC-AGT-010 使用中の記録には user.name が要り、自動の記録の失敗では Worktree を残す", () => {
  const f = makeFixture();
  sh(bare(f), ["config", "--unset", "user.name"]);
  // グローバルの設定があれば使われるため、この確認は設定がない環境でだけ行う
  if (identity(f.k.project) === null) {
    assert.equal(
      code(() => f.k.useBranch("feature/plain")),
      ErrorCode.InvalidArgument,
    );
    const [wt, warning] = f.k.addWithUsage({ name: "wt-a" });
    assert.ok(warning?.includes("user.name"));
    assert.ok(fs.existsSync(wt.path), "記録に失敗しても Worktree は作られる");
  }
});

test("TC-WT-008 外部ツールで開く", () => {
  const f = makeFixture();
  const wt = addWeb(f);
  // VS Code 型の配置: <root>\bin\code.cmd が "%~dp0..\Code.exe" を呼ぶ。バッチではなく本体を起動する
  const root = tempDir();
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "code.cmd"), '@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0..\\Code.exe" "%~dp0..\\resources\\app\\out\\cli.js" %*\r\n');
  fs.writeFileSync(path.join(root, "Code.exe"), "");
  // バッチから本体を割り出せなければ、同じ名前の .exe を使う
  fs.writeFileSync(path.join(bin, "antigravity.cmd"), "@echo off\r\n");
  fs.writeFileSync(path.join(bin, "antigravity.exe"), "");
  const program = (l: Launch): [string, string[]] => {
    assert.equal(l.kind, "program", JSON.stringify(l));
    return l.kind === "program" ? [l.program, l.args] : ["", []];
  };
  const [p, args] = program(plan("vscode", wt.path, bin));
  assert.equal(p, path.join(root, "Code.exe"));
  assert.deepEqual(args, [wt.path.replaceAll("/", "\\")]);
  assert.equal(program(plan("antigravity", wt.path, bin))[0], path.join(bin, "antigravity.exe"));
  const e = error(() => plan("vscode", wt.path, undefined));
  assert.equal(e.code, ErrorCode.Unsupported);
  assert.ok(e.message.includes("`code`"));
  const link = plan("claude", wt.path, undefined);
  assert.equal(link.kind, "url");
  const url = link.kind === "url" ? link.url : "";
  assert.ok(url.startsWith("claude://code/new?folder=") && !url.includes("\\") && !url.includes(" "), url);
  // 名前から Worktree を決めて開く（実際には開かない）
  let seen: Launch | undefined;
  const l = f.k.openIn("wt-web", "claude", {
    open(x) {
      seen = x;
    },
  });
  assert.deepEqual(seen, l);
  assert.ok(l.kind === "url" && l.url.startsWith("claude://"));
  // 関連付けがなければ UNSUPPORTED と、入れるべきアプリを知らせる
  const e2 = error(() =>
    f.k.openIn("wt-web", "claude", {
      open() {
        throw new Error("no association");
      },
    }),
  );
  assert.equal(e2.code, ErrorCode.Unsupported);
  assert.ok(e2.message.includes("Claude デスクトップアプリ"), e2.message);
  const noop = { open() {} };
  assert.equal(
    code(() => f.k.openIn("none", "vscode", noop)),
    ErrorCode.NotFound,
  );
  // エディタの API で開くホスト（拡張）は、PATH のコマンドがなくても開ける
  let hosted: Launch | undefined;
  const h = f.k.openIn("wt-web", "vscode", {
    plan: (app, folder, newWindow) => ({ kind: "host", app, folder, newWindow }),
    open(x) {
      hosted = x;
    },
  });
  assert.equal(h.kind, "host");
  assert.deepEqual(hosted, h);
  // 既定は新しいウィンドウ。指定すれば同じウィンドウで開く対象をホストに渡す
  assert.ok(h.kind === "host" && h.newWindow);
  const same = f.k.openIn("wt-web", "vscode", { plan: (app, folder, newWindow) => ({ kind: "host", app, folder, newWindow }), open() {} }, { newWindow: false });
  assert.ok(same.kind === "host" && !same.newWindow);
  fs.rmSync(wt.path, { recursive: true, force: true });
  assert.equal(
    code(() => f.k.openIn("wt-web", "vscode", noop)),
    ErrorCode.NotFound,
    "フォルダなし",
  );
});

// ---- LCK ----

test("TC-LCK-001 ロックは処理を 1 つずつにし、所有者のいないロックを取り除く", async () => {
  const dir = tempDir();
  const lock = path.join(dir, "x.lock");
  const log = path.join(dir, "log.txt");
  await runChildren(Array.from({ length: 5 }, () => ["lock", lock, log]));
  const lines = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.equal(lines.length, 10);
  for (let i = 0; i < lines.length; i += 2) {
    const [s, e] = [lines[i]?.split(" "), lines[i + 1]?.split(" ")];
    assert.ok(s?.[0] === "start" && e?.[0] === "end" && s[1] === e[1], `重なった: ${lines.join(" / ")}`);
  }
  assert.ok(!fs.existsSync(lock), "使い終わったロックは消える");

  const now = Date.now();
  fs.writeFileSync(lock, JSON.stringify({ pid: 2 ** 22 + 12345, at: now }));
  assert.equal(
    withLock(lock, 3000, () => "ok"),
    "ok",
    "所有者のいないロックは取り除く",
  );

  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: now }));
  assert.equal(
    code(() => withLock(lock, 300, () => "x")),
    ErrorCode.LockTimeout,
  );
});

test("非同期の読み取り（listAsync・branchesAsync・usageAsync・infoAsync・orphansAsync）は同期版と同じ結果を返す", async () => {
  const f = makeFixture();
  addWeb(f);
  f.k.remoteBoard().post("note.md", "# Note\n", false);
  const now = Date.now();
  const [infoA, listA, branchesA, usageA, orphansA] = await Promise.all([
    f.k.infoAsync(),
    f.k.listAsync(),
    f.k.branchesAsync(now),
    f.k.usageAsync(),
    f.k.orphansAsync(),
  ]);
  assert.deepEqual(infoA, f.k.info());
  assert.deepEqual(listA, f.k.list());
  assert.deepEqual(branchesA, f.k.branches(now));
  assert.deepEqual(usageA, f.k.usage());
  assert.deepEqual(orphansA, f.k.orphans());

  const snap = await dashboardFastAsync(f.k.project, f.k.meta, now);
  assert.equal(snap.info.defaultBranch, f.k.info().defaultBranch);
  assert.deepEqual(
    snap.worktrees.map((w) => w.name),
    listA.map((w) => w.name),
  );
  assert.ok(!snap.branches.some((b) => b.branch === "remote-board"), "既定のリモートホワイトボードは除外される");
  writeDashboardCache(f.k.project, { info: infoA, worktrees: listA, branches: branchesA, usage: usageA, orphans: orphansA.map((o) => o.branch) });
  const cached = readDashboardCache(f.k.project);
  assert.equal(cached?.worktrees?.length, listA.length);
  assert.equal(cached?.branches?.length, branchesA.length);
});

test("projects.init / projects.add は既存登録済みの別プロジェクトが末尾にあっても対象プロジェクトを返す", () => {
  const f = makeFixture();
  const root1 = path.join(f.tmp, "proj-first");
  const root2 = path.join(f.tmp, "proj-second");
  initProject(root1, f.url, f.registry);
  initProject(root2, f.url, f.registry);

  const ctx: IpcContext = {
    registry: f.registry,
    version: "0.0.0",
    useGithub: false,
    opener: {
      plan: () => undefined,
      open: () => {},
      revealFolder: () => {},
    },
  };

  // proj-first を空にして再クローンしても、末尾の proj-second ではなく proj-first が返る
  fs.rmSync(root1, { recursive: true, force: true });
  const initRes = dispatch(ctx, "projects.init", { dir: root1, url: f.url }) as {
    projects: ProjectEntry[];
    project?: ProjectEntry;
  };
  assert.equal(initRes.projects.length, 3);
  assert.equal(initRes.project?.name, "proj-first");

  const addRes = dispatch(ctx, "projects.add", { root: root1 }) as {
    projects: ProjectEntry[];
    project?: ProjectEntry;
  };
  assert.equal(addRes.project?.id, initRes.project?.id);
  assert.equal(addRes.project?.name, "proj-first");
});

