// 票證資料：總覽（業者 × 月）與單月內頁（上傳檔案、上傳紀錄、資料筆數）。
// 票證資料不是線上填報，業者每月上傳一次上個月的檔案；上傳後由系統管理者檢核（#16），已完成後再上傳＝申請變更。幸福巴士暫不納入。
import {
  TICKET_STATUS, TICKET_DEADLINE_DAY, needsTicket, monthLabel, dueMonth, dueWindow, publishMonth,
  uploadsFor, getTicketStatus, isLate, canUploadNow, countDataRows,
  TICKET_FILE_ACCEPT, isTicketFile, uploadFiles, mergeFiles,
  TICKET_ACTIONS, officialUpload, TICP_FIELDS, checkTicpHeader, readXmlRecords,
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
const dueText = (key) => { const d = dueMonth(key); return `${d.year}/${d.month}/${TICKET_DEADLINE_DAY}`; };
const pubText = (key) => { const d = publishMonth(key); return `${d.year}/${d.month} 月底`; };
const ticketHref = (opId, key) => `report.html?mode=ticket&op=${encodeURIComponent(opId)}&ym=${key}`;

const ticketBadge = (st) => `<span class="hb-status st-${st}">${statusGlyph(st, { legend: true })}${TICKET_STATUS[st]}</span>`;

/** 票證總覽列出的業者：幸福巴士暫不納入。 */
export const ticketOperators = (session) => visibleOperators(session).filter(needsTicket);

/** 幸福巴士業者登入時，票證分頁只顯示說明。 */
const NOT_REQUIRED = '幸福巴士暫不需提供票證資料。';

export function renderTicketMatrix(root, { session, year, onYear }) {
  if (session.role === 'operator' && !ticketOperators(session).length) {
    root.innerHTML = `<div class="hb-section"><div class="hb-banner"><div class="hb-banner-text"><h2>票證資料</h2><p>${NOT_REQUIRED}</p></div></div>
      <div class="hb-empty tk-none"><i class="bi bi-info-circle"></i>${NOT_REQUIRED}目前只有市區公車、公路客運、市民小巴固定線需要每月上傳。</div></div>`;
    return;
  }
  const today = getToday();
  const months = Array.from({ length: WINDOW }, (_, i) => {
    const y = year + Math.floor(i / 12);
    const m = (i % 12) + 1;
    return { ym: `${y}-${pad(m)}`, m };
  });
  const all = getTicketUploads();

  const head = `<div class="hb-grid hb-grid-t hb-head" role="row">
    <div class="hb-th hb-th-op" role="columnheader">營運業者</div>
    ${months.map((x) => `<div class="hb-th hb-th-month" role="columnheader">${x.m}月</div>`).join('')}
    <div class="hb-th hb-th-op" role="columnheader">最新上傳</div>
  </div>`;

  const body = ticketOperators(session).map((op) => {
    const cells = months.map(({ ym }) => {
      const list = uploadsFor(all, op.id, ym);
      const st = getTicketStatus(list, ym, today, getTicketReview(op.id, ym));
      const last = officialUpload(list) ?? list[0];
      const open = list.length || canUploadNow(ym, today);
      const late = last && isLate(list.at(-1), ym);
      const label = `${op.name} ${monthLabel(ym)}票證資料｜${TICKET_STATUS[st]}${last ? `，${num(last.rows)} 筆${late ? '（逾期上傳）' : ''}` : ''}｜${dueText(ym)} 截止｜${pubText(ym)}上架`;
      return `<button type="button" class="hb-cell st-${st}${open ? '' : ' is-static'}" role="cell" data-href="${open ? ticketHref(op.id, ym) : ''}"
        aria-label="${esc(label)}" title="${esc(label)}" ${open ? '' : 'aria-disabled="true"'}>${statusGlyph(st)}</button>`;
    }).join('');
    // 最新上傳：也要看選定年份以外的月份，取所有紀錄最新一筆
    const newest = all.filter((u) => u.operatorId === op.id).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
    return `<div class="hb-grid hb-grid-t hb-row" role="row">
      <div class="hb-op" role="rowheader"><span class="hb-op-name">${esc(op.name)}</span></div>
      ${cells}
      <div class="hb-note" role="cell">${newest
        ? `<span class="hb-note-text" title="${esc(`${newest.fileName}（${monthLabel(newest.month)}）`)}">${fmtDate(newest.uploadedAt).slice(0, 10)}｜${Number(newest.month.slice(5))} 月資料｜${num(newest.rows)} 筆</span>`
        : '<span class="hb-note-text is-empty">—</span>'}</div>
    </div>`;
  }).join('');

  root.innerHTML = `
    <div class="hb-section">
      <div class="hb-banner">
        <div class="hb-banner-text">
          <h2>票證資料</h2>
          <p>${windowText('ticket')}上傳上個月的票證資料，${SCHEDULE.ticket.deadlineDay + 1} 日起顯示逾期。資料每季上架一次，於 2、5、8、11 月底上架上一季。月份為資料所屬月份</p>
        </div>
        <div class="hb-deadline"><span>提交期限</span><strong>每月${SCHEDULE.ticket.deadlineDay}日</strong></div>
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
        <div class="hb-table" role="table" aria-label="票證資料上傳狀態">${head}${body || '<div class="hb-empty">沒有需要上傳票證資料的業者（幸福巴士暫不納入）。</div>'}</div>
      </div>
    </div>`;

  root.querySelectorAll('[data-yr]').forEach((b) => { b.onclick = () => onYear(year + Number(b.dataset.yr)); });
  root.querySelectorAll('.hb-cell').forEach((b) => {
    b.onclick = () => { if (b.dataset.href) location.href = b.dataset.href; };
  });
}

export function renderTicketLegend(el, session) {
  if (session && session.role === 'operator' && !ticketOperators(session).length) { el.innerHTML = ''; return; }
  el.innerHTML = `<h3 class="hb-legend-title">狀態說明</h3>
    <ul class="hb-legend-list">${['open', 'completed', 'reviewing', 'needsUpdate', 'overdue', 'notStarted', 'changeRequested'].map((s) => `<li>${statusGlyph(s, { legend: true })}<span>${TICKET_STATUS[s]}</span></li>`).join('')}</ul>`;
}

export function showTicketHelp(showModal) {
  showModal({
    title: '票證資料上傳說明',
    body: `<ul>
      <li>票證資料<strong>不需線上填報</strong>，每月上傳一次檔案（CSV、Excel 或 XML，可一次上傳多個檔案）。只需上傳票證資料，準點率由系統廠商另行計算。</li>
      <li>上傳後由<strong>系統管理者檢核</strong>（檢核中 → 已完成，或標為待更新請業者重新上傳）；已完成的月份再上傳會成為<strong>申請變更</strong>，需寫變更原因，同意前仍以原本的資料為準。</li>
      <li>上傳紀錄會顯示每個檔案是否符合 TICP 格式欄位。檔案只有系統管理者可以刪除，業者只能新增上傳。</li>
      <li>每月 <strong>1–15 日</strong>上傳上個月的資料（例：10 月資料於 11/1–11/15 上傳）。</li>
      <li>資料<strong>每季上架一次</strong>，於 2、5、8、11 月底上架上一季資料（第 1 季 → 5 月底、第 2 季 → 8 月底、第 3 季 → 11 月底、第 4 季 → 隔年 2 月底）。</li>
      <li>幸福巴士暫不需提供票證資料。</li>
      <li>15 日前未上傳，<strong>16 日起顯示「逾期未繳」</strong>，仍可補傳。</li>
      <li>只接受 CSV、Excel（.xlsx、.xls）、XML，圖片、PDF 等其他格式不收。系統會讀取每個檔案計算資料筆數（第一列視為表頭；XML 每筆資料一個元素）；同一次選的多個檔案算一次上傳，舊紀錄保留。</li></ul>`,
  });
}

// ---------- 單月內頁 ----------

/**
 * 讀檔：CSV／Excel 用 SheetJS 讀第一個工作表，XML 用 DOMParser（根元素底下每個子元素一筆）。
 * 回傳 { rows, ticp }：rows＝資料筆數（第一列為表頭），ticp＝表頭是否符合 TICP 欄位（#18）。
 */
async function readTicketFile(file) {
  if (/\.xml$/i.test(file.name)) {
    const doc = new DOMParser().parseFromString(await file.text(), 'application/xml');
    const { rows, header } = readXmlRecords(doc);
    return { rows, ticp: checkTicpHeader(header) };
  }
  if (!window.XLSX) throw new Error('Excel 函式庫未載入（需要連線到網際網路）');
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', codepage: 65001 });
  const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
  const header = aoa.find((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')) ?? [];
  return { rows: countDataRows(aoa), ticp: checkTicpHeader(header) };
}

const ticpCell = (t) => (!t ? '<span class="is-empty">未檢查</span>'
  : t.ok ? '<span class="tk-ticp is-ok"><i class="bi bi-check-circle"></i>符合</span>'
    : `<span class="tk-ticp is-bad" title="${esc(`缺少欄位：${t.missing.join('、')}`)}"><i class="bi bi-x-circle"></i>缺少 ${esc(t.missing.join('、'))}</span>`);

const CHANGE_TAG = {
  pending: '<span class="hb-tag hb-tag-warn tk-tag">申請變更中</span>',
  approved: '<span class="hb-tag tk-tag">變更已同意</span>',
  rejected: '<span class="hb-tag tk-tag tk-tag-muted">變更已駁回</span>',
};

/** 系統管理者（原型為縣府帳號）的檢核區：依狀態顯示可做的動作，待更新、退回要寫留言。 */
function reviewBox(st) {
  const acts = Object.entries(TICKET_ACTIONS).filter(([, a]) => a.from.includes(st));
  if (!acts.length) return '';
  return `<div class="hb-box tk-review">
    <h3 class="hb-subtitle">檢核${st === 'changeRequested' ? '變更申請' : ''}</h3>
    <label class="hb-label" for="tk-review-msg">給業者的留言（標為待更新、退回時必填）</label>
    <textarea class="hb-textarea" id="tk-review-msg" rows="2" placeholder="例如：檔案少了上車站欄位，請依 TICP 格式重新匯出。"></textarea>
    <div id="tk-review-err"></div>
    <div class="rpt-actions">${acts.map(([k, a]) => `<button type="button" class="hb-btn${a.to === 'completed' && k !== 'reject' ? '' : ' hb-btn-white'}" data-act="${k}">${esc(a.label)}</button>`).join('')}</div>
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

export function renderTicketPage(root, { operator, month, session }) {
  const back = backLink('index.html#ticket', '返回', '返回票證資料總覽');
  const own = { operatorId: operator.id, ownOperatorId: session.operatorId };
  if (!can(session.role, 'view', own)) {
    root.innerHTML = `<section class="hb-card rpt-page">${back}<div class="rpt-gap"></div>${msg(`目前的角色不能檢視「${esc(operator.name)}」的票證資料。`, 'warn')}</section>`;
    return;
  }
  if (!needsTicket(operator)) {
    root.innerHTML = `<section class="hb-card rpt-page">${back}<div class="rpt-gap"></div>${msg(NOT_REQUIRED, 'info')}</section>`;
    return;
  }
  const rerender = () => renderTicketPage(root, { operator, month, session });
  const today = getToday();
  const list = uploadsFor(getTicketUploads(), operator.id, month);
  const review = getTicketReview(operator.id, month);
  const st = getTicketStatus(list, month, today, review);
  const w = dueWindow(month);
  const canUpload = can(session.role, 'uploadTicket', own) && canUploadNow(month, today);
  const isChange = st === 'completed' || st === 'changeRequested';
  const official = officialUpload(list);
  const canDelete = can(session.role, 'deleteTicketFile');
  const canComment = can(session.role, 'commentTicket', own);

  const notice = {
    notStarted: [`上傳期間為 ${w.from.replaceAll('-', '/')}–${w.to.slice(8)} 日。`, 'info'],
    open: [`上傳期間至 ${w.to.replaceAll('-', '/')}，16 日起顯示逾期。`, 'info'],
    overdue: [`已超過 ${w.to.replaceAll('-', '/')} 的期限，仍可補傳。`, 'danger'],
    reviewing: ['已上傳，等待系統管理者檢核。', 'info'],
    needsUpdate: ['系統管理者標為待更新，請依下方留言修正後重新上傳。', 'warn'],
    completed: [`已檢核完成，以 ${official ? fmtDate(official.uploadedAt) : '最新一次'} 上傳的資料為準。${list.length && isLate(list.at(-1), month) ? '首次上傳晚於期限（逾期上傳）。' : ''}`, 'success'],
    changeRequested: [`業者申請變更（重新上傳），系統管理者同意前仍以 ${official ? fmtDate(official.uploadedAt) : '原本'} 上傳的資料為準。`, 'warn'],
  }[st];

  const summary = `<div class="tk-summary">
      <div><span>資料筆數（正式）</span><strong>${official ? `${num(official.rows)} 筆` : '—'}</strong></div>
      <div><span>最新上傳</span><strong>${list[0] ? fmtDate(list[0].uploadedAt) : '—'}</strong></div>
      <div><span>上傳次數</span><strong>${list.length}</strong></div>
      <div><span>上傳期限</span><strong>${w.to.replaceAll('-', '/')}</strong></div>
      <div><span>預計上架</span><strong>${pubText(month)}</strong></div>
    </div>`;

  const uploader = canUpload ? `<div class="hb-box tk-upload">
      <h3 class="hb-subtitle">${isChange ? '申請變更（重新上傳）' : list.length ? '重新上傳（更新資料）' : '上傳檔案'}</h3>
      ${isChange ? msg('此月份已檢核完成。重新上傳會送出變更申請，系統管理者同意前仍以原本的資料為準。', 'warn') : ''}
      <div class="tk-drop" id="tk-drop" tabindex="0" role="button" aria-label="選擇票證資料檔案，可複選">
        <i class="bi bi-cloud-arrow-up"></i>
        <span>拖曳檔案到這裡，或<u>選擇檔案</u></span>
        <span class="tk-drop-hint">可複選；只接受 CSV、Excel、XML（.csv、.xlsx、.xls、.xml），不接受圖片、PDF 等其他格式</span>
        <input type="file" id="tk-file" accept="${TICKET_FILE_ACCEPT}" multiple hidden>
      </div>
      <ul class="tk-picked" id="tk-picked" aria-live="polite"></ul>
      ${isChange ? '<div><label class="hb-label" for="tk-reason">變更原因（必填）</label><textarea class="hb-textarea" id="tk-reason" rows="2" placeholder="例如補上漏傳的 10/12–10/14 資料"></textarea></div>' : ''}
      <div><label class="hb-label" for="tk-note">備註（選填）</label><input class="hb-input" id="tk-note" placeholder="例如補上漏傳的日期"></div>
      <div id="tk-err"></div>
      <div class="rpt-actions"><button type="button" class="hb-btn" id="tk-go" disabled><i class="bi bi-upload"></i>${isChange ? '送出變更申請' : '上傳'}</button></div>
    </div>` : '';

  const rows = list.map((u) => {
    const files = uploadFiles(u);
    const tags = `${u === official ? ' <span class="hb-tag tk-tag">正式資料</span>' : ''}${CHANGE_TAG[u.change] ?? ''}${isLate(u, month) ? ' <span class="hb-tag hb-tag-warn tk-tag">逾期</span>' : ''}`;
    return `<tr>
      <td>${fmtDate(u.uploadedAt)}${tags}</td>
      <td class="tk-file">${files.map((f) => `<div class="tk-file-row"><i class="bi bi-file-earmark-spreadsheet"></i>${esc(f.fileName)}${files.length > 1 ? `<span class="tk-file-sub">${fmtSize(f.size)}｜${num(f.rows)} 筆</span>` : ''}
        ${canDelete ? `<button type="button" class="tk-del" data-at="${esc(u.uploadedAt)}" data-file="${esc(f.fileName)}" aria-label="刪除 ${esc(f.fileName)}" title="刪除檔案"><i class="bi bi-trash"></i></button>` : ''}</div>`).join('')}</td>
      <td class="tk-ticpcol">${files.map((f) => `<div>${ticpCell(f.ticp ?? u.ticp)}</div>`).join('')}</td>
      <td class="tk-num">${fmtSize(u.size)}</td>
      <td class="tk-num">${num(u.rows)}</td>
      <td>${esc(u.uploadedBy)}</td>
      <td>${esc([u.reason ? `變更原因：${u.reason}` : '', u.note].filter(Boolean).join('；')) || '<span class="is-empty">—</span>'}</td>
    </tr>`;
  }).join('');

  root.innerHTML = `
    <section class="hb-card rpt-page">
      <div class="hb-pagehead">
        ${back}<span class="hb-pagehead-sep" aria-hidden="true"></span>
        <h1 class="hb-title">${esc(operator.name)} ${monthLabel(month)} 票證資料</h1>
        ${ticketBadge(st)}
        <span class="hb-tag"><i class="bi bi-calendar3"></i>${dueText(month)} 截止</span>
      </div>
      <div class="rpt-notice">${msg(notice[0], notice[1])}</div>
      ${summary}
      ${can(session.role, 'reviewTicket') && list.length ? reviewBox(st) : ''}
      ${uploader}
      <div class="rpt-block">
        <h3 class="hb-subtitle">檔案上傳紀錄</h3>
        ${list.length ? `<div class="tk-tablewrap"><table class="tk-table">
          <thead><tr><th>上傳時間</th><th>檔案名稱</th><th>TICP 格式</th><th class="tk-num">檔案大小（合計）</th><th class="tk-num">資料筆數（合計）</th><th>上傳者</th><th>備註</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
          <p class="tk-foot">TICP 格式：上傳時依檔案第一列（XML 為第一筆資料的欄位）比對 TICP 必要欄位（${esc(TICP_FIELDS.join('、'))}，欄位暫定）。${canDelete ? '系統管理者可刪除檔案；業者不能刪除，只能新增上傳。' : '檔案只有系統管理者可以刪除。'}原型只記錄檔名、大小與筆數，不保存檔案內容。</p>`
        : '<div class="hb-empty">尚未上傳任何檔案。</div>'}
      </div>
      ${commentsBox(review, canComment)}
    </section>`;

  // 檢核
  root.querySelectorAll('.tk-review [data-act]').forEach((b) => {
    b.onclick = () => {
      const res = ticketAction(operator.id, month, b.dataset.act, root.querySelector('#tk-review-msg').value, session);
      if (!res.ok) { root.querySelector('#tk-review-err').innerHTML = msg(esc(res.error), 'danger'); return; }
      toast(`已${TICKET_ACTIONS[b.dataset.act].label}`);
      rerender();
    };
  });
  // 刪除檔案
  root.querySelectorAll('.tk-del').forEach((b) => {
    b.onclick = () => confirmDelete(b.dataset.file, () => {
      const res = deleteTicketFile(operator.id, month, b.dataset.at, b.dataset.file, session);
      if (!res.ok) { toast(`刪除失敗：${res.error}`, 'danger'); return; }
      toast(`已刪除 ${b.dataset.file}`);
      rerender();
    });
  });
  // 留言
  root.querySelector('#tk-cm-go')?.addEventListener('click', () => {
    const res = addTicketComment(operator.id, month, root.querySelector('#tk-cm').value, session);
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
  const ok = () => picked.filter((f) => f.rows);

  const draw = () => {
    pickedEl.innerHTML = picked.map((f, i) => `<li class="${f.error ? 'is-error' : ''}">
        <i class="bi bi-file-earmark-spreadsheet"></i>
        <span class="tk-picked-name">${esc(f.fileName)}</span>
        <span class="tk-picked-meta">${fmtSize(f.size)}｜${f.error ? esc(f.error) : f.rows == null ? '讀取中…' : `${num(f.rows)} 筆`}</span>
        ${f.rows ? ticpCell(f.ticp) : ''}
        <button type="button" class="tk-picked-x" data-i="${i}" aria-label="移除 ${esc(f.fileName)}"><i class="bi bi-x-lg"></i></button>
      </li>`).join('');
    const good = ok();
    go.disabled = !good.length || picked.some((f) => f.rows == null && !f.error);
    go.innerHTML = `<i class="bi bi-upload"></i>${isChange ? '送出變更申請' : '上傳'}${good.length ? `（${good.length} 個檔案，共 ${num(mergeFiles(good).rows)} 筆）` : ''}`;
    pickedEl.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { picked.splice(Number(b.dataset.i), 1); draw(); }; });
  };

  const pick = async (fileList) => {
    err.innerHTML = '';
    const files = [...(fileList ?? [])];
    const bad = files.filter((f) => !isTicketFile(f.name));
    if (bad.length) err.innerHTML = msg(`以下檔案不是 CSV、Excel 或 XML，已略過：${bad.map((f) => esc(f.name)).join('、')}`, 'danger');
    const add = files.filter((f) => isTicketFile(f.name));
    // 同檔名再選一次＝換成新的
    picked = picked.filter((p) => !add.some((f) => f.name === p.fileName));
    const entries = add.map((f) => ({ fileName: f.name, size: f.size, rows: null, ticp: null, error: '', file: f }));
    picked.push(...entries);
    draw();
    await Promise.all(entries.map(async (e) => {
      try {
        const r = await readTicketFile(e.file);
        if (!r.rows) e.error = '沒有資料（第一列視為表頭）';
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
    const files = good.map(({ fileName, size, rows, ticp }) => ({ fileName, size, rows, ticp }));
    const reason = root.querySelector('#tk-reason')?.value;
    const res = addTicketUpload(operator.id, month, { files, note: root.querySelector('#tk-note').value, reason }, session);
    if (!res.ok) { err.innerHTML = msg(`上傳失敗：${esc(res.error)}`, 'danger'); root.querySelector('#tk-reason')?.focus(); return; }
    toast(`${isChange ? '已送出變更申請' : '已上傳'}：${files.length} 個檔案（共 ${num(res.upload.rows)} 筆）`);
    rerender();
  };
}
