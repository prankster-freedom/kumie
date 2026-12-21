// 引数の解釈（ARC-002）。不明なオプションや値の欠落は誤り（終了コード 2）にする。

interface Spec {
  long: string;
  short?: string;
  takesValue: boolean;
}

const SPECS: Spec[] = [
  { long: "json", takesValue: false },
  { long: "root", takesValue: true },
  { long: "help", short: "h", takesValue: false },
  { long: "version", short: "v", takesValue: false },
  { long: "branch", short: "b", takesValue: true },
  { long: "base", takesValue: true },
  { long: "sparse", takesValue: true },
  { long: "assignee", short: "a", takesValue: true },
  { long: "env", takesValue: true },
  { long: "task", short: "t", takesValue: true },
  { long: "status", short: "s", takesValue: true },
  { long: "note", short: "n", takesValue: true },
  { long: "force", short: "f", takesValue: false },
  { long: "stash", takesValue: false },
  { long: "ref", takesValue: true },
  { long: "depth", takesValue: true },
  { long: "text", takesValue: true },
  { long: "file", takesValue: true },
  { long: "author", takesValue: true },
  { long: "overwrite", takesValue: false },
  { long: "local", takesValue: false },
  { long: "remote", takesValue: false },
  { long: "existing", takesValue: false },
  { long: "takeover", takesValue: false },
  { long: "with", short: "w", takesValue: true },
  { long: "formation", takesValue: true },
  { long: "role", takesValue: true },
  { long: "name", takesValue: true },
  { long: "id", takesValue: true },
  { long: "goal", takesValue: true },
  { long: "criteria", takesValue: true },
  { long: "max-hops", takesValue: true },
  { long: "fallback", takesValue: true },
  { long: "topic", takesValue: true },
  { long: "board", takesValue: true },
  { long: "board-source", takesValue: true },
  { long: "roles", takesValue: true },
];

export class Args {
  readonly positionals: string[] = [];
  private readonly values = new Map<string, string>();
  private readonly flags = new Set<string>();

  get(long: string): string | undefined {
    return this.values.get(long);
  }

  flag(long: string): boolean {
    return this.flags.has(long);
  }

  /** @internal */
  setValue(long: string, v: string): void {
    this.values.set(long, v);
  }

  /** @internal */
  setFlag(long: string): void {
    this.flags.add(long);
  }
}

/** 解釈の誤り（終了コード 2） */
export class UsageError extends Error {}

export function parseArgs(argv: readonly string[]): Args {
  const a = new Args();
  let i = 0;
  let onlyPositionals = false;
  while (i < argv.length) {
    const arg = argv[i] as string;
    i += 1;
    if (onlyPositionals || arg === "-" || !arg.startsWith("-")) {
      a.positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      onlyPositionals = true;
      continue;
    }
    let spec: Spec | undefined;
    let inline: string | undefined;
    if (arg.startsWith("--")) {
      const rest = arg.slice(2);
      const eq = rest.indexOf("=");
      const name = eq < 0 ? rest : rest.slice(0, eq);
      inline = eq < 0 ? undefined : rest.slice(eq + 1);
      spec = SPECS.find((s) => s.long === name);
      if (!spec) throw new UsageError(`不明なオプションです: --${name}`);
    } else {
      const chars = [...arg.slice(1)];
      const c = chars[0] ?? "-";
      spec = SPECS.find((s) => s.short === c);
      if (!spec) throw new UsageError(`不明なオプションです: -${c}`);
      const rest = chars.slice(1).join("");
      inline = rest === "" ? undefined : rest;
    }
    if (spec.takesValue) {
      let v = inline;
      if (v === undefined) {
        if (i >= argv.length) throw new UsageError(`--${spec.long} に値を指定してください`);
        v = argv[i] as string;
        i += 1;
      }
      a.setValue(spec.long, v);
    } else {
      if (inline !== undefined) throw new UsageError(`--${spec.long} は値をとりません`);
      a.setFlag(spec.long);
    }
  }
  return a;
}
