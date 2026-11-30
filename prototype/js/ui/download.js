// 匯出（FR-011、FR-031）：可選資料月份區間、複選表格；縣府匯出全部業者，業者只能匯出自己的資料（2026-11-27 確認 #13）。
// 業者別與駕駛員概況用 ExcelJS 套交通部格式空白表（assets/templates/）；路線別照縣府自行彙整的版面直接畫（#12）。
// 多個檔案時打包成一個 zip（JSZip）。函式庫都從 CDN 載入（版本固定在 index.html）。
import { driverEntries, missingOperators, isExportable } from '../export.js';
import { TEMPLATES, operatorWorkbook, driverWorkbook, routeWorkbook } from '../exportXlsx.js';
import { isDriverMonth, driverRefRocYear } from '../drivers.js';
import { rocStatPeriod } from '../reportLayout.js';
import { expectedOperators } from '../operators.js';
import { getToday } from '../clock.js';
import { exportEntries, availableMonths, getOperators, getOperator, getSession } from '../store.js';
import { esc, showModal, toast } from './common.js';
import { enhanceSelects } from './select.js';

const KINDS = [
  { id: 'operator', label: '業者別：花蓮縣市區汽車客運業營運概況（交通部月報，表號 20622-01-11-2）' },
  { id: 'route', label: '路線別：花蓮縣市區汽車客運業營運概況（路線別）' },
  { id: 'age', label: '駕駛員概況－按年齡及性別分（年報，表號 20621-01-21-2，只有 1 月）', jan: true },
  { id: 'seniority', label: '駕駛員概況－按年資及性別分（年報，表號 20621-01-22-2，只有 1 月）', jan: true },
];
const isJan = (k) => Boolean(KINDS.find((x) => x.id === k)?.jan);

