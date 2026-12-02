// 路線營運月報的表格（公路客運整份月報、太魯閣客運的市民小巴表，#51）。填報（edit）與檢視（view）共用。
// 欄位定義在 ../lineReport.js；這裡只負責畫與讀值。樣式沿用報表式表格 table.hb-sheet。
import { LINE_COLS, LINE_COL, LINE_KIND, lineRoutesOf, lineSheetTitle, computeLine, westYearMonth, lineOperatorName, linePath, parseLineRows } from '../lineReport.js';
import { parseCell } from '../reportLayout.js';
import { esc, fmtNum, fmtInput } from './common.js';

const WIDTH = { routeName: 7, operatorName: 6.5, od: 9, carType: 8, note: 9 };
const colW = (c) => `${WIDTH[c.key] ?? (c.src === 'sys' ? 4.2 : 5.6)}rem`;
const fmtCalc = (v, key) => (v === null || v === undefined ? '' : key === 'efficiency' ? v.toFixed(4) : fmtNum(v));
const aria = (route, c) => `${route.routeName} ${c.label}`;

function inputCell(route, c, v, row, col) {
  const val = v?.[c.key];
  const text = c.type === 'text';
  return `<td class="is-op${text ? '' : ' num'}" data-anchor="${esc(linePath(route.routeName, c.key))}"><input class="hb-cellinput line" data-route="${esc(route.routeName)}" data-key="${c.key}"
    data-type="${c.type}" data-required="${c.optional || text ? 'false' : 'true'}" data-row="${row}" data-col="${col}" ${text ? '' : `inputmode="${c.type === 'int' ? 'numeric' : 'decimal'}"`} autocomplete="off"
    aria-label="${esc(aria(route, c))}" ${c.hint ? `title="${esc(c.hint)}"` : ''} value="${esc(val === null || val === undefined ? '' : text ? val : fmtInput(val))}"></td>`;
}

function viewCell(route, c, v, changed) {
  const val = v?.[c.key];
  const diff = changed?.has(linePath(route.routeName, c.key)) ? ' is-diff' : '';
  if (c.type === 'text') return `<td class="${diff}" data-anchor="${esc(linePath(route.routeName, c.key))}">${esc(val ?? '')}</td>`;
  const shown = val === null || val === undefined || val === '' ? (c.key === 'reservedShifts' ? '<span class="is-empty">NULL</span>' : '') : fmtNum(val);
  return `<td class="num${diff}" data-anchor="${esc(linePath(route.routeName, c.key))}">${shown}</td>`;
}

