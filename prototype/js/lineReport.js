// 路線營運月報（純資料與純函式，no DOM）。2026-11-30 確認 #51：
//   公路客運不列入交通部「市區汽車客運業營運概況」，改用「業者名稱營運月報」格式（上傳檔案說明及範例）；
//   市民小巴由太魯閣客運營運，在太魯閣客運的填報畫面多一張同格式的表（路線清單依太魯閣客運市民小巴營運月報）。
// 一條路線一列，共 22 欄，欄位順序同範例檔的「月報範例」工作表。

/**
 * src：sys＝系統帶入（路線主檔）、op＝業者填寫、calc＝系統計算。type：int／dec／text。
 * optional：可以不填（核定發車班次未核定時留空＝NULL；備註；電子票證人數）。
 */
export const LINE_COLS = [
  { key: 'year', label: '年', src: 'sys' },
  { key: 'month', label: '月', src: 'sys' },
  { key: 'routeName', label: '路線名稱', src: 'sys' },
  { key: 'operatorName', label: '營運業者', src: 'sys' },
  { key: 'od', label: '路線起迄', src: 'sys' },
  { key: 'mileage', label: '路線里程', src: 'sys', type: 'dec' },
  { key: 'vehicleKind', label: '運具種類', src: 'sys' },
  { key: 'reservedShifts', label: '核定發車班次', src: 'op', type: 'int', optional: true, hint: '未核定可留空（NULL）' },
  { key: 'realShifts', label: '實際發車班次', src: 'op', type: 'int' },
  { key: 'carType', label: '車種', src: 'op', type: 'text', hint: '例：甲類純電動大客車' },
  { key: 'seats', label: '座位數', src: 'op', type: 'int', hint: '多種車輛取平均（四捨五入）' },
  { key: 'cars', label: '車輛數', src: 'op', type: 'int' },
  { key: 'runningKm', label: '行駛里程', src: 'op', type: 'dec' },
  { key: 'passengers', label: '乘客數', src: 'op', type: 'int', hint: '搭乘人次' },
  { key: 'passengerKm', label: '延人公里', src: 'op', type: 'dec', hint: '所有人搭乘公里數相加' },
  { key: 'seatKm', label: '客座公里', src: 'calc', type: 'dec', hint: '座位數 × 行駛里程' },
  { key: 'revenue', label: '營運收入', src: 'op', type: 'dec', hint: '所有票收相加' },
  { key: 'paxPerKm', label: '每公里乘客數', src: 'calc', type: 'dec', hint: '延人公里 ÷ 行駛里程' },
  { key: 'revPerKm', label: '每公里營收', src: 'calc', type: 'dec', hint: '營運收入 ÷ 行駛里程' },
  { key: 'efficiency', label: '運輸效率', src: 'calc', type: 'dec', hint: '延人公里 ÷ 客座公里（小數四位）' },
  { key: 'note', label: '備註', src: 'op', type: 'text', optional: true },
  { key: 'eTicketPassengers', label: '電子票證人數', src: 'op', type: 'int', optional: true },
];
export const LINE_HEADER = LINE_COLS.map((c) => c.label);
export const LINE_INPUT_KEYS = LINE_COLS.filter((c) => c.src === 'op').map((c) => c.key);
export const LINE_COL = Object.fromEntries(LINE_COLS.map((c) => [c.key, c]));

/** 路線的運具種類。 */
export const LINE_KIND = { minibus: '市民小巴', highway: '公路客運' };

/** 表格標題：公路客運＝整份月報；太魯閣客運＝多一張市民小巴的表。 */
export const lineSheetTitle = (operator) => (operator.type === 'highway' ? '公路客運營運月報' : '市民小巴營運月報');

/** 這家業者要不要填交通部市區汽車客運的表（路線別、車輛情形、駕駛員概況）：公路客運不用（#51）。 */
export const isMotcOperator = (op) => Boolean(op) && op.type !== 'highway';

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

/** 'YYYY-MM' → 民國年、月（範例檔說明「年月請以民國年填寫」）。 */
export const rocYearMonth = (ym) => ({ year: Number(ym.slice(0, 4)) - 1911, month: Number(ym.slice(5, 7)) });

/** 一列的 22 個值（匯出用）。v：fields.line[路線名稱]。 */
export function lineRow(operator, route, v, yearMonth) {
  const { year, month } = rocYearMonth(yearMonth);
  const c = computeLine(v);
  const sys = { year, month, routeName: route.routeName, operatorName: operator.name, od: route.od, mileage: route.mileage, vehicleKind: LINE_KIND[route.kind] ?? '' };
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
export function buildLineRows(done, yearMonth) {
  return done.flatMap(({ operator, version }) => lineRoutesOf(operator, yearMonth)
    .map((route) => lineRow(operator, route, version?.fields?.line?.[route.routeName], yearMonth)));
}

/** 檢視時的差異路徑：line.<路線名稱>.<欄位>。 */
export const linePath = (route, key) => `line.${route}.${key}`;
