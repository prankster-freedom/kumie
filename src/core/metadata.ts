import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { invalid } from './errors.js';
import { withLock } from './lock.js';
import {
  ASSIGNEES,
  ENVIRONMENTS,
  STATUSES,
  type MetadataFile,
  type WorktreeMeta,
} from './types.js';

// .soratree/metadata.json の読み書き（FR-030、ARC-010）。

export class MetadataStore {
  readonly file: string;
  private readonly lockFile: string;

  constructor(private readonly metaDir: string) {
    this.file = join(metaDir, 'metadata.json');
    this.lockFile = join(metaDir, 'metadata.lock');
  }

  async read(): Promise<MetadataFile> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8')) as MetadataFile;
      if (data && typeof data.worktrees === 'object' && data.worktrees) return data;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    return { version: 1, worktrees: {} };
  }

  async get(name: string): Promise<WorktreeMeta> {
    return (await this.read()).worktrees[name] ?? {};
  }

  private async write(data: MetadataFile): Promise<void> {
    await mkdir(this.metaDir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n');
    await rename(tmp, this.file);
  }

  /** 指定した属性だけを更新する。空文字は属性の削除とみなす。 */
  async update(name: string, patch: WorktreeMeta): Promise<WorktreeMeta> {
    validateMeta(patch);
    await mkdir(this.metaDir, { recursive: true });
    return withLock(this.lockFile, async () => {
      const data = await this.read();
      const next: WorktreeMeta = { ...data.worktrees[name] };
      for (const [k, v] of Object.entries(patch) as [keyof WorktreeMeta, string | undefined][]) {
        if (v === undefined || k === 'updatedAt') continue;
        if (v === '') delete next[k];
        else (next as Record<string, string>)[k] = v;
      }
      next.updatedAt = new Date().toISOString();
      data.worktrees[name] = next;
      await this.write(data);
      return next;
    });
  }

  async remove(name: string): Promise<void> {
    await mkdir(this.metaDir, { recursive: true });
    await withLock(this.lockFile, async () => {
      const data = await this.read();
      if (name in data.worktrees) {
        delete data.worktrees[name];
        await this.write(data);
      }
    });
  }
}

export function validateMeta(m: WorktreeMeta): void {
  const a = m.assignee;
  if (a && !(ASSIGNEES as readonly string[]).includes(a) && !/^custom:.+/.test(a)) {
    throw invalid(`作業主体が不正です: ${a}（${ASSIGNEES.join(' / ')} / custom:<名前>）`);
  }
  if (m.status && !(STATUSES as readonly string[]).includes(m.status)) {
    throw invalid(`状態が不正です: ${m.status}（${STATUSES.join(' / ')}）`);
  }
  if (m.environment && !(ENVIRONMENTS as readonly string[]).includes(m.environment)) {
    throw invalid(`実行環境が不正です: ${m.environment}（${ENVIRONMENTS.join(' / ')}）`);
  }
}