/** 路線營運月報表格。沒有路線時回傳空字串。 */
export function lineSection(operator, fields, { mode, changed, yearMonth }) {
  const routes = lineRoutesOf(operator, yearMonth);
  if (!routes.length) return '';
  const { year, month } = westYearMonth(yearMonth);
  const line = fields?.line ?? {};
  const head = `<tr>${LINE_COLS.map((c, i) => `<th scope="col" class="${c.src === 'sys' ? 'is-sys' : c.src === 'calc' ? 'is-calc' : 'is-op'}${i === 2 ? ' frz frz-a frz-last' : ''}"${c.hint ? ` title="${esc(c.hint)}"` : ''}>${esc(c.label)}</th>`).join('')}</tr>`;
  let col = 0;
  const colIndex = Object.fromEntries(LINE_COLS.filter((c) => c.src === 'op').map((c) => [c.key, (col += 1)]));
  const rows = routes.map((r, i) => {
    const v = line[r.routeName] ?? {};
    const calc = computeLine(v);
    const sys = { year, month, routeName: r.routeName, operatorName: lineOperatorName(operator), od: r.od, mileage: r.mileage, vehicleKind: LINE_KIND[r.kind] ?? '' };
    const cells = LINE_COLS.map((c) => {
      if (c.src === 'sys') {
        const frz = c.key === 'routeName' ? ' frz frz-a frz-last' : '';
        return `<td class="is-sys${c.type === 'dec' || typeof sys[c.key] === 'number' ? ' num' : ''}${frz}">${esc(c.type === 'dec' ? fmtNum(sys[c.key]) : String(sys[c.key] ?? ''))}</td>`;
      }
      if (c.src === 'calc') return `<td class="is-sys num" data-calc="${esc(r.routeName)}|${c.key}" title="${esc(`系統計算：${c.hint}`)}">${fmtCalc(calc[c.key], c.key)}</td>`;
      return mode === 'edit' ? inputCell(r, c, v, i, colIndex[c.key]) : viewCell(r, c, v, changed);
    }).join('');
    return `<tr data-nav-row="${i}" data-line="${esc(r.routeName)}">${cells}</tr>`;
  }).join('');
  const title = lineSheetTitle(operator);
  return `<section class="rpt-sec">
      <div class="rpt-sec-head"><h2 class="hb-subtitle">${esc(title)}<span class="rpt-meta">${year} 年 ${month} 月（業者名稱營運月報格式）</span></h2></div>
      ${mode === 'edit' ? `<div class="rpt-line-import"><button type="button" class="hb-btn" id="line-import"><i class="bi bi-file-earmark-arrow-up"></i>匯入 Excel（範例格式）</button>
        <input type="file" id="line-import-file" accept=".xlsx,.xls,.csv" hidden>
        <span class="hb-desc">可用「業者名稱營運月報」範例檔的格式匯入（中文或英文欄位名稱皆可，年可填西元年或民國年），匯入後仍可在畫面上修改再送出。</span></div>
        <div id="line-import-result" aria-live="polite"></div>` : ''}
      <p class="hb-desc rpt-line-desc">一條路線一列。客座公里、每公里乘客數、每公里營收、運輸效率由系統計算；核定發車班次未核定時留空（匯出為 NULL）。座位數有多種車輛時取平均，並於備註說明。</p>
      <div class="hb-sheetwrap" tabindex="-1" role="region" aria-label="${esc(title)}表格（可左右捲動）">
        <table class="hb-sheet sheet-line">
          <caption class="visually-hidden">${esc(operator.name)} ${esc(title)}</caption>
          <colgroup>${LINE_COLS.map((c) => `<col style="width:${colW(c)}">`).join('')}</colgroup>
          <thead>${head}</thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
}

/**
 * 「匯入 Excel」按鈕（#54）：讀第一個工作表，依路線名稱把業者填寫的欄位填進表格，再觸發 input 事件（重算、進度、未儲存提示）。
 */
export function bindLineImport(root, operator, yearMonth, { toast }) {
  const btn = root.querySelector('#line-import');
  const file = root.querySelector('#line-import-file');
  const out = root.querySelector('#line-import-result');
  if (!btn || !file) return;
  btn.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      if (!window.XLSX) throw new Error('Excel 函式庫未載入（需要連線到網際網路）');
      const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array', codepage: 65001 });
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false, raw: true });
      const res = parseLineRows(rows, operator, yearMonth);
      let n = 0;
      for (const [route, v] of Object.entries(res.values)) {
        for (const [key, val] of Object.entries(v)) {
          const el = root.querySelector(`input.line[data-route="${CSS.escape(route)}"][data-key="${key}"]`);
          if (!el) continue;
          el.value = val === null || val === undefined ? '' : LINE_COL[key].type === 'text' ? val : fmtInput(val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          n += 1;
        }
      }
      const ok = res.matched.length;
      out.innerHTML = `<div class="hb-msg ${res.warnings.length ? 'hb-msg-warn' : 'hb-msg-success'}"><i class="bi ${ok ? 'bi-check-circle' : 'bi-exclamation-triangle'}"></i><div class="hb-msg-body">`
        + `${ok ? `已從「${esc(f.name)}」匯入 ${ok} 條路線（${n} 格），請確認後再送出。` : `「${esc(f.name)}」沒有可匯入的資料。`}`
        + `${res.warnings.length ? `<ul class="mb-0">${res.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</div></div>`;
      if (ok) toast(`已匯入 ${ok} 條路線`);
    } catch (e) {
      out.innerHTML = `<div class="hb-msg hb-msg-warn"><i class="bi bi-exclamation-triangle"></i><div class="hb-msg-body">無法讀取「${esc(f.name)}」：${esc(e.message)}</div></div>`;
    }
  };
}

/** 依目前輸入重算系統計算欄。 */
export function recomputeLine(root) {
  root.querySelectorAll('tr[data-line]').forEach((tr) => {
    const v = {};
    tr.querySelectorAll('input.line').forEach((el) => {
      if (el.dataset.type === 'text') return;
      const p = parseCell(el.dataset.type, el.value, { required: false });
      v[el.dataset.key] = p.ok && el.value.trim() !== '' ? p.value : null;
    });
    const calc = computeLine(v);
    tr.querySelectorAll('[data-calc]').forEach((td) => { td.textContent = fmtCalc(calc[td.dataset.calc.split('|')[1]], td.dataset.calc.split('|')[1]); });
  });
}

/**
 * 讀路線月報：check(el, label) 由 collectFields 傳入（處理驗證或草稿）。文字欄不驗證；選填的數字欄留空＝null。
 * 回傳 { 路線名稱: { 欄位: 值 } }，沒有這張表時為 undefined。
 */
export function collectLine(root, check) {
  const els = [...root.querySelectorAll('input.line')];
  if (!els.length) return undefined;
  const out = {};
  for (const el of els) {
    const o = (out[el.dataset.route] ??= {});
    const c = LINE_COL[el.dataset.key];
    if (c.type === 'text') { o[c.key] = el.value.trim(); continue; }
    if (c.optional && el.value.trim() === '') { o[c.key] = null; continue; }
    o[c.key] = check(el, el.getAttribute('aria-label'));
  }
  return out;
}

/** 留言位置名稱：「路線 市民小巴5｜乘客數」。 */
export const lineAnchorLabel = (route, key) => `路線 ${route}｜${LINE_COL[key]?.label ?? key}`;
