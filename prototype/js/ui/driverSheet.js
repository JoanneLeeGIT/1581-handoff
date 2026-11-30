// 駕駛員概況（FR-031）：每年一月的月報，接在「車輛情形及包車出租」下方。
// 兩張表照縣府編輯範本「駕駛員概況－按年齡及性別分」「－按年資及性別分」：業者一列（系統加總）＋男性、女性兩列（業者填）。
// 人數空白視為 0；有人數的性別才要填平均年齡／年資，沒有人數時鎖定。規則在 ../drivers.js。
import {
  DRIVER_DIMS, DIM_KEYS, SEXES, SEX_LABEL, bandLabels, operatorRows, checkDrivers, driverRefRocYear, sexTotal,
} from '../drivers.js';
import { parseCell } from '../reportLayout.js';
import { esc, fmtNum } from './common.js';

const anchorAttr = (path) => ` data-anchor="${esc(path)}"`;
const cellPath = (dim, sex, band) => `drivers.${dim}.${sex}.${band === 'avg' ? 'avg' : `counts.${band}`}`;

/** 留言位置名稱：例「駕駛員概況｜按年齡｜男性｜30-未滿35歲」。 */
export function driverAnchorLabel(path) {
  const [, dim, sex, kind, i] = path.split('.');
  const d = DRIVER_DIMS[dim];
  if (!d) return '駕駛員概況';
  const short = d.title.replace('及性別分', '');
  if (!sex) return `駕駛員概況｜${short}`;
  return `駕駛員概況｜${short}｜${SEX_LABEL[sex] ?? sex}｜${kind === 'avg' ? d.avgLabel : bandLabels(dim)[Number(i)] ?? ''}`;
}

const fmtAvg = (v) => (Number(v) ? (Math.round(Number(v) * 10) / 10).toFixed(1) : '-');

function head(dim) {
  const d = DRIVER_DIMS[dim];
  return `<thead><tr>
    <th scope="col" class="frz frz-a frz-last drv-corner"><span>${d.corner[0]}</span><span>${d.corner[1]}</span></th>
    <th scope="col">總計</th>
    ${bandLabels(dim).map((t) => `<th scope="col">${esc(t)}</th>`).join('')}
    <th scope="col">${d.avgLabel}<br><span class="is-unit">(${d.avgUnit})</span></th>
  </tr></thead>`;
}

function guideRow(dim) {
  const n = DRIVER_DIMS[dim].bands.length;
  const total = dim === 'age' ? '系統加總' : '同按年齡表的人數';
  const bandsNote = dim === 'seniority' ? '；各組合計要等於左邊的人數' : '';
  const avgNote = DRIVER_DIMS[dim].avgType === 'int' ? '整數' : '可有小數';
  return `<tr class="guide-row"><td class="is-guide frz frz-a frz-last">填寫說明</td><td class="is-guide">${total}</td>
    <td class="is-guide" colspan="${n}">業者填寫，整數（單位：人），空白視為 0${bandsNote}</td>
    <td class="is-guide">有人數才填，${avgNote}</td></tr>`;
}

function editCell(dim, sex, band, value, { row, col, prefilled }) {
  const isAvg = band === 'avg';
  const label = `駕駛員概況 ${DRIVER_DIMS[dim].title} ${SEX_LABEL[sex]} ${isAvg ? DRIVER_DIMS[dim].avgLabel : bandLabels(dim)[band]}`;
  const v = value === undefined || value === null || value === '' || Number(value) === 0 ? '' : value; // 0 顯示成空白（提示字 0）
  return `<td class="is-op num${prefilled && v !== '' ? ' is-filled' : ''}"${anchorAttr(cellPath(dim, sex, band))}><input class="hb-cellinput drv"
    data-dim="${dim}" data-sex="${sex}" data-band="${band}" data-type="${isAvg ? DRIVER_DIMS[dim].avgType : 'int'}" ${isAvg ? '' : 'data-required="false" placeholder="0"'}
    data-row="${row}" data-col="${col}" inputmode="${isAvg && DRIVER_DIMS[dim].avgType === 'dec' ? 'decimal' : 'numeric'}" autocomplete="off" aria-label="${esc(label)}" value="${esc(v)}"></td>`;
}

