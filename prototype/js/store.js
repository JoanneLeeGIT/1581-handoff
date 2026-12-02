// localStorage-backed demo store. All business rules live in the pure modules; this file only persists
// and wires them together. Every storage access is wrapped in try/catch (page still works from memory).

import { getToday } from './clock.js';
import { applyAction, canSaveDraft } from './status.js';
import { addVersion } from './versions.js';
import { can, setOperatorParents } from './permissions.js';
import { createThread, replyThread, setThreadStatus, toggleReaction, resolveAll, openThreads, latestComment, migrateNotes } from './threads.js';
import { isTicketFile, mergeFiles, kindOf, isKindMonth, afterUpload, applyTicketAction, deriveTicketReviews, reviewKey } from './ticket.js';
import { expectedOperators } from './operators.js';

const STATE_KEY = 'huabus-proto-state-v2'; // v2：業者與路線改用實際名稱，舊瀏覽器資料不沿用
const SESSION_KEY = 'huabus-proto-session';
let state = null;

/** 舊資料的檔案備註／檢核備註轉成任務留言（見 threads.js）。 */
function normalize(s) {
  if (s?.reports) s.reports = s.reports.map((r) => migrateNotes(r, { countyName: `${COUNTY_USER}（縣府）` }));
  // 票證檢核紀錄（2026-11-27 新增）：舊資料沒有時，有上傳的月份視為已完成
  if (s && !s.ticketReviews) s.ticketReviews = deriveTicketReviews(s.ticketUploads);
  // 派車單資料（2026-11-30 新增，#51）
  if (s) { s.dispatchUploads ??= []; s.dispatchReviews ??= {}; }
  setOperatorParents(s?.operators);
  return s;
}

let saveOk = true;
function persist() {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); saveOk = true; } catch { saveOk = false; /* keep in memory */ }
  return saveOk;
}
/** 上一次寫入瀏覽器儲存空間是否成功（附件太大時可能失敗，資料只留在這個分頁）。 */
export const lastSaveOk = () => saveOk;

async function loadSeed() {
  const res = await fetch(new URL('../data/seed.json', import.meta.url));
  if (!res.ok) throw new Error(`seed.json: ${res.status}`);
  return res.json();
}

