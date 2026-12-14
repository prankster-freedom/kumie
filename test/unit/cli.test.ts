// CLI（src/cli/bin.ts）を別プロセスで動かす。テスト仕様: doc/4.test_spec/cli-ipc.md の TC-CLI-*

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, test } from "node:test";
import { versionLabel } from "../../src/core/index.ts";
import { packageVersion } from "../../src/core/version.ts";
import { GIT_ENV, cleanup, fileUrl, makeSource, sh, tempDir, write } from "./common.ts";

after(cleanup);

const BIN = path.resolve(import.meta.dirname, "../../src/cli/bin.ts");

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

class Cli {
  readonly base: string;
  readonly home: string;
  readonly root: string;
  /** Worktree の作成・削除で使用中を自動で記録するか（FR-036）。既定は止める（他のテストの前提を変えないため） */
  autoUsage = false;

  constructor() {
    this.base = tempDir();
    this.home = path.join(this.base, "home");
    this.root = path.join(this.base, "proj");
  }

  env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    // 拡張が足すターミナルの設定（KUMIE_NODE 等）や利用者の投稿者名は引き継がない
    const { KUMIE_AUTHOR: _a, KUMIE_NODE: _n, KUMIE_URI_SCHEME: _s, KUMIE_CODE: _c, ...rest } = process.env;
    return {
      ...rest,
      ...GIT_ENV,
      KUMIE_HOME: this.home,
      KUMIE_NO_GITHUB: "1",
      KUMIE_CODE: path.join(this.base, "no-such-code.exe"),
      KUMIE_NO_USAGE: this.autoUsage ? "0" : "1",
      COMPUTERNAME: "PC-TEST",
      ...extra,
    };
  }

  runIn(cwd: string, args: string[], input?: string, extraEnv?: NodeJS.ProcessEnv): Run {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd, env: this.env(extraEnv), input: input ?? "", encoding: "utf8", windowsHide: true });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }

  run(cwd: string, args: string[]): Run {
    return this.runIn(cwd, args);
  }

  json(cwd: string, args: string[]): any {
    const r = this.run(cwd, [...args, "--json"]);
    assert.equal(r.code, 0, `${args.join(" ")}: ${r.stderr}${r.stdout}`);
    return JSON.parse(r.stdout);
  }

  /** `clone` → `add wt-a`（スパース・割り当て）までを行う */
  withProject(): this {
    const src = makeSource(this.base);
    const r = this.run(this.base, ["clone", fileUrl(src), this.root]);
    assert.equal(r.code, 0, r.stderr);
    const wt = this.json(this.root, ["add", "wt-a", "--sparse", "apps/web,docs", "--assignee", "antigravity", "--task", "#9", "--note", "画面を作る"]);
    assert.deepEqual(wt.sparse, ["apps/web", "docs"]);
    return this;
  }

  wt(): string {
    return path.join(this.root, "worktrees", "wt-a");
  }
}

test("TC-CLI-001 版・ヘルプ・使い方の誤り", () => {
  const c = new Cli();
  assert.equal(c.run(c.base, ["--version"]).stdout.trim(), versionLabel(packageVersion(), process.env.KUMIE_VERSION_OVERRIDE));
  const help = c.run(c.base, ["--help"]);
  assert.equal(help.code, 0);
  assert.ok(help.stdout.includes("kumie <コマンド>"));
  assert.ok(help.stdout.includes("clone <url> [dir]"));
  assert.equal(c.run(c.base, []).code, 2);
  assert.equal(c.run(c.base, ["nope"]).code, 2);
  assert.equal(c.run(c.base, ["init"]).code, 2);
  assert.equal(c.run(c.base, ["clone"]).code, 2);
  assert.equal(c.run(c.base, ["list", "--bogus"]).code, 2);
});

