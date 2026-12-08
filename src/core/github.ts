// GitHub 連携（FR-021 のサイズ補完、FR-030 のタスク URL）。
//
// `gh` CLI がない・未認証なら undefined を返して黙って退く。

import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { childEnv } from "./git.ts";

export interface GitHubRepo {
  owner: string;
  repo: string;
}

/** https / ssh / scp 形式の github.com の URL から owner/repo を取り出す */
export function parseGithubUrl(url: string | undefined | null): GitHubRepo | undefined {
  if (url === undefined || url === null) return undefined;
  const s = url.trim();
  const pos = s.toLowerCase().indexOf("github.com");
  if (pos < 0) return undefined;
  let rest = s.slice(pos + "github.com".length);
  if (rest.startsWith("/") || rest.startsWith(":")) rest = rest.slice(1);
  else return undefined;
  if (rest.endsWith("/")) rest = rest.slice(0, -1);
  const slash = rest.indexOf("/");
  if (slash < 0) return undefined;
  const owner = rest.slice(0, slash);
  let repo = rest.slice(slash + 1);
  if (repo.toLowerCase().endsWith(".git")) repo = repo.slice(0, -4);
  if (!owner || !repo || repo.includes("/")) return undefined;
  return { owner, repo };
}

/** タスク表記（#12、12、URL）を URL にする。GitHub 以外で番号だけなら undefined */
export function taskUrl(task: string | undefined | null, gh: GitHubRepo | undefined): string | undefined {
  if (task === undefined || task === null) return undefined;
  const lower = task.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) return task;
  const t = task.trim();
  const num = t.startsWith("#") ? t.slice(1) : t;
  if (num !== "" && /^\d+$/.test(num) && gh) return `https://github.com/${gh.owner}/${gh.repo}/issues/${num}`;
  return undefined;
}

/** ツリーサイズ補完（補助情報）のタイムアウト。ネットワーク不調時にツリー表示を塞がないように短めにする */
const GH_TIMEOUT_MS = 8_000;

function runGh(args: string[]): string | undefined {
  const r = spawnSync("gh", args, {
    env: childEnv({ GH_PROMPT_DISABLED: "1" }),
    stdio: ["ignore", "pipe", "ignore"],
    timeout: GH_TIMEOUT_MS,
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) return undefined;
  return r.stdout.toString("utf8");
}

function runGhAsync(args: string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = spawn("gh", args, {
      env: childEnv({ GH_PROMPT_DISABLED: "1" }),
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (v: string | undefined): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(undefined);
    }, GH_TIMEOUT_MS);
    child.stdout?.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", () => finish(undefined));
    child.on("close", (code) => {
      if (code !== 0) finish(undefined);
      else finish(Buffer.concat(chunks).toString("utf8"));
    });
  });
}

/** キャッシュ済みのツリーサイズだけを読む（ネットワークを使わない） */
export function readCachedGithubTreeSizes(treeSha: string, cacheDir: string): Map<string, number> | undefined {
  const cacheFile = path.join(cacheDir, `sizes-${treeSha}.json`);
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Record<string, number>;
    return new Map(Object.entries(cached));
  } catch {
    return undefined;
  }
}

function parseAndCacheTreeSizes(out: string | undefined, treeSha: string, cacheDir: string): Map<string, number> | undefined {
  if (out === undefined) return undefined;
  let data: { truncated?: boolean; tree?: { path: string; type: string; size?: number }[] };
  try {
    data = JSON.parse(out);
  } catch {
    return undefined;
  }
  const sizes = new Map<string, number>();
  for (const e of data.tree ?? []) {
    if (e.type === "blob" && typeof e.size === "number") sizes.set(e.path, e.size);
  }
  // 切り詰められた結果は不完全なのでキャッシュしない
  if (!data.truncated) {
    try {
      const cacheFile = path.join(cacheDir, `sizes-${treeSha}.json`);
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(sizes)));
    } catch {
      // キャッシュに書けなくても結果は返す
    }
  }
  return sizes;
}

/**
 * ツリーの全ファイルのサイズを GitHub API から得る（パス → バイト数）。
 * ツリー ID はローカルとリモートで同じため、ツリー ID 単位でキャッシュする。
 */
export function githubTreeSizes(gh: GitHubRepo, treeSha: string, cacheDir: string): Map<string, number> | undefined {
  const cached = readCachedGithubTreeSizes(treeSha, cacheDir);
  if (cached) return cached;
  const out = runGh(["api", `repos/${gh.owner}/${gh.repo}/git/trees/${treeSha}?recursive=1`]);
  return parseAndCacheTreeSizes(out, treeSha, cacheDir);
}

/** `githubTreeSizes` の非同期版 */
export async function githubTreeSizesAsync(gh: GitHubRepo, treeSha: string, cacheDir: string): Promise<Map<string, number> | undefined> {
  const cached = readCachedGithubTreeSizes(treeSha, cacheDir);
  if (cached) return cached;
  const out = await runGhAsync(["api", `repos/${gh.owner}/${gh.repo}/git/trees/${treeSha}?recursive=1`]);
  return parseAndCacheTreeSizes(out, treeSha, cacheDir);
}