function viewCell(path, text, changed) {
  const diff = changed?.has(path);
  return `<td class="num ${diff ? 'is-diff' : ''}"${anchorAttr(path)}${diff ? ' title="與前一版不同"' : ''}>${text}</td>`;
}

function dimTable(dim, operator, drivers, { mode, changed }) {
  const prefilled = false;
  const n = DRIVER_DIMS[dim].bands.length;
  const rows = operatorRows(drivers, dim);
  const sexRow = (sex, row) => {
    const d = drivers?.[dim]?.[sex] ?? {};
    const cells = mode === 'edit'
      ? [...Array.from({ length: n }, (_, i) => editCell(dim, sex, i, d.counts?.[i], { row, col: i + 1, prefilled })),
        editCell(dim, sex, 'avg', d.avg, { row, col: n + 1, prefilled })]
      : [...rows[sex].counts.map((c, i) => viewCell(cellPath(dim, sex, i), fmtNum(c), changed)),
        viewCell(cellPath(dim, sex, 'avg'), fmtAvg(rows[sex].avg), changed)];
    return `<tr data-nav-row="${row}"><th scope="row" class="is-sys frz frz-a frz-last">${SEX_LABEL[sex]}</th>
      <td class="is-sys num" data-dtotal="${dim}.${sex}">${fmtNum(rows[sex].total)}</td>${cells.join('')}</tr>`;
  };
  return `<div class="hb-sheetwrap" tabindex="-1" role="region" aria-label="駕駛員概況${DRIVER_DIMS[dim].title}表格">
    <table class="hb-sheet sheet-drivers" data-dim="${dim}">
      <colgroup><col style="width:11rem"><col style="width:4.6rem">${Array.from({ length: n }, () => '<col style="width:5rem">').join('')}<col style="width:5.6rem"></colgroup>
      ${head(dim)}
      <tbody>
        ${guideRow(dim)}
        <tr class="is-total"><th scope="row" class="frz frz-a frz-last"${anchorAttr(`drivers.${dim}`)}>${esc(operator.name)}</th>
          <td class="num" data-dtotal="${dim}.all">${fmtNum(rows.all.total)}</td>
          ${rows.all.counts.map((c, i) => `<td class="num" data-dtotal="${dim}.all.${i}">${fmtNum(c)}</td>`).join('')}
          <td class="num" data-dtotal="${dim}.all.avg">${fmtAvg(rows.all.avg)}</td></tr>
        ${sexRow('male', 0)}${sexRow('female', 1)}
      </tbody>
    </table>
  </div>`;
}

/**
 * 駕駛員概況區塊。prefill＝{ drivers, rocYear }：今年還沒填時，提供「帶入去年數字」按鈕（不自動帶入，2026-11-27 確認 #34），
 * 帶入的格子標「已帶入」底色，可按「取消帶入」回到帶入前。
 */
export function driverSection(operator, fields, { mode, changed, yearMonth, prefill }) {
  const roc = driverRefRocYear(yearMonth);
  const drivers = fields?.drivers;
  const canPrefill = mode === 'edit' && !drivers && Boolean(prefill?.drivers);
  const notice = canPrefill
    ? `<div class="drv-prefill" id="drv-prefill" data-prefill="${esc(JSON.stringify(prefill.drivers))}" data-roc="${prefill.rocYear}" data-ref="${roc}">${prefillOffer(prefill.rocYear, roc)}</div>` : '';
  const sub = (dim) => `<h3 class="drv-subtitle">${DRIVER_DIMS[dim].title}<span class="rpt-meta">${esc(DRIVER_DIMS[dim].definition)}</span></h3>`;
  return `<section class="rpt-sec rpt-sec-drivers">
    <div class="rpt-sec-head">
      <h2 class="hb-subtitle">駕駛員概況<span class="rpt-meta">每年一月填報｜統計標準時間 ${roc} 年底（12 月 31 日）在職的市區汽車客運駕駛員</span></h2>
    </div>
    ${notice}
    ${DIM_KEYS.map((dim) => `${sub(dim)}${dimTable(dim, operator, drivers, { mode, changed })}`).join('')}
    ${mode === 'edit' ? '<div class="drv-check" id="drv-check" aria-live="polite"></div>' : ''}
  </section>`;
}

