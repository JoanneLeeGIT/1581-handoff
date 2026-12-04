// 票證資料、派車單資料：總覽（業者 × 月）與單月內頁（上傳檔案、上傳紀錄、資料筆數）。
// 都不是線上填報：票證每月上傳一次上個月的檔案（TICP 格式 CSV、Excel、XML，或 ZIP、RAR 壓縮檔待人工檢核，2026-12-04），派車單每季上傳一次（#51）。
// 上傳後由系統管理者檢核（#16），已完成後再上傳＝申請變更。kind：'ticket'（預設）或 'dispatch'。
import {
  TICKET_STATUS, kindOf, isKindMonth, quarterLabel, monthLabel, dueMonth, dueWindow, publishMonth,
  uploadsFor, getTicketStatus, isLate, canUploadNow, countDataRows,
  isTicketFile, uploadFiles, mergeFiles, effectiveFiles, isReplaced,
  TICKET_ACTIONS, officialUpload, TICP_FIELDS, isArchive, rowsText, checkTicpHeader, checkTicpName, readXmlRecords, checkDispatchHeader, DISPATCH_TABLES,
} from '../ticket.js';
import { getTicketUploads, addTicketUpload, getTicketReview, ticketAction, addTicketComment, deleteTicketFile } from '../store.js';
import { can } from '../permissions.js';
import { getToday } from '../clock.js';
import { esc, fmtDate, statusGlyph, msg, backLink, toast, showModal } from './common.js';
import { visibleOperators } from './matrix.js';
import { SCHEDULE, windowText } from '../schedule.js';

const ASSET = 'assets/figma/';
/** 同營運月報：一次顯示 15 個月（選定年份 1–12 月＋隔年 1–3 月）。 */
const WINDOW = 15;
const pad = (n) => String(n).padStart(2, '0');
const num = (n) => Number(n ?? 0).toLocaleString('en-US');
const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const dueText = (key, kind) => { const d = dueMonth(key, kind); return `${d.year}/${d.month}/${SCHEDULE[kind].deadlineDay}`; };
const pubText = (key, kind) => { const d = publishMonth(key, kind); return `${d.year}/${d.month} 月底`; };
/** 資料期間的名稱：票證＝月份，派車單＝季別。 */
export const periodLabel = (key, kind = 'ticket') => (kindOf(kind).quarterly ? quarterLabel(key) : monthLabel(key));
export const fileHref = (opId, key, kind = 'ticket') => `report.html?mode=ticket&op=${encodeURIComponent(opId)}&ym=${key}${kind === 'ticket' ? '' : `&kind=${kind}`}`;
const listHash = (kind) => `#${kind}`;

const ticketBadge = (st) => `<span class="hb-status st-${st}">${statusGlyph(st, { legend: true })}${TICKET_STATUS[st]}</span>`;

/** 總覽列出的業者：要上傳這種資料的業者（票證：幸福巴士暫不納入；派車單：幸福巴士 2.0、市民小巴）。 */
export const kindOperators = (session, kind = 'ticket') => visibleOperators(session).filter(kindOf(kind).needs);
export const ticketOperators = (session) => kindOperators(session, 'ticket');

/** 一格月份（總覽、業者端「應提供資料」共用）。派車單只有季末月有格子，其他月份是空白。 */
export function fileCell(op, ym, today, kind = 'ticket', { rowLabel } = {}) {
  const k = kindOf(kind);
  if (!isKindMonth(kind, ym)) return '<div class="hb-cell st-none is-static" role="cell" aria-hidden="true"></div>';
  const list = uploadsFor(getTicketUploads(kind), op.id, ym);
  const st = getTicketStatus(list, ym, today, getTicketReview(op.id, ym, kind), kind);
  const last = officialUpload(list) ?? list[0];
  const open = list.length || canUploadNow(ym, today, kind);
  const late = last && isLate(list.at(-1), ym, kind);
  const label = `${rowLabel ?? op.name} ${periodLabel(ym, kind)}${k.label}｜${TICKET_STATUS[st]}${last ? `，${rowsText(last)}${late ? '（逾期上傳）' : ''}` : ''}｜${dueText(ym, kind)} 截止｜${pubText(ym, kind)}上架`;
  return `<button type="button" class="hb-cell st-${st}${open ? '' : ' is-static'}" role="cell" data-href="${open ? fileHref(op.id, ym, kind) : ''}"
    aria-label="${esc(label)}" title="${esc(label)}" ${open ? '' : 'aria-disabled="true"'}>${statusGlyph(st)}</button>`;
}

