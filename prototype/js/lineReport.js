// 路線營運月報（純資料與純函式，no DOM）。2026-11-30 確認 #51：
//   公路客運不列入交通部「市區汽車客運業營運概況」，改用「業者名稱營運月報」格式（上傳檔案說明及範例）；
//   市民小巴由太魯閣客運營運，路線清單依太魯閣客運市民小巴營運月報。
// 2026-12-02 確認：市民小巴獨立一項「太魯閣客運（市民小巴）」，填法同公路客運（#52）；可依範例檔匯入 Excel（#54）；
//   系統內一律用西元年；匯出的路線營運月報也用西元年（2026-12-04，不再提供民國年選項）。
// 一條路線一列，共 22 欄，欄位順序同範例檔的「月報範例」工作表。

/**
 * src：sys＝系統帶入（路線主檔）、op＝業者填寫、calc＝系統計算。type：int／dec／text。
 * optional：可以不填（核定發車班次未核定時留空＝NULL；備註；電子票證人數）。
 */
export const LINE_COLS = [
  { key: 'year', label: '年', src: 'sys', en: 'YEAR' },
  { key: 'month', label: '月', src: 'sys', en: 'MONTH' },
  { key: 'routeName', label: '路線名稱', src: 'sys', en: 'ROUTE_NAME' },
  { key: 'operatorName', label: '營運業者', src: 'sys', en: 'OPERATOR_NAME' },
  { key: 'od', label: '路線起迄', src: 'sys', en: 'ROUTE_OD' },
  { key: 'mileage', label: '路線里程', src: 'sys', type: 'dec', en: 'OPERATOR_MILE', alias: ['營運里程'] },
  { key: 'vehicleKind', label: '運具種類', src: 'sys', en: 'BUS_CHARACTERISTIC' },
  { key: 'reservedShifts', label: '核定發車班次', src: 'op', type: 'int', optional: true, hint: '未核定可留空（NULL）', en: 'RESERVED_NUMBER_OF_SHIFT', alias: ['核定班次數'] },
  { key: 'realShifts', label: '實際發車班次', src: 'op', type: 'int', en: 'REAL_NUMBER_OF_SHIFT', alias: ['實際班次數'] },
  { key: 'carType', label: '車種', src: 'op', type: 'text', hint: '例：甲類純電動大客車', en: 'CAR_TYPE' },
  { key: 'seats', label: '座位數', src: 'op', type: 'int', hint: '多種車輛取平均（四捨五入）', en: 'NUMBER_OF_SIT' },
  { key: 'cars', label: '車輛數', src: 'op', type: 'int', en: 'NUMBER_OF_CAR' },
  { key: 'runningKm', label: '行駛里程', src: 'op', type: 'dec', en: 'OPERATOR_RUNNING_MILE' },
  { key: 'passengers', label: '乘客數', src: 'op', type: 'int', hint: '搭乘人次', en: 'NUMBER_OF_PASSENGER' },
  { key: 'passengerKm', label: '延人公里', src: 'op', type: 'dec', hint: '所有人搭乘公里數相加', en: 'PASSENGERMILE' },
  { key: 'seatKm', label: '客座公里', src: 'calc', type: 'dec', hint: '座位數 × 行駛里程', en: 'SITMILE' },
  { key: 'revenue', label: '營運收入', src: 'op', type: 'dec', hint: '所有票收相加', en: 'OPERATION_REVENUE' },
  { key: 'paxPerKm', label: '每公里乘客數', src: 'calc', type: 'dec', hint: '延人公里 ÷ 行駛里程', en: 'PASSENGER_PER_MILE' },
  { key: 'revPerKm', label: '每公里營收', src: 'calc', type: 'dec', hint: '營運收入 ÷ 行駛里程', en: 'REVENUE_PER_MILE' },
  { key: 'efficiency', label: '運輸效率', src: 'calc', type: 'dec', hint: '延人公里 ÷ 客座公里（小數四位）', en: 'EFFECTIVE_OF_TRANSPORTATION' },
  { key: 'note', label: '備註', src: 'op', type: 'text', optional: true, en: 'NOTE' },
  { key: 'eTicketPassengers', label: '電子票證人數', src: 'op', type: 'int', optional: true },
];
export const LINE_HEADER = LINE_COLS.map((c) => c.label);
export const LINE_INPUT_KEYS = LINE_COLS.filter((c) => c.src === 'op').map((c) => c.key);
export const LINE_COL = Object.fromEntries(LINE_COLS.map((c) => [c.key, c]));

