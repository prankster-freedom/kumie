// 登録簿（FR-002）。利用者のホームの `.kumie/projects.json`（`KUMIE_HOME` で変更可）。
//
// テストは並行して動くため、場所は環境変数ではなくコンストラクターの引数でも渡せる。

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ErrorCode, KumieError } from "./error.ts";
import { DEFAULT_TIMEOUT_MS, withLock } from "./lock.ts";
import { BARE_DIR, META_DIR, type ProjectEntry } from "./types.ts";
import { isDir, realPath, samePath, writeAtomic } from "./util.ts";

interface RegistryItem {
  root: string;
  name: string;
}

export class Registry {
  readonly home: string;

  constructor(home: string) {
    this.home = home;
  }

  /** `KUMIE_HOME`、なければ `~/.kumie` */
  static fromEnv(): Registry {
    const h = process.env.KUMIE_HOME;
    return new Registry(h ? h : path.join(os.homedir(), META_DIR));
  }

  path(): string {
    return path.join(this.home, "projects.json");
  }

  private read(): RegistryItem[] {
    try {
      const v = JSON.parse(fs.readFileSync(this.path(), "utf8")) as { projects?: RegistryItem[] };
      return Array.isArray(v.projects) ? v.projects.filter((p) => typeof p?.root === "string") : [];
    } catch {
      return [];
    }
  }

  private write(projects: RegistryItem[]): void {
    writeAtomic(this.path(), `${JSON.stringify({ projects }, null, 2)}\n`);
  }

  private locked<T>(f: () => T): T {
    fs.mkdirSync(this.home, { recursive: true });
    return withLock(path.join(this.home, "projects.json.lock"), DEFAULT_TIMEOUT_MS, f);
  }

  list(): ProjectEntry[] {
    return this.read().map((p, i) => ({
      id: i + 1,
      name: p.name ?? "",
      root: p.root,
      exists: isDir(path.join(p.root, BARE_DIR)),
    }));
  }

  /** 番号（1 から）で引く */
  get(id: number): ProjectEntry {
    const p = this.list().find((x) => x.id === id);
    if (!p) throw KumieError.notFound(`プロジェクトが見つかりません: ${id}`);
    return p;
  }

  /** ルートで引く */
  find(root: string): ProjectEntry | undefined {
    const abs = realPath(root);
    return this.list().find((p) => samePath(realPath(p.root), abs));
  }

  register(root: string): ProjectEntry[] {
    const abs = realPath(root);
    if (!isDir(path.join(abs, BARE_DIR))) {
      throw new KumieError(ErrorCode.NotAProject, `${BARE_DIR} がありません: ${abs}`);
    }
    this.locked(() => {
      const reg = this.read();
      if (!reg.some((p) => samePath(realPath(p.root), abs))) {
        reg.push({ root: abs, name: path.basename(abs) });
        this.write(reg);
      }
    });
    return this.list();
  }

  unregister(root: string): ProjectEntry[] {
    const abs = realPath(root);
    this.locked(() => {
      this.write(this.read().filter((p) => !samePath(realPath(p.root), abs)));
    });
    return this.list();
  }
}
