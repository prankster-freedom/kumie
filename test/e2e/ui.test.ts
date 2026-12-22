import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { VSCODE_SHIM, makeFixture, type Fixture } from './fixture.ts';

// UI の E2E（Playwright）。テスト仕様: doc/4.test_spec/ui.md
// 画面は配布物と同じビルド（ui/dist）。IPC は中継（bridge.ts）経由で、拡張と同じコア（src/core/ipc.ts の dispatchSafe）に届く。
// ブラウザは Playwright の既定の場所から起動する。別の場所の Chromium を使うときは KUMIE_E2E_CHROMIUM で指定する。

const SHOTS = resolve('work/test/ui');
const T = 15_000;

interface Wt {
  name: string;
  branch: string | null;
  sparse: string[] | null;
  meta: { assignee?: string; status?: string; note?: string };
  suggestedAssignee: string | null;
}

/** 文字色と背景色を取り出して、見分けられること（コントラスト比 4.5 以上）を確かめる */
async function assertReadable(page: Page, selector: string): Promise<void> {
  const [fg, bg] = await page.$eval(selector, (el) => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    let node: Element | null = el;
    let back = 'rgba(0, 0, 0, 0)';
    while (node) {
      const b = getComputedStyle(node).backgroundColor;
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(b)) {
        back = b;
        break;
      }
      node = node.parentElement;
    }
    if (!node) back = 'rgb(255, 255, 255)';
    return [parse(getComputedStyle(el).color), parse(back)];
  });
  const lum = (c: number[]) => {
    const [r = 0, g = 0, b = 0] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [l1 = 0, l2 = 0] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  const ratio = (l1 + 0.05) / (l2 + 0.05);
  assert.ok(ratio >= 4.5, `${selector} のコントラスト比が不足: ${ratio.toFixed(2)}`);
}