test("TC-CLI-002 clone・add・list の JSON と表", () => {
  const c = new Cli().withProject();
  const existing = c.run(c.base, ["clone", "--existing", c.root]);
  assert.equal(existing.code, 0, existing.stderr);
  const wt = c.json(c.root, ["show", "wt-a"]);
  assert.equal(wt.meta.assignee, "antigravity");
  assert.equal(wt.meta.task, "#9");
  const list = c.json(path.join(c.root, "worktrees"), ["list"]) as Array<{ name: string }>;
  assert.deepEqual(
    list.map((w) => w.name),
    ["wt-a"],
  );
  const text = c.run(c.root, ["list"]).stdout;
  const row = (text.split("\n").find((l) => l.startsWith("wt-a")) ?? "").split(/\s+/);
  assert.deepEqual(row.slice(0, 4), ["wt-a", "wt-a", "antigravity", "active"]);
});

test("TC-CLI-003 エージェントが中から状態を申告し、文脈を読む", () => {
  const c = new Cli().withProject();
  const inside = path.join(c.wt(), "apps", "web");
  const r = c.run(inside, ["status", "set", "blocked", "--note", "API 待ち"]);
  assert.equal(r.code, 0, r.stderr);
  const me = c.json(inside, ["status"]);
  assert.equal(me.meta.status, "blocked");
  assert.equal(me.meta.note, "API 待ち");
  assert.ok(c.json(inside, ["context"]).markdown.includes("状態: blocked"));
  assert.equal(c.run(inside, ["status", "set", "done"]).code, 2);
  assert.equal(c.run(c.root, ["status"]).code, 4, "Worktree の外では見つからない");
});

test("TC-CLI-004 スパースのツリー・設定と、未コミット変更の終了コード", () => {
  const c = new Cli().withProject();
  const wt = c.wt();
  const tree = c.json(wt, ["sparse", "tree"]);
  assert.ok(tree.totalFiles > 0);
  assert.ok(tree.dirs.some((d: { path: string }) => d.path === "apps/api"));
  fs.writeFileSync(path.join(wt, "docs", "guide.md"), "edited\n");
  const r = c.run(c.root, ["sparse", "set", "wt-a", "apps/web"]);
  assert.equal(r.code, 3);
  assert.ok(r.stderr.includes("docs/guide.md"), r.stderr);
  const j = c.run(c.root, ["sparse", "set", "wt-a", "apps/web", "--json"]);
  assert.equal(j.code, 3);
  assert.equal(JSON.parse(j.stdout).error.code, "DIRTY_PATHS");
  assert.deepEqual(c.json(c.root, ["sparse", "set", "wt-a", "apps/web", "--stash"]), ["apps/web"]);
  assert.ok(!fs.existsSync(path.join(wt, "docs")));
});

test("TC-CLI-005 ホワイトボードの作成・標準入力からの追記・閲覧・一覧", () => {
  const c = new Cli().withProject();
  assert.equal(c.run(c.root, ["local-board", "post", "plan.md", "--text", "# Plan"]).code, 0);
  const r = c.runIn(c.wt(), ["local-board", "append", "plan.md"], "標準入力からの追記\n");
  assert.equal(r.code, 0, r.stderr);
  const shown = c.run(c.root, ["local-board", "show", "plan.md"]).stdout;
  assert.ok(shown.includes("antigravity @ wt-a\n\n標準入力からの追記"), shown);
  const list = c.json(c.root, ["local-board", "list"]);
  assert.equal(list[0].name, "plan.md");
  assert.equal(list.length, 1);
  assert.equal(c.run(c.root, ["local-board", "show", "../x"]).code, 2);
  // 担当が未指定の Worktree からは、投稿者名の指定がないと追記できない
  assert.equal(c.run(c.root, ["add", "wt-b"]).code, 0);
  const wtB = path.join(c.root, "worktrees", "wt-b");
  const r2 = c.run(wtB, ["local-board", "append", "plan.md", "--text", "指定なし"]);
  assert.equal(r2.code, 2, r2.stdout);
  assert.ok(r2.stderr.includes("--author"), r2.stderr);
  assert.equal(c.run(wtB, ["local-board", "append", "plan.md", "--text", "指定あり", "--author", "taro @ wt-b"]).code, 0);
  const shown2 = c.run(c.root, ["local-board", "show", "plan.md"]).stdout;
  assert.ok(shown2.includes("taro @ wt-b\n\n指定あり") && !shown2.includes("指定なし"), shown2);
});

