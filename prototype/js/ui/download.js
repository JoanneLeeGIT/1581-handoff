// 匯出（FR-011、FR-031）：可選資料月份區間、複選表格；縣府匯出全部業者，業者只能匯出自己的資料（2026-11-27 確認 #13）。
// 業者別與駕駛員概況用 ExcelJS 套交通部格式空白表（assets/templates/）；路線別照縣府自行彙整的版面直接畫（#12）。
// 同一種表格的多個月份放在同一個 Excel、每個月一張工作表（2026-11-30 確認 #46）；選了多種表格時打包成一個 zip（JSZip）。
// 業者匯出已送出（檢核中、待更新、已完成）的月報；縣府、系統管理者、唯讀單位預設只匯出已完成，可勾選一併匯出檢核中、待更新（#50）。
// 申請變更中的月份以申請前的版本為準（#45、#13）。公路客運不列入交通部市區汽車客運的表，另有「路線營運月報」（#51）。
// 函式庫都從 CDN 載入（版本固定在 index.html）。
import { driverEntries, missingOperators, isExportable } from '../export.js';
import { TEMPLATES, operatorWorkbook, driverWorkbook, routeWorkbook, combineWorkbooks, lineWorkbook } from '../exportXlsx.js';
import { buildLineRows, isMotcOperator } from '../lineReport.js';
import { getOfficialVersion } from '../versions.js';
import { ownsOperator } from '../permissions.js';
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
  { id: 'line', label: '路線營運月報：公路客運、市民小巴（業者名稱營運月報格式，可選民國年）', line: true },
];
/** 交通部市區汽車客運的表（業者別、路線別、駕駛員概況）只列市區客運、幸福巴士（公路客運不列，#51）。 */
const isMotcKind = (k) => !KINDS.find((x) => x.id === k)?.line;
const hasLine = (op) => Boolean(op?.lineRoutes?.length);

