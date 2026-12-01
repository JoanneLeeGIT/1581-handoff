// 業者端的上傳區：列表的第一欄從「營運業者」改成「要提供的資料」（2026-11-30 確認 #51）。
// 一列一種資料：營運月報（每月）、票證資料（每月；幸福巴士暫不納入）、派車單資料（每季；幸福巴士 2.0、市民小巴）。
// 格子沿用各自總覽的格子（matrix.js、ticketTab.js），點了到同一個內頁。
import { getOperator, latestComments } from '../store.js';
import { getToday } from '../clock.js';
import { needsTicket, needsDispatch, isKindMonth } from '../ticket.js';
import { SCHEDULE } from '../schedule.js';
import { reportCell, bindReportCells, noteCell, monthsFrom, hideCellTip } from './matrix.js';
import { fileCell, newestText, bindFileCells } from './ticketTab.js';
import { esc } from './common.js';

const ASSET = 'assets/figma/';

/** 這家業者要提供哪些資料。 */
export function dataRows(op) {
  const rows = [{ kind: 'report', label: '營運月報', sub: `每月 ${SCHEDULE.report.deadlineDay} 日前線上填報` }];
  if (needsTicket(op)) rows.push({ kind: 'ticket', label: '票證資料', sub: `每月 ${SCHEDULE.ticket.deadlineDay} 日前上傳（TICP 格式）` });
  if (needsDispatch(op)) rows.push({ kind: 'dispatch', label: '派車單資料', sub: `每季首月 ${SCHEDULE.dispatch.deadlineDay} 日前上傳` });
  return rows;
}

export function renderMyTasks(root, { session, year, onYear }) {
  hideCellTip();
  const op = getOperator(session.operatorId);
  if (!op) { root.innerHTML = '<div class="hb-empty">找不到業者資料。</div>'; return; }
  const today = getToday();
  const months = monthsFrom(year);
  const notes = latestComments(op.id);
  const rows = dataRows(op);

  const head = `<div class="hb-grid hb-grid-t hb-head" role="row">
    <div class="hb-th hb-th-op" role="columnheader">要提供的資料</div>
    ${months.map((x) => `<div class="hb-th hb-th-month" role="columnheader">${x.m}月</div>`).join('')}
    <div class="hb-th hb-th-op" role="columnheader">最新狀況</div>
  </div>`;

  const body = rows.map((r) => {
    const cells = months.map(({ ym, m }) => (r.kind === 'report'
      ? reportCell(session, op, ym, m, today, { rowLabel: r.label })
      : fileCell(op, ym, today, r.kind, { rowLabel: r.label }))).join('');
    const last = r.kind === 'report'
      ? noteCell(notes.county, { session, opId: op.id, kind: 'county' })
      : `<div class="hb-note" role="cell">${newestText(op, r.kind)}</div>`;
    return `<div class="hb-grid hb-grid-t hb-row" role="row" data-kind="${r.kind}">
      <div class="hb-op" role="rowheader"><span class="hb-op-name">${esc(r.label)}</span><span class="hb-op-sub">${esc(r.sub)}</span></div>
      ${cells}${last}
    </div>`;
  }).join('');

  const quarterNote = rows.some((r) => r.kind === 'dispatch') && months.some((x) => !isKindMonth('dispatch', x.ym))
    ? '派車單資料每季提供一次，格子在每季最後一個月（3、6、9、12 月）。' : '';

  root.innerHTML = `
    <div class="hb-section">
      <div class="hb-banner">
        <div class="hb-banner-text">
          <h2>${esc(op.name)}　要提供的資料</h2>
          <p>月份為資料所屬月份。營運月報、票證資料於下個月 1–${SCHEDULE.report.deadlineDay} 日提送／上傳，${SCHEDULE.report.deadlineDay + 1} 日起顯示逾期。${quarterNote}點選格子填報或上傳。</p>
        </div>
        <div class="hb-deadline"><span>提交期限</span><strong>每月${SCHEDULE.report.deadlineDay}日</strong></div>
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
        <div class="hb-table" role="table" aria-label="${esc(op.name)}要提供的資料">${head}${body}</div>
      </div>
    </div>`;

  root.querySelectorAll('[data-yr]').forEach((b) => { b.onclick = () => onYear(year + Number(b.dataset.yr)); });
  bindReportCells(root, session);
  bindFileCells(root);
}
