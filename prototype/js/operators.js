// 業者營運期間（純函式，no DOM）。2026-11-27 確認 #36：停駛的業者在停駛後不用再提送營運月報，之前的資料保留。
// operator.activeFrom／activeUntil＝開始／最後一個要提送月報的資料月份（'YYYY-MM'，沒寫＝不限）。

/** 這家業者在 yearMonth 要不要提送營運月報。 */
export const isActive = (op, yearMonth) =>
  Boolean(op) && (!op.activeFrom || yearMonth >= op.activeFrom) && (!op.activeUntil || yearMonth <= op.activeUntil);

/** 某月應提送營運月報的業者（依業者清單順序）。 */
export const expectedOperators = (operators, yearMonth) => (operators ?? []).filter((o) => isActive(o, yearMonth));
