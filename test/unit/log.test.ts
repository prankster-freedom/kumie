import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearLogs, finishIpcLog, getLogsSnapshot, logAction, startIpcLog } from '../../ui/src/log.ts';

test('clearLogs は実行中（pending）のログを残し、完了済み・操作ログを削除する', () => {
  const okId = startIpcLog('branches', { root: '/repo' });
  finishIpcLog(okId, { ok: true, value: { local: ['main'], remote: [] } }, 12);

  const errId = startIpcLog('status', {});
  finishIpcLog(errId, { ok: false, code: 'ERR', message: 'failed' }, 5);

  logAction('New Worktree を開く');

  const pendingId = startIpcLog('create', { branch: 'feature/x' });

  clearLogs();

  const remaining = getLogsSnapshot();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.id, pendingId);
  assert.equal(remaining[0]?.status, 'pending');
  assert.equal(remaining[0]?.title, 'create');

  // クリア後に実行中の IPC が完了しても正しく更新されること
  finishIpcLog(pendingId, { ok: true, value: { ok: true } }, 34);
  const afterFinish = getLogsSnapshot();
  assert.equal(afterFinish.length, 1);
  assert.equal(afterFinish[0]?.status, 'ok');
  assert.equal(afterFinish[0]?.durationMs, 34);
});