test("TC-CLI-009 リモートホワイトボードと、両方のホワイトボードの読み取り", () => {
  const c = new Cli().withProject();
  const src = path.join(c.base, "src");
  const empty = c.run(c.root, ["remote-board", "list"]);
  assert.equal(empty.code, 0, empty.stderr);
  assert.ok(empty.stdout.includes("まだありません"), empty.stdout);
  // 投稿者は Worktree の担当（ローカルと同じ規則）。書くたびに origin へ push する
  const r = c.runIn(c.wt(), ["remote-board", "append", "plan.md"], "リモートへの追記\n");
  assert.equal(r.code, 0, r.stderr);
  const pushed = sh(src, ["show", "remote-board:plan.md"]);
  assert.ok(pushed.includes("antigravity @ wt-a\n\nリモートへの追記"), pushed);
  assert.equal(c.run(c.root, ["remote-board", "post", "plan.md", "--text", "x"]).code, 1, "既にある");
  assert.equal(c.json(c.root, ["remote-board", "list"]).entries[0].name, "plan.md");
  assert.ok(c.run(c.root, ["remote-board", "show", "plan.md"]).stdout.includes("リモートへの追記"));
  assert.equal(c.run(c.root, ["remote-board", "show", "none.md"]).code, 4);
  assert.equal(c.run(c.root, ["remote-board", "list", "--branch", "main"]).code, 2, "既定ブランチ");
  assert.equal(c.run(c.root, ["remote-board", "list", "--branch", "feature/plain"]).code, 2, "Orphan でない");
  assert.equal(c.run(c.root, ["add", "wt-b"]).code, 0);
  const wtB = path.join(c.root, "worktrees", "wt-b");
  const r2 = c.run(wtB, ["remote-board", "append", "plan.md", "--text", "指定なし"]);
  assert.equal(r2.code, 2, `担当が未指定なら投稿者名が要る: ${r2.stdout}`);
  // board は両方を読み、出どころを示す。同じ名前は両方を表示する
  assert.equal(c.run(c.root, ["local-board", "post", "plan.md", "--text", "ローカルの計画"]).code, 0);
  assert.equal(c.run(c.root, ["local-board", "post", "local-only.md", "--text", "l"]).code, 0);
  const both = c.json(c.root, ["board", "list"]);
  const pairs = (both.entries as Array<{ source: string; name: string }>).map((e) => `${e.source}:${e.name}`).sort();
  assert.deepEqual(pairs, ["local:local-only.md", "local:plan.md", "remote:plan.md"]);
  assert.deepEqual(both.warnings, []);
  const table = c.run(c.root, ["board", "list"]).stdout;
  assert.ok(table.includes("SOURCE") && table.split("\n").some((l) => l.startsWith("remote") && l.includes("plan.md")), table);
  const shown = c.run(c.root, ["board", "show", "plan.md"]).stdout;
  assert.ok(shown.includes("==> local: plan.md <==\nローカルの計画"), shown);
  assert.ok(shown.includes("==> remote（remote-board）: plan.md <==") && shown.includes("リモートへの追記"), shown);
  assert.equal(c.run(c.root, ["board", "show", "local-only.md"]).stdout.trim(), "l");
  assert.equal(c.run(c.root, ["board", "show", "none.md"]).code, 4);
  // リモートを読めなければ、ローカルの結果を出して知らせる（成功のまま）
  const r3 = c.run(c.root, ["board", "list", "--branch", "feature/plain"]);
  assert.equal(r3.code, 0, r3.stderr);
  assert.ok(r3.stdout.includes("local-only.md") && r3.stderr.includes("リモートホワイトボード（feature/plain）を読めませんでした"), r3.stderr);
  const j = c.json(c.root, ["board", "show", "plan.md", "--branch", "feature/plain"]);
  assert.equal(j.results.length, 1);
  assert.equal(j.warnings.length, 1);
  // board では書き込まず、書き先の指定を案内する
  for (const sub of ["post", "append", "delete"]) {
    const r4 = c.run(c.root, ["board", sub, "plan.md", "--text", "x"]);
    assert.equal(r4.code, 2, r4.stdout);
    assert.ok(r4.stderr.includes("local-board") && r4.stderr.includes("remote-board"), r4.stderr);
  }
  // remote-board delete でファイルを削除して push できる
  const del = c.json(c.root, ["remote-board", "delete", "plan.md"]);
  assert.deepEqual(del, { branch: "remote-board", deleted: "plan.md" });
  assert.deepEqual(c.json(c.root, ["remote-board", "list"]).entries, []);
  assert.equal(c.run(c.root, ["remote-board", "delete", "plan.md"]).code, 4, "存在しないファイル");
  // 文脈ファイルは、board と言われたときの読み方・書き方を示す
  const md: string = c.json(c.wt(), ["context"]).markdown;
  assert.ok(md.includes("kumie board list") && md.includes("kumie remote-board append") && md.includes("どちらに書くか"), md);
});

