// `.kumie/metadata.json` の読み書き（FR-030、ARC-010）。

import * as fs from "node:fs";
import * as path from "node:path";
import { KumieError, errno } from "./error.ts";
import { DEFAULT_TIMEOUT_MS, withLock } from "./lock.ts";
import { ASSIGNEES, ENVIRONMENTS, type MetadataFile, STATUSES, type WorktreeMeta, sortedRecord } from "./types.ts";
import { isoNow, writeAtomic } from "./util.ts";

const META_KEYS = ["assignee", "environment", "task", "status", "note"] as const;

/** メタデータの属性の順（JSON の出力を Rust 版とそろえる） */
export function orderedMeta(m: WorktreeMeta): WorktreeMeta {
  const out: WorktreeMeta = {};
  for (const k of [...META_KEYS, "updatedAt"] as const) {
    if (m[k] !== undefined && m[k] !== null) out[k] = m[k];
  }
  return out;
}

export class MetadataStore {
  readonly file: string;
  private readonly metaDir: string;
  private readonly lockFile: string;

  constructor(metaDir: string) {
    this.metaDir = metaDir;
    this.file = path.join(metaDir, "metadata.json");
    this.lockFile = path.join(metaDir, "metadata.lock");
  }

  read(): MetadataFile {
    let text: string;
    try {
      text = fs.readFileSync(this.file, "utf8");
    } catch (e) {
      if (errno(e) === "ENOENT") return { version: 1, worktrees: {} };
      throw e;
    }
    try {
      const v = JSON.parse(text) as Partial<MetadataFile>;
      if (typeof v !== "object" || v === null || typeof v.version !== "number") return { version: 1, worktrees: {} };
      const worktrees: Record<string, WorktreeMeta> = {};
      for (const [k, m] of Object.entries(v.worktrees ?? {})) worktrees[k] = orderedMeta(m ?? {});
      return { version: v.version, worktrees };
    } catch {
      return { version: 1, worktrees: {} };
    }
  }

  get(name: string): WorktreeMeta {
    return this.read().worktrees[name] ?? {};
  }

  private write(data: MetadataFile): void {
    const body = { version: data.version, worktrees: sortedRecord(data.worktrees) };
    writeAtomic(this.file, `${JSON.stringify(body, null, 2)}\n`);
  }

  /**
   * 指定した属性だけを更新する。空文字は属性の削除とみなす。
   * `fresh` のときは前の値を引き継がない（Kumie の外で消された Worktree の古い値が、同じ名前の新しい Worktree に残らないようにする）
   */
  update(name: string, patch: WorktreeMeta, fresh = false): WorktreeMeta {
    validateMeta(patch);
    fs.mkdirSync(this.metaDir, { recursive: true });
    return withLock(this.lockFile, DEFAULT_TIMEOUT_MS, () => {
      const data = this.read();
      const next: WorktreeMeta = fresh ? {} : { ...(data.worktrees[name] ?? {}) };
      for (const k of META_KEYS) {
        const v = patch[k];
        if (v === undefined || v === null) continue;
        if (v === "") delete next[k];
        else next[k] = v;
      }
      next.updatedAt = isoNow();
      const ordered = orderedMeta(next);
      data.worktrees[name] = ordered;
      this.write(data);
      return ordered;
    });
  }

  remove(name: string): void {
    fs.mkdirSync(this.metaDir, { recursive: true });
    withLock(this.lockFile, DEFAULT_TIMEOUT_MS, () => {
      const data = this.read();
      if (name in data.worktrees) {
        delete data.worktrees[name];
        this.write(data);
      }
    });
  }
}

/** 作業主体・状態・実行環境の値を検査する（空文字は削除の指定なので通す） */
export function validateMeta(m: WorktreeMeta): void {
  const a = m.assignee;
  if (a) {
    const custom = a.startsWith("custom:") && a.length > "custom:".length;
    if (!(ASSIGNEES as readonly string[]).includes(a) && !custom) {
      throw KumieError.invalid(`作業主体が不正です: ${a}（${ASSIGNEES.join(" / ")} / custom:<名前>）`);
    }
  }
  if (m.status && !(STATUSES as readonly string[]).includes(m.status)) {
    throw KumieError.invalid(`状態が不正です: ${m.status}（${STATUSES.join(" / ")}）`);
  }
  if (m.environment && !(ENVIRONMENTS as readonly string[]).includes(m.environment)) {
    throw KumieError.invalid(`実行環境が不正です: ${m.environment}（${ENVIRONMENTS.join(" / ")}）`);
  }
}