export async function initStore() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      state = normalize(JSON.parse(raw));
      // 舊的瀏覽器資料還沒有票證資料，或還是每季的紀錄（沒有 month）：換成示範的每月上傳紀錄
      if (!state.ticketUploads || state.ticketUploads.some((u) => !u.month)) { try { state.ticketUploads = (await loadSeed()).ticketUploads ?? []; } catch { state.ticketUploads = []; } }
      // 舊的瀏覽器資料：一月月報還沒有駕駛員概況（2026-11-27 新增），從示範資料補上
      const noDrivers = (r) => /-01$/.test(r.yearMonth) && r.versions?.some((v) => !v.fields?.drivers);
      if (state.reports?.some(noDrivers)) {
        try {
          const seed = await loadSeed();
          for (const r of state.reports.filter(noDrivers)) {
            const s = seed.reports.find((x) => x.operatorId === r.operatorId && x.yearMonth === r.yearMonth);
            const d = s?.versions.at(-1)?.fields?.drivers;
            if (d) r.versions.forEach((v) => { if (v.fields && !v.fields.drivers) v.fields.drivers = structuredClone(d); });
          }
        } catch { /* 補不到就顯示空白 */ }
      }
      // 舊的瀏覽器資料：班次明細還沒有座位數（2026-11-27 新增，用來算平均座位數），從示範資料補上
      // 停駛業者的營運期間（activeUntil，2026-11-27 新增）也一併補上
      const noSeats = (o) => o.shiftDetail && Object.values(o.shiftDetail).some((g) => Object.values(g).some((v) => v.seatTotal === undefined));
      if (state.operators?.some((o) => noSeats(o) || !('activeUntil' in o))) {
        try {
          const seed = await loadSeed();
          for (const o of state.operators) {
            const s = seed.operators.find((x) => x.id === o.id);
            if (noSeats(o) && s?.shiftDetail) o.shiftDetail = structuredClone(s.shiftDetail);
            if (!('activeUntil' in o)) o.activeUntil = s?.activeUntil ?? null;
            if (o.activeUntil) state.reports = state.reports.filter((r) => r.operatorId !== o.id || r.yearMonth <= o.activeUntil);
          }
        } catch { /* 補不到就維持原樣 */ }
      }
      // 公路客運、市民小巴示範業者（2026-11-30 新增，#47）：舊的瀏覽器資料沒有時，連同月報、票證從示範資料補上
      if (state.operators && !state.operators.some((o) => o.type === 'highway' || o.type === 'minibus')) {
        try {
          const seed = await loadSeed();
          const add = seed.operators.filter((o) => (o.type === 'highway' || o.type === 'minibus') && !state.operators.some((x) => x.id === o.id));
          const ids = new Set(add.map((o) => o.id));
          state.operators.push(...add);
          state.reports.push(...seed.reports.filter((r) => ids.has(r.operatorId)));
          state.ticketUploads.push(...(seed.ticketUploads ?? []).filter((u) => ids.has(u.operatorId)));
          for (const [k, v] of Object.entries(seed.ticketReviews ?? {})) if (ids.has(k.split('|')[0])) state.ticketReviews[k] ??= v;
        } catch { /* 補不到就維持原樣 */ }
      }
      // 第三輪待確認 #51（2026-11-30）：市民小巴併入太魯閣客運（刪除「示範市民小巴」）、公路客運改用路線月報格式、新增派車單資料
      if (state.operators?.some((o) => o.id === 'op_demo_m1' || (o.type === 'highway' && !o.lineRoutes)) || !state.operators?.some((o) => o.lineRoutes?.some((r) => r.kind === 'minibus'))) {
        try { migrateLineReports(state, await loadSeed()); } catch { /* 補不到就維持原樣 */ }
      }
      // 第四輪待確認 #52（2026-12-02）：市民小巴獨立一項（太魯閣客運底下的子項目），不再放在太魯閣客運的月報裡
      if (state.operators?.some((o) => o.type !== 'minibus' && o.lineRoutes?.some((r) => r.kind === 'minibus'))) {
        try { splitMinibus(state, await loadSeed()); } catch { /* 補不到就維持原樣 */ }
      }
      setOperatorParents(state.operators);
      persist();
      return state;
    }
  } catch { /* fall through to seed */ }
  state = normalize(await loadSeed());
  persist();
  return state;
}

/** #51 的舊資料轉換：拿掉示範市民小巴、公路客運與太魯閣客運的路線月報從示範資料補上。 */
function migrateLineReports(st, seed) {
  const gone = new Set(['op_demo_m1']);
  const fresh = new Set(seed.operators.filter((o) => o.type === 'highway').map((o) => o.id));
  st.operators = st.operators.filter((o) => !gone.has(o.id)).map((o) => {
    const s = seed.operators.find((x) => x.id === o.id);
    if (fresh.has(o.id) && s) return structuredClone(s);
    return s?.lineRoutes ? { ...o, lineRoutes: structuredClone(s.lineRoutes) } : o;
  });
  st.reports = st.reports.filter((r) => !gone.has(r.operatorId) && !fresh.has(r.operatorId));
  st.reports.push(...structuredClone(seed.reports.filter((r) => fresh.has(r.operatorId))));
  for (const r of st.reports) {
    const op = st.operators.find((o) => o.id === r.operatorId);
    if (!op?.lineRoutes || fresh.has(op.id)) continue;
    const line = seed.reports.find((x) => x.operatorId === r.operatorId && x.yearMonth === r.yearMonth)?.versions.at(-1)?.fields?.line;
    if (line) for (const v of r.versions ?? []) if (v.fields && !v.fields.line) v.fields.line = structuredClone(line);
  }
  st.ticketUploads = (st.ticketUploads ?? []).filter((u) => !gone.has(u.operatorId));
  st.ticketReviews = Object.fromEntries(Object.entries(st.ticketReviews ?? {}).filter(([k]) => !gone.has(k.split('|')[0])));
  if (!st.dispatchUploads?.length) { st.dispatchUploads = structuredClone(seed.dispatchUploads ?? []); st.dispatchReviews = structuredClone(seed.dispatchReviews ?? {}); }
}