test("TC-CLI-006 remote・orphan・projects・remove", () => {
  const c = new Cli().withProject();
  const pairs = (c.json(c.root, ["remote"]) as Array<{ branch: string; agent: string | null }>).map((r) => [r.branch, r.agent]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  assert.deepEqual(pairs, [
    ["claude/fix-login", "claude-code"],
    ["copilot/add-tests", "copilot"],
    ["feature/plain", null],
  ]);
  const text = c.run(c.root, ["remote"]).stdout;
  const row = (text.split("\n").find((l) => l.startsWith("feature/plain")) ?? "").split(/\s+/);
  assert.equal(row[1], "-", "推測がないブランチ");
  assert.equal(c.json(c.root, ["orphan", "list"])[0].branch, "agent-board");
  assert.ok(c.run(c.root, ["orphan", "show", "agent-board", "notes.md"]).stdout.includes("hello from orphan"));
  const projects = c.json(c.base, ["projects"]);
  assert.equal(projects.length, 1);
  assert.equal(projects[0].root, fs.realpathSync.native(c.root));
  assert.equal(c.run(c.root, ["remove", "wt-a"]).code, 0);
  assert.equal(c.run(c.root, ["remove", "wt-a"]).code, 4);
  assert.equal(c.run(c.base, ["list"]).code, 4, "プロジェクトの外");
});

test("TC-CLI-010 ブランチ・使用中の記録・open のコマンド", () => {
  const c = new Cli();
  c.autoUsage = true;
  c.withProject();
  const src = path.join(c.base, "src");
  const bare = path.join(c.root, ".bare");
  // add で自動に記録される（KUMIE_HOST 未指定時は生のホスト名ではなく短い匿名 ID）
  const usage = c.json(c.root, ["usage"]);
  assert.equal(usage.me.user, "Kumie Test");
  assert.match(usage.me.host, /^pc-[0-9a-f]{6}$/);
  assert.notEqual(usage.me.host, "PC-TEST");
  assert.equal(usage.branches["wt-a"][0].worktree, "wt-a");
  assert.ok(c.run(c.root, ["usage"]).stdout.includes(`Kumie Test@${usage.me.host}`));
  assert.equal(JSON.parse(c.runIn(c.root, ["usage", "--json"], undefined, { KUMIE_HOST: "PC-LABEL" }).stdout).me.host, "PC-LABEL");
  // 名前を省くと Worktree のブランチ
  assert.equal(c.run(c.wt(), ["release"]).code, 0);
  assert.ok(!("wt-a" in c.json(c.root, ["usage"]).branches));
  assert.equal(c.run(c.wt(), ["use"]).code, 0);
  assert.equal(c.runIn(c.root, ["use", "wt-a"], undefined, { GIT_AUTHOR_NAME: "Other" }).code, 0);
  assert.equal(c.json(c.root, ["usage"]).branches["wt-a"].length, 2);
  assert.equal(c.run(c.wt(), ["use", "--takeover"]).code, 0);
  assert.deepEqual(
    c.json(c.root, ["usage"]).branches["wt-a"].map((r: { user: string }) => r.user),
    ["Kumie Test"],
  );
  assert.equal(c.run(c.root, ["use"]).code, 4, "Worktree の外");
  // branch list はローカルも出し、使用中の記録を合わせる
  sh(bare, ["branch", "feature/plain", "refs/remotes/origin/feature/plain"]);
  sh(bare, ["branch", "local-only", "refs/remotes/origin/main"]);
  const list = c.json(c.root, ["branch", "list"]) as Array<Record<string, unknown>>;
  const find = (name: string) => list.find((b) => b.branch === name);
  assert.equal(find("local-only")?.remote, false);
  assert.equal(find("feature/plain")?.behind, 0);
  assert.equal(find("wt-a"), undefined, "チェックアウト中");
  const table = c.run(c.root, ["branch", "list"]).stdout;
  assert.ok(table.includes("AHEAD/BEHIND") && table.split("\n").some((l) => l.startsWith("local-only") && l.includes("local")), table);
  // pull: リモートが進んだら早送り
  sh(src, ["switch", "-q", "feature/plain"]);
  write(src, [["docs/more.md", "more\n"]]);
  sh(src, ["add", "."]);
  sh(src, ["commit", "-qm", "more"]);
  sh(src, ["switch", "-q", "main"]);
  const r = c.run(c.root, ["branch", "pull", "feature/plain"]);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes("取り込みました"), r.stdout);
  assert.ok(c.run(c.root, ["branch", "pull", "feature/plain"]).stdout.includes("最新"));
  assert.equal(c.run(c.root, ["branch", "pull", "copilot/add-tests"]).code, 4, "ローカルにない");
  // delete: 保護は 3、引数の誤りは 2、存在しないものは 4
  assert.equal(c.run(c.root, ["branch", "delete", "main"]).code, 2);
  assert.equal(c.run(c.root, ["branch", "delete", "wt-a"]).code, 2, "チェックアウト中");
  assert.equal(c.run(c.root, ["branch", "delete", "nope"]).code, 4);
  const r2 = c.run(c.root, ["branch", "delete", "feature/plain", "--remote", "--json"]);
  assert.equal(r2.code, 3, r2.stdout);
  assert.ok(r2.stdout.includes("UNMERGED_BRANCH"));
  const r3 = c.run(c.root, ["branch", "delete", "feature/plain", "--local", "--remote", "--force"]);
  assert.equal(r3.code, 0, r3.stderr);
  assert.ok(r3.stdout.includes("ローカルとリモート"));
  assert.equal(sh(src, ["branch", "--list", "feature/plain"]), "");
  assert.equal(c.run(c.root, ["branch", "delete", "local-only"]).code, 0);
  // remove で自分の記録を消す
  assert.equal(c.run(c.root, ["remove", "wt-a", "--force"]).code, 0);
  assert.ok(!("wt-a" in c.json(c.root, ["usage"]).branches));
  // open: ツールの指定がなければ 2、PATH にコマンドがなければ 1（UNSUPPORTED）
  assert.equal(c.run(c.root, ["add", "wt-c"]).code, 0);
  assert.equal(c.run(c.root, ["open", "wt-c"]).code, 2);
  assert.equal(c.run(c.root, ["open", "wt-c", "--with", "emacs"]).code, 2);
  // PATH を git のフォルダだけにする（code はない）
  const gitDir = (process.env.PATH ?? process.env.Path ?? "")
    .split(path.delimiter)
    .find((d) => d !== "" && (fs.existsSync(path.join(d, "git.exe")) || fs.existsSync(path.join(d, "git"))));
  assert.ok(gitDir, "git が PATH にある");
  assert.ok(!fs.existsSync(path.join(gitDir, "code.cmd")) && !fs.existsSync(path.join(gitDir, "code.exe")));
  const r4 = c.runIn(c.root, ["open", "wt-c", "--with", "vscode", "--json"], "", { PATH: gitDir, Path: gitDir });
  assert.equal(r4.code, 1, r4.stderr);
  assert.ok(r4.stdout.includes("UNSUPPORTED"));
});

test("TC-CLI-007 ビルド時の指定の有無による版の表記", () => {
  const v = packageVersion();
  assert.equal(versionLabel(v, `${v} (build id: 12345)`), `${v} (build id: 12345)`);
  assert.equal(versionLabel(v, undefined), v);
  assert.equal(versionLabel(v, ""), v);
});

test("TC-CLI-008 VS Code がなければ ui は失敗する", () => {
  const c = new Cli();
  const r = c.run(c.base, ["ui"]);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("no-such-code.exe"), r.stderr);
  const j = c.run(c.base, ["ui", "--json"]);
  assert.equal(JSON.parse(j.stdout).error.code, "UNSUPPORTED");
});
