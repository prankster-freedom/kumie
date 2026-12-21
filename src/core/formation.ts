// マルチエージェント構成の 6 パターン定義・検証・テンプレート生成（FR-037、Issue #67）。

import { KumieError } from "./error.ts";
import {
  FORMATION_PATTERNS,
  type Formation,
  type FormationConfig,
  type FormationPattern,
  type PatternDefinition,
} from "./types.ts";

export const SINGLE_AGENT_PRINCIPLE =
  "まずは 1 エージェントから始め、作業が明確に分割できるときにだけマルチエージェント化する（start with one agent, add more only when the work splits）。";

export const DEFAULT_HANDOFF_MAX_HOPS = 5;

export const PATTERN_DEFINITIONS: readonly PatternDefinition[] = [
  {
    id: "orchestrator",
    number: "01",
    name: "Orchestrator",
    category: "leader",
    categoryLabel: "統括役あり",
    flow: "SPLIT / DELEGATE / MERGE",
    summary: "リーダーが仕事を分割し、各ワーカーに委譲・統合する。",
    caution: "各ワーカーは独立したクリーンなコンテキストで動き、リーダーには短いサマリーだけを返す。",
    useCase: "調査・実装・テストなどでコンテキストの肥大化・汚染を防ぎつつ並列実行したい場面の基本形。",
    defaultRoles: [
      {
        role: "lead",
        label: "Lead（統括）",
        kind: "lead",
        description: "タスクを分割し、各ワーカーへ委譲して結果を統合する",
        defaultNote: "作業分割・進捗管理・最終統合（MERGE）を担当",
      },
      {
        role: "search",
        label: "Search（調査）",
        kind: "worker",
        description: "既存コード・仕様を調査し、短いサマリーを返す",
        defaultNote: "対象箇所の調査と影響範囲の短いサマリー作成",
      },
      {
        role: "code",
        label: "Code（実装）",
        kind: "worker",
        description: "独立コンテキストで実装を進め、変更点を要約して返す",
        defaultNote: "担当範囲の実装と差分サマリーの報告",
      },
      {
        role: "tests",
        label: "Tests（テスト）",
        kind: "worker",
        description: "テストを作成・実行し、結果の要約を返す",
        defaultNote: "テスト作成・実行と合否サマリーの報告",
      },
    ],
  },
  {
    id: "maker-checker",
    number: "02",
    name: "Maker-checker",
    category: "leader",
    categoryLabel: "統括役あり",
    flow: "MAKE / CHECK / REDO",
    summary: "作成役と検証役でフィードバックループを回し、品質を高める。",
    caution: "チェッカーに明確な合格基準（exact criteria）を与えないと何でも承認してしまうため、合格基準を必須とする。",
    useCase: "コード生成やドキュメント作成の品質ゲート。レビュー基準（チェックリスト・受入条件）を明文化して渡す。",
    defaultRoles: [
      {
        role: "maker",
        label: "Maker（作成）",
        kind: "maker",
        description: "成果物を作成し、チェッカーの指摘を受けて修正する",
        defaultNote: "成果物の作成とフィードバック反映（MAKE / REDO）",
      },
      {
        role: "checker",
        label: "Checker（検証）",
        kind: "checker",
        description: "明確な合格基準に照らして厳密に検証・判定する",
        defaultNote: "合格基準に基づくレビュー・差戻し／承認（CHECK）",
      },
    ],
  },
  {
    id: "map-reduce",
    number: "03",
    name: "Map-reduce",
    category: "leader",
    categoryLabel: "統括役あり",
    flow: "SHARD / SCAN / COMBINE",
    summary: "大量の対象を複数ピースに分割（shard）して一斉に走査し、集約役が統合する。",
    caution: "各シャードの担当範囲（スパース対象や領域）が重複・漏れのないように分ける。",
    useCase: "大規模コードベースの横断解析、ファイル群の一括チェックや要約生成。",
    defaultRoles: [
      {
        role: "shard-1",
        label: "Shard 1（走査 1）",
        kind: "shard",
        description: "担当ピースを走査し、構造化した結果をボードへ記録する",
        defaultNote: "分割対象 1 の走査（SCAN）と結果出力",
      },
      {
        role: "shard-2",
        label: "Shard 2（走査 2）",
        kind: "shard",
        description: "担当ピースを走査し、構造化した結果をボードへ記録する",
        defaultNote: "分割対象 2 の走査（SCAN）と結果出力",
      },
      {
        role: "reducer",
        label: "Reducer（統合）",
        kind: "reducer",
        description: "全シャードの結果を集約・統合して最終成果物を作る",
        defaultNote: "全シャード結果の集約・統合（COMBINE）",
      },
    ],
  },
  {
    id: "handoff",
    number: "04",
    name: "Handoff",
    category: "autonomous",
    categoryLabel: "統括役なし",
    flow: "NO BOSS / PASS CONTROL",
    summary: "エージェントがバトンを渡しながら順次処理する（同時稼働は 1 エージェントのみ）。",
    caution: "ホップ数の上限（例: max 5）とフォールバック先を設けないと、互いに押し付け合う無限ループ（ピンポン）になる。",
    useCase: "問い合わせやタスクの分類（トリアージ）から専門エージェントへ順次ルーティングする構成。",
    defaultRoles: [
      {
        role: "triage",
        label: "Triage（分類）",
        kind: "step",
        description: "内容を分類し、適切な次担当へバトンを渡す",
        defaultNote: "初期分類と適切な専門ロールへの引き継ぎ",
      },
      {
        role: "specialist-1",
        label: "Specialist 1（専門 1）",
        kind: "step",
        description: "担当領域を処理し、必要なら次担当へ引き継ぐ",
        defaultNote: "専門領域 1 の処理と次ロールへの引き継ぎ",
      },
      {
        role: "specialist-2",
        label: "Specialist 2（専門 2）",
        kind: "step",
        description: "後続処理または完了確認を行う",
        defaultNote: "専門領域 2 の処理と完了処理",
      },
    ],
  },
  {
    id: "shared-board",
    number: "05",
    name: "Shared board",
    category: "autonomous",
    categoryLabel: "統括役なし",
    flow: "READ / WRITE / REACT",
    summary: "全員が 1 つの共有ボードを読み書きして自律的に反応する。",
    caution: "エージェント間の直接メッセージングは不要。ボード上の 1 つの発見が他エージェントの次の行動を変える。",
    useCase: "複数領域（UI・API・DB・ログ調査など）を並行して進め、発見事項をブラックボード経由で反映する仕組み。",
    defaultRoles: [
      {
        role: "ui",
        label: "UI（画面）",
        kind: "participant",
        description: "フロントエンド領域を担当し、発見事項をボードに共有する",
        defaultNote: "UI 領域の調査・実装とボードへの発見共有",
      },
      {
        role: "api",
        label: "API（バックエンド）",
        kind: "participant",
        description: "API 領域を担当し、契約変更や発見事項をボードに共有する",
        defaultNote: "API 領域の調査・実装とボードへの発見共有",
      },
      {
        role: "db",
        label: "DB（データ）",
        kind: "participant",
        description: "スキーマ・データ領域を担当し、ボードに共有する",
        defaultNote: "DB 領域の調査・実装とボードへの発見共有",
      },
      {
        role: "logs",
        label: "Logs（観測・ログ）",
        kind: "participant",
        description: "ログ・再現・観測を担当し、原因の手がかりをボードに共有する",
        defaultNote: "ログ・再現調査とボードへの発見共有",
      },
    ],
  },
  {
    id: "debate",
    number: "06",
    name: "Debate",
    category: "autonomous",
    categoryLabel: "統括役なし",
    flow: "ARGUE / JUDGE",
    summary: "複数エージェントが立場を分けて議論し、審判役が採択する。",
    caution: "難しい判断で弱い回答を見抜きやすい一方、トークンコストが数倍に増えるため高難度タスク限定での利用を推奨。",
    useCase: "アーキテクチャ選定や難解なバグの原因特定など、判断ミスが高コストな場面。",
    defaultRoles: [
      {
        role: "debater-a",
        label: "Debater A（論者 A）",
        kind: "debater",
        description: "案 A の立場から根拠と利点を主張し、反論に答える",
        defaultNote: "案 A の主張・根拠提示と反論への応答（ARGUE）",
      },
      {
        role: "debater-b",
        label: "Debater B（論者 B）",
        kind: "debater",
        description: "案 B（または批判的視点）から主張・反証を行う",
        defaultNote: "案 B の主張・反証とトレードオフ提示（ARGUE）",
      },
      {
        role: "judge",
        label: "Judge（審判）",
        kind: "judge",
        description: "双方の主張と根拠を比較評価し、最終判断と理由を確定する",
        defaultNote: "双方の主張を評価し、採択案と根拠を決定（JUDGE）",
      },
    ],
  },
];

