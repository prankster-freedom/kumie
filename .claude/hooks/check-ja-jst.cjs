'use strict';

// Claude Code の Stop フックとして最終応答の言語（日本語）および時刻表記（JST）を検査する（modern-dev-style スキル 4 章）。
// 不備を検知した場合は decision: "block" を返し、日本語・JST への修正を促す。

const fs = require('fs');

function stripNonProse(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\r\n]*`/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');
}

function checkResponse(input) {
  if (!input || input.stop_hook_active === true) {
    return null;
  }

  const rawMsg = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : '';
  if (rawMsg.trim().length < 40) {
    return null;
  }

  const prose = stripNonProse(rawMsg).trim();
  if (prose.length < 40) {
    return null;
  }

  const issues = [];

  // 日本語判定: 十分な長さの自然文かつ英単語が多いにもかかわらず日本語文字がほぼ含まれない場合を検知する
  const jaMatches = prose.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/g) || [];
  const asciiWordMatches = prose.match(/[A-Za-z]{2,}/g) || [];
  const latinMatches = prose.match(/[A-Za-z]/g) || [];
  const jaCount = jaMatches.length;
  const latinCount = latinMatches.length;
  const totalAlpha = jaCount + latinCount;

  if (asciiWordMatches.length >= 15 && (jaCount === 0 || (totalAlpha > 0 && jaCount / totalAlpha < 0.05))) {
    issues.push('応答の自然文に日本語がほとんど含まれていません');
  }

  // 時刻表記判定: UTC 表記があるのに JST / 日本時間 の併記・変換がない場合を検知する
  const hasUtc = /\bUTC\b|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?Z\b/.test(prose);
  const hasJst = /\bJST\b|日本時間|\+09:00/.test(prose);
  if (hasUtc && !hasJst) {
    issues.push('UTC 時刻が含まれていますが JST（日本時間）が併記・変換されていません');
  }

  if (issues.length === 0) {
    return null;
  }

  return {
    decision: 'block',
    reason: `modern-dev-style スキル 4 章（日本語・日本時間 JST での報告）に違反している可能性があります: ${issues.join(' / ')}。日本語・JST に修正して報告し直してください。`
  };
}

function main() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    process.exit(0);
  }
  if (!raw || !raw.trim()) {
    process.exit(0);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  const result = checkResponse(parsed);
  if (result) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }
  process.exit(0);
}

main();