/** 路線的運具種類。 */
export const LINE_KIND = { minibus: '市民小巴', highway: '公路客運' };

/** 表格標題。 */
export const lineSheetTitle = (operator) => (operator.type === 'highway' ? '公路客運營運月報' : '市民小巴營運月報');

/** 這家業者（或項目）要不要填交通部市區汽車客運的表（路線別、車輛情形、駕駛員概況）：公路客運（#51）、市民小巴（#52）不用。 */
export const isMotcOperator = (op) => Boolean(op) && op.type !== 'highway' && op.type !== 'minibus';

/** 匯出「營運業者」欄的名稱：市民小巴項目寫營運業者（太魯閣客運），不寫項目名稱。 */
export const lineOperatorName = (operator) => operator.lineOperatorName ?? operator.name;

/** 該月要填的路線月報路線（路線的 activeFrom／activeUntil，例如 2026-02 起才有的市民小巴 8）。 */
export const lineRoutesOf = (operator, yearMonth) => (operator?.lineRoutes ?? [])
  .filter((r) => (!r.activeFrom || yearMonth >= r.activeFrom) && (!r.activeUntil || yearMonth <= r.activeUntil));

const round = (x, d) => { const f = 10 ** d; return Math.round((x + Number.EPSILON) * f) / f; };
const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** 系統計算的四欄；分母是 0 或沒填時為 null（留空，同範例檔說明）。 */
export function computeLine(v) {
  const seats = n(v?.seats);
  const km = n(v?.runningKm);
  const pkm = n(v?.passengerKm);
  const rev = n(v?.revenue);
  const seatKm = seats !== null && km !== null ? round(seats * km, 2) : null;
  return {
    seatKm,
    paxPerKm: pkm !== null && km ? round(pkm / km, 2) : null,
    revPerKm: rev !== null && km ? round(rev / km, 2) : null,
    efficiency: pkm !== null && seatKm ? round(pkm / seatKm, 4) : null,
  };
}

/** 'YYYY-MM' → 民國年、月（匯出時選「民國年」用）。 */
export const rocYearMonth = (ym) => ({ year: Number(ym.slice(0, 4)) - 1911, month: Number(ym.slice(5, 7)) });

/** 'YYYY-MM' → 西元年、月（系統內統一用西元年，#55）。 */
export const westYearMonth = (ym) => ({ year: Number(ym.slice(0, 4)), month: Number(ym.slice(5, 7)) });

/** 一列的 22 個值（匯出用）。v：fields.line[路線名稱]。roc：年用民國年（保留給匯入判斷用；匯出一律西元年，2026-12-04）。 */
export function lineRow(operator, route, v, yearMonth, { roc = false } = {}) {
  const { year, month } = (roc ? rocYearMonth : westYearMonth)(yearMonth);
  const c = computeLine(v);
  const sys = { year, month, routeName: route.routeName, operatorName: lineOperatorName(operator), od: route.od, mileage: route.mileage, vehicleKind: LINE_KIND[route.kind] ?? '' };
  return LINE_COLS.map((col) => {
    if (col.src === 'sys') return sys[col.key];
    if (col.src === 'calc') return c[col.key];
    const val = v?.[col.key];
    if (col.key === 'reservedShifts' && (val === null || val === undefined || val === '')) return 'NULL';
    return val ?? (col.type === 'text' ? '' : null);
  });
}

/**
 * 路線營運月報匯出列：entries＝[{ operator, version }]（已篩過可匯出的月報），依業者清單順序、路線清單順序。
 * 公路客運與太魯閣客運的市民小巴放在同一份（格式相同）。
 */