export function isFormationPattern(v: string): v is FormationPattern {
  return (FORMATION_PATTERNS as readonly string[]).includes(v);
}

export function getPatternDefinition(pattern: string): PatternDefinition {
  const def = PATTERN_DEFINITIONS.find((p) => p.id === pattern);
  if (!def) {
    throw KumieError.invalid(`不明なパターンです: ${pattern}（${FORMATION_PATTERNS.join(" / ")}）`);
  }
  return def;
}

/** 構成 ID の検査（ファイル名・メタデータキーとして安全な文字に限る） */
export function validateFormationId(id: string): void {
  const s = id.trim();
  if (!s || s.length > 64 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s)) {
    throw KumieError.invalid(`構成 ID が不正です: ${id}（英数字・._- のみ、先頭は英数字、64 文字以内）`);
  }
}

/** 構成名とパターンから既定の構成 ID を組み立てる */
export function slugifyFormationId(name: string, pattern: FormationPattern): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return ascii ? `${pattern}-${ascii}` : pattern;
}

/** パターン固有設定の検査と既定値補完 */
export function validateFormationConfig(pattern: FormationPattern, raw: FormationConfig | undefined): FormationConfig {
  const cfg: FormationConfig = {};
  const criteria = raw?.criteria?.trim();
  const fallback = raw?.fallback?.trim();
  const topic = raw?.topic?.trim();
  const notes = raw?.notes?.trim();

  if (pattern === "maker-checker") {
    if (!criteria) {
      throw KumieError.invalid(
        "Maker-checker パターンでは合格基準（criteria）が必須です。基準がないとチェッカーが何でも承認してしまいます。"
      );
    }
    cfg.criteria = criteria;
  } else if (criteria) {
    cfg.criteria = criteria;
  }

  if (pattern === "handoff") {
    const hops = raw?.maxHops ?? DEFAULT_HANDOFF_MAX_HOPS;
    if (!Number.isSafeInteger(hops) || hops < 1 || hops > 50) {
      throw KumieError.invalid("Handoff パターンの最大ホップ数（maxHops）は 1〜50 の整数にしてください");
    }
    cfg.maxHops = hops;
    cfg.fallback = fallback || "human（人間へエスカレーション）";
  } else {
    if (raw?.maxHops !== undefined) cfg.maxHops = raw.maxHops;
    if (fallback) cfg.fallback = fallback;
  }

  if (topic) cfg.topic = topic;
  if (notes) cfg.notes = notes;
  return cfg;
}

