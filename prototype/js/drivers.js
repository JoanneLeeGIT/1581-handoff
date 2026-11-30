// 駕駛員概況（年報）：每年一月的月報多填兩張表，對應縣府「花蓮縣市區汽車客運駕駛員概況」
// 按年齡及性別分（表號 20621-01-21-2）、按年資及性別分（表號 20621-01-22-2）。純函式，不碰 DOM。
// 統計標準時間是前一年底：例如 2027-01 的月報（2027/2/1–2/15 填報）填 2026 年（民國 115 年）底的人數。
// 資料存在月報 fields.drivers：{ age: { male: { counts: [...], avg }, female: {...} }, seniority: {...} }。

export const DRIVER_DIMS = {
  age: {
    title: '按年齡及性別分',
    tableNo: '20621-01-21-2',
    corner: ['年齡', '性別'],
    avgLabel: '平均年齡', avgUnit: '歲', unitLabel: '人、歲', avgType: 'int',
    // [下限, 上限)：上限 null＝以上
    bands: [[0, 25], [25, 30], [30, 35], [35, 40], [40, 45], [45, 50], [50, 55], [55, 60], [60, 65], [65, null]],
    bandLabel: (lo, hi) => (lo === 0 ? `未滿${hi}歲` : hi === null ? `${lo}歲以上` : `${lo}-未滿${hi}歲`),
    definition: '年齡：以戶籍登記所記載之出生年、月、日為準並以足歲計算。',
  },
  seniority: {
    title: '按年資及性別分',
    tableNo: '20621-01-22-2',
    corner: ['年資', '性別'],
    avgLabel: '平均年資', avgUnit: '年', unitLabel: '人、年', avgType: 'dec',
    bands: [[0, 5], [5, 10], [10, 15], [15, 20], [20, 25], [25, null]],
    bandLabel: (lo, hi) => (lo === 0 ? `未滿${hi}年` : hi === null ? `${lo}年以上` : `${lo}年-未滿${hi}年`),
    definition: '年資：指擔任市區汽車客運駕駛員之服務年數。',
  },
};
export const DIM_KEYS = ['age', 'seniority'];
export const SEXES = ['male', 'female'];
export const SEX_LABEL = { male: '男性', female: '女性' };

export const bandLabels = (dim) => DRIVER_DIMS[dim].bands.map(([lo, hi]) => DRIVER_DIMS[dim].bandLabel(lo, hi));

/** 只有一月的月報要填駕駛員概況。 */
export const isDriverMonth = (yearMonth) => /^\d{4}-01$/.test(yearMonth ?? '');

/** 統計標準時間（前一年底）的民國年。2027-01 → 115。 */
export const driverRefRocYear = (yearMonth) => Number(yearMonth.slice(0, 4)) - 1 - 1911;

/** 前一年的一月：帶入去年資料用。 */
export const previousDriverMonth = (yearMonth) => `${Number(yearMonth.slice(0, 4)) - 1}-01`;

export function emptyDrivers() {
  const dim = (k) => Object.fromEntries(SEXES.map((s) => [s, { counts: DRIVER_DIMS[k].bands.map(() => 0), avg: 0 }]));
  return { age: dim('age'), seniority: dim('seniority') };
}

const num = (v) => Number(v) || 0;
const sum = (a) => a.reduce((x, y) => x + num(y), 0);
const round1 = (x) => Math.round((x + Number.EPSILON) * 10) / 10;

/** 某性別的人數小計。 */
export const sexTotal = (drivers, dim, sex) => sum(drivers?.[dim]?.[sex]?.counts ?? []);

/**
 * 合計列（男＋女）：各組人數相加，平均值依人數加權（同原表公式：Σ(平均×人數)／總人數），取到小數一位。
 * parts＝[{ counts, avg }, ...]；回傳 { total, counts, avg }。
 */
