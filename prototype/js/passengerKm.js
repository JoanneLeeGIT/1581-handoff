// 延人公里規則（no DOM）。業者可自行填寫，或選一種推估公式由系統計算（2026-11-27 確認 #6）：
//   客運收入 ÷ 2.5
//   客運人數 × 月底營業里程 × 平均係數（0.5 短程村里巡迴／0.75 沿途接駁／1 點到點預約專車）
// 畫面上的公式名稱、選單與備註說明都從 FORMULAS 讀，要改公式只改這裡。

export const FORMULAS = {
  revenue: { label: '客運收入 ÷ 2.5', menu: '客運收入 ÷ 2.5', divisor: 2.5 },
  coef05: { label: '客運人數 × 月底營業里程 × 0.5', menu: '× 0.5　短程村里巡迴', coefficient: 0.5, note: '短程村里巡迴' },
  coef075: { label: '客運人數 × 月底營業里程 × 0.75', menu: '× 0.75　沿途接駁（市區／村里往返）', coefficient: 0.75, note: '沿途接駁（市區／村里往返）' },
  coef1: { label: '客運人數 × 月底營業里程 × 1', menu: '× 1　點到點預約專車', coefficient: 1, note: '點到點預約專車' },
};
export const FORMULA_KEYS = Object.keys(FORMULAS);
/** 舊資料（系統計算但沒有記錄公式）顯示用的公式。新填的月份不預設，要業者自己選（2026-11-30 確認 #40）。 */
export const DEFAULT_FORMULA = 'coef075';

/**
 * 某格目前的延人公里設定：'manual'／'computed'／'unset'（還沒選）。
 * 舊資料只有數字、沒有 passengerKmSource 時視為系統計算。
 */
export function kmSourceOf(vals) {
  if (vals?.passengerKmSource === 'manual' || vals?.passengerKmSource === 'computed') return vals.passengerKmSource;
  return typeof vals?.passengerKm === 'number' && vals.passengerKmSource === undefined ? 'computed' : 'unset';
}

/**
 * 從一份月報的 fields 取出各路線各組的延人公里設定（「跟上個月相同設定」用）：
 * { [routeNo]: { [group]: { source, formula } } }，沒選過的格子不列。
 */
export function kmSettingsOf(fields) {
  const out = {};
  for (const [routeNo, groups] of Object.entries(fields?.routes ?? {})) {
    for (const [g, vals] of Object.entries(groups ?? {})) {
      const source = kmSourceOf(vals);
      if (source === 'unset') continue;
      (out[routeNo] ??= {})[g] = { source, formula: source === 'computed' ? formulaOf(vals.passengerKmFormula) : null };
    }
  }
  return out;
}

/** 延人公里設定的簡短說明，例如「× 0.75　沿途接駁…」或「自行填寫」。 */
export const kmSettingLabel = (s) => (s.source === 'manual' ? '自行填寫' : FORMULAS[formulaOf(s.formula)].menu);

export const SOURCES = ['manual', 'computed'];

const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const isNonNeg = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** 公式代碼正規化：不認得的一律回預設。 */
export const formulaOf = (key) => (FORMULAS[key] ? key : DEFAULT_FORMULA);

/** 給人看的完整公式，例如「客運人數 × 月底營業里程 × 0.75（沿途接駁（市區／村里往返））」。 */
export function formulaText(key) {
  const f = FORMULAS[formulaOf(key)];
  return f.note ? `${f.label}（${f.note}）` : f.label;
}

/** @returns {{ok:true,value:number}|{ok:false,error:string}} */
export function computePassengerKm({ source, formula, passengers, revenue, monthEndMileage, manualValue } = {}) {
  if (!SOURCES.includes(source)) return { ok: false, error: `invalid source: ${source}` };
  if (source === 'manual') {
    return isNonNeg(manualValue) ? { ok: true, value: manualValue } : { ok: false, error: 'manual value must be a non-negative number' };
  }
  const f = FORMULAS[formulaOf(formula)];
  if (f.divisor) {
    if (!isNonNeg(revenue)) return { ok: false, error: 'revenue must be a non-negative number' };
    return { ok: true, value: round2(revenue / f.divisor) };
  }
  if (!isNonNeg(passengers)) return { ok: false, error: 'passengers must be a non-negative number' };
  if (!isNonNeg(monthEndMileage)) return { ok: false, error: 'monthEndMileage must be a non-negative number' };
  return { ok: true, value: round2(passengers * monthEndMileage * f.coefficient) };
}

// ---------- 備註欄的公式說明 ----------
// 選了系統計算後，路線備註會自動帶入「【延人公里】…」一段；改公式時換掉這一段，業者自己寫的文字不動。

const AUTO_RE = /\s*【延人公里】[^【]*$/;

/** 去掉備註裡系統帶入的延人公里說明。 */
export const stripKmNote = (note) => String(note ?? '').replace(AUTO_RE, '').trim();

/**
 * 依各組的來源與公式產生備註說明。groups＝[{ title, source, formula }]（只放可填的組別）；
 * 全部自行填寫時回傳空字串。兩組都有時加上組別名稱。
 */
export function kmNoteText(groups) {
  const parts = groups.filter((g) => g.source === 'computed')
    .map((g) => `${groups.length > 1 ? `${g.title}：` : ''}${formulaText(g.formula)}`);
  return parts.length ? `【延人公里】${parts.join('；')}` : '';
}

/** 把公式說明放到備註最後（取代舊的說明）。 */
export function withKmNote(note, groups) {
  const base = stripKmNote(note);
  const auto = kmNoteText(groups);
  return [base, auto].filter(Boolean).join(' ');
}

export function sumValues(values) {
  return round2(values.reduce((a, b) => a + b, 0));
}