export interface FormationMemberInfo {
  worktree: string;
  role: string;
  branch?: string | null;
  assignee?: string;
  status?: string;
  note?: string;
}

/** パターンごとのロール向け行動指針 */
function roleGuidance(pattern: FormationPattern, role: string, config: FormationConfig): string[] {
  const r = role.toLowerCase();
  switch (pattern) {
    case "orchestrator":
      if (r === "lead" || r.includes("lead") || r.includes("boss") || r.includes("orch")) {
        return [
          "あなたは統括役（Lead）です。作業を独立したサブタスクに分割し、各ワーカーへ明確な完了条件つきで委譲してください。",
          "各ワーカーからは生ログではなく短いサマリーを受け取り、最後に統合（MERGE）します。",
        ];
      }
      return [
        "あなたはワーカーです。自分の Worktree と独立コンテキストの中で担当範囲に集中してください。",
        "完了したら詳細を書きすぎず、結論・変更点・懸念点を短いサマリーとして共有ボードに報告してください。",
      ];
    case "maker-checker":
      if (r === "checker" || r.includes("check") || r.includes("review")) {
        return [
          "あなたは検証役（Checker）です。下の「合格基準（Exact Criteria）」を 1 項目ずつ厳密に照合し、曖昧な承認をしないでください。",
          "未達項目があれば具体的な根拠と修正指示をボードに記し、Maker へ差し戻してください（REDO）。",
        ];
      }
      return [
        "あなたは作成役（Maker）です。下の「合格基準（Exact Criteria）」を満たすように成果物を作成し、ボードへ報告してください。",
        "Checker から差し戻しがあれば指摘を反映して再提出してください。",
      ];
    case "map-reduce":
      if (r === "reducer" || r.includes("reduce") || r.includes("combine")) {
        return [
          "あなたは統合役（Reducer）です。全シャードの結果が共有ボードに揃ったら、重複や矛盾を整理して最終結果をまとめてください。",
        ];
      }
      return [
        "あなたはシャード担当（Shard）です。割り当てられた担当範囲のみを走査し、同じ形式で結果を共有ボードへ書き出してください。",
      ];
    case "handoff":
      return [
        "同時に動くのは 1 エージェントのみです。自分のターンが完了したら、共有ボードのホップ数を +1 して次の担当へバトンを渡してください。",
        `ホップ数が上限（max ${config.maxHops ?? DEFAULT_HANDOFF_MAX_HOPS}）に達した場合は、ピンポンを防ぎ「${config.fallback ?? "human"}」へフォールバックしてください。`,
      ];
    case "shared-board":
      return [
        "エージェント間の直接メッセージングは不要です。作業開始前と節目に必ず共有ボードを読み、他の領域の発見事項を自分の判断へ反映してください。",
        "自分の領域で得た発見・仕様変更・制約は、他領域が反応できるよう簡潔に共有ボードへ追記してください（READ / WRITE / REACT）。",
      ];
    case "debate":
      if (r === "judge" || r.includes("judge")) {
        return [
          "あなたは審判役（Judge）です。全論者の主張と反証が共有ボードに出揃った後、根拠の強さ・リスク・コストを比較して最終判断と採択理由を確定してください。",
        ];
      }
      return [
        "あなたは論者（Debater）です。自分の立場から根拠のある主張を共有ボードに提示し、他論者の弱点・トレードオフを批判的に検証してください。",
        "トークンコストを抑えるため、論点を絞って簡潔に主張してください。",
      ];
  }
}

