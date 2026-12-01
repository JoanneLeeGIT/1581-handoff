import test from 'node:test';
import assert from 'node:assert/strict';
import { LINE_COLS, LINE_HEADER, computeLine, lineRow, lineRoutesOf, buildLineRows, isMotcOperator, rocYearMonth } from '../js/lineReport.js';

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

test('一列 22 個值：民國年月、系統帶入、核定班次留空＝NULL', () => {
  const row = lineRow(op, op.lineRoutes[0], { reservedShifts: null, realShifts: 5, seats: 40, runningKm: 50, passengerKm: 100, revenue: 500 }, '2026-10');
  assert.equal(row.length, 22);
  assert.deepEqual(row.slice(0, 8), [115, 10, 'R1', '示範客運', '甲-乙', 10, '公路客運', 'NULL']);
  assert.equal(row[15], 2000);
  assert.deepEqual(rocYearMonth('2025-01'), { year: 114, month: 1 });
});

test('路線的起訖月份：2026-02 起才有的路線，之前的月份不列', () => {
  assert.deepEqual(lineRoutesOf(op, '2026-01').map((r) => r.routeName), ['R1']);
  assert.deepEqual(lineRoutesOf(op, '2026-02').map((r) => r.routeName), ['R1', 'R2']);
  assert.equal(buildLineRows([{ operator: op, version: { fields: { line: {} } } }], '2026-03').length, 2);
});

test('公路客運不列入交通部市區汽車客運的表（#51）', () => {
  assert.equal(isMotcOperator({ type: 'highway' }), false);
  assert.equal(isMotcOperator({ type: 'urban', lineRoutes: [{ kind: 'minibus' }] }), true);
  assert.equal(isMotcOperator({ type: 'happybus' }), true);
});