/** 縣府端預設只匯出已完成（#50）：其他狀態的月報當作沒有資料（在業者別、駕駛員概況以 0 列出並提醒）。 */
const onlyCompleted = (entries) => entries.map((e) => (e.report?.reviewState === 'completed' ? e : { ...e, report: null }));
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
  // 業者帳號匯出自己和底下的項目（太魯閣客運＋太魯閣客運（市民小巴），#52）
  const mine = own ? getOperators().filter((o) => ownsOperator(own.id, o.id)) : [];
  // 業者只看得到自己要填的表：公路客運只有路線營運月報；沒有市民小巴的業者沒有路線營運月報
  const kindList = KINDS.filter((k) => !own || mine.some(isMotcKind(k.id) ? isMotcOperator : hasLine));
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
        ${kindList.map((k, i) => `<div class="form-check"><input class="form-check-input ex-kind" type="checkbox" id="ex-k-${k.id}" value="${k.id}"${i === 0 ? ' checked' : ''}>
          <label class="form-check-label" for="ex-k-${k.id}">${esc(k.label)}</label></div>`).join('')}
      </fieldset>
      <div class="mb-3" id="ex-year-wrap" hidden><span class="form-label d-block">路線營運月報的「年」</span>
        <div class="form-check form-check-inline"><input class="form-check-input" type="radio" name="ex-year" id="ex-year-w" value="west" checked><label class="form-check-label" for="ex-year-w">西元年（例：2026）</label></div>
        <div class="form-check form-check-inline"><input class="form-check-input" type="radio" name="ex-year" id="ex-year-r" value="roc"><label class="form-check-label" for="ex-year-r">民國年（例：115）</label></div></div>
      ${own ? '' : `<div class="mb-3 form-check"><input class="form-check-input" type="checkbox" id="ex-pending">
        <label class="form-check-label" for="ex-pending">一併匯出檢核中、待更新的月份<span class="d-block small text-muted">預設只匯出已完成。檢核中、待更新的數字還沒檢核完，之後可能會改。</span></label></div>`}
      ${own ? '' : `<div class="mb-3" id="ex-op-wrap" hidden><label class="form-label" for="ex-operator">業者（路線別）</label>
        <select id="ex-operator" class="hb-select"><option value="">全部業者</option>${getOperators().filter(isMotcOperator).map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></div>`}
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
    $('#ex-year-wrap').hidden = !ks.includes('line');
    const n = ks.filter((k) => !isJan(k) || jan.length).length;
    const parts = [`${ms.length} 個月份（${ms[0]}${ms.length > 1 ? ` 至 ${ms.at(-1)}` : ''}）`];
    if (ks.some(isJan)) {
      parts.push(jan.length ? `駕駛員概況取自 ${jan.map((m) => `${m}（${driverRefRocYear(m)} 年底）`).join('、')}` : '區間內沒有 1 月，不會產生駕駛員概況');
    }
    parts.push(n ? `${n} 個 Excel（每個月份一張工作表）${n > 1 ? '，打包成一個 zip' : ''}` : '沒有可產生的檔案');
    parts.push(own || $('#ex-pending')?.checked ? '匯出已送出的月報（檢核中、待更新、已完成）' : '只匯出已完成的月報');
    if (ks.some(isMotcKind) && ks.includes('line')) parts.push('公路客運、市民小巴只在路線營運月報');
    $('#ex-hint').textContent = `${parts.join('；')}。`;
    $('#ex-go').disabled = !n;
  };
  el.querySelectorAll('.ex-kind').forEach((c) => c.addEventListener('change', sync));
  $('#ex-from').addEventListener('change', sync);
  $('#ex-to').addEventListener('change', sync);
  $('#ex-pending')?.addEventListener('change', sync);
  sync();

  const go = $('#ex-go');
  go.onclick = async () => {
    if (!window.ExcelJS) { toast('Excel 函式庫未載入（需要連線到網際網路）', 'danger'); return; }
    const ms = range();
    const ks = kinds();
    const routeOp = own?.id ?? ($('#ex-operator')?.value || undefined);
    const pendingToo = Boolean(own) || Boolean($('#ex-pending')?.checked);
    const lineRows = [];
    const roc = el.querySelector('input[name="ex-year"]:checked')?.value === 'roc';
    const lineMonths = [];
    go.disabled = true;
    $('#ex-result').innerHTML = '';
    try {
      const ExcelJS = window.ExcelJS;
      const today = getToday();
      const missing = [];
      const buffers = {};
      const buf = async (k) => { buffers[k] ??= await templateBuffer(k); return buffers[k]; };
      // 同一種表格的多個月份放在同一個 Excel，每個月一張工作表（#46）
      const parts = { operator: [], age: [], seniority: [] };
      const routeOpName = routeOp ? getOperator(routeOp)?.name : 'ALL';
      const routeWb = new ExcelJS.Workbook();
      const routeMonths = [];
      for (const ym of ms) {
        let all = exportEntries(ym);
        if (own) all = all.filter((e) => ownsOperator(own.id, e.operator.id));
        if (!pendingToo) all = onlyCompleted(all);
        // 路線營運月報：公路客運＋市民小巴，各月份依序接在同一張表
        if (ks.includes('line')) {
          const rows = buildLineRows(all.filter((e) => hasLine(e.operator) && isExportable(e.report, ym)).map((e) => ({ operator: e.operator, version: getOfficialVersion(e.report) })), ym, { roc });
          if (rows.length) { lineRows.push(...rows); lineMonths.push(ym); }
        }
        const entries = all.filter((e) => isMotcOperator(e.operator));
        let expected = expectedOperators(getOperators(), ym).filter(isMotcOperator);
        if (own) expected = expected.filter((o) => ownsOperator(own.id, o.id));
        const done = entries.filter((e) => isExportable(e.report, ym)).length;
        const lack = missingOperators(entries, ym, expected);
        if (done && lack.length && (ks.includes('operator') || (isDriverMonth(ym) && ks.some(isJan)))) {
          missing.push(`${ym}：${lack.map((o) => o.name).join('、')}`);
        }
        const roc = rocStatPeriod(ym);
        for (const k of ks) {
          if (k === 'line') continue;
          if (k === 'operator') {
            if (!done) continue;
            const res = await operatorWorkbook(ExcelJS, await buf('operator'), entries, ym, today, expected);
            parts.operator.push({ ym, wb: res.wb, sheets: [{ index: 0, name: roc }, { index: 1, name: `${roc}(續)` }] });
          } else if (k === 'route') {
            const res = routeWorkbook(ExcelJS, entries, ym, { operatorId: routeOp, sheetName: `${roc}_${routeOpName}`, wb: routeWb });
            if (res.count) routeMonths.push(ym);
          } else if (isDriverMonth(ym)) {
            if (!done) continue;
            const res = await driverWorkbook(ExcelJS, await buf(k), driverEntries(entries, ym, expected), k, ym, today);
            parts[k].push({ ym, wb: res.wb, sheets: [{ index: 0, name: `${driverRefRocYear(ym)}年底` }] });
          }
        }
      }
      const span = (list) => {
        const a = rocStatPeriod(list[0]);
        const b = rocStatPeriod(list.at(-1));
        return a === b ? a : `${a}-${b}`;
      };
      const suffix = own ? `_${own.name}` : '';
      const files = [];
      if (parts.operator.length) {
        files.push({ name: `${span(parts.operator.map((p) => p.ym))}_${TEMPLATES.operator.title}${suffix}.xlsx`, wb: combineWorkbooks(ExcelJS, parts.operator) });
      }
      if (routeMonths.length) {
        files.push({ name: `${span(routeMonths)}_花蓮縣市區汽車客運業營運概況(路線別)${routeOp ? `_${routeOpName}` : ''}.xlsx`, wb: routeWb });
      }
      if (lineRows.length) {
        const ym = (m) => `${roc ? Number(m.slice(0, 4)) - 1911 : m.slice(0, 4)}${m.slice(5)}`;
        const period = lineMonths.length > 1 ? `${ym(lineMonths[0])}-${ym(lineMonths.at(-1))}` : ym(lineMonths[0]);
        files.push({ name: `${own ? own.name : '公路客運及市民小巴'}營運月報_${period}.xlsx`, wb: lineWorkbook(window.ExcelJS, lineRows, { sheetName: period }).wb });
      }
      for (const k of ['age', 'seniority']) {
        if (!parts[k].length) continue;
        const years = parts[k].map((p) => driverRefRocYear(p.ym));
        const y = years.length > 1 ? `${years[0]}-${years.at(-1)}` : years[0];
        files.push({ name: `${y}年底_${TEMPLATES[k].title}${suffix}.xlsx`, wb: combineWorkbooks(ExcelJS, parts[k]) });
      }
      if (!files.length) { toast(pendingToo ? '選擇的月份沒有已送出的月報可匯出' : '選擇的月份沒有已完成的月報可匯出（可勾選一併匯出檢核中、待更新）', 'warning'); return; }
      const first = rocStatPeriod(ms[0]);
      const last = rocStatPeriod(ms.at(-1));
      const name = await saveFiles(files, `${first}${first === last ? '' : `-${last}`}_花蓮縣營運概況匯出${own ? `_${own.name}` : ''}.zip`);
      toast(`已匯出 ${name}`);
      if (missing.length) {
        // 應填報但還沒有已完成月報的業者，在業者別與駕駛員概況以 0 列出（#36）
        $('#ex-result').innerHTML = `<div class="hb-msg hb-msg-warn"><i class="bi bi-bell"></i><div class="hb-msg-body">已匯出。下列業者該月還沒有${pendingToo ? '已送出' : '已完成'}的月報，在業者別與駕駛員概況中數字以 0 列出：<ul class="mb-0">${missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>`;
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