export function buildLineRows(done, yearMonth, opts = {}) {
  return done.flatMap(({ operator, version }) => lineRoutesOf(operator, yearMonth)
    .map((route) => lineRow(operator, route, version?.fields?.line?.[route.routeName], yearMonth, opts)));
}

const norm = (h) => String(h ?? '').replace(/\s/g, '').toUpperCase();
const HEAD_KEY = new Map(LINE_COLS.flatMap((c) => [c.label, c.en, ...(c.alias ?? [])].filter(Boolean).map((h) => [norm(h), c.key])));
const cellText = (v) => (v === null || v === undefined ? '' : String(v).trim());

/**
 * 依範例檔匯入（#54）：rows＝工作表的二維陣列（SheetJS sheet_to_json header:1）。
 * 表頭可用中文欄名或英文欄位名稱；年可以是西元年或民國年，要和這份月報的月份相同；路線依路線名稱對到路線清單。
 * 只讀業者填寫的欄位（系統帶入、系統計算的不讀）。回傳 { values: { 路線名稱: { 欄位: 值 } }, matched, warnings }。
 */
export function parseLineRows(rows, operator, yearMonth) {
  const warnings = [];
  const hi = (rows ?? []).findIndex((r) => (r ?? []).some((c) => HEAD_KEY.get(norm(c)) === 'routeName'));
  if (hi < 0) return { values: {}, matched: [], warnings: ['找不到表頭（要有「路線名稱」或 ROUTE_NAME 欄），請用範例檔的格式。'] };
  const cols = rows[hi].map((c) => HEAD_KEY.get(norm(c)) ?? null);
  const missing = LINE_COLS.filter((c) => c.src === 'op' && !c.optional && !cols.includes(c.key)).map((c) => c.label);
  if (missing.length) warnings.push(`檔案缺少欄位：${missing.join('、')}，請在畫面上補填。`);
  const { year, month } = westYearMonth(yearMonth);
  const routes = new Set(lineRoutesOf(operator, yearMonth).map((r) => r.routeName));
  const values = {};
  const otherMonth = new Set();
  const unknown = new Set();
  for (const r of rows.slice(hi + 1)) {
    const get = (key) => { const i = cols.indexOf(key); return i < 0 ? undefined : r?.[i]; };
    const name = cellText(get('routeName'));
    if (!name) continue;
    const y = cellText(get('year'));
    if (y !== '' && !((Number(y) === year || Number(y) === year - 1911) && Number(get('month')) === month)) { otherMonth.add(`${y}/${cellText(get('month'))}`); continue; }
    if (!routes.has(name)) { unknown.add(name); continue; }
    const v = {};
    for (const c of LINE_COLS.filter((x) => x.src === 'op' && cols.includes(x.key))) {
      const t = cellText(get(c.key));
      if (c.type === 'text') { v[c.key] = t; continue; }
      if (t === '' || t.toUpperCase() === 'NULL') { v[c.key] = null; continue; }
      const num = Number(t.replace(/,/g, ''));
      if (Number.isFinite(num)) v[c.key] = c.type === 'int' ? Math.round(num) : num;
      else { v[c.key] = null; warnings.push(`${name} 的「${c.label}」不是數字（${t}），請在畫面上補填。`); }
    }
    values[name] = v;
  }
  if (otherMonth.size) warnings.push(`已略過其他月份的資料列（${[...otherMonth].join('、')}）；這份月報是 ${year} 年 ${month} 月。`);
  if (unknown.size) warnings.push(`路線清單裡沒有：${[...unknown].join('、')}，已略過（路線有異動請洽縣府）。`);
  const notFound = [...routes].filter((k) => !values[k]);
  if (notFound.length && Object.keys(values).length) warnings.push(`檔案裡沒有：${notFound.join('、')}，請在畫面上填寫。`);
  return { values, matched: Object.keys(values), warnings };
}

/** 檢視時的差異路徑：line.<路線名稱>.<欄位>。 */
export const linePath = (route, key) => `line.${route}.${key}`;