/** #52 的舊資料轉換：市民小巴改成獨立一項（子項目、月報、派車單從示範資料補上），太魯閣客運月報拿掉市民小巴的表。 */
function splitMinibus(st, seed) {
  const subs = seed.operators.filter((o) => o.parentId);
  const ids = new Set(subs.map((o) => o.id));
  const parents = new Set(subs.map((o) => o.parentId));
  st.operators = st.operators.filter((o) => !ids.has(o.id)).map((o) => {
    if (!parents.has(o.id)) return o;
    const { lineRoutes, ...rest } = o;
    return rest;
  });
  for (const sub of subs) st.operators.splice(st.operators.findIndex((o) => o.id === sub.parentId) + 1, 0, structuredClone(sub));
  for (const r of st.reports) {
    if (!parents.has(r.operatorId)) continue;
    for (const v of r.versions ?? []) if (v.fields) delete v.fields.line;
    if (r.draft?.fields) delete r.draft.fields.line;
  }
  st.reports = st.reports.filter((r) => !ids.has(r.operatorId)).concat(structuredClone(seed.reports.filter((r) => ids.has(r.operatorId))));
  st.dispatchUploads = structuredClone(seed.dispatchUploads ?? []);
  st.dispatchReviews = structuredClone(seed.dispatchReviews ?? {});
}

/** Re-read from storage (another tab may have written). Returns true if something changed. */
export function reload() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw && raw !== JSON.stringify(state)) { state = normalize(JSON.parse(raw)); return true; }
  } catch { /* ignore */ }
  return false;
}

export async function resetDemo() {
  try { localStorage.removeItem(STATE_KEY); } catch { /* ignore */ }
  state = normalize(await loadSeed());
  persist();
}

// ---- session (prototype only: role switch instead of login) ----
export function getSession() {
  try {
    const v = localStorage.getItem(SESSION_KEY);
    if (v === 'readonly') return { role: 'readonly' };
    if (v === 'admin') return { role: 'admin' };
    if (v?.startsWith('operator:')) {
      const operatorId = v.slice(9);
      if (state?.operators.some((o) => o.id === operatorId)) return { role: 'operator', operatorId };
    }
  } catch { /* default below */ }
  return { role: 'county' };
}

export function setSession(value) {
  try { localStorage.setItem(SESSION_KEY, value); } catch { /* ignore */ }
}

/** 原型的系統管理者（THI，票證檢核）。 */
export const ADMIN_USER = 'THI 系統管理者';

/** 原型的縣府使用者（導覽列底部與版本「儲存者」共用）。 */
export const COUNTY_USER = 'LinLin';

/** 原型的縣府人員（可被 @ 提及）。第一位是目前登入的縣府使用者。全部為假資料。 */
export const COUNTY_STAFF = [
  { name: 'LinLin', title: '縣府交通科' },
  { name: '陳承辦', title: '縣府交通科' },
];

/** 這份月報可以 @ 的對象：縣府人員＋該業者。 */
export function mentionPeople(operatorId) {
  const op = getOperator(operatorId);
  return [
    ...COUNTY_STAFF.map((p) => ({ ...p, role: 'county' })),
    ...(op ? [{ name: op.name, title: '營運業者', role: 'operator' }] : []),
  ];
}

/** 目前使用者被 @ 時的名稱（「提及我」分頁用）。唯讀單位不會被提及。 */
export function myMentionName(session) {
  if (session.role === 'operator') return getOperator(session.operatorId)?.name ?? null;
  if (session.role === 'county') return COUNTY_USER;
  return null;
}

/** 目前登入者的顯示名稱：業者＝業者名稱，縣府＝人名（單位）。 */
export function userName(session) {
  if (session.role === 'operator') return getOperator(session.operatorId)?.name ?? '';
  if (session.role === 'county') return `${COUNTY_USER}（縣府）`;
  if (session.role === 'admin') return ADMIN_USER;
  return '唯讀單位';
}

export function sessionValue() {
  const s = getSession();
  return s.role === 'operator' ? `operator:${s.operatorId}` : s.role;
}

// ---- reads ----
export const getOperators = () => state.operators;
export const getOperator = (id) => state.operators.find((o) => o.id === id) ?? null;
export const getReport = (operatorId, yearMonth) =>
  state.reports.find((r) => r.operatorId === operatorId && r.yearMonth === yearMonth) ?? null;
export const getAllReports = () => state.reports;

export function entriesFor(yearMonth) {
  return state.reports
    .filter((r) => r.yearMonth === yearMonth)
    .map((report) => ({ operator: getOperator(report.operatorId), report }))
    .filter((e) => e.operator);
}

