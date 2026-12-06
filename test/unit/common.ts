// テスト専用のリポジトリを作る（利用者向けのサンプルには依存しない）。
//
// テストは同じプロセスで順に動く。環境変数（作成者・改行・登録簿の場所）はプロセス全体に設定せず、
// git の子プロセスごと・プロジェクトのベアリポジトリの設定・`new Registry` の引数で渡す。

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { type ErrorCode, Kumie, KumieError, Registry, initProject } from "../../src/core/index.ts";

/** ソースリポジトリの `main` の構成。ファイル数の期待値はこの定義から数える */
export const MAIN_FILES: Array<[string, string]> = [
  ["README.md", "# fixture\n"],
  ["package.json", "{}\n"],
  ["apps/README.md", "apps\n"],
  ["apps/web/index.ts", "export const web = 1;\n"],
  ["apps/web/src/app.ts", "export const app = 2;\n"],
  ["apps/web/src/view.ts", "export const view = 3;\n"],
  ["apps/api/main.go", "package main\n"],
  ["apps/api/handler/h.go", "package handler\n"],
  ["packages/types/index.ts", "export type T = 1;\n"],
  ["docs/guide.md", "# guide\n"],
];

/** エージェントのブランチ（ブランチ名と追加するファイル） */
export const AGENT_BRANCHES: Array<[string, string]> = [
  ["claude/fix-login", "apps/web/login.ts"],
  ["copilot/add-tests", "apps/api/test.go"],
  ["feature/plain", "docs/plain.md"],
];

/** Orphan ブランチ `agent-board` のファイル */
export const ORPHAN_FILES: Array<[string, string]> = [
  ["notes.md", "# Board\n\nhello from orphan\n"],
  ["logs/day1.txt", "log\n"],
];

/** テスト用の git の環境（作成者と、Windows の改行変換の無効化） */
export const GIT_ENV: Record<string, string> = {
  GIT_AUTHOR_NAME: "Kumie Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Kumie Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "core.autocrlf",
  GIT_CONFIG_VALUE_0: "false",
};

/** git を動かし、標準出力（前後の空白を除く）を返す。失敗したらテストを失敗にする */
export function sh(cwd: string, args: string[]): string {
  const r = spawnSync("git", args, { cwd, env: { ...process.env, ...GIT_ENV }, encoding: "utf8", windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** git を動かし、終了コードを返す */
export function shStatus(cwd: string, args: string[]): number | null {
  return spawnSync("git", args, { cwd, env: { ...process.env, ...GIT_ENV }, windowsHide: true }).status;
}

export function write(root: string, files: Array<[string, string]>): void {
  for (const [p, text] of files) {
    const f = path.join(root, p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
}

const temps: string[] = [];

/** 一時ディレクトリ（実パス。git が返すパスと比べられるように）。`cleanup` で消す */
export function tempDir(): string {
  const base = process.env.KUMIE_TEST_TMP || os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(fs.realpathSync.native(base), "kumie-test-")));
  temps.push(dir);
  return dir;
}

/** 作った一時ディレクトリを消す（after フックから呼ぶ） */
export function cleanup(): void {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
}

export function makeSource(tmp: string): string {
  const src = path.join(tmp, "src");
  fs.mkdirSync(src, { recursive: true });
  sh(src, ["init", "-q", "-b", "main"]);
  sh(src, ["config", "uploadpack.allowFilter", "true"]);
  sh(src, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
  write(src, MAIN_FILES);
  sh(src, ["add", "."]);
  sh(src, ["commit", "-qm", "init"]);
  for (const [b, file] of AGENT_BRANCHES) {
    sh(src, ["switch", "-q", "-c", b]);
    write(src, [[file, `${b}\n`]]);
    sh(src, ["add", "."]);
    sh(src, ["commit", "-qm", `work on ${b}`]);
    sh(src, ["switch", "-q", "main"]);
  }
  sh(src, ["switch", "-q", "--orphan", "agent-board"]);
  write(src, ORPHAN_FILES);
  sh(src, ["add", "notes.md", "logs/day1.txt"]);
  sh(src, ["commit", "-qm", "board"]);
  sh(src, ["switch", "-q", "main"]);
  return src;
}

/** `file://` の URL（Windows は `file:///C:/...`） */
export function fileUrl(p: string): string {
  return pathToFileURL(p).href;
}

export interface Fixture {
  tmp: string;
  src: string;
  root: string;
  url: string;
  registry: Registry;
  k: Kumie;
  wtPath(name: string): string;
}

/** ベアリポジトリにテスト用の設定を書く（改行変換の無効化と、`git stash` が要る作成者） */
export function configureBare(root: string): void {
  const bare = path.join(root, ".bare");
  sh(bare, ["config", "core.autocrlf", "false"]);
  sh(bare, ["config", "user.name", "Kumie Test"]);
  sh(bare, ["config", "user.email", "test@example.invalid"]);
}

/** ソースを作り、プロジェクトを初期化する。登録簿もテストごとに分ける */
export function makeFixture(): Fixture {
  const tmp = tempDir();
  const registry = new Registry(path.join(tmp, "home"));
  const src = makeSource(tmp);
  const url = fileUrl(src);
  const root = path.join(tmp, "proj");
  initProject(root, url, registry);
  configureBare(root);
  const k = Kumie.open(root).withGithub(false);
  const real = fs.realpathSync.native(root);
  return { tmp, src, root: real, url, registry, k, wtPath: (name) => path.join(real, "worktrees", name) };
}

/** ベアリポジトリで中身（Blob）が未取得のオブジェクト数（NFR-002 の確認） */
export function missingBlobs(root: string): number {
  return sh(path.join(root, ".bare"), ["rev-list", "--objects", "--all", "--missing=print"])
    .split("\n")
    .filter((l) => l.startsWith("?")).length;
}

/** 例外のエラーコード（例外が出なければテストを失敗にする） */
export function code(f: () => unknown): ErrorCode {
  try {
    f();
  } catch (e) {
    assert.ok(e instanceof KumieError, `KumieError ではない: ${String(e)}`);
    return e.code;
  }
  assert.fail("エラーになるはず");
}

/** 例外を取り出す（例外が出なければテストを失敗にする） */
export function error(f: () => unknown): KumieError {
  try {
    f();
  } catch (e) {
    assert.ok(e instanceof KumieError, `KumieError ではない: ${String(e)}`);
    return e;
  }
  assert.fail("エラーになるはず");
}

export const DAY_MS = 86_400_000;