/**
 * 一列的月份格子。每季一次的資料（派車單）一季一格、橫跨該季的 3 個月份（#54 備註：避免誤會只要交 3、6、9、12 月）。
 */
export function fileCells(op, months, today, kind = 'ticket', opts = {}) {
  if (!kindOf(kind).quarterly) return months.map(({ ym }) => fileCell(op, ym, today, kind, opts)).join('');
  const qEnd = (ym) => { const y = Number(ym.slice(0, 4)); const m = Number(ym.slice(5)); return `${y}-${pad(Math.ceil(m / 3) * 3)}`; };
  const groups = [];
  for (const { ym } of months) {
    const q = qEnd(ym);
    if (groups.at(-1)?.q === q) groups.at(-1).n += 1; else groups.push({ q, n: 1 });
  }
  return groups.map(({ q, n }) => fileCell(op, q, today, kind, opts).replace('class="hb-cell ', `style="grid-column:span ${n}" class="hb-cell is-span `)).join('');
}

/** 最新一次上傳的摘要（總覽最後一欄）。 */
export function newestText(op, kind = 'ticket') {
  const newest = getTicketUploads(kind).filter((u) => u.operatorId === op.id).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
  if (!newest) return '<span class="hb-note-text is-empty">—</span>';
  const what = kindOf(kind).quarterly ? `第 ${Math.ceil(Number(newest.month.slice(5)) / 3)} 季資料` : `${Number(newest.month.slice(5))} 月資料`;
  return `<span class="hb-note-text" title="${esc(`${newest.fileName}（${periodLabel(newest.month, kind)}）`)}">${fmtDate(newest.uploadedAt).slice(0, 10)}｜${what}｜${rowsText(newest)}</span>`;
}

const BANNER = {
  ticket: () => `${windowText('ticket')}上傳上個月的票證資料，${SCHEDULE.ticket.deadlineDay + 1} 日起顯示逾期。資料每季上架一次，於 2、5、8、11 月底上架上一季。月份為資料所屬月份`,
  dispatch: () => `${windowText('dispatch')}上傳上一季的派車單資料，${SCHEDULE.dispatch.deadlineDay + 1} 日起顯示逾期。資料於上傳月的次月底上架。一季一格，橫跨該季的 3 個月份`,
};

export function renderTicketMatrix(root, { session, year, onYear, kind = 'ticket' }) {
  const k = kindOf(kind);
  if (session.role === 'operator' && !kindOperators(session, kind).length) {
    root.innerHTML = `<div class="hb-section"><div class="hb-banner"><div class="hb-banner-text"><h2>${k.label}</h2><p>${k.notRequired}</p></div></div>
      <div class="hb-empty tk-none"><i class="bi bi-info-circle"></i>${k.notRequired}目前需要上傳的是${k.who}。</div></div>`;
    return;
  }
  const today = getToday();
  const months = Array.from({ length: WINDOW }, (_, i) => {
    const y = year + Math.floor(i / 12);
    const m = (i % 12) + 1;
    return { ym: `${y}-${pad(m)}`, m };
  });

  const head = `<div class="hb-grid hb-grid-t hb-head" role="row">
    <div class="hb-th hb-th-op" role="columnheader">營運業者</div>
    ${months.map((x) => `<div class="hb-th hb-th-month" role="columnheader">${x.m}月</div>`).join('')}
    <div class="hb-th hb-th-op" role="columnheader">最新上傳</div>
  </div>`;

  const body = kindOperators(session, kind).map((op) => `<div class="hb-grid hb-grid-t hb-row" role="row">
      <div class="hb-op" role="rowheader"><span class="hb-op-name">${esc(op.name)}</span></div>
      ${fileCells(op, months, today, kind)}
      <div class="hb-note" role="cell">${newestText(op, kind)}</div>
    </div>`).join('');

  root.innerHTML = `
    <div class="hb-section">
      <div class="hb-banner">
        <div class="hb-banner-text">
          <h2>${k.label}</h2>
          <p>${BANNER[kind]()}</p>
        </div>
        <div class="hb-deadline"><span>提交期限</span><strong>${k.quarterly ? '每季首月' : '每月'}${SCHEDULE[kind].deadlineDay}日</strong></div>
      </div>
      <div class="hb-tablewrap">
        <div class="hb-grid hb-grid-t hb-yearrow">
          <span class="hb-year" style="grid-column:2 / span 4">${year}</span>
          <span class="hb-year" style="grid-column:14 / span 3">${year + 1}</span>
          <div class="hb-yearnav">
            <button type="button" class="hb-pill" data-yr="-1" aria-label="上一年"><img class="rot-l" src="${ASSET}ic-arrow-prev.svg" width="24" height="24" alt=""></button>
            <button type="button" class="hb-pill" data-yr="1" aria-label="下一年"><img class="rot-r" src="${ASSET}ic-arrow-next.svg" width="24" height="24" alt=""></button>
          </div>
        </div>
        <div class="hb-table" role="table" aria-label="${k.label}上傳狀態">${head}${body || `<div class="hb-empty">沒有需要上傳${k.label}的業者。</div>`}</div>
      </div>
    </div>`;

  root.querySelectorAll('[data-yr]').forEach((b) => { b.onclick = () => onYear(year + Number(b.dataset.yr)); });
  bindFileCells(root);
}