/** 匯出用：該月應填報的業者（停駛後不列，#36）＋各自的月報（沒有時 report 為 null）。 */
export function exportEntries(yearMonth) {
  return expectedOperators(state.operators, yearMonth).map((operator) => ({ operator, report: getReport(operator.id, yearMonth) }));
}

export function availableMonths() {
  return [...new Set(state.reports.map((r) => r.yearMonth))].sort().reverse();
}

// ---- writes ----
function ctxFor(operatorId, yearMonth, session, extra = {}) {
  return { operatorId, ownOperatorId: session.operatorId, yearMonth, today: getToday(), ...extra };
}

function saveReport(operatorId, yearMonth, next) {
  const i = state.reports.findIndex((r) => r.operatorId === operatorId && r.yearMonth === yearMonth);
  if (i >= 0) state.reports[i] = next; else state.reports.push(next);
  persist();
  return next;
}

const emptyReport = (operatorId, yearMonth) => ({
  operatorId, yearMonth, reviewState: 'none', currentVersion: 0, versions: [], threads: [], changeRequests: [],
});

const nowISO = () => new Date().toISOString();

/** Operator submits (or re-submits) a month. The last submit becomes the current version (FR-020).
 *  message：給縣府的留言（選填），會成為一則針對整份月報的任務。 */
export function submitReport(operatorId, yearMonth, fields, message, session) {
  const op = getOperator(operatorId);
  const cur = getReport(operatorId, yearMonth) ?? emptyReport(operatorId, yearMonth);
  const res = applyAction(cur, 'submit', session.role, ctxFor(operatorId, yearMonth, session));
  if (!res.ok) return res;
  let next = addVersion(res.report, fields, {
    now: nowISO(),
    serviceModes: Object.fromEntries(op.routes.map((r) => [r.routeNo, r.serviceModes])),
    savedBy: userName(session),
    savedByRole: 'operator',
  });
  if (next.draft) { next = { ...next }; delete next.draft; } // 送出後草稿就不需要了
  if (message?.trim()) {
    const t = createThread(next, { text: message, author: op.name, role: 'operator', versionNo: next.currentVersion, now: nowISO(),
      ctx: { operatorId, ownOperatorId: session.operatorId }, names: mentionPeople(operatorId).map((x) => x.name) });
    if (t.ok) next = t.report;
  }
  return { ok: true, report: saveReport(operatorId, yearMonth, next) };
}

/**
 * 業者儲存草稿（2026-11-30 確認 #45）：第一次送出前可以先存，不用填完；狀態維持開放填報／逾期未繳（不算送出）。
 * 送出過一次後就沒有草稿，之後的修改都要填完才能送出。草稿只有一份，再存會蓋掉。
 */
export function saveDraft(operatorId, yearMonth, fields, session) {
  if (!can(session.role, 'submit', { operatorId, ownOperatorId: session.operatorId })) return { ok: false, error: 'not allowed' };
  const cur = getReport(operatorId, yearMonth) ?? emptyReport(operatorId, yearMonth);
  if (!canSaveDraft(cur, yearMonth, getToday())) return { ok: false, error: '已送出過的月份不能存草稿' };
  const next = { ...cur, draft: { fields, savedAt: nowISO(), savedBy: userName(session) } };
  return { ok: true, report: saveReport(operatorId, yearMonth, next) };
}

/** 縣府直接修改已送出的資料：存成新版本、記錄儲存者，狀態不變。 */
export function saveAsCounty(operatorId, yearMonth, fields, session) {
  if (!can(session.role, 'editData')) return { ok: false, error: 'not allowed' };
  const op = getOperator(operatorId);
  const cur = getReport(operatorId, yearMonth);
  if (!op || !cur?.versions?.length) return { ok: false, error: '尚未送出資料，沒有可修改的內容' };
  const next = addVersion(cur, fields, {
    now: nowISO(),
    serviceModes: Object.fromEntries(op.routes.map((r) => [r.routeNo, r.serviceModes])),
    savedBy: userName(session),
    savedByRole: 'county',
  });
  return { ok: true, report: saveReport(operatorId, yearMonth, next) };
}

/** 版本的儲存者；舊資料沒有記錄時視為業者送出。 */
export function versionSaver(version, operator) {
  return version?.savedBy ?? operator?.name ?? '';
}