async function templateBuffer(kind) {
  const res = await fetch(new URL(`../../assets/templates/${TEMPLATES[kind].file}`, import.meta.url));
  if (!res.ok) throw new Error(`範本檔讀取失敗（${res.status}）`);
  return res.arrayBuffer();
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 一個檔案直接下載；多個檔案打包成 zip。回傳下載的檔名。 */
async function saveFiles(files, zipName) {
  if (files.length === 1) {
    download(new Blob([await files[0].wb.xlsx.writeBuffer()], { type: XLSX_TYPE }), files[0].name);
    return files[0].name;
  }
  if (!window.JSZip) throw new Error('壓縮函式庫未載入（需要連線到網際網路）');
  const zip = new window.JSZip();
  for (const f of files) zip.file(f.name, await f.wb.xlsx.writeBuffer());
  download(await zip.generateAsync({ type: 'blob' }), zipName);
  return zipName;
}

/** 起訖月份之間（含）有資料的月份，由舊到新。 */
const monthsBetween = (all, from, to) => {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return all.filter((m) => m >= a && m <= b).sort();
};

export function openExportDialog() {
  const months = availableMonths();
  if (!months.length) { toast('目前沒有任何月報資料', 'warning'); return; }
  const session = getSession();
  const own = session.role === 'operator' ? getOperator(session.operatorId) : null;
  const monthOpts = (sel) => months.map((m) => `<option${m === sel ? ' selected' : ''}>${m}</option>`).join('');
  const el = showModal({
    title: own ? `匯出 ${esc(own.name)} 的營運概況` : '匯出營運概況',
    body: `
      <div class="mb-3"><span class="form-label d-block">資料月份</span>
        <div class="ex-range">
          <select id="ex-from" class="hb-select" aria-label="起始月份">${monthOpts(months[0])}</select>
          <span aria-hidden="true">至</span>
          <select id="ex-to" class="hb-select" aria-label="結束月份">${monthOpts(months[0])}</select>
        </div></div>
      <fieldset class="mb-3"><legend class="form-label fs-6">表格（可複選）</legend>
        ${KINDS.map((k, i) => `<div class="form-check"><input class="form-check-input ex-kind" type="checkbox" id="ex-k-${k.id}" value="${k.id}"${i === 0 ? ' checked' : ''}>
          <label class="form-check-label" for="ex-k-${k.id}">${esc(k.label)}</label></div>`).join('')}
      </fieldset>
      ${own ? '' : `<div class="mb-3" id="ex-op-wrap" hidden><label class="form-label" for="ex-operator">業者（路線別）</label>
        <select id="ex-operator" class="hb-select"><option value="">全部業者</option>${getOperators().map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></div>`}
      <div class="small text-muted" id="ex-hint" aria-live="polite"></div>
      <div id="ex-result" class="mt-2" aria-live="polite"></div>`,
    footer: '<button class="btn btn-primary" id="ex-go"><i class="bi bi-download"></i> 匯出</button>',
  });
  enhanceSelects(el);
  const $ = (q) => el.querySelector(q);
  const kinds = () => [...el.querySelectorAll('.ex-kind:checked')].map((c) => c.value);
  const range = () => monthsBetween(months, $('#ex-from').value, $('#ex-to').value);

  const sync = () => {
    const ms = range();
    const jan = ms.filter(isDriverMonth);
    const ks = kinds();
    const wrap = $('#ex-op-wrap');
    if (wrap) wrap.hidden = !ks.includes('route');
    const n = ks.reduce((a, k) => a + (isJan(k) ? jan.length : ms.length), 0);
    const parts = [`${ms.length} 個月份（${ms[0]}${ms.length > 1 ? ` 至 ${ms.at(-1)}` : ''}）`];
    if (ks.some(isJan)) {
      parts.push(jan.length ? `駕駛員概況取自 ${jan.map((m) => `${m}（${driverRefRocYear(m)} 年底）`).join('、')}` : '區間內沒有 1 月，不會產生駕駛員概況');
    }
    parts.push(n ? `最多 ${n} 個檔案${n > 1 ? '，打包成一個 zip' : ''}` : '沒有可產生的檔案');
    parts.push('只匯出「已完成」的月報，申請變更中的月份不匯出');
    $('#ex-hint').textContent = `${parts.join('；')}。`;
    $('#ex-go').disabled = !n;
  };
  el.querySelectorAll('.ex-kind').forEach((c) => c.addEventListener('change', sync));
  $('#ex-from').addEventListener('change', sync);
  $('#ex-to').addEventListener('change', sync);
  sync();

  const go = $('#ex-go');
  go.onclick = async () => {
    if (!window.ExcelJS) { toast('Excel 函式庫未載入（需要連線到網際網路）', 'danger'); return; }
    const ms = range();
    const ks = kinds();
    const routeOp = own?.id ?? ($('#ex-operator')?.value || undefined);
    go.disabled = true;
    $('#ex-result').innerHTML = '';
    try {
      const today = getToday();
      const files = [];
      const missing = [];
      const buffers = {};
      const buf = async (k) => { buffers[k] ??= await templateBuffer(k); return buffers[k]; };
      for (const ym of ms) {
        let entries = exportEntries(ym);
        let expected = expectedOperators(getOperators(), ym);
        if (own) {
          entries = entries.filter((e) => e.operator.id === own.id);
          expected = expected.filter((o) => o.id === own.id);
        }
        const done = entries.filter((e) => isExportable(e.report, ym)).length;
        const lack = missingOperators(entries, ym, expected);
        if (done && lack.length && (ks.includes('operator') || (isDriverMonth(ym) && ks.some(isJan)))) {
          missing.push(`${ym}：${lack.map((o) => o.name).join('、')}`);
        }
        const roc = rocStatPeriod(ym);
        const suffix = own ? `_${own.name}` : '';
        for (const k of ks) {
          if (k === 'operator') {
            if (!done) continue;
            const res = await operatorWorkbook(window.ExcelJS, await buf('operator'), entries, ym, today, expected);
            files.push({ name: `${roc}_${TEMPLATES.operator.title}${suffix}.xlsx`, wb: res.wb });
          } else if (k === 'route') {
            const opName = routeOp ? getOperator(routeOp)?.name : 'ALL';
            const res = routeWorkbook(window.ExcelJS, entries, ym, { operatorId: routeOp, sheetName: `${roc}_${opName}` });
            if (!res.count) continue;
            files.push({ name: `${roc}_花蓮縣市區汽車客運業營運概況(路線別)${routeOp ? `_${opName}` : ''}.xlsx`, wb: res.wb });
          } else if (isDriverMonth(ym)) {
            if (!done) continue;
            const res = await driverWorkbook(window.ExcelJS, await buf(k), driverEntries(entries, ym, expected), k, ym, today);
            files.push({ name: `${driverRefRocYear(ym)}年底_${TEMPLATES[k].title}${suffix}.xlsx`, wb: res.wb });
          }
        }
      }
      if (!files.length) { toast('選擇的月份沒有已完成的月報可匯出', 'warning'); return; }
      const first = rocStatPeriod(ms[0]);
      const last = rocStatPeriod(ms.at(-1));
      const name = await saveFiles(files, `${first}${first === last ? '' : `-${last}`}_花蓮縣營運概況匯出${own ? `_${own.name}` : ''}.zip`);
      toast(`已匯出 ${name}`);
      if (missing.length) {
        // 應填報但還沒有已完成月報的業者，在業者別與駕駛員概況以 0 列出（#36）
        $('#ex-result').innerHTML = `<div class="hb-msg hb-msg-warn"><i class="bi bi-bell"></i><div class="hb-msg-body">已匯出。下列業者該月還沒有已完成的月報，在業者別與駕駛員概況中數字以 0 列出：<ul class="mb-0">${missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>`;
      } else el.hide();
    } catch (err) {
      toast(`匯出失敗：${err.message}`, 'danger');
    } finally {
      go.disabled = false;
    }
  };
}

export function showUploadHelp() {
  showModal({
    title: '填報說明',
    body: `<ul>
      <li>營運月報改為<strong>系統線上填報</strong>，不再上傳檔案，也不提供檔案匯入。</li>
      <li>月份為<strong>資料所屬月份</strong>：每月 1–15 日填報上個月的資料（例：10 月資料於 11/1–11/15 填報），16 日起顯示「逾期未繳」，仍可補傳。資料於當月月底上架。</li>
      <li>路線、起訖站、月底營業里程、服務模式與車輛情形由系統自動填入；不適用的統計組別（固定班次／預約班次）由系統鎖定。</li>
      <li>延人公里可自行填寫，或選擇公式由系統計算（客運收入 ÷ 2.5，或客運人數 × 月底營業里程 × 0.5／0.75／1），選好後備註會自動寫入公式說明。</li>
      <li>送出後進入「檢核中」，縣府標為「待更新」時請依任務留言更正後重新送出。</li>
      <li>已完成的月份若發現錯誤，可在檢視頁按「申請變更」直接修改後送出（存成新版本）；縣府可駁回（維持原資料）、退回待更新或同意更正。</li></ul>`,
  });
}