/** 格子點了就到單月內頁。 */
export function bindFileCells(root) {
  root.querySelectorAll('.hb-cell[data-href]').forEach((b) => {
    b.onclick = () => { if (b.dataset.href) location.href = b.dataset.href; };
  });
}

export function renderTicketLegend(el, session, kind = 'ticket') {
  if (session && session.role === 'operator' && !kindOperators(session, kind).length) { el.innerHTML = ''; return; }
  el.innerHTML = `<h3 class="hb-legend-title">狀態說明</h3>
    <ul class="hb-legend-list">${['open', 'completed', 'reviewing', 'needsUpdate', 'overdue', 'notStarted', 'changeRequested'].map((s) => `<li>${statusGlyph(s, { legend: true })}<span>${TICKET_STATUS[s]}</span></li>`).join('')}</ul>`;
}

const HELP = {
  ticket: () => `<ul>
      <li>票證資料<strong>不需線上填報</strong>，每月上傳一次檔案。只需上傳票證資料，準點率由系統廠商另行計算。</li>
      <li>接受 <strong>CSV、Excel、XML</strong>（.csv、.xlsx、.xls、.xml），欄位依 <strong>TICP 格式規範</strong>；也可以上傳<strong>壓縮檔 ZIP、RAR</strong>。檔名與 TICP 規則相同，業者編號填自己的編號，例：<code>202510_ic_HUA_0901_01.xml</code>、<code>202510_ic_HUA_0901_01.zip</code>。</li>
      <li><strong>更新機制</strong>：新上傳的檔案和已上傳的檔案同名時，會取代舊檔；名稱不同則視為新增的資料。</li>
      <li>上傳後由<strong>系統管理者檢核</strong>（檢核中 → 已完成，或標為待更新請業者重新上傳）；已完成的月份再上傳會成為<strong>申請變更</strong>，需寫變更原因，同意前仍以原本的資料為準。</li>
      <li>CSV、Excel、XML 上傳時會檢查檔名與 TICP 欄位（${TICP_FIELDS.length} 個欄位），結果顯示在上傳紀錄。<strong>壓縮檔不自動檢查欄位，也不計算筆數</strong>，上傳紀錄顯示「無法自動檢核，待人工檢核」，由系統管理者人工檢核。檔案只有系統管理者可以刪除，業者只能新增上傳。</li>
      <li>每月 <strong>1–15 日</strong>上傳上個月的資料（例：10 月資料於 11/1–11/15 上傳），<strong>16 日起顯示「逾期未繳」</strong>，仍可補傳。</li>
      <li>資料<strong>每季上架一次</strong>，於 2、5、8、11 月底上架上一季資料（第 1 季 → 5 月底、第 2 季 → 8 月底、第 3 季 → 11 月底、第 4 季 → 隔年 2 月底）。</li>
      <li>幸福巴士暫不需提供票證資料。</li></ul>`,
  dispatch: () => `<ul>
      <li>派車單資料由<strong>幸福巴士 2.0 與市民小巴（太魯閣客運（市民小巴））</strong>提供，<strong>每季上傳一次</strong>檔案，不需線上填報。</li>
      <li>每季首月（1、4、7、10 月）<strong>1–15 日</strong>上傳上一季的資料（例：第 3 季資料於 10/1–10/15 上傳），16 日起顯示「逾期未繳」，仍可補傳。資料於上傳月的次月底上架。</li>
      <li>每季要上傳兩種檔案：<strong>派車單</strong>（每個班次一筆：${DISPATCH_TABLES.order.fields.join('、')}）與<strong>派車單明細</strong>（每張預約單一筆，以派車單號 SENDORDER_ID 對照派車單；乘客姓名請去個資化，例：王O明）。</li>
      <li>接受 CSV、Excel、XML（.csv、.xlsx、.xls、.xml），可一次上傳多個檔案；系統會讀取每個檔案計算資料筆數，並依表頭檢查是哪一種、欄位是否齊全。同名的檔案再上傳會取代舊檔。</li>
      <li>上傳後由系統管理者檢核；已完成的季別再上傳會成為申請變更。</li></ul>`,
};

