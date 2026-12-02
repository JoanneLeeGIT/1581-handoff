import test from 'node:test';
import assert from 'node:assert/strict';
import { LINE_COLS, LINE_HEADER, computeLine, lineRow, lineRoutesOf, buildLineRows, isMotcOperator, rocYearMonth, parseLineRows } from '../js/lineReport.js';

const op = { id: 'x', name: '示範客運', type: 'highway', lineRoutes: [
  { routeName: 'R1', od: '甲-乙', mileage: 10, kind: 'highway' },
  { routeName: 'R2', od: '甲-丙', mileage: 20, kind: 'highway', activeFrom: '2026-02' },
] };

test('欄位同「業者名稱營運月報」的月報範例：22 欄、順序固定（#51）', () => {
  assert.equal(LINE_COLS.length, 22);
  assert.deepEqual(LINE_HEADER.slice(0, 4), ['年', '月', '路線名稱', '營運業者']);
  assert.deepEqual(LINE_HEADER.slice(-2), ['備註', '電子票證人數']);
});

test('系統計算：客座公里＝座位數×行駛里程、每公里乘客數＝延人公里÷行駛里程、每公里營收、運輸效率（四位）', () => {
  const c = computeLine({ seats: 7, runningKm: 2466.2, passengerKm: 319.1, revenue: 2007 });
  assert.equal(c.seatKm, 17263.4);
  assert.equal(c.paxPerKm, 0.13);
  assert.equal(c.revPerKm, 0.81);
  assert.equal(c.efficiency, 0.0185);
  assert.deepEqual(computeLine({ seats: 7, runningKm: 0, passengerKm: 0, revenue: 0 }), { seatKm: 0, paxPerKm: null, revPerKm: null, efficiency: null });
});

test('一列 22 個值：西元年月（匯出可選民國年，#55）、系統帶入、核定班次留空＝NULL', () => {
  const v = { reservedShifts: null, realShifts: 5, seats: 40, runningKm: 50, passengerKm: 100, revenue: 500 };
  const row = lineRow(op, op.lineRoutes[0], v, '2026-10');
  assert.equal(row.length, 22);
  assert.deepEqual(row.slice(0, 8), [2026, 10, 'R1', '示範客運', '甲-乙', 10, '公路客運', 'NULL']);
  assert.deepEqual(lineRow(op, op.lineRoutes[0], v, '2026-10', { roc: true }).slice(0, 2), [115, 10]);
  const mb = { name: '太魯閣客運（市民小巴）', lineOperatorName: '太魯閣客運', type: 'minibus' };
  assert.equal(lineRow(mb, { routeName: '市民小巴5', od: 'x', mileage: 1, kind: 'minibus' }, {}, '2026-10')[3], '太魯閣客運', '營運業者欄寫業者名稱');
  assert.equal(row[15], 2000);
  assert.deepEqual(rocYearMonth('2025-01'), { year: 114, month: 1 });
});

test('路線的起訖月份：2026-02 起才有的路線，之前的月份不列', () => {
  assert.deepEqual(lineRoutesOf(op, '2026-01').map((r) => r.routeName), ['R1']);
  assert.deepEqual(lineRoutesOf(op, '2026-02').map((r) => r.routeName), ['R1', 'R2']);
  assert.equal(buildLineRows([{ operator: op, version: { fields: { line: {} } } }], '2026-03').length, 2);
});

test('公路客運（#51）、市民小巴（#52）不列入交通部市區汽車客運的表', () => {
  assert.equal(isMotcOperator({ type: 'highway' }), false);
  assert.equal(isMotcOperator({ type: 'minibus' }), false);
  assert.equal(isMotcOperator({ type: 'urban' }), true);
  assert.equal(isMotcOperator({ type: 'happybus' }), true);
});

test('依範例檔匯入 Excel（#54）：中文或英文表頭、西元或民國年、路線名稱對應；只讀業者填的欄位', () => {
  const head = LINE_HEADER;
  const row = (y, name, shifts) => [y, 3, name, '示範客運', '甲-乙', 10, '公路客運', 'NULL', shifts, '甲類大客車', 40, 5, '1,200.5', 3000, 9000.25, 99999, 45000, 1, 1, 1, '', ''];
  const r = parseLineRows([['說明列'], head, row(2026, 'R1', 100), row(115, 'R2', 50), row(2026, 'R9', 1), row(2025, 'R1', 7)], op, '2026-03');
  assert.deepEqual(r.matched, ['R1', 'R2']);
  assert.equal(r.values.R1.realShifts, 100);
  assert.equal(r.values.R1.reservedShifts, null, 'NULL → 空白');
  assert.equal(r.values.R1.runningKm, 1200.5, '千分位逗號');
  assert.equal(r.values.R1.carType, '甲類大客車');
  assert.equal('seatKm' in r.values.R1, false, '系統計算欄不讀');
  assert.ok(r.warnings.some((w) => w.includes('R9')), '路線清單沒有的路線');
  assert.ok(r.warnings.some((w) => w.includes('2025/3')), '其他月份略過');
  const en = parseLineRows([LINE_COLS.map((c) => c.en ?? c.label), row(2026, 'R1', 8)], op, '2026-03');
  assert.equal(en.values.R1.realShifts, 8, '英文欄位名稱也可以');
  assert.match(parseLineRows([['a', 'b']], op, '2026-01').warnings[0], /找不到表頭/);
});