// ---------- 填報互動 ----------

const drvInputs = (root) => [...root.querySelectorAll('input.drv')];
const drvInput = (root, dim, sex, band) => root.querySelector(`input.drv[data-dim="${dim}"][data-sex="${sex}"][data-band="${band}"]`);

/** 從畫面讀出駕駛員概況。人數無法解析時當 0；平均值空白回傳 null（交給逐格檢查）。 */
export function readDrivers(root) {
  if (!root.querySelector('input.drv')) return undefined;
  const out = {};
  for (const dim of DIM_KEYS) {
    out[dim] = {};
    for (const s of SEXES) {
      const counts = DRIVER_DIMS[dim].bands.map((_, i) => {
        const p = parseCell('int', drvInput(root, dim, s, i)?.value, { required: false });
        return p.ok ? p.value : 0;
      });
      const raw = drvInput(root, dim, s, 'avg')?.value.trim() ?? '';
      const p = parseCell('dec', raw);
      out[dim][s] = { counts, avg: raw === '' ? null : p.ok ? p.value : null };
    }
  }
  return out;
}

/** 小計、合計即時更新；沒有人數的性別鎖定平均值；下方列出跨表檢查的問題。 */
export function recomputeDrivers(root) {
  const d = readDrivers(root);
  if (!d) return;
  for (const dim of DIM_KEYS) {
    const rows = operatorRows(d, dim);
    for (const s of SEXES) {
      const cell = root.querySelector(`[data-dtotal="${dim}.${s}"]`);
      const ageTotal = sexTotal(d, 'age', s);
      if (cell && dim === 'age') cell.textContent = fmtNum(rows[s].total);
      if (cell && dim === 'seniority') {
        // 年資表的性別人數沿用年齡表（同一批駕駛）；各組合計對不上時提示差幾人
        const gap = ageTotal - rows[s].total;
        cell.innerHTML = `${fmtNum(ageTotal)}${gap ? `<span class="drv-gap">${gap > 0 ? `尚差 ${gap} 人` : `多 ${-gap} 人`}</span>` : ''}`;
        cell.classList.toggle('is-warn', gap !== 0);
        cell.title = gap ? `按年齡表${SEX_LABEL[s]}共 ${ageTotal} 人，年資各組合計 ${rows[s].total} 人` : '';
      }
      const avg = drvInput(root, dim, s, 'avg');
      const td = avg?.closest('td');
      if (!avg) continue;
      const none = (dim === 'seniority' ? Math.max(rows[s].total, ageTotal) : rows[s].total) === 0;
      avg.readOnly = none;
      avg.placeholder = none ? '-' : '';
      if (none) { avg.value = ''; avg.tabIndex = -1; avg.classList.remove('is-invalid'); td.classList.remove('is-error', 'is-filled'); } else avg.removeAttribute('tabindex');
      td.classList.toggle('is-sys', none);
      td.title = none ? `沒有${SEX_LABEL[s]}駕駛，不用填${DRIVER_DIMS[dim].avgLabel}` : '';
    }
    const set = (k, t) => { const c = root.querySelector(`[data-dtotal="${dim}.all${k}"]`); if (c) c.textContent = t; };
    set('', fmtNum(rows.all.total));
    rows.all.counts.forEach((c, i) => set(`.${i}`, fmtNum(c)));
    set('.avg', fmtAvg(rows.all.avg));
  }
  const box = root.querySelector('#drv-check');
  if (box) {
    const issues = checkDrivers(d).filter((x) => !/^尚未填寫/.test(x.message));
    box.innerHTML = issues.length
      ? `<span class="rpt-status-note is-warn"><i class="bi bi-exclamation-triangle"></i>${issues.map((x) => esc(x.message)).join('；')}</span>` : '';
  }
}