export function showTicketHelp(showModal, kind = 'ticket') {
  showModal({ title: `${kindOf(kind).label}上傳說明`, body: HELP[kind]() });
}

// ---------- 單月內頁 ----------

/** 讀試算表：第一個工作表的資料筆數（第一列為表頭）與表頭。 */
async function readSheet(buf) {
  if (!window.XLSX) throw new Error('Excel 函式庫未載入（需要連線到網際網路）');
  const wb = window.XLSX.read(buf, { type: 'array', codepage: 65001 });
  const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
  const header = aoa.find((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')) ?? [];
  return { rows: countDataRows(aoa), header };
}

const parseXml = (text) => readXmlRecords(new DOMParser().parseFromString(text, 'application/xml'));

/**
 * 讀檔：XML 用 DOMParser（根元素底下每個子元素一筆）；CSV／Excel 用 SheetJS。
 * 壓縮檔（票證的 ZIP、RAR）不解開、不檢查欄位：回傳 { rows: 0, manual: true, ticp: { manual, nameError } }，等人工檢核（2026-12-04）。
 * 實際系統前端只上傳檔案，檢核由後端處理（2026-12-03）；這裡在瀏覽器模擬後端回傳的結果。
 * 回傳 { rows, ticp }：rows＝資料筆數，ticp＝{ ok, missing, nameError }（票證：TICP 欄位、檔名規則；派車單：派車單／明細欄位）。
 */
async function readTicketFile(file, kind, month) {
  const k = kindOf(kind);
  let rows = 0;
  let header = [];
  if (isArchive(file.name, kind)) {
    const name = checkTicpName(file.name, month);
    return { rows: 0, manual: true, ticp: { manual: true, nameError: name.ok ? '' : name.error } };
  }
  if (/\.xml$/i.test(file.name)) {
    ({ rows, header } = parseXml(await file.text()));
  } else {
    ({ rows, header } = await readSheet(await file.arrayBuffer()));
  }
  if (k.dispatchCheck) return { rows, ticp: checkDispatchHeader(header) };
  if (!k.ticp) return { rows, ticp: null };
  const name = checkTicpName(file.name, month);
  return { rows, ticp: { ...checkTicpHeader(header), nameError: name.ok ? '' : name.error } };
}

const ticpCell = (t) => {
  if (!t) return '<span class="is-empty">未檢查</span>';
  if (t.manual) {
    const tip = ['壓縮檔不自動檢查欄位與筆數，由系統管理者人工檢核。', t.nameError].filter(Boolean).join('\n');
    return `<span class="tk-ticp is-manual" title="${esc(tip)}"><i class="bi bi-hourglass-split"></i>無法自動檢核，待人工檢核${t.nameError ? '（檔名不符）' : ''}</span>`;
  }
  if ('table' in t) {
    if (t.ok) return `<span class="tk-ticp is-ok"><i class="bi bi-check-circle"></i>${esc(DISPATCH_TABLES[t.table].label)}</span>`;
    return `<span class="tk-ticp is-bad" title="${esc(`不是派車單或派車單明細的格式；缺少：${t.missing.join('、')}`)}"><i class="bi bi-x-circle"></i>缺少 ${t.missing.length} 個欄位</span>`;
  }
  const bad = [];
  if (t.missing?.length) bad.push(`缺少 ${t.missing.length} 個欄位：${t.missing.join('、')}`);
  if (t.nameError) bad.push(t.nameError);
  if (!bad.length) return '<span class="tk-ticp is-ok"><i class="bi bi-check-circle"></i>符合</span>';
  const short = [t.missing?.length ? `缺少 ${t.missing.length} 個欄位` : '', t.nameError ? '檔名不符' : ''].filter(Boolean).join('、');
  return `<span class="tk-ticp is-bad" title="${esc(bad.join('\n'))}"><i class="bi bi-x-circle"></i>${esc(short)}</span>`;
};

const CHANGE_TAG = {
  pending: '<span class="hb-tag hb-tag-warn tk-tag">申請變更中</span>',
  approved: '<span class="hb-tag tk-tag">變更已同意</span>',
  rejected: '<span class="hb-tag tk-tag tk-tag-muted">變更已駁回</span>',
};

/** 系統管理者的檢核區：依狀態顯示可做的動作，待更新、退回要寫留言。 */
function reviewBox(st, kind) {
  const acts = Object.entries(TICKET_ACTIONS).filter(([, a]) => a.from.includes(st));
  if (!acts.length) return '';
  return `<div class="hb-box tk-review">
    <h3 class="hb-subtitle">檢核${st === 'changeRequested' ? '變更申請' : ''}</h3>
    <label class="hb-label" for="tk-review-msg">給業者的留言（標為待更新、退回時必填）</label>
    <textarea class="hb-textarea" id="tk-review-msg" rows="2" placeholder="${kind === 'ticket' ? '例如：檔案少了 BoardingTime 欄位，請依 TICP 格式重新匯出。' : '例如：缺少 8 月的派車紀錄，請補上後重新上傳。'}"></textarea>
    <div id="tk-review-err"></div>
    <div class="rpt-actions">${acts.map(([key, a]) => `<button type="button" class="hb-btn${a.to === 'completed' && key !== 'reject' ? '' : ' hb-btn-white'}" data-act="${key}">${esc(a.label)}</button>`).join('')}</div>
  </div>`;
}

function commentsBox(review, canComment) {
  const items = (review?.comments ?? []).map((c) => c.kind === 'event'
    ? `<li class="tk-ev"><i class="bi bi-dot"></i><span>${esc(c.text)}</span><span class="tk-ev-meta">${esc(c.author)}｜${fmtDate(c.at)}</span></li>`
    : `<li class="tk-cm ${c.role !== 'operator' ? 'is-county' : ''}"><div class="tk-cm-head"><strong>${esc(c.author)}</strong><span>${fmtDate(c.at)}</span></div><p>${esc(c.text)}</p></li>`).join('');
  return `<div class="rpt-block">
    <h3 class="hb-subtitle">留言與處理紀錄</h3>
    ${items ? `<ul class="tk-log">${items}</ul>` : '<div class="hb-empty">還沒有留言。</div>'}
    ${canComment ? `<div class="tk-compose"><label class="hb-label" for="tk-cm">留言</label>
      <textarea class="hb-textarea" id="tk-cm" rows="2" placeholder="例如說明檔案內容、詢問檢核結果"></textarea>
      <div class="rpt-actions"><button type="button" class="hb-btn hb-btn-white" id="tk-cm-go"><i class="bi bi-send"></i>送出留言</button></div></div>` : ''}
  </div>`;
}

/** 刪除前確認（不用瀏覽器內建的 confirm）。 */
function confirmDelete(fileName, onYes) {
  const el = showModal({
    title: '刪除檔案',
    body: `<p>確定要刪除「${esc(fileName)}」嗎？刪除後無法復原，業者需重新上傳。</p>`,
    footer: '<button class="btn btn-outline-secondary" data-bs-dismiss="modal">取消</button><button class="btn btn-danger" id="tk-del-yes"><i class="bi bi-trash"></i> 刪除</button>',
  });
  el.querySelector('#tk-del-yes').onclick = () => { el.hide(); onYes(); };
}

export function renderTicketPage(root, { operator, month, session, kind = 'ticket' }) {
  const k = kindOf(kind);
  const backTo = session.role === 'operator' ? 'index.html' : `index.html${listHash(kind)}`;
  const back = backLink(backTo, '返回', `返回${session.role === 'operator' ? '上傳區' : `${k.label}總覽`}`);
  const own = { operatorId: operator.id, ownOperatorId: session.operatorId };
  if (!can(session.role, 'view', own)) {
    root.innerHTML = `<section class="hb-card rpt-page">${back}<div class="rpt-gap"></div>${msg(`目前的角色不能檢視「${esc(operator.name)}」的${k.label}。`, 'warn')}</section>`;
    return;
  }
  if (!k.needs(operator)) {
    root.innerHTML = `<section class="hb-card rpt-page">${back}<div class="rpt-gap"></div>${msg(k.notRequired, 'info')}</section>`;
    return;
  }
  if (!isKindMonth(kind, month)) {
    root.innerHTML = `<section class="hb-card rpt-page">${back}<div class="rpt-gap"></div>${msg(`${k.label}每季上傳一次，請從總覽點選季末月份（3、6、9、12 月）的格子。`, 'info')}</section>`;
    return;
  }
  const rerender = () => renderTicketPage(root, { operator, month, session, kind });
  const today = getToday();
  const list = uploadsFor(getTicketUploads(kind), operator.id, month);
  const review = getTicketReview(operator.id, month, kind);
  const st = getTicketStatus(list, month, today, review, kind);
  const w = dueWindow(month, kind);
  const canUpload = can(session.role, 'uploadTicket', own) && canUploadNow(month, today, kind);
  const isChange = st === 'completed' || st === 'changeRequested';
  const official = officialUpload(list);
  const effective = effectiveFiles(list);
  const canDelete = can(session.role, 'deleteTicketFile');
  const canComment = can(session.role, 'commentTicket', own);
  const period = periodLabel(month, kind);

  const notice = {
    notStarted: [`上傳期間為 ${w.from.replaceAll('-', '/')}–${w.to.slice(8)} 日。`, 'info'],
    open: [`上傳期間至 ${w.to.replaceAll('-', '/')}，16 日起顯示逾期。`, 'info'],
    overdue: [`已超過 ${w.to.replaceAll('-', '/')} 的期限，仍可補傳。`, 'danger'],
    reviewing: ['已上傳，等待系統管理者檢核。', 'info'],
    needsUpdate: ['系統管理者標為待更新，請依下方留言修正後重新上傳。', 'warn'],
    completed: [`已檢核完成，以 ${official ? fmtDate(official.uploadedAt) : '最新一次'} 為止上傳的資料為準。${list.length && isLate(list.at(-1), month, kind) ? '首次上傳晚於期限（逾期上傳）。' : ''}`, 'success'],
    changeRequested: [`業者申請變更（重新上傳），系統管理者同意前仍以 ${official ? fmtDate(official.uploadedAt) : '原本'} 為止上傳的資料為準。`, 'warn'],
  }[st];

  const summary = `<div class="tk-summary">
      <div><span>有效資料筆數</span><strong>${effective.length ? rowsText(effective) : '—'}</strong></div>
      <div><span>有效檔案</span><strong>${effective.length ? `${effective.length} 個` : '—'}</strong></div>
      <div><span>最新上傳</span><strong>${list[0] ? fmtDate(list[0].uploadedAt) : '—'}</strong></div>
      <div><span>上傳期限</span><strong>${w.to.replaceAll('-', '/')}</strong></div>
      <div><span>預計上架</span><strong>${pubText(month, kind)}</strong></div>
    </div>`;

  const uploader = canUpload ? `<div class="hb-box tk-upload">
      <h3 class="hb-subtitle">${isChange ? '申請變更（重新上傳）' : list.length ? '重新上傳（更新資料）' : '上傳檔案'}</h3>
      ${isChange ? msg('此期間已檢核完成。重新上傳會送出變更申請，系統管理者同意前仍以原本的資料為準。', 'warn') : ''}
      <div class="tk-drop" id="tk-drop" tabindex="0" role="button" aria-label="選擇${k.label}檔案，可複選">
        <i class="bi bi-cloud-arrow-up"></i>
        <span>拖曳檔案到這裡，或<u>選擇檔案</u></span>
        <span class="tk-drop-hint">可複選；只接受 ${esc(k.extText)}。${k.ticp ? `檔名依 TICP 規則，例：${month.replace('-', '')}_ic_HUA_0901_01.xml。壓縮檔不自動檢核欄位，上傳後待人工檢核。` : ''}同名的檔案會取代已上傳的舊檔</span>
        <input type="file" id="tk-file" accept="${k.accept}" multiple hidden>
      </div>
      <ul class="tk-picked" id="tk-picked" aria-live="polite"></ul>
      ${isChange ? '<div><label class="hb-label" for="tk-reason">變更原因（必填）</label><textarea class="hb-textarea" id="tk-reason" rows="2" placeholder="例如補上漏傳的 10/12–10/14 資料"></textarea></div>' : ''}
      <div><label class="hb-label" for="tk-note">備註（選填）</label><input class="hb-input" id="tk-note" placeholder="例如補上漏傳的日期"></div>
      <div id="tk-err"></div>
      <div class="rpt-actions"><button type="button" class="hb-btn" id="tk-go" disabled><i class="bi bi-upload"></i>${isChange ? '送出變更申請' : '上傳'}</button></div>
    </div>` : '';

  const rows = list.map((u) => {
    const files = uploadFiles(u);
    const tags = `${u === official ? ' <span class="hb-tag tk-tag">正式資料</span>' : ''}${CHANGE_TAG[u.change] ?? ''}${isLate(u, month, kind) ? ' <span class="hb-tag hb-tag-warn tk-tag">逾期</span>' : ''}`;
    return `<tr>
      <td>${fmtDate(u.uploadedAt)}${tags}</td>
      <td class="tk-file">${files.map((f) => `<div class="tk-file-row${isReplaced(list, u, f.fileName) ? ' is-replaced' : ''}"><i class="bi bi-file-earmark-${/\.(zip|rar)$/i.test(f.fileName) ? 'zip' : /\.xml$/i.test(f.fileName) ? 'code' : 'spreadsheet'}"></i>${esc(f.fileName)}${isReplaced(list, u, f.fileName) ? '<span class="hb-tag tk-tag tk-tag-muted">已被同名檔取代</span>' : ''}${files.length > 1 ? `<span class="tk-file-sub">${fmtSize(f.size)}｜${f.manual ? '筆數待人工檢核' : `${num(f.rows)} 筆`}</span>` : ''}
        ${canDelete ? `<button type="button" class="tk-del" data-at="${esc(u.uploadedAt)}" data-file="${esc(f.fileName)}" aria-label="刪除 ${esc(f.fileName)}" title="刪除檔案"><i class="bi bi-trash"></i></button>` : ''}</div>`).join('')}</td>
      ${k.ticp || k.dispatchCheck ? `<td class="tk-ticpcol">${files.map((f) => `<div>${ticpCell(f.ticp ?? u.ticp)}</div>`).join('')}</td>` : ''}
      <td class="tk-num">${fmtSize(u.size)}</td>
      <td class="tk-num">${rowsText(u)}</td>
      <td>${esc(u.uploadedBy)}</td>
      <td>${esc([u.reason ? `變更原因：${u.reason}` : '', u.note].filter(Boolean).join('；')) || '<span class="is-empty">—</span>'}</td>
    </tr>`;
  }).join('');

  root.innerHTML = `
    <section class="hb-card rpt-page">
      <div class="hb-pagehead">
        ${back}<span class="hb-pagehead-sep" aria-hidden="true"></span>
        <h1 class="hb-title">${esc(operator.name)} ${period} ${k.label}</h1>
        ${ticketBadge(st)}
        <span class="hb-tag"><i class="bi bi-calendar3"></i>${dueText(month, kind)} 截止</span>
      </div>
      <div class="rpt-notice">${msg(notice[0], notice[1])}</div>
      ${summary}
      ${can(session.role, 'reviewTicket') && list.length ? reviewBox(st, kind) : ''}
      ${uploader}
      <div class="rpt-block">
        <h3 class="hb-subtitle">檔案上傳紀錄</h3>
        ${list.length ? `<div class="tk-tablewrap"><table class="tk-table">
          <thead><tr><th>上傳時間</th><th>檔案名稱</th>${k.ticp ? '<th>TICP 格式</th>' : k.dispatchCheck ? '<th>欄位檢查</th>' : ''}<th class="tk-num">檔案大小（合計）</th><th class="tk-num">資料筆數（合計）</th><th>上傳者</th><th>備註</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
          <p class="tk-foot">${k.dispatchCheck ? `欄位檢查：每個檔案依表頭判斷是「派車單」（${DISPATCH_TABLES.order.fields.length} 欄）或「派車單明細」（${DISPATCH_TABLES.detail.fields.length} 欄），表頭可用英文欄位名稱。每季兩種都要上傳。` : ''}${k.ticp ? `TICP 格式：CSV、Excel、XML 上傳時檢查檔名（YYYYMM_ic_HUA_業者編號_序號，月份要和資料月份相同），並以表頭（XML 為第一筆資料）的欄位比對 TICP 的 ${TICP_FIELDS.length} 個欄位（滑過「缺少」可看是哪些欄位）。ZIP、RAR 壓縮檔不自動檢查欄位與筆數，顯示「無法自動檢核，待人工檢核」。` : ''}同名的檔案再上傳會取代舊檔，名稱不同視為新增資料；「有效資料筆數」是目前有效檔案的合計。${canDelete ? '系統管理者可刪除檔案；業者不能刪除，只能新增上傳。' : '檔案只有系統管理者可以刪除。'}原型只記錄檔名、大小與筆數，不保存檔案內容。</p>`
        : '<div class="hb-empty">尚未上傳任何檔案。</div>'}
      </div>
      ${commentsBox(review, canComment)}
    </section>`;

  // 檢核
  root.querySelectorAll('.tk-review [data-act]').forEach((b) => {
    b.onclick = () => {
      const res = ticketAction(operator.id, month, b.dataset.act, root.querySelector('#tk-review-msg').value, session, kind);
      if (!res.ok) { root.querySelector('#tk-review-err').innerHTML = msg(esc(res.error), 'danger'); return; }
      toast(`已${TICKET_ACTIONS[b.dataset.act].label}`);
      rerender();
    };
  });
  // 刪除檔案
  root.querySelectorAll('.tk-del').forEach((b) => {
    b.onclick = () => confirmDelete(b.dataset.file, () => {
      const res = deleteTicketFile(operator.id, month, b.dataset.at, b.dataset.file, session, kind);
      if (!res.ok) { toast(`刪除失敗：${res.error}`, 'danger'); return; }
      toast(`已刪除 ${b.dataset.file}`);
      rerender();
    });
  });
  // 留言
  root.querySelector('#tk-cm-go')?.addEventListener('click', () => {
    const res = addTicketComment(operator.id, month, root.querySelector('#tk-cm').value, session, kind);
    if (!res.ok) { toast(res.error, 'warning'); return; }
    rerender();
  });

  if (!canUpload) return;
  const input = root.querySelector('#tk-file');
  const drop = root.querySelector('#tk-drop');
  const go = root.querySelector('#tk-go');
  const err = root.querySelector('#tk-err');
  const pickedEl = root.querySelector('#tk-picked');
  let picked = []; // { fileName, size, rows | null, ticp, error }
  const ok = () => picked.filter((f) => f.rows || f.manual);
  const replacing = new Set(effective.map((f) => f.fileName));

  const draw = () => {
    pickedEl.innerHTML = picked.map((f, i) => `<li class="${f.error ? 'is-error' : ''}">
        <i class="bi bi-file-earmark"></i>
        <span class="tk-picked-name">${esc(f.fileName)}${replacing.has(f.fileName) ? '<span class="hb-tag hb-tag-warn tk-tag">將取代同名舊檔</span>' : ''}</span>
        <span class="tk-picked-meta">${fmtSize(f.size)}｜${f.error ? esc(f.error) : f.rows == null ? '讀取中…' : f.manual ? '筆數待人工檢核' : `${num(f.rows)} 筆`}</span>
        ${(f.rows || f.manual) && (k.ticp || k.dispatchCheck) ? ticpCell(f.ticp) : ''}
        <button type="button" class="tk-picked-x" data-i="${i}" aria-label="移除 ${esc(f.fileName)}"><i class="bi bi-x-lg"></i></button>
      </li>`).join('');
    const good = ok();
    go.disabled = !good.length || picked.some((f) => f.rows == null && !f.error);
    go.innerHTML = `<i class="bi bi-upload"></i>${isChange ? '送出變更申請' : '上傳'}${good.length ? `（${good.length} 個檔案，${rowsText(good)}）` : ''}`;
    pickedEl.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { picked.splice(Number(b.dataset.i), 1); draw(); }; });
  };

  const pick = async (fileList) => {
    err.innerHTML = '';
    const files = [...(fileList ?? [])];
    const bad = files.filter((f) => !isTicketFile(f.name, kind));
    if (bad.length) err.innerHTML = msg(`以下檔案不是 ${esc(k.extText)}，已略過：${bad.map((f) => esc(f.name)).join('、')}`, 'danger');
    const add = files.filter((f) => isTicketFile(f.name, kind));
    // 同檔名再選一次＝換成新的
    picked = picked.filter((p) => !add.some((f) => f.name === p.fileName));
    const entries = add.map((f) => ({ fileName: f.name, size: f.size, rows: null, ticp: null, error: '', file: f }));
    picked.push(...entries);
    draw();
    await Promise.all(entries.map(async (e) => {
      try {
        const r = await readTicketFile(e.file, kind, month);
        if (!r.rows && !r.manual) e.error = /\.xml$/i.test(e.fileName) ? '沒有資料' : '沒有資料（第一列視為表頭）';
        else Object.assign(e, r);
      } catch (x) { e.error = `無法讀取：${x.message}`; }
      draw();
    }));
  };
  drop.onclick = () => input.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
  input.onchange = () => { pick(input.files); input.value = ''; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('is-over'); };
  drop.ondragleave = () => drop.classList.remove('is-over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('is-over'); pick(e.dataTransfer.files); };
  go.onclick = () => {
    const good = ok();
    if (!good.length) return;
    const files = good.map(({ fileName, size, rows, ticp, manual }) => ({ fileName, size, rows, ...(manual ? { manual: true } : {}), ...(ticp ? { ticp } : {}) }));
    const reason = root.querySelector('#tk-reason')?.value;
    const res = addTicketUpload(operator.id, month, { files, note: root.querySelector('#tk-note').value, reason }, session, kind);
    if (!res.ok) { err.innerHTML = msg(`上傳失敗：${esc(res.error)}`, 'danger'); root.querySelector('#tk-reason')?.focus(); return; }
    toast(`${isChange ? '已送出變更申請' : '已上傳'}：${files.length} 個檔案（${rowsText(files)}）`);
    rerender();
  };
}
