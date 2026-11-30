// 業者營運期間（純函式，no DOM）。2026-11-27 確認 #36：停駛的業者在停駛後不用再提送營運月報，之前的資料保留。
// operator.activeFrom／activeUntil＝開始／最後一個要提送月報的資料月份（'YYYY-MM'，沒寫＝不限）。

/** 這家業者在 yearMonth 要不要提送營運月報。 */
export const isActive = (op, yearMonth) =>
  Boolean(op) && (!op.activeFrom || yearMonth >= op.activeFrom) && (!op.activeUntil || yearMonth <= op.activeUntil);

/** 某月應提送營運月報的業者（依業者清單順序）。 */
export const expectedOperators = (operators, yearMonth) => (operators ?? []).filter((o) => isActive(o, yearMonth));

/**
 * 業者類別。公路客運、市民小巴也改用本模組提送（2026-11-27 確認 #24、2026-11-30 #47），月報欄位暫與市區客運相同。
 * order：路線別匯出的排序，市區客運先、幸福巴士其次（2026-11-30 確認 #48）；市民小巴、公路客運暫排在後面（待確認）。
 */
export const OPERATOR_TYPES = {
  urban: { label: '市區客運', order: 0 },
  happybus: { label: '幸福巴士', order: 1 },
  minibus: { label: '市民小巴', order: 2 },
  highway: { label: '公路客運', order: 3 },
};
export const typeOrder = (op) => OPERATOR_TYPES[op?.type]?.order ?? 9;