/** `.kumie-context.md` に差し込むマルチエージェント構成セクション（FR-032・037） */
export function renderFormationContextSection(
  formation: Formation,
  myRole: string,
  members: readonly FormationMemberInfo[]
): string[] {
  const def = getPatternDefinition(formation.pattern);
  const boardCmd = formation.boardSource === "remote" ? "remote-board" : "local-board";
  const out: string[] = [
    "## マルチエージェント構成",
    "",
    `- 構成名: ${formation.name}（ID: \`${formation.id}\`）`,
    `- パターン: **${def.number}. ${def.name}**（${def.categoryLabel} / \`${def.flow}\`）`,
    `- あなたの役割: **${myRole}**`,
  ];
  if (formation.goal) out.push(`- 目的: ${formation.goal}`);
  if (formation.config.topic) out.push(`- 論点: ${formation.config.topic}`);
  out.push(
    `- 連携ボード: \`${formation.boardFile}\`（${formation.boardSource === "remote" ? "リモート" : "ローカル"}ホワイトボード）`
  );
  out.push(`  - 読む: \`kumie ${boardCmd} show ${formation.boardFile}\``);
  out.push(`  - 追記: \`kumie ${boardCmd} append ${formation.boardFile} --text "報告内容"\``);

  if (formation.config.criteria) {
    out.push("", "### 合格基準（Exact Criteria）", "", formation.config.criteria);
  }
  if (formation.pattern === "handoff") {
    out.push(
      "",
      "### Handoff 制約",
      "",
      `- 最大ホップ数: **${formation.config.maxHops ?? DEFAULT_HANDOFF_MAX_HOPS}**`,
      `- フォールバック先: ${formation.config.fallback ?? "human（人間へエスカレーション）"}`
    );
  }
  if (formation.pattern === "debate") {
    out.push("", "### コスト注意", "", "- Debate パターンはトークンコストが数倍になるため、論点を絞って簡潔に議論してください。");
  }
  if (formation.config.notes) {
    out.push("", "### 補足ルール", "", formation.config.notes);
  }

  out.push("", "### この役割の進め方", "");
  for (const line of roleGuidance(formation.pattern, myRole, formation.config)) {
    out.push(`- ${line}`);
  }

  if (members.length > 0) {
    out.push("", "### メンバー一覧", "", "| 役割 | Worktree | ブランチ | 担当 |", "| :--- | :--- | :--- | :--- |");
    for (const m of members) {
      const mark = m.role === myRole ? `**${m.role}** (あなた)` : m.role;
      out.push(`| ${mark} | \`${m.worktree}\` | \`${m.branch ?? "-"}\` | ${m.assignee ?? "未指定"} |`);
    }
  }
  return out;
}