describe('UI（E2E）', () => {
  let f: Fixture;
  let browser: Browser;
  let page: Page;
  const errors: string[] = [];
  const show = (name: string) => f.json<Wt>(f.root, 'show', name);

  before(async () => {
    mkdirSync(SHOTS, { recursive: true });
    f = await makeFixture();
    browser = await chromium.launch({ executablePath: process.env.KUMIE_E2E_CHROMIUM || undefined });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(T);
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(VSCODE_SHIM);
    await page.goto(f.url);
  });
  after(async () => {
    await browser?.close();
    await f?.close();
  });

  test('TC-UI-001 上部・2 つの作業環境・2 つのホワイトボードが表示され、文字が背景と見分けられる', async () => {
    await page.getByTestId('project-select').locator('option:checked', { hasText: 'proj' }).waitFor({ state: 'attached' });
    for (const id of ['project-select', 'remote-envs', 'local-envs', 'new-worktree', 'board-remote', 'board-local']) assert.ok(await page.getByTestId(id).isVisible(), id);
    assert.equal(await page.getByTestId('inspector').count(), 0, '詳細の引き出しはカードを押すまで開かない');
    await assertReadable(page, '[data-testid="filter-all"]');
    await assertReadable(page, '[data-testid="filter-copilot"]');
    await assertReadable(page, '[data-testid="remote-envs"] h2');
    await assertReadable(page, '[data-testid="local-envs"] h2');
    await page.screenshot({ path: join(SHOTS, '01-empty.png') });
  });

  test('TC-UI-009 画面に版の表記が出る', async () => {
    const version = f.cli(f.root, '--version').trim();
    await page.getByTestId('app-version').filter({ hasText: version }).waitFor();
  });

  test('TC-UI-018 新規ブランチの入力で初期表示からベース名を提案し、ベースが連動して Tab で補完できる', async () => {
    await page.getByTestId('new-worktree').click();
    const branch = page.getByTestId('wizard-branch');
    const base = page.getByTestId('wizard-base');
    const name = page.getByTestId('wizard-name');
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await base.locator('option[value="origin/feature/plain"]').waitFor({ state: 'attached' });
    assert.equal(await branch.getAttribute('placeholder'), 'main', '開いた直後から既定のベース名を提案する');
    await branch.press('Tab');
    assert.equal(await branch.inputValue(), 'main');
    assert.equal(await focused(), 'wizard-branch');
    await branch.fill('');
    // リモートに同名のブランチがあればベースを固定し、一致しなくなれば戻す
    await branch.fill('claude/fix-login');
    assert.equal(await base.inputValue(), 'origin/claude/fix-login');
    assert.ok(await base.isDisabled());
    await branch.fill('claude/fix-logi');
    assert.equal(await base.inputValue(), 'origin/main');
    assert.ok(await base.isEnabled());
    // 空欄でベースを選ぶとブランチ名を提案し、Tab で確定する
    await branch.fill('');
    await base.selectOption('origin/feature/plain');
    assert.equal(await branch.getAttribute('placeholder'), 'feature/plain');
    await branch.press('Tab');
    assert.equal(await branch.inputValue(), 'feature/plain');
    assert.equal(await focused(), 'wizard-branch');
    await branch.press('Tab');
    assert.notEqual(await focused(), 'wizard-branch', '確定した後の Tab は次の欄へ移る');
    // Worktree 名は入力途中からも補完する
    assert.equal(await name.getAttribute('placeholder'), 'wt-feature-plain');
    await name.fill('wt-');
    await page.screenshot({ path: join(SHOTS, '10-suggest.png') });
    await name.press('Tab');
    assert.equal(await name.inputValue(), 'wt-feature-plain');
    assert.equal(await focused(), 'wizard-name');
    await page.getByRole('button', { name: 'キャンセル' }).click();
    await page.getByTestId('wizard').waitFor({ state: 'detached' });
  });

  test('TC-UI-002 ウィザードで作業主体・タスク・対象フォルダを指定して作成できる', async () => {
    await page.getByTestId('new-worktree').click();
    await page.getByTestId('wizard-branch').fill('feat/ui');
    await page.getByTestId('wizard-name').fill('wt-ui');
    await page.getByTestId('wizard-next').click();
    assert.equal(await page.getByTestId('wizard-assignee').inputValue(), '', '作業主体の初期値は未指定');
    await page.getByTestId('wizard-assignee').selectOption('claude-code');
    await page.getByTestId('wizard-task').fill('#7');
    await page.getByTestId('wizard-next').click();
    await page.getByTestId('tree-check-apps').waitFor();
    await page.locator('[data-testid="sparse-tree"] li', { hasText: 'apps/' }).first().getByRole('button', { name: '開く' }).click();
    await page.getByTestId('tree-check-apps/web').check();
    assert.equal(await page.getByTestId('tree-check-apps').getAttribute('data-state'), 'indeterminate');
    assert.equal(await page.getByTestId('tree-check-apps').getAttribute('aria-checked'), 'mixed');
    assert.equal(await page.getByTestId('tree-check-packages').getAttribute('data-state'), 'unchecked');
    assert.match((await page.getByTestId('sparse-totals').textContent()) ?? '', /1 フォルダ選択/);
    await page.getByTestId('wizard-next').click();
    assert.match((await page.getByTestId('wizard-summary').textContent()) ?? '', /apps\/web/);
    await page.screenshot({ path: join(SHOTS, '02-wizard.png') });
    await page.getByTestId('wizard-create').click();
    const card = page.getByTestId('card-wt-ui');
    await card.waitFor();
    assert.match((await card.getByTestId('card-sparse').textContent()) ?? '', /apps\/web\//);
    assert.match((await card.textContent()) ?? '', /Claude Code/);
    assert.match((await card.textContent()) ?? '', /#7/);
    assert.equal(show('wt-ui').branch, 'feat/ui');
  });

  test('TC-UI-016 組み枝が各カードへ伸び、ボードにファイルがあるときだけ光の線が左右に流れる', async () => {
    const tree = page.getByTestId('branch-tree');
    // カードの増減に合わせて描き直す: 細い枝はカード 1 枚に 1 本
    await page.waitForFunction(() => {
      const keys = [...document.querySelectorAll('[data-art-card]')].map((n) => `${n.getAttribute('data-art-card')}:${n.getAttribute('data-art-key')}`).sort();
      const drawn = [...document.querySelectorAll('[data-testid="branch-tree"] [data-part="thin"]')].map((n) => n.getAttribute('data-card')).sort();
      return keys.length > 0 && JSON.stringify(keys) === JSON.stringify(drawn);
    });
    assert.ok((await tree.locator('[data-card="local:wt-ui"]').count()) === 1, 'ローカルのカードへの枝');
    assert.ok((await tree.locator('[data-card^="remote:"]').count()) >= 1, 'リモートのカードへの枝');
    assert.equal(await tree.locator('[data-part="trunk"]').count(), 1);
    assert.equal(await tree.locator('[data-part="band"]').count(), 1);
    // どちらのボードにもファイルがないときは、ベース線のみで光の粒（.kumie-flow）は描画されない
    const emptyFlows = await tree.locator('[data-part="flow"]').evaluateAll((gs) =>
      gs.map((g) => ({
        name: g.getAttribute('data-flow'),
        base: g.querySelectorAll('.kumie-flow-base').length,
        anim: g.querySelectorAll('.kumie-flow').length,
      })),
    );
    assert.deepEqual(emptyFlows.map((x) => x.name).sort(), ['cross', 'local', 'remote']);
    for (const x of emptyFlows) {
      assert.equal(x.base, 1, `${x.name} のベース線`);
      assert.equal(x.anim, 0, `${x.name} はファイルがないので光らない`);
    }
    // 装飾はカードの後ろにある（カードの中央を指すとカードが返る）
    assert.ok(
      await page.getByTestId('card-wt-ui').evaluate((card) => {
        const r = card.getBoundingClientRect();
        return card.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }),
    );
    await page.getByTestId('toast').waitFor({ state: 'detached' });
    await page.screenshot({ path: join(SHOTS, '00-layout.png') });
  });

  test('TC-UI-003 スパースの Apply と、未コミット変更の警告から退避して適用', async () => {
    await page.getByTestId('card-wt-ui').click();
    await page.getByTestId('inspector-title').filter({ hasText: 'wt-ui' }).waitFor();
    await page.getByTestId('tab-sparse').click();
    await page.getByTestId('tree-check-apps').waitFor();
    assert.equal(await page.getByTestId('tree-check-apps').getAttribute('data-state'), 'indeterminate');
    await page.getByTestId('tree-check-packages').check();
    await page.getByTestId('apply-sparse').click();
    await page.getByTestId('toast').filter({ hasText: '適用しました' }).waitFor();
    await page.getByTestId('card-wt-ui').getByText('packages/').waitFor();
    writeFileSync(join(f.root, 'worktrees', 'wt-ui', 'packages', 'types', 'index.ts'), 'edited\n');
    await page.getByTestId('tree-check-packages').uncheck();
    await page.getByTestId('apply-sparse').click();
    const warn = page.getByTestId('dirty-warning');
    await warn.waitFor();
    assert.match((await warn.textContent()) ?? '', /packages\/types\/index\.ts/);
    await page.screenshot({ path: join(SHOTS, '03-dirty.png') });
    await page.getByTestId('apply-stash').click();
    await warn.waitFor({ state: 'detached' });
    await page.waitForFunction(() => !document.querySelector('[data-testid="card-wt-ui"]')?.textContent?.includes('packages/'));
    assert.deepEqual(show('wt-ui').sparse, ['apps/web']);
  });

  test('TC-UI-004 割り当ての編集と、エージェントの申告（CLI）が画面に反映される', async () => {
    await page.getByTestId('tab-agent').click();
    await page.getByTestId('meta-status').selectOption('review');
    await page.getByTestId('meta-note').fill('レビューお願いします');
    await page.getByTestId('meta-save').click();
    await page.getByTestId('card-wt-ui').getByText('確認待ち').waitFor();
    assert.equal(show('wt-ui').meta.note, 'レビューお願いします');
    // エージェントが Worktree の中から CLI で状態を申告する
    f.cli(join(f.root, 'worktrees', 'wt-ui', 'apps', 'web'), 'status', 'set', 'blocked');
    await page.getByTestId('card-wt-ui').getByText('Blocked').waitFor({ timeout: 12_000 });
    await page.waitForFunction(() => (document.querySelector('[data-testid="meta-status"]') as HTMLSelectElement | null)?.value === 'blocked');
    await page.screenshot({ path: join(SHOTS, '04-inspector.png') });
    await page.getByTestId('inspector-close').click();
    await page.getByTestId('inspector').waitFor({ state: 'detached' });
    await page.getByTestId('filter-copilot').click();
    await page.getByTestId('card-wt-ui').waitFor({ state: 'detached' });
    await page.getByTestId('filter-claude-code').click();
    await page.getByTestId('card-wt-ui').waitFor();
    await page.getByTestId('filter-all').click();
    await page.screenshot({ path: join(SHOTS, '04-agent.png') });
  });

  test('TC-UI-005 ローカルホワイトボードの作成・追記・プレビューと、危険な HTML の無害化', async () => {
    writeFileSync(join(f.root, '.shared-board', 'xss.md'), '# XSS\n\n<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>\n');
    // ローカルホワイトボードはローカルの作業環境の横に常にある。投稿者には最後に選んだ Worktree を添える
    const board = page.getByTestId('board-local');
    await board.getByRole('heading', { name: 'ローカルホワイトボード' }).waitFor();
    await board.getByTestId('board-new-name').fill('handoff');
    await board.getByTestId('board-create').click();
    await board.getByTestId('board-files').getByText('handoff.md').waitFor();
    await board.getByTestId('board-draft').fill('**次は API**');
    await board.getByTestId('board-append').click();
    await board.getByTestId('board-preview').locator('strong', { hasText: '次は API' }).waitFor();
    assert.match(f.cli(f.root, 'local-board', 'show', 'handoff.md'), /human @ wt-ui\n\n\*\*次は API\*\*/);
    await board.getByTestId('board-files').getByText('xss.md').click();
    await board.getByTestId('board-preview').locator('h1', { hasText: 'XSS' }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), undefined);
    assert.equal(await board.getByTestId('board-preview').locator('script, img, [onerror]').count(), 0);
    assert.match((await board.getByTestId('board-preview').textContent()) ?? '', /<img src=x onerror=/, '生の HTML は文字として表示する');
    await page.screenshot({ path: join(SHOTS, '05-board.png') });
  });

  test('TC-UI-013 ローカルホワイトボードのフォルダがなければ未作成と知らせ、作らない', async () => {
    const dir = join(f.root, '.shared-board');
    renameSync(dir, `${dir}.bak`);
    try {
      await page.getByTestId('board-local').getByTestId('board-open-folder').click();
      await page.getByText('ローカルホワイトボードは未作成です').waitFor();
      assert.equal(existsSync(dir), false, '作成しない');
    } finally {
      renameSync(`${dir}.bak`, dir);
    }
  });

  test('TC-UI-014 リモートホワイトボードの欄で作成・追記し、ローカルと取り違えない', async () => {
    const remote = page.getByTestId('board-remote');
    await remote.getByRole('heading', { name: 'リモートホワイトボード' }).waitFor();
    assert.equal(await remote.getByTestId('board-panel').getAttribute('data-source'), 'remote');
    assert.equal(await remote.getByTestId('board-branch').inputValue(), 'remote-board');
    assert.match((await remote.getByTestId('board-where').textContent()) ?? '', /origin \/ remote-board/);
    await remote.getByTestId('board-empty').getByText('remote-board はまだありません').waitFor();
    await remote.getByTestId('board-new-name').fill('remote-plan');
    await remote.getByTestId('board-create').click();
    await remote.getByTestId('board-files').getByText('remote-plan.md').waitFor();
    await remote.getByTestId('board-draft').fill('**push 済み**');
    await remote.getByTestId('board-append').click();
    await remote.getByTestId('board-preview').locator('strong', { hasText: 'push 済み' }).waitFor();
    // origin に push されている（CLI は origin から取得し直して読む）
    assert.match(f.cli(f.root, 'remote-board', 'show', 'remote-plan.md'), /human @ wt-ui\n\n\*\*push 済み\*\*/);
    await page.screenshot({ path: join(SHOTS, '07-remote-board.png') });
    // 別の Orphan ブランチも選べて、作成・削除もできる
    await remote.getByTestId('board-branch').selectOption('agent-board');
    await remote.getByTestId('board-files').getByText('notes.md').waitFor();
    await remote.getByTestId('board-files').getByText('notes.md').click();
    await remote.getByTestId('board-preview').getByText('hello from orphan').waitFor();
    await remote.getByTestId('board-new-name').fill('temp-note');
    await remote.getByTestId('board-create').click();
    await remote.getByTestId('board-files').getByText('temp-note.md').waitFor();
    await remote.getByTestId('board-delete-temp-note.md').click();
    await page.getByTestId('delete-board-file-dialog').waitFor();
    await page.getByTestId('delete-board-file-ok').click();
    await page.getByTestId('delete-board-file-dialog').waitFor({ state: 'hidden' });
    await remote.getByTestId('board-files').getByText('temp-note.md').waitFor({ state: 'hidden' });
    assert.equal(f.cli(f.root, 'remote-board', 'list', '--branch', 'agent-board').includes('temp-note.md'), false, 'origin からも削除されている');
    // remote-board に戻して一時ファイルを作成・削除できる（remote-plan.md は後続テストのため残す）
    await remote.getByTestId('board-branch').selectOption('remote-board');
    await remote.getByTestId('board-files').getByText('remote-plan.md').waitFor();
    await remote.getByTestId('board-new-name').fill('temp-remote');
    await remote.getByTestId('board-create').click();
    await remote.getByTestId('board-files').getByText('temp-remote.md').waitFor();
    await remote.getByTestId('board-delete-temp-remote.md').click();
    await page.getByTestId('delete-board-file-dialog').waitFor();
    await page.getByTestId('delete-board-file-ok').click();
    await page.getByTestId('delete-board-file-dialog').waitFor({ state: 'hidden' });
    await remote.getByTestId('board-files').getByText('temp-remote.md').waitFor({ state: 'hidden' });
    await remote.getByTestId('board-files').getByText('remote-plan.md').waitFor();
    // ローカルの欄にはローカルのファイルだけが見え、ローカルには書かれていない（ローカルには削除ボタンを出さない）
    const local = page.getByTestId('board-local');
    assert.equal(await local.getByTestId('board-panel').getAttribute('data-source'), 'local');
    await local.getByTestId('board-files').getByText('handoff.md').waitFor();
    assert.equal(await local.getByTestId('board-delete-handoff.md').count(), 0);
    assert.equal(await local.getByTestId('board-files').getByText('remote-plan.md').count(), 0);
    assert.equal(existsSync(join(f.root, '.shared-board', 'remote-plan.md')), false, 'ローカルには書かない');
  });

  test('TC-UI-017 リモートの作業環境のブランチ（既定ブランチ含む）と Orphan ブランチを表示する', async () => {
    const remote = page.getByTestId('remote-envs');
    const select = remote.getByTestId('branch-select');
    await select.waitFor();
    const branches = async () => {
      await select.click();
      const opts = await remote.getByTestId('branch-options').locator('[role="option"]').evaluateAll((os) => os.map((o) => o.getAttribute('data-branch') ?? ''));
      await page.keyboard.press('Escape');
      return opts.sort();
    };
    const selectBranch = async (name: string) => {
      await select.click();
      await remote.getByTestId('branch-options').locator(`[data-branch="${name}"]`).click();
      await remote.getByTestId('branch-name').filter({ hasText: name }).waitFor();
    };
    // 接頭辞のないブランチや既定ブランチも出る。Orphan は出ない
    assert.deepEqual(await branches(), ['claude/fix-login', 'copilot/add-tests', 'feature/plain', 'main']);
    // プルダウンクリック時にフリーテキストで部分一致絞り込みができる
    await select.click();
    const search = remote.getByTestId('branch-search');
    await search.waitFor();
    await search.fill('login');
    assert.deepEqual(
      await remote.getByTestId('branch-options').locator('[role="option"]').evaluateAll((os) => os.map((o) => o.getAttribute('data-branch') ?? '')),
      ['claude/fix-login'],
    );
    await search.fill('no-such-branch');
    await remote.getByTestId('branch-no-match').waitFor();
    await search.fill('plain');
    await search.press('Enter');
    await remote.getByTestId('branch-name').filter({ hasText: 'feature/plain' }).waitFor();
    const row = remote.getByTestId('branch-row');
    await selectBranch('main');
    assert.equal(await row.getByTestId('delete-main').count(), 0, '既定ブランチには削除ボタンを出さない');
    await selectBranch('claude/fix-login');
    assert.match((await row.textContent()) ?? '', /推測.*Claude Code/);
    await selectBranch('feature/plain');
    assert.equal(await row.getByTestId('agent-badge').count(), 0, '推測がなければ何も付けない');
    await page.getByTestId('filter-copilot').click();
    assert.deepEqual(await branches(), ['copilot/add-tests']);
    await page.getByTestId('filter-human').click();
    await remote.getByText('表示するブランチはありません').waitFor();
    assert.equal(await remote.getByTestId('branch-row').count(), 0);
    await page.getByTestId('filter-remote').click();
    assert.equal((await branches()).length, 4);
    await page.getByTestId('filter-all').click();
    await page.getByTestId('open-orphans').click();
    await page.getByTestId('orphan-view').getByRole('button', { name: 'agent-board' }).click();
    await page.getByTestId('orphan-view').getByRole('button', { name: 'notes.md', exact: true }).click();
    await page.getByTestId('orphan-content').getByText('hello from orphan').waitFor();
    await page.screenshot({ path: join(SHOTS, '06-orphan.png') });
    // Orphan ブランチ画面からもファイルを削除できる
    f.cli(f.root, 'remote-board', 'post', 'orphan-temp.md', '--branch', 'agent-board', '--text', 'temp');
    await page.getByTestId('orphan-view').getByRole('button', { name: 'remote-board' }).click();
    await page.getByTestId('orphan-view').getByRole('button', { name: 'agent-board' }).click();
    await page.getByTestId('orphan-delete-orphan-temp.md').click();
    await page.getByTestId('orphan-delete-dialog').waitFor();
    await page.getByTestId('orphan-delete-ok').click();
    await page.getByTestId('toast').filter({ hasText: 'agent-board から orphan-temp.md を削除して push しました' }).waitFor();
    await page.getByTestId('orphan-delete-orphan-temp.md').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '← Worktrees' }).click();
  });

  test('TC-UI-015 使用状況・Pull・ブランチの削除・外部ツールで開く', async () => {
    const card = page.getByTestId('card-wt-ui');
    await card.click();
    // 使用状況: 未登録 → 登録すると「この PC」で使用中
    await card.getByTestId('usage-badge').filter({ hasText: '未登録' }).waitFor();
    await page.getByTestId('tab-agent').click();
    await page.getByTestId('usage-use').click();
    await card.getByTestId('usage-badge').filter({ hasText: '使用中（この PC）' }).waitFor();
    const usage = f.json<{ branches: Record<string, { user: string; host: string; worktree?: string }[]> }>(f.root, 'usage');
    assert.deepEqual((usage.branches['feat/ui'] ?? []).map((r) => [r.user, r.host, r.worktree]), [['Kumie Test', 'PC-E2E', 'wt-ui']]);
    // 競合時: 警告ダイアログを出した上で使用者を自分に変更できる
    f.cliEnv({ GIT_AUTHOR_NAME: 'Other' }, f.root, 'use', 'feat/ui');
    await page.getByTestId('inspector-close').click();
    await page.getByTestId('inspector').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Fetch' }).click();
    await card.getByTestId('usage-badge').filter({ hasText: /競合: Other@PC-E2E.*も使用中/ }).waitFor();
    await card.click();
    await page.getByTestId('tab-agent').click();
    await page.getByTestId('usage-takeover').click();
    await page.getByTestId('usage-takeover-dialog').getByText('Other@PC-E2E').waitFor();
    await page.getByTestId('usage-takeover-ok').click();
    await page.getByTestId('toast').filter({ hasText: '使用者を自分に変更しました: feat/ui' }).waitFor();
    await card.getByTestId('usage-badge').filter({ hasText: '使用中（この PC）' }).waitFor();
    assert.equal(await page.getByTestId('usage-takeover').count(), 0);
    const afterTakeover = f.json<{ branches: Record<string, { user: string; host: string }[]> }>(f.root, 'usage');
    assert.deepEqual((afterTakeover.branches['feat/ui'] ?? []).map((r) => r.user), ['Kumie Test']);
    await page.getByTestId('inspector-close').click();
    await page.getByTestId('inspector').waitFor({ state: 'detached' });
    // 別の使用者の記録は、リモートの作業環境の欄に「使用中」と出る
    f.cliEnv({ GIT_AUTHOR_NAME: 'Other' }, f.root, 'use', 'feature/plain');
    const section = page.getByTestId('remote-envs');
    const select = section.getByTestId('branch-select');
    const row = section.getByTestId('branch-row');
    const selectBranch = async (name: string) => {
      await select.click();
      await section.getByTestId('branch-options').locator(`[data-branch="${name}"]`).click();
      await section.getByTestId('branch-name').filter({ hasText: name }).waitFor();
    };
    await selectBranch('feature/plain');
    await row.getByTestId('usage-badge').filter({ hasText: '使用中: Other@PC-E2E' }).waitFor();
    await selectBranch('copilot/add-tests');
    assert.match((await row.getByTestId('usage-badge').textContent()) ?? '', /空き/);
    // Pull: ローカルが遅れているブランチに出て、早送りで取り込む
    const bare = join(f.root, '.bare');
    f.git(bare, 'branch', 'feature/plain', 'refs/remotes/origin/feature/plain');
    f.git(f.src, 'switch', '-q', 'feature/plain');
    writeFileSync(join(f.src, 'docs', 'more.md'), 'more\n');
    f.git(f.src, 'add', '.');
    f.git(f.src, 'commit', '-qm', 'more on plain');
    f.git(f.src, 'switch', '-q', 'main');
    await page.getByRole('button', { name: 'Fetch' }).click();
    await selectBranch('feature/plain');
    await row.getByTestId('ahead-behind').filter({ hasText: '↑0 ↓1' }).waitFor();
    assert.match((await row.textContent()) ?? '', /ローカル.*リモート/);
    await page.screenshot({ path: join(SHOTS, '08-branches.png') });
    await page.getByTestId('pull-feature/plain').click();
    await page.getByTestId('toast').filter({ hasText: '取り込みました: feature/plain' }).waitFor();
    await row.getByTestId('ahead-behind').filter({ hasText: '↑0 ↓0' }).waitFor();
    // 削除: 他の人の記録があれば知らせ、承認したときだけ強制する。リモートは残す
    await page.getByTestId('delete-feature/plain').click();
    const dialog = page.getByTestId('delete-branch-dialog');
    assert.match((await dialog.getByTestId('delete-warnings').textContent()) ?? '', /Other@PC-E2E/);
    assert.equal(await dialog.getByTestId('delete-local').getAttribute('data-state'), 'checked');
    assert.equal(await dialog.getByTestId('delete-remote').getAttribute('data-state'), 'unchecked');
    await page.getByTestId('delete-branch-ok').click();
    await dialog.getByTestId('delete-blocked').waitFor();
    await page.getByTestId('delete-branch-ok').filter({ hasText: 'それでも削除する' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-testid="branch-row"]');
      return !!r && r.textContent?.includes('feature/plain') && !r.textContent?.includes('ローカル');
    });
    assert.match(f.cli(f.root, 'branch', 'list'), /feature\/plain\s+remote/);
    // ブランチを選択すると「Worktree 作成」ボタンでウィザードを既存ブランチ選択済みで開ける（Issue #34）
    await selectBranch('copilot/add-tests');
    const createBtn = page.getByTestId('create-wt-copilot/add-tests');
    await createBtn.waitFor();
    await createBtn.click();
    const wizard = page.getByTestId('wizard');
    await wizard.waitFor();
    assert.equal(await wizard.getByTestId('wizard-existing').getAttribute('data-state'), 'active');
    assert.equal(await wizard.getByTestId('wizard-branch-select').inputValue(), 'copilot/add-tests');
    assert.equal(await wizard.getByTestId('wizard-name').inputValue(), 'wt-copilot-add-tests');
    await wizard.getByRole('button', { name: 'キャンセル' }).click();
    await wizard.waitFor({ state: 'detached' });
    // この時点ではローカル・リモート双方のホワイトボードにファイルがあるため、3 本すべてで光が左右に動き、水平線でも glow フィルターが userSpaceOnUse である（Issue #35）
    const tree = page.getByTestId('branch-tree');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="branch-tree"] .kumie-flow').length === 6);
    assert.equal(await tree.locator('filter[id$="-glow"]').getAttribute('filterUnits'), 'userSpaceOnUse');
    const flows = await tree.locator('[data-part="flow"]').evaluateAll((gs) =>
      gs.map((g) => ({
        name: g.getAttribute('data-flow'),
        anim: [...g.querySelectorAll('.kumie-flow')].map((p) => getComputedStyle(p).animationName),
      })),
    );
    assert.deepEqual(flows.map((x) => x.name).sort(), ['cross', 'local', 'remote']);
    for (const x of flows) assert.deepEqual(x.anim, ['kumie-flow-ltr', 'kumie-flow-rtl'], `${x.name} の光`);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.deepEqual(await tree.locator('.kumie-flow').evaluateAll((ps) => [...new Set(ps.map((p) => getComputedStyle(p).animationName))]), ['none']);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // 外部ツールで開く（実際には起動しないよう、応答を差し替えて送った内容を確かめる）
    await card.click();
    await page.getByTestId('inspector-title').filter({ hasText: 'wt-ui' }).waitFor();
    const sent: unknown[] = [];
    await page.route('**/ipc', async (route) => {
      const body = route.request().postDataJSON();
      if (body.cmd !== 'worktrees.open') return route.continue();
      sent.push(body.args);
      await route.fulfill({ json: { ok: true, value: { app: body.args.app } } });
    });
    for (const app of ['vscode', 'antigravity', 'claude']) assert.ok(await page.getByTestId(`open-${app}`).isVisible());
    await page.getByTestId('open-claude').click();
    await page.getByTestId('toast').filter({ hasText: 'Claude で開きます' }).waitFor();
    await page.unroute('**/ipc');
    assert.deepEqual(sent, [{ project: 1, name: 'wt-ui', app: 'claude' }]);
    // 解除すると未登録に戻る
    await page.getByTestId('usage-release').click();
    await card.getByTestId('usage-badge').filter({ hasText: '未登録' }).waitFor();
    await page.getByTestId('inspector-close').click();
    await page.getByTestId('inspector').waitFor({ state: 'detached' });
    // カードのダブルクリックはツールを指定せずに開く（このウィンドウ）。Shift を押すと新しいウィンドウ。引き出しは開かない
    const hostSent: unknown[] = [];
    await page.route('**/ipc', async (route) => {
      const body = route.request().postDataJSON();
      if (body.cmd !== 'worktrees.open') return route.continue();
      hostSent.push(body.args);
      await route.fulfill({ json: { ok: true, value: { app: 'vscode' } } });
    });
    await card.dblclick();
    await page.getByTestId('toast').filter({ hasText: 'このウィンドウで開きます: wt-ui' }).waitFor();
    await card.dblclick({ modifiers: ['Shift'] });
    await page.getByTestId('toast').filter({ hasText: '新しいウィンドウで開きました: wt-ui' }).waitFor();
    await page.unroute('**/ipc');
    assert.deepEqual(hostSent, [
      { project: 1, name: 'wt-ui', newWindow: false },
      { project: 1, name: 'wt-ui', newWindow: true },
    ]);
    await page.waitForTimeout(500);
    assert.equal(await page.getByTestId('inspector').count(), 0, 'ダブルクリックでは引き出しを開かない');
  });

  test('TC-UI-007 Worktree を削除できる', async () => {
    await page.getByTestId('card-wt-ui').click();
    for (const tab of ['tab-agent', 'tab-sparse']) {
      await page.getByTestId(tab).click();
      assert.ok(await page.getByTestId('remove-worktree').isVisible(), `${tab} でも削除できる`);
    }
    // 削除の応答を止めて、処理中の表示を確かめる
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/ipc', async (route) => {
      if (route.request().postDataJSON().cmd === 'worktrees.remove') await held;
      await route.continue();
    });
    await page.getByTestId('remove-worktree').click();
    await page.getByTestId('confirm-ok').click();
    await page.getByTestId('confirm-dialog').waitFor({ state: 'detached' });
    await page.getByTestId('inspector').waitFor({ state: 'detached' });
    await page.getByTestId('pending-remove-wt-ui').waitFor();
    assert.ok(await page.getByTestId('card-wt-ui').isDisabled(), '削除中のカードは操作できない');
    await page.screenshot({ path: join(SHOTS, '07-removing.png') });
    release();
    await page.getByTestId('card-wt-ui').waitFor({ state: 'detached' });
    await page.getByTestId('pending-remove-wt-ui').waitFor({ state: 'detached' });
    await page.getByTestId('confirm-dialog').waitFor({ state: 'detached' });
    await page.unroute('**/ipc');
    assert.deepEqual(f.json<Wt[]>(f.root, 'list'), []);
  });

  test('TC-UI-011 既存ブランチの担当を推測し、未指定の Worktree でも人間として追記できる', async () => {
    await page.getByTestId('new-worktree').click();
    await page.getByTestId('wizard-existing').click();
    const select = page.getByTestId('wizard-branch-select');
    const assignee = page.getByTestId('wizard-assignee');
    const guess = page.getByTestId('wizard-assignee-guess');
    await select.selectOption('claude/fix-login');
    await page.getByTestId('wizard-name').fill('wt-plain');
    await page.getByTestId('wizard-next').click();
    assert.equal(await assignee.inputValue(), 'claude-code');
    assert.ok(await guess.isVisible(), '推測と示す');
    await page.getByRole('button', { name: '戻る' }).click();
    await page.getByTestId('wizard-existing').click();
    await select.selectOption('feature/plain');
    await page.getByTestId('wizard-next').click();
    assert.equal(await assignee.inputValue(), '', '一致しないブランチでは未指定に戻る');
    assert.equal(await guess.count(), 0);
    await page.getByTestId('wizard-next').click();
    await page.getByTestId('wizard-next').click();
    await page.getByTestId('wizard-create').click();
    const card = page.getByTestId('card-wt-plain');
    await card.waitFor();
    assert.match((await card.textContent()) ?? '', /未指定/);
    await card.click();
    await page.getByTestId('inspector-close').click();
    await page.getByTestId('inspector').waitFor({ state: 'detached' });
    const board = page.getByTestId('board-local');
    await board.getByTestId('board-files').getByText('handoff.md').click();
    await board.getByTestId('board-draft').fill('担当なしの追記');
    assert.equal(await page.getByTestId('board-author').count(), 0, '投稿者名は入力させない');
    await board.getByTestId('board-append').click();
    await board.getByTestId('board-preview').getByText('担当なしの追記').waitFor();
    assert.match(f.cli(f.root, 'local-board', 'show', 'handoff.md'), /human @ wt-plain\n\n担当なしの追記/);
  });

  test('TC-UI-012 Kumie の外で作った Worktree に担当を提案し、割り当てられる', async () => {
    const dir = join(f.root, '..', '.gemini', 'antigravity', 'worktrees', 'proj', 'plain_name');
    const added = spawnSync('git', ['-C', join(f.root, '.bare'), 'worktree', 'add', '-q', '-b', 'plain_name', dir, 'main'], { encoding: 'utf8' });
    assert.equal(added.status, 0, added.stderr);
    const card = page.getByTestId('card-plain_name');
    const suggestion = page.getByTestId('suggest-plain_name');
    await suggestion.filter({ hasText: 'Antigravity（推測）' }).waitFor();
    assert.match((await card.textContent()) ?? '', /未指定/);
    assert.equal(show('plain_name').suggestedAssignee, 'antigravity');
    assert.equal(show('plain_name').meta.assignee, undefined, '押すまで保存しない');
    await assertReadable(page, '[data-testid="suggest-plain_name"] span');
    await page.screenshot({ path: join(SHOTS, '07-suggest.png') });
    await page.getByTestId('filter-antigravity').click();
    await card.waitFor({ state: 'detached' });
    await page.getByTestId('filter-all').click();
    await suggestion.getByRole('button', { name: '割り当てる' }).click();
    await suggestion.waitFor({ state: 'detached' });
    assert.equal(show('plain_name').meta.assignee, 'antigravity');
    assert.equal(show('plain_name').suggestedAssignee, null);
    await page.getByTestId('filter-antigravity').click();
    await card.waitFor();
    await page.getByTestId('filter-all').click();
  });

  test('TC-UI-020 Kumie の外でフォルダを消した Worktree をフォルダなしと示し、削除で片付けられる', async () => {
    f.cli(f.root, 'add', 'wt-gone');
    const card = page.getByTestId('card-wt-gone');
    await card.waitFor();
    rmSync(join(f.root, 'worktrees', 'wt-gone'), { recursive: true, force: true });
    // 定期更新（目印の変化）で、フォルダなしに変わる
    await card.getByTestId('card-state').filter({ hasText: 'フォルダなし' }).waitFor({ timeout: 15000 });
    await card.click();
    await page.getByTestId('tab-sparse').click();
    await page.getByTestId('sparse-missing').waitFor();
    await page.getByTestId('remove-worktree').click();
    assert.match((await page.getByTestId('confirm-dialog').textContent()) ?? '', /フォルダは既にありません/);
    await page.getByTestId('confirm-ok').click();
    await card.waitFor({ state: 'detached' });
    assert.ok(!f.json<Wt[]>(f.root, 'list').some((w) => w.name === 'wt-gone'));
  });

  test('ダッシュボードのログボタンから操作ログ・通信ログを確認してクリアできる', async () => {
    await page.getByTestId('open-log').click();
    const dlg = page.getByTestId('log-dialog');
    await dlg.waitFor();
    // ここまでのテスト操作で記録された IPC・操作ログが表示される
    const listText = (await page.getByTestId('log-list').textContent()) ?? '';
    assert.match(listText, /branches/);
    assert.match(listText, /New Worktree を開く/);
    // 操作フィルタで操作ログだけになる
    await page.getByTestId('log-filter-action').click();
    const actionText = (await page.getByTestId('log-list').textContent()) ?? '';
    assert.match(actionText, /New Worktree を開く/);
    // クリアすると空になる
    await page.getByTestId('log-clear').click();
    assert.match((await page.getByTestId('log-list').textContent()) ?? '', /表示するログはありません/);
    await dlg.getByText('閉じる', { exact: true }).click();
    await dlg.waitFor({ state: 'detached' });
  });

  test('TC-UI-019 リポジトリ追加時に Worktree 作成を選ぶと追加後にウィザードが開く', async () => {
    const clonedDir = join(f.root, '..', 'cloned-from-ui');
    await page.getByTestId('project-select').selectOption('__add');
    await page.getByTestId('add-repo-dir').fill(clonedDir);
    await page.getByTestId('add-repo-url').fill(f.src);
    await page.getByTestId('add-repo-create-worktree').click();
    await page.getByTestId('add-repo-submit').click();
    await page.getByTestId('wizard').waitFor();
    const addedVal = await page.getByTestId('project-select').inputValue();
    assert.ok(addedVal !== '1', '追加したプロジェクトに切り替わっている');
    await page.getByTestId('wizard-branch').press('Tab');
    assert.equal(await page.getByTestId('wizard-branch').inputValue(), 'main');
    await page.getByRole('button', { name: 'キャンセル' }).click();
    await page.getByTestId('wizard').waitFor({ state: 'detached' });

    // 先頭に登録済みのプロジェクトを再追加しても、末尾ではなくそのプロジェクトに切り替わる
    await page.getByTestId('project-select').selectOption('__add');
    await page.getByTestId('add-repo-dir').fill(f.root);
    await page.getByTestId('add-repo-submit').click();
    await page.getByTestId('add-repo-submit').waitFor({ state: 'detached' });
    assert.equal(await page.getByTestId('project-select').inputValue(), '1');
  });

  test('初期読み込み中は「表示する〜はありません」ではなく「読み込み中…」を表示する', async () => {
    const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    p2.setDefaultTimeout(T);
    p2.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    p2.on('pageerror', (e) => errors.push(String(e)));
    await p2.addInitScript(VSCODE_SHIM);
    let releaseData!: () => void;
    const gate = new Promise<void>((r) => {
      releaseData = r;
    });
    await p2.route('**/ipc', async (route) => {
      const body = route.request().postDataJSON() as { cmd?: string } | null;
      if (body?.cmd === 'dashboard.cache' || body?.cmd === 'dashboard.fast' || body?.cmd === 'worktrees.list' || body?.cmd === 'branches.list') {
        await gate;
      }
      await route.continue();
    });
    try {
      await p2.goto(f.url);
      const remote = p2.getByTestId('remote-envs');
      const local = p2.getByTestId('local-envs');
      await remote.getByText('読み込み中…').waitFor();
      await local.getByText('読み込み中…').waitFor();
      assert.equal(await remote.getByText('表示するブランチはありません').count(), 0);
      assert.equal(await local.getByText('表示する Worktree はありません').count(), 0);
      releaseData();
      await remote.getByText('読み込み中…').waitFor({ state: 'detached' });
      await local.getByText('読み込み中…').waitFor({ state: 'detached' });
    } finally {
      releaseData();
      await p2.close();
    }
  });

  test('TC-UI-021 マルチエージェント構成パターンをセットアップ・可視化・解除できる', async () => {
    const assertNoWizardScroll = async (stepLabel: string) => {
      const { scrollHeight, clientHeight } = await page
        .getByTestId('formation-wizard-body')
        .evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
      assert.ok(
        scrollHeight <= clientHeight,
        `${stepLabel} で不要な縦スクロールが発生しています（scrollHeight=${scrollHeight}, clientHeight=${clientHeight}）`,
      );
    };

    await page.getByTestId('setup-formation').click();
    await page.getByTestId('formation-wizard').waitFor();
    for (const p of ['orchestrator', 'maker-checker', 'map-reduce', 'handoff', 'shared-board', 'debate']) {
      await page.getByTestId(`pattern-card-${p}`).waitFor();
    }
    await assertNoWizardScroll('Step 1');
    await page.getByTestId('pattern-card-maker-checker').click();
    await page.getByTestId('formation-next-1').click();
    await assertNoWizardScroll('Step 2');
    await page.getByTestId('formation-name').fill('品質ゲート');
    // 合格基準が空のときは進めずエラーが出る
    await page.getByTestId('formation-next-2').click();
    await page.getByTestId('formation-wizard-error').waitFor();
    await page.getByTestId('formation-criteria').fill('全テスト合格');
    await page.getByTestId('formation-next-2').click();
    await assertNoWizardScroll('Step 3');
    await page.getByTestId('formation-submit').click();
    await page.getByTestId('formation-wizard').waitFor({ state: 'detached' });

    const group = page.getByTestId('formation-group-maker-checker');
    await group.waitFor();
    await page.getByTestId('formation-diagram-maker-checker').waitFor();
    // 関係図のノードクリックで詳細引き出しが開く
    await page.getByTestId('diagram-node-checker').click();
    await page.getByTestId('inspector').waitFor();
    await page.getByTestId('inspector-close').click();
    await page.getByTestId('inspector').waitFor({ state: 'detached' });

    // 構成を解除しても Worktree 自体は残る
    await page.getByTestId('formation-remove-maker-checker').click();
    await page.getByTestId('formation-remove-confirm-maker-checker').click();
    await group.waitFor({ state: 'detached' });
  });

  test('TC-UI-008 画面の操作中にコンソールエラーがない', () => {
    assert.deepEqual(errors, []);
  });
});
