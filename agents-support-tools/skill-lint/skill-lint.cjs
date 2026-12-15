'use strict';

// エージェントのルール（AGENTS.md・AGENTS.repo.md）とスキル（.claude/skills/）の構成を検査する。
// 規則は AGENTS.md 2 章（層と依存の向き）と .claude/README.md「粒度と依存の向き」。使い方は同フォルダの README.md。
// エラー（終了コード 1）: 層の未設定・誤り、進め方・知識の層から工程・手順の層への参照、参照の循環、
//   リンク切れ、常時読み込みファイルの上限超過、name とフォルダ名の不一致
// 警告（終了コード 0）: 目安を超えるサイズ・description の長さ、.claude/README.md の一覧漏れ

const fs = require('fs');
const path = require('path');

const LAYERS = { process: '進め方', workflow: '工程・手順', knowledge: '知識' };
const LIMITS = {
  alwaysLoadedMax: 20 * 1024, // AGENTS.md・AGENTS.repo.md の上限（Antigravity の単一ルール上限 24,000 bytes に余裕を持たせる）
  agentsWarn: 12 * 1024, // AGENTS.md の目安
  skillWarn: 10 * 1024, // SKILL.md の目安（圧縮後の再注入上限 1 スキル 5,000 トークンに収める）
  descriptionWarn: 150 // description の目安（文字数）
};

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function walk(dir, filter) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) out.push(...walk(full, filter));
    else if (filter(name)) out.push(full);
  }
  return out;
}