/** 送出前：逐格檢查＋跨表檢查。回傳 { drivers, problems: [{ el, message }] }；沒有駕駛員區塊時 drivers 為 undefined。 */
export function collectDrivers(root, validateInput, { draft = false } = {}) {
  const d = readDrivers(root);
  if (!d) return { drivers: undefined, problems: [] };
  // 草稿：駕駛員概況一格都還沒填時不存，下次打開仍可「帶入去年數字」
  if (draft && !drvInputs(root).some((el) => !el.readOnly && el.value.trim() !== '')) return { drivers: undefined, problems: [] };
  const problems = [];
  for (const el of draft ? [] : drvInputs(root)) {
    if (el.readOnly) continue;
    const res = validateInput(el);
    if (!res.ok) problems.push({ el, message: `${el.getAttribute('aria-label')}：${res.error}` });
  }
  if (!draft && !problems.length) {
    for (const x of checkDrivers(d)) {
      const [, dim, s, kind, i] = x.path.split('.');
      const el = drvInput(root, dim, s, kind === 'avg' ? 'avg' : i);
      el?.classList.add('is-invalid');
      el?.closest('td')?.classList.add('is-error');
      problems.push({ el, message: `駕駛員概況：${x.message}` });
    }
  }
  const drivers = {};
  for (const dim of DIM_KEYS) {
    drivers[dim] = {};
    for (const s of SEXES) {
      const total = d[dim][s].counts.reduce((a, b) => a + b, 0);
      drivers[dim][s] = { counts: d[dim][s].counts, avg: total ? d[dim][s].avg ?? 0 : 0 };
    }
  }
  return { drivers, problems };
}

function prefillOffer(rocYear, ref) {
  return `<span class="rpt-status-note">去年（${rocYear} 年底）已填過駕駛員概況，可以帶入後再依 ${ref} 年底實際情形修改。</span>
    <button type="button" class="rpt-undo" data-act="fill"><i class="bi bi-box-arrow-in-down"></i>帶入去年數字</button>`;
}
function prefillDone(rocYear) {
  return `<span class="rpt-status-note is-filled"><i class="hb-sw is-filled"></i>已帶入去年（${rocYear} 年底）的數字。年齡與年資每年都會變，請逐格確認修改。</span>
    <button type="button" class="rpt-undo" data-act="undo"><i class="bi bi-arrow-counterclockwise"></i>取消帶入</button>`;
}

/** 「帶入去年數字」／「取消帶入」：取消時放回帶入前的值（帶入後又自己改過的格子不動）。 */
export function bindDriverInteractions(root, onChange) {
  const bar = root.querySelector('#drv-prefill');
  if (!bar) return;
  const prev = JSON.parse(bar.dataset.prefill);
  let log = [];
  bar.addEventListener('click', (e) => {
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (act === 'fill') {
      log = [];
      for (const el of drvInputs(root)) {
        const { dim, sex, band } = el.dataset;
        const src = prev?.[dim]?.[sex];
        const raw = band === 'avg' ? src?.avg : src?.counts?.[Number(band)];
        const next = Number(raw) ? String(band === 'avg' && DRIVER_DIMS[dim].avgType === 'int' ? Math.round(Number(raw)) : raw) : '';
        if (el.value === next) continue;
        log.push({ el, before: el.value, next });
        el.value = next;
        el.classList.remove('is-invalid');
        el.closest('td')?.classList.remove('is-error');
        el.closest('td')?.classList.toggle('is-filled', next !== '');
      }
      bar.innerHTML = prefillDone(bar.dataset.roc);
    } else if (act === 'undo') {
      for (const { el, before, next } of log) {
        if (el.value !== next) continue;
        el.value = before;
        el.classList.remove('is-invalid');
        el.closest('td')?.classList.remove('is-filled', 'is-error');
      }
      log = [];
      bar.innerHTML = prefillOffer(bar.dataset.roc, bar.dataset.ref);
    } else return;
    recomputeDrivers(root);
    onChange?.();
  });
}