export function combine(parts, bandCount) {
  const counts = Array.from({ length: bandCount }, (_, i) => sum(parts.map((p) => p?.counts?.[i])));
  const total = sum(counts);
  const weighted = parts.reduce((x, p) => x + num(p?.avg) * sum(p?.counts ?? []), 0);
  return { total, counts, avg: total ? round1(weighted / total) : 0 };
}

/** 一家業者某一張表的三列：合計、男性、女性。 */
export function operatorRows(drivers, dim) {
  const n = DRIVER_DIMS[dim].bands.length;
  const of = (s) => {
    const d = drivers?.[dim]?.[s] ?? { counts: [], avg: 0 };
    const counts = Array.from({ length: n }, (_, i) => num(d.counts?.[i]));
    return { total: sum(counts), counts, avg: sum(counts) ? num(d.avg) : 0 };
  };
  const male = of('male');
  const female = of('female');
  return { all: combine([male, female], n), male, female };
}

/**
 * 跨表檢查（逐格型別檢查另由畫面做：平均年齡須為整數、平均年資可有小數）。回傳 [{ path, message }]，path 指向要標紅的格子。
 * 1. 同一性別在年齡表與年資表的人數必須相同（同一批駕駛；畫面上年資表的性別人數直接沿用年齡表）。
 * 2. 沒有人數時平均值必須是 0（畫面上會鎖定）。
 * 平均值不檢查是否落在組別範圍內（2026-11-27 確認 #33）。
 */
export function checkDrivers(drivers) {
  const issues = [];
  if (!SEXES.some((s) => sexTotal(drivers, 'age', s) || sexTotal(drivers, 'seniority', s))) {
    return [{ path: 'drivers.age.male.counts.0', message: '尚未填寫駕駛人數（年報統計標準時間當天在職的駕駛員）' }];
  }
  for (const s of SEXES) {
    const a = sexTotal(drivers, 'age', s);
    const b = sexTotal(drivers, 'seniority', s);
    if (a !== b) {
      issues.push({ path: `drivers.seniority.${s}.counts.0`, message: `${SEX_LABEL[s]}人數不一致：按年齡 ${a} 人、按年資 ${b} 人，兩張表應為同一批駕駛` });
    }
  }
  for (const dim of DIM_KEYS) {
    const { avgLabel } = DRIVER_DIMS[dim];
    for (const s of SEXES) {
      if (!sexTotal(drivers, dim, s) && num(drivers?.[dim]?.[s]?.avg) !== 0) {
        issues.push({ path: `drivers.${dim}.${s}.avg`, message: `${SEX_LABEL[s]}沒有駕駛，${avgLabel}應為 0` });
      }
    }
  }
  return issues;
}

// ---------- 匯出（交通部年報格式） ----------

const LABEL = { all: '總　計', male: '男　性', female: '女　性' };
const rowOf = (label, r) => [label, r.total, ...r.counts, r.avg];

/**
 * 全縣駕駛員概況表的資料列：總計、男性、女性三列，接著每家業者三列（業者名稱、男性、女性）。
 * entries＝[{ operator, drivers }]（只放已完成月報的正式版本）。每列＝[A 欄標題, 總計, ...各組, 平均]。
 * operatorRowIdx：哪幾列是業者名稱列（匯出時靠左對齊）。
 */
export function buildDriverRows(entries, dim) {
  const n = DRIVER_DIMS[dim].bands.length;
  const per = entries.map((e) => ({ name: e.operator.name, r: operatorRows(e.drivers, dim) }));
  const male = combine(per.map((p) => p.r.male), n);
  const female = combine(per.map((p) => p.r.female), n);
  const all = combine([male, female], n);
  const rows = [rowOf(LABEL.all, all), rowOf(LABEL.male, male), rowOf(LABEL.female, female)];
  const operatorRowIdx = [];
  for (const p of per) {
    operatorRowIdx.push(rows.length);
    rows.push(rowOf(p.name, p.r.all), rowOf(LABEL.male, p.r.male), rowOf(LABEL.female, p.r.female));
  }
  return { rows, operatorRowIdx };
}