/** ホワイトボードの初期テンプレートファイルを生成する（FR-037） */
export function renderFormationBoardTemplate(formation: Formation, members: readonly FormationMemberInfo[]): string {
  const def = getPatternDefinition(formation.pattern);
  const lines: string[] = [
    `# [${def.number}. ${def.name}] ${formation.name}`,
    "",
    `- パターン: **${def.name}**（${def.categoryLabel} / \`${def.flow}\`）`,
    `- 構成 ID: \`${formation.id}\``,
  ];
  if (formation.goal) lines.push(`- 目的: ${formation.goal}`);
  if (formation.config.topic) lines.push(`- 論点: ${formation.config.topic}`);

  lines.push("", "## メンバー", "", "| 役割 | Worktree | ブランチ | 担当 | メモ |", "| :--- | :--- | :--- | :--- | :--- |");
  for (const m of members) {
    lines.push(`| ${m.role} | \`${m.worktree}\` | \`${m.branch ?? "-"}\` | ${m.assignee ?? "未指定"} | ${m.note ?? ""} |`);
  }

  switch (formation.pattern) {
    case "orchestrator":
      lines.push(
        "",
        "## 1. タスク分割・委譲（SPLIT / DELEGATE）",
        "",
        "- [ ] Lead がタスクを各ワーカーへ割り当て、完了条件を明記する",
        "",
        "## 2. ワーカーからの短いサマリー",
        "",
        "各ワーカーは独立コンテキストで作業し、結果の短いサマリーのみを追記する。",
        "",
        "## 3. 統合結果（MERGE）",
        "",
        "- （Lead が最終統合を記入）"
      );
      break;
    case "maker-checker":
      lines.push(
        "",
        "## 合格基準（Exact Criteria）",
        "",
        formation.config.criteria ?? "（未設定）",
        "",
        "## 反復ログ（MAKE / CHECK / REDO）",
        "",
        "### Round 1",
        "- Maker 提出:",
        "- Checker 判定（合格基準ごとのチェック結果・PASS / REDO）:"
      );
      break;
    case "map-reduce":
      lines.push(
        "",
        "## シャード走査結果（SHARD / SCAN）",
        "",
        ...members
          .filter((m) => !m.role.toLowerCase().includes("reduc"))
          .map((m) => `### ${m.role} (\`${m.worktree}\`)\n- 結果サマリー:\n`),
        "## 統合結果（COMBINE）",
        "",
        "- （Reducer が全シャードの結果を集約して記入）"
      );
      break;
    case "handoff":
      lines.push(
        "",
        "## Handoff ルール（NO BOSS / PASS CONTROL）",
        "",
        `- 同時稼働は **1 エージェントのみ**`,
        `- 最大ホップ数: **${formation.config.maxHops ?? DEFAULT_HANDOFF_MAX_HOPS}**`,
        `- フォールバック先: **${formation.config.fallback ?? "human"}**`,
        `- 想定ルート: ${members.map((m) => m.role).join(" → ")}`,
        "",
        "## 引き継ぎログ（現在ホップ数: 0）",
        "",
        "| Hop | From | To | 判断・引き継ぎ内容 |",
        "| :-- | :--- | :--- | :--- |"
      );
      break;
    case "shared-board":
      lines.push(
        "",
        "## 共有発見・リアクション（READ / WRITE / REACT）",
        "",
        "各領域の担当者は発見事項・制約・仕様変更をここへ追記し、他領域の更新を読んで自律的に対応する。",
        "",
        "### 発見ログ",
        "",
        "- （追記してください）"
      );
      break;
    case "debate":
      lines.push(
        "",
        "> **コスト注意**: Debate パターンはトークンコストが数倍に増えるため、論点を絞って簡潔に議論してください。",
        "",
        "## 論点（ARGUE / JUDGE）",
        "",
        formation.config.topic || formation.goal || "（論点を記入）",
        "",
        "## 各論者の主張（ARGUE）",
        "",
        ...members
          .filter((m) => !m.role.toLowerCase().includes("judge"))
          .map((m) => `### ${m.role} (\`${m.worktree}\`)\n- 主張・根拠:\n`),
        "## 審判の判定（JUDGE）",
        "",
        "- 採択案:",
        "- 判定理由・棄却した案のリスク:"
      );
      break;
  }

  if (formation.config.notes) {
    lines.push("", "## 補足ルール", "", formation.config.notes);
  }
  lines.push("");
  return lines.join("\n");
}
