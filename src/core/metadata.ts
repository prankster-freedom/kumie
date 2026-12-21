// `.kumie/metadata.json` の読み書き（FR-030、ARC-010）。

import * as fs from "node:fs";
import * as path from "node:path";
import { KumieError, errno } from "./error.ts";
import { DEFAULT_TIMEOUT_MS, withLock } from "./lock.ts";
import { ASSIGNEES, ENVIRONMENTS, type Formation, type MetadataFile, STATUSES, type WorktreeMeta, sortedRecord } from "./types.ts";
import { isoNow, writeAtomic } from "./util.ts";

const META_STR_KEYS = ["assignee", "environment", "task", "status", "note", "formationId", "role"] as const;

/** メタデータの属性の順（JSON の出力を Rust 版とそろえる） */
export function orderedMeta(m: WorktreeMeta): WorktreeMeta {
  const out: WorktreeMeta = {};
  for (const k of META_STR_KEYS) {
    if (m[k] !== undefined && m[k] !== null) out[k] = m[k];
  }
  if (typeof m.roleOrder === "number" && Number.isFinite(m.roleOrder)) out.roleOrder = m.roleOrder;
  if (m.updatedAt !== undefined && m.updatedAt !== null) out.updatedAt = m.updatedAt;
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
      const formations =
        v.formations && typeof v.formations === "object" && !Array.isArray(v.formations) ? { ...v.formations } : undefined;
      return formations && Object.keys(formations).length > 0 ? { version: v.version, worktrees, formations } : { version: v.version, worktrees };
    } catch {
      return { version: 1, worktrees: {} };
    }
  }

  get(name: string): WorktreeMeta {
    return this.read().worktrees[name] ?? {};
  }

  private write(data: MetadataFile): void {
    const hasFormations = data.formations && Object.keys(data.formations).length > 0;
    const body: MetadataFile = hasFormations
      ? { version: data.version, worktrees: sortedRecord(data.worktrees), formations: sortedRecord(data.formations!) }
      : { version: data.version, worktrees: sortedRecord(data.worktrees) };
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
      for (const k of META_STR_KEYS) {
        const v = patch[k];
        if (v === undefined || v === null) continue;
        if (v === "") delete next[k];
        else next[k] = v;
      }
      if (patch.roleOrder !== undefined) {
        if (typeof patch.roleOrder === "number" && Number.isFinite(patch.roleOrder) && patch.roleOrder >= 0) {
          next.roleOrder = Math.trunc(patch.roleOrder);
        } else {
          delete next.roleOrder;
        }
      }
      if (!next.formationId) {
        delete next.role;
        delete next.roleOrder;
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

  /** 保存済みのマルチエージェント構成一覧（FR-037） */
  listFormations(): Record<string, Formation> {
    return this.read().formations ?? {};
  }

  getFormation(id: string): Formation | undefined {
    return this.listFormations()[id];
  }

  saveFormation(formation: Formation): Formation {
    fs.mkdirSync(this.metaDir, { recursive: true });
    return withLock(this.lockFile, DEFAULT_TIMEOUT_MS, () => {
      const data = this.read();
      const formations = { ...(data.formations ?? {}) };
      formations[formation.id] = formation;
      data.formations = formations;
      this.write(data);
      return formation;
    });
  }

  /** 構成定義を削除し、所属していた Worktree の紐づけを外す。影響した Worktree 名を返す */
  removeFormation(id: string): string[] {
    fs.mkdirSync(this.metaDir, { recursive: true });
    return withLock(this.lockFile, DEFAULT_TIMEOUT_MS, () => {
      const data = this.read();
      const formations = { ...(data.formations ?? {}) };
      if (!(id in formations)) {
        throw KumieError.notFound(`構成が見つかりません: ${id}`);
      }
      delete formations[id];
      data.formations = formations;
      const updated: string[] = [];
      for (const [wtName, wtMeta] of Object.entries(data.worktrees)) {
        if (wtMeta.formationId === id) {
          const next: WorktreeMeta = { ...wtMeta };
          delete next.formationId;
          delete next.role;
          delete next.roleOrder;
          next.updatedAt = isoNow();
          data.worktrees[wtName] = orderedMeta(next);
          updated.push(wtName);
        }
      }
      this.write(data);
      return updated;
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