// SKILL.md の frontmatter から name・description・metadata.layer を取り出す（YAML の簡易解析）
function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const fm = {};
  let inMetadata = false;
  for (const line of m[1].split(/\r?\n/)) {
    if (/^metadata:\s*$/.test(line)) { inMetadata = true; continue; }
    if (/^\S/.test(line)) inMetadata = false;
    const kv = line.match(/^\s*([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const value = kv[2].replace(/^["']|["']$/g, '');
    if (inMetadata && /^\s/.test(line)) fm[`metadata.${kv[1]}`] = value;
    else if (!inMetadata) fm[kv[1]] = value;
  }
  return fm;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
}

// 他スキルへの参照: 「`X` スキル」「X スキル」「`X` の「」「../X/」「`/X`」
function referenceRe(name) {
  const e = escapeRe(name);
  return new RegExp(`(\`${e}\`\\s*(スキル|の「)|(^|[^\\w/.-])${e} スキル|\\.\\./${e}/|\`/${e}\`)`, 'm');
}

function lint(root) {
  const errors = [];
  const warnings = [];
  const skillsDir = path.join(root, '.claude', 'skills');
  const skills = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir).filter((d) => fs.existsSync(path.join(skillsDir, d, 'SKILL.md')))
    : [];

  // 1. 常時読み込みファイルのサイズ
  for (const f of ['AGENTS.md', 'AGENTS.repo.md']) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    const size = fs.statSync(p).size;
    if (size > LIMITS.alwaysLoadedMax) errors.push(`${f}: ${size} bytes（上限 ${LIMITS.alwaysLoadedMax}）`);
    else if (f === 'AGENTS.md' && size > LIMITS.agentsWarn) warnings.push(`${f}: ${size} bytes（目安 ${LIMITS.agentsWarn}）。原則以外の詳細をスキルへ移せないか確認する`);
  }

  // 2. 各スキルの frontmatter とサイズ
  const layer = {};
  const readme = fs.existsSync(path.join(root, '.claude', 'README.md')) ? read(path.join(root, '.claude', 'README.md')) : '';
  for (const s of skills) {
    const file = path.join(skillsDir, s, 'SKILL.md');
    const text = read(file);
    const fm = parseFrontmatter(text);
    const rel = `.claude/skills/${s}/SKILL.md`;
    if (fm.name !== s) errors.push(`${rel}: name（${fm.name || '未設定'}）がフォルダ名と一致しない`);
    const l = fm['metadata.layer'];
    if (!LAYERS[l]) errors.push(`${rel}: metadata.layer が未設定または不正（${l || '未設定'}。${Object.keys(LAYERS).join(' / ')} のいずれか）`);
    layer[s] = l;
    const size = Buffer.byteLength(text);
    if (size > LIMITS.skillWarn) warnings.push(`${rel}: ${size} bytes（目安 ${LIMITS.skillWarn}）。場面限定の詳細を references/ へ分けられないか確認する`);
    const desc = fm.description || '';
    if (!desc) errors.push(`${rel}: description が未設定`);
    else if ([...desc].length > LIMITS.descriptionWarn) warnings.push(`${rel}: description が ${[...desc].length} 文字（目安 ${LIMITS.descriptionWarn}）`);
    if (readme && !new RegExp(`^\\|\\s*${escapeRe(s)}\\s*\\|`, 'm').test(readme)) warnings.push(`.claude/README.md: skills 一覧に ${s} がない`);
  }

  // 3. スキル間の参照・層の向き・循環
  const graph = {};
  for (const s of skills) {
    graph[s] = new Set();
    const files = walk(path.join(skillsDir, s), (n) => /\.(md|yml|ya?ml|cjs|js)$/.test(n));
    const text = files.map(read).join('\n');
    for (const o of skills) if (o !== s && referenceRe(o).test(text)) graph[s].add(o);
  }
  for (const s of skills) {
    for (const o of graph[s]) {
      if ((layer[s] === 'process' || layer[s] === 'knowledge') && layer[o] === 'workflow') {
        errors.push(`層の向き: ${s}（${LAYERS[layer[s]]}）が ${o}（${LAYERS.workflow}）を参照している`);
      }
    }
  }
  const state = {};
  const stack = [];
  const seen = new Set();
  const dfs = (v) => {
    state[v] = 1;
    stack.push(v);
    for (const w of graph[v]) {
      if (state[w] === 1) {
        const cycle = [...stack.slice(stack.indexOf(w)), w].join(' -> ');
        if (!seen.has(cycle)) { seen.add(cycle); errors.push(`参照の循環: ${cycle}`); }
      } else if (!state[w]) dfs(w);
    }
    stack.pop();
    state[v] = 2;
  };
  for (const s of skills) if (!state[s]) dfs(s);

  // 4. Markdown の相対リンク切れ（コードブロックと <placeholder> は対象外）
  const mdFiles = [
    ...['AGENTS.md', 'AGENTS.repo.md', 'CLAUDE.md'].map((f) => path.join(root, f)).filter((f) => fs.existsSync(f)),
    ...walk(path.join(root, '.claude'), (n) => n.endsWith('.md')),
    ...walk(path.join(root, 'agents-support-tools'), (n) => n.endsWith('.md'))
  ];
  for (const f of mdFiles) {
    const text = read(f).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const m of text.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)) {
      const url = m[1];
      if (/^[a-z]+:/i.test(url) || /[<>]/.test(url)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(f), decodeURI(url)))) {
        errors.push(`リンク切れ: ${path.relative(root, f)} -> ${url}`);
      }
    }
  }

  return { errors, warnings, graph, layer };
}

function main() {
  const args = process.argv.slice(2);
  const root = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
  const { errors, warnings, graph, layer } = lint(root);
  if (args.includes('--graph')) {
    for (const s of Object.keys(graph)) console.log(`${LAYERS[layer[s]] || '?'}\t${s} -> ${[...graph[s]].join(' ') || '-'}`);
  }
  for (const w of warnings) console.log(`警告: ${w}`);
  for (const e of errors) console.log(`エラー: ${e}`);
  console.log(`skill-lint: エラー ${errors.length} 件、警告 ${warnings.length} 件`);
  process.exit(errors.length ? 1 : 0);
}

if (require.main === module) main();

module.exports = { lint, LIMITS, LAYERS };