/**
 * County review actions: markNeedsUpdate / markCompleted / reopen / reject / approve.
 * note：給業者的說明（選填），會成為一則針對整份月報的任務。
 * 退回「待更新」需要理由：填了說明，或已有縣府開的未解決任務都算。
 * opts.resolveOpen：檢核完成時一併把未解決任務標為已解決。
 */
export function reviewAction(operatorId, yearMonth, action, note, session, opts = {}) {
  const cur = getReport(operatorId, yearMonth);
  const hasReason = Boolean(note?.trim()) || openThreads(cur).some((t) => t.messages[0]?.role === 'county');
  const res = applyAction(cur, action, session.role, ctxFor(operatorId, yearMonth, session, { note: hasReason ? 'ok' : '' }));
  if (!res.ok) return res;
  let next = { ...res.report, changeRequests: (res.report.changeRequests ?? []).map((c) => ({ ...c })) };
  const by = { author: userName(session), role: session.role, now: nowISO() };
  if (note?.trim()) {
    const t = createThread(next, { ...by, text: note, versionNo: next.currentVersion, names: mentionPeople(operatorId).map((x) => x.name) });
    if (t.ok) next = t.report;
  }
  if (opts.resolveOpen) next = resolveAll(next, by);
  if (['reopen', 'reject', 'approve'].includes(action)) {
    const pending = next.changeRequests.find((c) => c.outcome === 'pending');
    if (pending) {
      pending.outcome = { reopen: 'reopened', reject: 'rejected', approve: 'approved' }[action];
      pending.decidedAt = nowISO();
      // 駁回：變更的版本留在版本紀錄，現行版本回到申請前的版本
      if (action === 'reject' && pending.baseVersion) next.currentVersion = pending.baseVersion;
    }
  }
  return { ok: true, report: saveReport(operatorId, yearMonth, next) };
}

/**
 * 業者對已完成月份直接修改後送出（FR-018）：存成新版本、狀態改為「申請變更」，等縣府駁回／退回／同意。
 * 申請變更中再修改：再存一版，沿用同一筆申請（原版本不變）。
 */
export function requestChange(operatorId, yearMonth, fields, reason, session) {
  const op = getOperator(operatorId);
  const cur = getReport(operatorId, yearMonth);
  const res = applyAction(cur, 'requestChange', session.role, ctxFor(operatorId, yearMonth, session, { reason }));
  if (!res.ok) return res;
  const baseVersion = cur.currentVersion;
  let next = addVersion(res.report, fields, {
    now: nowISO(),
    serviceModes: Object.fromEntries(op.routes.map((r) => [r.routeNo, r.serviceModes])),
    savedBy: userName(session),
    savedByRole: 'operator',
  });
  const list = (next.changeRequests ?? []).map((c) => ({ ...c }));
  const pending = list.find((c) => c.outcome === 'pending');
  if (pending) Object.assign(pending, { reason: reason.trim(), versionNo: next.currentVersion, updatedAt: nowISO() });
  else list.push({ reason: reason.trim(), requestedAt: nowISO(), outcome: 'pending', decidedAt: null, baseVersion, versionNo: next.currentVersion });
  next = { ...next, changeRequests: list };
  return { ok: true, report: saveReport(operatorId, yearMonth, next) };
}

// ---- 票證資料（每月上傳檔案；幸福巴士暫不納入）、派車單資料（每季，#51） ----
// kind：'ticket'（預設）或 'dispatch'。兩種資料的上傳紀錄、檢核紀錄分開存。
const FK = { ticket: ['ticketUploads', 'ticketReviews'], dispatch: ['dispatchUploads', 'dispatchReviews'] };
const fk = (kind) => FK[kind] ?? FK.ticket;
export const getTicketUploads = (kind = 'ticket') => state[fk(kind)[0]] ?? [];
const setUploads = (kind, list) => { state[fk(kind)[0]] = list; };

/**
 * 業者上傳票證／派車單資料檔案（可一次多個檔案，算同一次上傳）。原型只記錄檔名、大小、資料筆數，不保存檔案內容。
 * files：[{ fileName, size, rows }]；紀錄上的 fileName／size／rows 是整批的合計，舊畫面照樣能用。
 */
