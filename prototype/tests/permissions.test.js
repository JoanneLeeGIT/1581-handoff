import test from 'node:test';
import assert from 'node:assert/strict';
import { can, ROLES, canChangeServiceMode } from '../js/permissions.js';

test('four roles exist', () => {
  assert.deepEqual([...ROLES].sort(), ['admin', 'county', 'operator', 'readonly']);
  assert.throws(() => can('nobody', 'view'));
});

test('票證由系統管理者（THI）檢核、刪檔，縣府只檢視（#43）', () => {
  for (const a of ['view', 'export', 'reviewTicket', 'deleteTicketFile', 'commentTicket']) assert.equal(can('admin', a), true, a);
  // #49：系統管理者也檢核月報、處理變更申請；直接改業者數字仍只有縣府
  for (const a of ['markCompleted', 'markNeedsUpdate', 'reopen', 'reject', 'approve', 'comment', 'resolveThread']) assert.equal(can('admin', a), true, a);
  for (const a of ['editData', 'submit', 'uploadTicket']) assert.equal(can('admin', a), false, a);
  for (const a of ['reviewTicket', 'deleteTicketFile', 'commentTicket']) assert.equal(can('county', a), false, a);
  const own = { operatorId: 'a', ownOperatorId: 'a' };
  assert.equal(can('operator', 'commentTicket', own), true);
  assert.equal(can('operator', 'reviewTicket', own), false);
});

test('county can review, handle change requests, export, comment and resolve threads', () => {
  for (const a of ['view', 'export', 'markNeedsUpdate', 'markCompleted', 'reopen', 'reject', 'approve', 'comment', 'resolveThread']) {
    assert.equal(can('county', a), true, a);
  }
  for (const a of ['submit', 'requestChange', 'uploadTicket']) assert.equal(can('county', a), false, a);
});

test('only county can edit submitted data', () => {
  assert.equal(can('county', 'editData'), true);
  assert.equal(can('readonly', 'editData'), false);
  assert.equal(can('operator', 'editData', { operatorId: 'a', ownOperatorId: 'a' }), false);
});

test('readonly can only view and export', () => {
  assert.equal(can('readonly', 'view'), true);
  assert.equal(can('readonly', 'export'), true);
  for (const a of ['submit', 'markCompleted', 'markNeedsUpdate', 'reopen', 'reject', 'approve', 'requestChange', 'comment', 'resolveThread', 'uploadTicket']) {
    assert.equal(can('readonly', a), false, a);
  }
});

test('operator can only act on its own operatorId', () => {
  const own = { operatorId: 'a', ownOperatorId: 'a' };
  const other = { operatorId: 'b', ownOperatorId: 'a' };
  for (const a of ['view', 'submit', 'requestChange', 'comment', 'uploadTicket']) {
    assert.equal(can('operator', a, own), true, a);
    assert.equal(can('operator', a, other), false, a);
  }
  assert.equal(can('operator', 'submit'), false, 'no context means no access');
});

test('operator cannot review or export', () => {
  const own = { operatorId: 'a', ownOperatorId: 'a' };
  for (const a of ['markCompleted', 'markNeedsUpdate', 'reopen', 'reject', 'approve', 'export', 'resolveThread']) {
    assert.equal(can('operator', a, own), false, a);
  }
});

test('operators and read-only users can never change a route service mode', () => {
  assert.equal(canChangeServiceMode('operator'), false);
  assert.equal(canChangeServiceMode('readonly'), false);
  assert.equal(canChangeServiceMode('admin'), false);
  assert.throws(() => canChangeServiceMode('nobody'));
});

test('業者帳號可以處理自己底下的子項目（太魯閣客運（市民小巴），#52）', async () => {
  const { can, setOperatorParents, ownsOperator } = await import('../js/permissions.js');
  setOperatorParents([{ id: 'u5' }, { id: 'u5_mb', parentId: 'u5' }, { id: 'u1' }]);
  assert.equal(ownsOperator('u5', 'u5_mb'), true);
  assert.equal(can('operator', 'submit', { operatorId: 'u5_mb', ownOperatorId: 'u5' }), true);
  assert.equal(can('operator', 'submit', { operatorId: 'u5_mb', ownOperatorId: 'u1' }), false);
  assert.equal(can('operator', 'submit', { operatorId: 'u5', ownOperatorId: 'u5_mb' }), false, '子項目不能反過來管母業者');
  setOperatorParents([]);
});
