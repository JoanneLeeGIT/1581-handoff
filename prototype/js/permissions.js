// Pure role/permission rules (no DOM). Constitution principle IV.

export const ROLES = ['county', 'admin', 'readonly', 'operator'];

const ALLOWED = {
  // editData：縣府可直接修改業者已送出的月報數字（存成新版本）。
  // uploadTicket：上傳票證資料檔案（每月，只有業者本身；幸福巴士暫不納入）。
  // exportOwn：業者匯出自己的資料（2026-11-27 確認 #13）。
  // comment：在任務留言板留言／回覆（業者只能在自己的月報）；resolveThread：把任務標為已解決或重新開啟（只有縣府）。
  // reviewTicket：檢核票證資料（完成、待更新、同意／駁回變更）；deleteTicketFile：刪除已上傳的票證檔案（業者不能刪，只能新增上傳）；
  // commentTicket：在票證內頁留言。票證由系統管理者（THI）檢核，縣府只檢視（2026-11-30 確認 #43）。
  // admin（系統管理者）也可以檢核月報、處理變更申請（2026-11-30 確認 #49）；直接修改業者數字（editData）仍只有縣府。
  county: ['view', 'export', 'markNeedsUpdate', 'markCompleted', 'reopen', 'reject', 'approve', 'comment', 'resolveThread', 'editData'],
  admin: ['view', 'export', 'markNeedsUpdate', 'markCompleted', 'reopen', 'reject', 'approve', 'comment', 'resolveThread', 'reviewTicket', 'deleteTicketFile', 'commentTicket'],
  readonly: ['view', 'export'],
  operator: ['view', 'submit', 'requestChange', 'comment', 'uploadTicket', 'commentTicket', 'exportOwn'],
};

function assertRole(role) {
  if (!ROLES.includes(role)) throw new Error(`unknown role: ${role}`);
}

/**
 * Can `role` perform `action`?
 * Operators may only act on their own operator id: ctx = { operatorId, ownOperatorId }.
 */
export function can(role, action, ctx = {}) {
  assertRole(role);
  if (!ALLOWED[role].includes(action)) return false;
  if (role === 'operator') {
    return ctx.operatorId !== undefined && ctx.operatorId === ctx.ownOperatorId;
  }
  return true;
}

/** Service mode is maintained by the system / county, never by operators (FR-024). */
export function canChangeServiceMode(role) {
  assertRole(role);
  return role === 'county';
}