export function addTicketUpload(operatorId, month, { files, note, reason }, session, kind = 'ticket') {
  const k = kindOf(kind);
  if (!can(session.role, 'uploadTicket', { operatorId, ownOperatorId: session.operatorId })) return { ok: false, error: 'not allowed' };
  if (!k.needs(getOperator(operatorId))) return { ok: false, error: k.notRequired };
  if (!isKindMonth(kind, month)) return { ok: false, error: `${k.label}每季上傳一次，請選季末月份` };
  if (!files?.length) return { ok: false, error: 'no files' };
  if (files.some((f) => !isTicketFile(f.fileName, kind))) return { ok: false, error: `只接受 ${k.extText}` };
  const review = getTicketReview(operatorId, month, kind);
  const next = afterUpload(review, reason);
  if (!next.ok) return next;
  const m = mergeFiles(files);
  const fileName = m.files.length > 1 ? `${m.files[0].fileName} 等 ${m.files.length} 個檔案` : m.files[0].fileName;
  const at = nowISO();
  const rec = { operatorId, month, fileName, size: m.size, rows: m.rows, files: m.files, note: note?.trim() || '', uploadedAt: at, uploadedBy: userName(session),
    ...(next.isChange ? { change: 'pending', reason: reason.trim() } : {}) };
  setUploads(kind, [...getTicketUploads(kind), rec]);
  const count = `${m.files.length} 個檔案（${m.rows.toLocaleString('en-US')} 筆）`;
  saveTicketReview(operatorId, month, {
    ...(review ?? { comments: [] }),
    reviewState: next.reviewState,
    comments: [...(review?.comments ?? []), { kind: 'event', at, author: userName(session), role: session.role,
      text: next.isChange ? `申請變更：重新上傳 ${count}。原因：${reason.trim()}` : `上傳 ${count}` }],
  }, kind);
  persist();
  return { ok: true, upload: rec };
}

/** 某業者某月的檢核紀錄：{ reviewState, comments: [{ kind:'comment'|'event', at, author, role, text }] }，沒有時為 null。 */
export const getTicketReview = (operatorId, month, kind = 'ticket') => state[fk(kind)[1]]?.[reviewKey(operatorId, month)] ?? null;
function saveTicketReview(operatorId, month, review, kind = 'ticket') {
  const key = fk(kind)[1];
  state[key] = { ...(state[key] ?? {}), [reviewKey(operatorId, month)]: review };
}

const TICKET_EVENT = { markCompleted: '檢核完成', markNeedsUpdate: '標為待更新', approve: '同意變更', reject: '駁回變更（維持原資料）', reopen: '退回待更新' };

/** 系統管理者檢核（完成、待更新、同意／駁回／退回變更）。message：留言（待更新、退回時必填）。 */
export function ticketAction(operatorId, month, action, message, session, kind = 'ticket') {
  if (!can(session.role, 'reviewTicket')) return { ok: false, error: 'not allowed' };
  const review = getTicketReview(operatorId, month, kind) ?? { reviewState: 'reviewing', comments: [] };
  const res = applyTicketAction(review, action, message);
  if (!res.ok) return res;
  // 同意：申請中的上傳成為正式資料；駁回／退回：申請中的上傳不採用，以原本的為準
  const decision = action === 'approve' ? 'approved' : action === 'reject' || action === 'reopen' ? 'rejected' : null;
  if (decision) {
    setUploads(kind, getTicketUploads(kind).map((u) => (u.operatorId === operatorId && u.month === month && u.change === 'pending' ? { ...u, change: decision } : u)));
  }
  const at = nowISO();
  const comments = [...review.comments, { kind: 'event', at, author: userName(session), role: session.role, text: TICKET_EVENT[action] }];
  if (message?.trim()) comments.push({ kind: 'comment', at, author: userName(session), role: session.role, text: message.trim() });
  saveTicketReview(operatorId, month, { ...review, reviewState: res.reviewState, comments }, kind);
  persist();
  return { ok: true };
}

/** 留言：業者（自己的）與系統管理者都可以留言。 */
export function addTicketComment(operatorId, month, text, session, kind = 'ticket') {
  if (!can(session.role, 'commentTicket', { operatorId, ownOperatorId: session.operatorId })) return { ok: false, error: 'not allowed' };
  if (!text?.trim()) return { ok: false, error: '請輸入留言' };
  const review = getTicketReview(operatorId, month, kind) ?? { reviewState: null, comments: [] };
  saveTicketReview(operatorId, month, { ...review, comments: [...review.comments, { kind: 'comment', at: nowISO(), author: userName(session), role: session.role, text: text.trim() }] }, kind);
  persist();
  return { ok: true };
}

