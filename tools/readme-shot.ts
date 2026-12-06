// README の画面写真（doc/images/readme/dashboard.png）を撮る。
// E2E と同じ中継（test/e2e/fixture.ts）でデモ用のプロジェクトを作り、カードとホワイトボードを埋めてから撮る。
// 実行: npm run shot:readme（画面をビルドしてから撮る）。出力先は引数で変えられる: node tools/readme-shot.ts <出力先.png>
// 個人情報を写さないため、一時フォルダのパス（project-root。PC のユーザー名を含みうる）は隠し、トーストが消えてから撮る。
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { VSCODE_SHIM, makeFixture } from '../test/e2e/fixture.ts';

const tmp = resolve('work/readme-shot/tmp');
mkdirSync(tmp, { recursive: true });
process.env.KUMIE_TEST_TMP ??= tmp;
const out = resolve(process.argv[2] ?? 'doc/images/readme/dashboard.png');

const f = await makeFixture();
try {
  const r = f.root;
  // リモートの作業環境に並べるブランチを足す（fixture の feature/plain と合わせて 3 枚）
  for (const [b, file] of [
    ['gemini/refactor-api', 'apps/api/refactor.go'],
    ['feature/dark-mode', 'apps/web/theme.ts'],
  ] as const) {
    f.git(f.src, 'switch', '-q', '-c', b);
    writeFileSync(join(f.src, file), `${b}\n`);
    f.git(f.src, 'add', '.');
    f.git(f.src, 'commit', '-qm', `work on ${b}`);
    f.git(f.src, 'switch', '-q', 'main');
  }
  f.cli(r, 'fetch');
  // ローカルの作業環境（作業主体の違う 3 枚）
  f.cli(r, 'add', 'wt-login', '--branch', 'claude/fix-login', '--sparse', 'apps/web', '--assignee', 'claude-code', '--task', '#12');
  f.cli(r, 'add', 'wt-api-tests', '--branch', 'copilot/add-tests', '--sparse', 'apps/api', '--assignee', 'copilot', '--task', '#15');
  f.cli(r, 'add', 'wt-docs', '--branch', 'feature/docs', '--sparse', 'docs', '--assignee', 'human', '--note', 'ガイドを更新');
  f.cli(join(r, 'worktrees', 'wt-api-tests'), 'status', 'set', 'review');
  f.cli(join(r, 'worktrees', 'wt-login'), 'status', 'set', 'active');
  // ホワイトボードに 1 件ずつ
  f.cli(r, 'local-board', 'post', 'handoff.md', '--text', '# 引き継ぎ\n\nログイン修正はレビュー待ち。次は API のテスト。\n');
  f.cli(r, 'remote-board', 'post', 'plan.md', '--text', '# 今週の予定\n\n- ログイン修正\n- API のテスト追加\n');

  const browser = await chromium.launch({ executablePath: process.env.KUMIE_E2E_CHROMIUM || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(15_000);
    await page.addInitScript(VSCODE_SHIM);
    await page.goto(f.url);
    await page.getByTestId('card-wt-docs').waitFor();
    await page.addStyleTag({ content: '[data-testid="project-root"]{visibility:hidden !important}' });
    await page.getByTestId('board-local').getByTestId('board-files').getByText('handoff.md').click();
    await page.getByTestId('board-remote').getByTestId('board-files').getByText('plan.md').click();
    await page.getByTestId('board-remote').getByTestId('board-preview').getByText('今週の予定').waitFor();
    await page.getByTestId('toast').waitFor({ state: 'detached' });
    await page.waitForTimeout(1000); // 枝の描き直しと光の線の動きが落ち着くのを待つ
    assert(!(await page.getByTestId('project-root').isVisible()), 'project-root が見えている');
    await page.screenshot({ path: out });
    console.log(`撮影しました: ${out}`);
  } finally {
    await browser.close();
  }
} finally {
  await f.close();
  rmSync(tmp, { recursive: true, force: true });
}

function assert(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