/** 系統管理者刪除某次上傳裡的一個檔案（整批都刪掉時，這次上傳紀錄也一起移除）。 */
export function deleteTicketFile(operatorId, month, uploadedAt, fileName, session, kind = 'ticket') {
  if (!can(session.role, 'deleteTicketFile')) return { ok: false, error: 'not allowed' };
  const list = [...getTicketUploads(kind)];
  const i = list.findIndex((u) => u.operatorId === operatorId && u.month === month && u.uploadedAt === uploadedAt);
  if (i < 0) return { ok: false, error: '找不到這次上傳' };
  const u = list[i];
  const left = (u.files?.length ? u.files : [{ fileName: u.fileName, size: u.size, rows: u.rows }]).filter((f) => f.fileName !== fileName);
  if (left.length) {
    const m = mergeFiles(left);
    list[i] = { ...u, files: m.files, rows: m.rows, size: m.size, fileName: m.files.length > 1 ? `${m.files[0].fileName} 等 ${m.files.length} 個檔案` : m.files[0].fileName };
  } else list.splice(i, 1);
  setUploads(kind, list);
  const review = getTicketReview(operatorId, month, kind);
  if (review) {
    const comments = [...review.comments, { kind: 'event', at: nowISO(), author: userName(session), role: session.role, text: `刪除檔案 ${fileName}` }];
    // 檔案全部刪光：回到依日期判斷的狀態
    const any = list.some((x) => x.operatorId === operatorId && x.month === month);
    saveTicketReview(operatorId, month, { ...review, reviewState: any ? review.reviewState : null, comments }, kind);
  }
  persist();
  return { ok: true };
}

// ---- 任務留言板 ----
const threadCtx = (operatorId, session) => ({ operatorId, ownOperatorId: session.operatorId });

const namesFor = (operatorId) => mentionPeople(operatorId).map((x) => x.name);

/** 新增任務。anchor：{ path } 或 null（整份月報）；attachments：附件與連結。 */
export function addThread(operatorId, yearMonth, { anchor, text, attachments = [] }, session) {
  const cur = getReport(operatorId, yearMonth);
  const res = createThread(cur, { anchor, text, attachments, author: userName(session), role: session.role, versionNo: cur?.currentVersion ?? null,
    now: nowISO(), ctx: threadCtx(operatorId, session), names: namesFor(operatorId) });
  if (!res.ok) return res;
  saveReport(operatorId, yearMonth, res.report);
  return res;
}

/** 回覆任務。replyTo：針對串裡某一則留言回覆。 */
export function replyToThread(operatorId, yearMonth, threadId, { text, attachments = [], replyTo = null }, session) {
  const res = replyThread(getReport(operatorId, yearMonth), threadId, { text, attachments, replyTo, author: userName(session), role: session.role,
    now: nowISO(), ctx: threadCtx(operatorId, session), names: namesFor(operatorId) });
  if (!res.ok) return res;
  saveReport(operatorId, yearMonth, res.report);
  return res;
}

/** 表情符號回應（再按一次取消）。 */
export function reactToMessage(operatorId, yearMonth, threadId, messageId, emoji, session) {
  const res = toggleReaction(getReport(operatorId, yearMonth), threadId, messageId, emoji, { user: userName(session), role: session.role,
    ctx: threadCtx(operatorId, session) });
  if (!res.ok) return res;
  saveReport(operatorId, yearMonth, res.report);
  return res;
}

/** 縣府把任務標為已解決（'resolved'）或重新開啟（'open'）。 */
export function setThreadState(operatorId, yearMonth, threadId, status, session) {
  const res = setThreadStatus(getReport(operatorId, yearMonth), threadId, status, { author: userName(session), role: session.role, now: nowISO() });
  if (!res.ok) return res;
  saveReport(operatorId, yearMonth, res.report);
  return res;
}

/** 某業者各月份中，業者與縣府最新的一則留言（月報總覽兩欄）。 */
export function latestComments(operatorId) {
  let operator = null; let county = null;
  for (const r of state.reports) {
    if (r.operatorId !== operatorId) continue;
    const o = latestComment(r, 'operator');
    const c = latestComment(r, 'county');
    if (o && (!operator || o.at > operator.at)) operator = { ...o, yearMonth: r.yearMonth };
    if (c && (!county || c.at > county.at)) county = { ...c, yearMonth: r.yearMonth };
  }
  return { operator, county };
}
