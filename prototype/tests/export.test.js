import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOperatorSheets, buildRouteSheet, isExportable, missingOperators } from '../js/export.js';
import { isActive, expectedOperators } from '../js/operators.js';
import { zeroGroup } from '../js/serviceMode.js';

// All data below is invented for the test (constitution principle I).
const g = (o) => ({ ...zeroGroup(), ...o });
const veh = (t, b, m) => ({ total: t, bus: b, minibus: m, electric: 1, accessible: 2, lowFloor: 2, vehicleDays: 30, diesel: 100, gasoline: 0, lpg: 0 });

const opA = {
  id: 'a', name: '甲客運', type: 'urban',
  routes: [
    { routeNo: 'A1', origin: 'x', destination: 'y', monthEndMileage: 10, serviceModes: 'fixed', attrs: { freeFare: 0, ruralToUrban: 0, happyBus: 0, happyTaxi: 0, taiwanTrip: 0 } },
    { routeNo: 'A2', origin: 'x', destination: 'z', monthEndMileage: 20.5, serviceModes: 'fixed', attrs: { freeFare: 0, ruralToUrban: 0, happyBus: 0, happyTaxi: 0, taiwanTrip: 1 } },
  ],
  vehicles: veh(5, 4, 1),
};
const opB = {
  id: 'b', name: '乙公所', type: 'happybus', happybusVersion: '1.0',
  routes: [
    { routeNo: 'B1', origin: 'p', destination: 'q', monthEndMileage: 5, serviceModes: 'both', attrs: { freeFare: 0, ruralToUrban: 0, happyBus: 1, happyTaxi: 0, taiwanTrip: 0 } },
    { routeNo: 'B2', origin: 'p', destination: 'r', monthEndMileage: 7, serviceModes: 'reserved', attrs: { freeFare: 0, ruralToUrban: 0, happyBus: 1, happyTaxi: 0, taiwanTrip: 0 } },
  ],
  vehicles: veh(3, 0, 3),
};
const opC = { ...opA, id: 'c', name: '丙客運' };

const fieldsA = {
  routes: {
    A1: { fixed: g({ avgSeats: 20, trips: 100, lowFloorTrips: 10, emptyTrips: 1, operatingKm: 1000.5, passengers: 500, passengerKm: 1750, revenue: 9000, eTicketPassengers: 400, eTicketRevenue: 7000 }), reserved: g({ passengers: 999 }) },
    A2: { fixed: g({ avgSeats: 30, trips: 50, lowFloorTrips: 5, emptyTrips: 0, operatingKm: 400, passengers: 200, passengerKm: 1435, revenue: 3000, eTicketPassengers: 100, eTicketRevenue: 2000 }) },
  },
  vehicleDays: 25,
  fuel: { diesel: 1234.5, gasoline: 10, lpg: 0 },
  charter: { passengers: 7, vehicleDays: 2 },
};
const fieldsB = {
  routes: {
    B1: {
      fixed: g({ avgSeats: 9, trips: 20, lowFloorTrips: 0, emptyTrips: 2, operatingKm: 100, passengers: 30, passengerKm: 52.5, revenue: 0, eTicketPassengers: 0, eTicketRevenue: 0 }),
      reserved: g({ avgSeats: 9, trips: 10, lowFloorTrips: 0, emptyTrips: 1, operatingKm: 50, passengers: 12, passengerKm: 21, revenue: 0, eTicketPassengers: 0, eTicketRevenue: 0 }),
    },
    B2: { reserved: g({ avgSeats: 9, trips: 8, lowFloorTrips: 0, emptyTrips: 0, operatingKm: 40, passengers: 6, passengerKm: 14.7, revenue: 0, eTicketPassengers: 0, eTicketRevenue: 0 }) },
  },
  charter: { passengers: 0, vehicleDays: 0 },
};

const rep = (op, ym, state, fields) => ({
  operator: op,
  report: { operatorId: op.id, yearMonth: ym, reviewState: state, currentVersion: 1, versions: [{ versionNo: 1, fields, serviceModes: Object.fromEntries(op.routes.map(r => [r.routeNo, r.serviceModes])) }] },
});

const entries = [
  rep(opA, '2026-10', 'completed', fieldsA),
  rep(opB, '2026-10', 'completed', fieldsB),
  rep(opC, '2026-10', 'changeRequested', fieldsA), // must be excluded（申請變更中不匯出）
  rep(opA, '2026-09', 'completed', fieldsA), // other month, must be excluded
];

const col = (sheet, name) => { const i = sheet.header.indexOf(name); assert.ok(i >= 0, `column ${name}`); return i; };

test('operator sheet: only exportable reports of the month, total row first', () => {
  const { sheet1 } = buildOperatorSheets(entries, '2026-10');
  assert.equal(sheet1.name, '2522-02-01-2');
  assert.equal(sheet1.rows.length, 3); // total + 2 operators
  assert.equal(sheet1.rows[0][0], '總計');
  assert.deepEqual(sheet1.rows.slice(1).map(r => r[0]), ['甲客運', '乙公所']);
});

test('operator sheet: aggregation across routes and both service groups', () => {
  const { sheet1 } = buildOperatorSheets(entries, '2026-10');
  const [, a, b] = sheet1.rows;
  const c = n => col(sheet1, n);
  assert.equal(a[c('核定路線數')], 2);
  assert.equal(a[c('營業里程')], 30.5); // 10 + 20.5
  assert.equal(a[c('營業行車次數')], 150);
  assert.equal(a[c('營業行駛里程')], 1400.5);
  assert.equal(a[c('客運人數')], 700);
  assert.equal(a[c('延人公里')], 3185);
  assert.equal(a[c('客運收入')], 12000);
  assert.equal(a[c('電子票證客運人數')], 500);
  assert.equal(a[c('電子票證客運收入')], 9000);
  // happy bus operator: fixed + reserved of B1 plus reserved of B2
  assert.equal(b[c('核定路線數')], 2);
  assert.equal(b[c('其中幸福巴士路線數')], 2);
  assert.equal(b[c('營業行車次數')], 38);
  assert.equal(b[c('其中幸福巴士營業行車次數')], 38);
  assert.equal(b[c('客運人數')], 48);
  assert.equal(b[c('延人公里')], 88.2);
  // the reserved stats of a fixed-only route are ignored (locked group)
  assert.equal(a[c('客運人數')], 700);
});

test('operator sheet: non-happy-bus operator shows dashes in breakdown columns, mobile payment is always dash', () => {
  const { sheet1 } = buildOperatorSheets(entries, '2026-10');
  const a = sheet1.rows[1];
  assert.equal(a[col(sheet1, '其中幸福巴士路線數')], '-');
  assert.equal(a[col(sheet1, '行動支付客運人數')], '-');
  assert.equal(a[col(sheet1, '行動支付客運收入')], '-');
});

test('operator sheet: total row is the sum of the operators', () => {
  const { sheet1 } = buildOperatorSheets(entries, '2026-10');
  const [t, a, b] = sheet1.rows;
  for (const n of ['核定路線數', '營業里程', '營業行車次數', '客運人數', '延人公里', '客運收入']) {
    const i = col(sheet1, n);
    assert.equal(Math.round((a[i] + b[i]) * 100) / 100, t[i], n);
  }
  assert.equal(t[col(sheet1, '業者家數')], 2);
});

test('operator sheet 2: vehicles and charter', () => {
  const { sheet2 } = buildOperatorSheets(entries, '2026-10');
  assert.equal(sheet2.name, '2522-02-01-2(續)');
  assert.equal(sheet2.rows.length, 3);
  const a = sheet2.rows[1];
  assert.equal(a[col(sheet2, '營業車輛數合計')], 5);
  assert.equal(a[col(sheet2, '包車出租客運人數')], 7);
  assert.equal(a[col(sheet2, '包車出租行駛延日車數')], 2);
  const t = sheet2.rows[0];
  assert.equal(t[col(sheet2, '營業車輛數合計')], 8);
});

test('operator sheet 2: fuel comes from the operator-filled report, old versions fall back to vehicles', () => {
  const { sheet2 } = buildOperatorSheets(entries, '2026-10');
  const a = sheet2.rows.find((r) => r[0] === '甲客運');
  assert.equal(a[col(sheet2, '燃料柴油')], 1234.5, 'filled by operator, not vehicles.diesel (100)');
  assert.equal(a[col(sheet2, '燃料汽油')], 10);
  const b = sheet2.rows.find((r) => r[0] === '乙公所');
  assert.equal(b[col(sheet2, '燃料柴油')], 100, 'version without fields.fuel keeps the old system value');
});

test('operator sheet 2: vehicle-days comes from the operator-filled report, old versions fall back to vehicles', () => {
  const { sheet2 } = buildOperatorSheets(entries, '2026-10');
  const a = sheet2.rows.find((r) => r[0] === '甲客運');
  assert.equal(a[col(sheet2, '行駛延日車數')], 25, 'filled by operator, not vehicles.vehicleDays (30)');
  const b = sheet2.rows.find((r) => r[0] === '乙公所');
  assert.equal(b[col(sheet2, '行駛延日車數')], 30, 'version without fields.vehicleDays keeps the old system value');
});

test('route sheet: one row per route with both groups and a total row', () => {
  const s = buildRouteSheet(entries, '2026-10');
  assert.equal(s.rows.length, 5); // 4 routes + total
  const first = s.rows[0];
  assert.equal(first[col(s, '路線編號')], 'A1');
  assert.equal(first[col(s, '固定班次-客運人數')], 500);
  assert.equal(first[col(s, '預約班次-客運人數')], 0, 'locked reserved group exported as 0');
  const b1 = s.rows.find(r => r[col(s, '路線編號')] === 'B1');
  assert.equal(b1[col(s, '固定班次-客運人數')], 30);
  assert.equal(b1[col(s, '預約班次-客運人數')], 12);
  const b2 = s.rows.find(r => r[col(s, '路線編號')] === 'B2');
  assert.equal(b2[col(s, '固定班次-客運人數')], 0, 'locked fixed group exported as 0');
  assert.equal(b2[col(s, '預約班次-客運人數')], 6);
});

test('route sheet: totals per group', () => {
  const s = buildRouteSheet(entries, '2026-10');
  const t = s.rows.at(-1);
  assert.equal(t[0], '總計');
  assert.equal(t[col(s, '固定班次-客運人數')], 730);
  assert.equal(t[col(s, '預約班次-客運人數')], 18);
  assert.equal(t[col(s, '固定班次-營業行車次數小計')], 170);
});

test('route sheet can be limited to one operator', () => {
  const s = buildRouteSheet(entries, '2026-10', 'b');
  assert.equal(s.rows.length, 3);
  assert.deepEqual(s.rows.slice(0, 2).map(r => r[col(s, '路線編號')]), ['B1', 'B2']);
});

test('nothing is exported when no report has been submitted', () => {
  const none = [{ operator: opA, report: { operatorId: 'a', yearMonth: '2026-10', reviewState: 'none', currentVersion: 0, versions: [], draft: { fields: fieldsA } } }];
  assert.equal(buildOperatorSheets(none, '2026-10').sheet1.rows.length, 1);
  assert.equal(buildRouteSheet(none, '2026-10').rows.length, 1);
});

test('申請變更中的月份不匯出（#13）', () => {
  const pending = [rep(opA, '2026-10', 'changeRequested', fieldsA), rep(opB, '2026-10', 'completed', fieldsB)];
  assert.deepEqual(buildOperatorSheets(pending, '2026-10').sheet1.rows.slice(1).map((r) => r[0]), ['乙公所']);
  assert.equal(isExportable(pending[0].report, '2026-10'), false);
});

test('業者別依應填報業者列出，沒有已完成月報的業者數字為 0（#36）', () => {
  const { sheet1, sheet2 } = buildOperatorSheets(entries, '2026-10', [opA, opC, opB]);
  assert.deepEqual(sheet1.rows.slice(1).map((r) => r[0]), ['甲客運', '丙客運', '乙公所']);
  const c = sheet1.rows[2];
  assert.equal(c[col(sheet1, '客運人數')], 0);
  assert.equal(sheet1.rows[0][col(sheet1, '業者家數')], 3);
  assert.equal(sheet2.rows[2][col(sheet2, '包車出租客運人數')], 0);
  assert.deepEqual(missingOperators(entries, '2026-10', [opA, opC, opB]).map((o) => o.name), ['丙客運']);
});

test('路線別：照縣府彙整格式，不列業者欄、依路線編號排序，只放用到的組別（#12）', () => {
  const s = buildRouteSheet(entries, '2026-10');
  assert.equal(s.header.includes('業者'), false);
  assert.deepEqual(s.header.slice(0, 5), ['序號', '路線編號', '起站', '訖站', '月底營業里程']);
  assert.deepEqual(s.groups, ['fixed', 'reserved']);
  const onlyA = buildRouteSheet(entries, '2026-10', 'a');
  assert.deepEqual(onlyA.groups, ['fixed']);
  assert.equal(onlyA.header.length, 10 + 10 + 1);
  const mixed = { ...opA, routes: [{ ...opA.routes[1], routeNo: '10' }, { ...opA.routes[0], routeNo: '9A' }] };
  const s2 = buildRouteSheet([rep(mixed, '2026-10', 'completed', { routes: {} })], '2026-10');
  assert.deepEqual(s2.rows.slice(0, 2).map((r) => r[1]), ['9A', '10']);
});

test('檢核中、待更新的月報也匯出（現行版本），申請變更中、只有草稿的不匯出（#45）', () => {
  for (const st of ['reviewing', 'needsUpdate', 'completed']) assert.equal(isExportable({ yearMonth: '2026-10', reviewState: st }, '2026-10'), true, st);
  for (const st of ['none', 'changeRequested']) assert.equal(isExportable({ yearMonth: '2026-10', reviewState: st }, '2026-10'), false, st);
  const list = [rep(opA, '2026-10', 'reviewing', fieldsA), rep(opB, '2026-10', 'needsUpdate', fieldsB)];
  assert.deepEqual(buildOperatorSheets(list, '2026-10').sheet1.rows.slice(1).map((r) => r[0]), ['甲客運', '乙公所']);
});

test('路線別先放市區客運、再放幸福巴士，同類別依路線編號（#48）', () => {
  const urban2 = { ...opA, id: 'u2', routes: [{ ...opA.routes[0], routeNo: 'B0' }] };
  const s = buildRouteSheet([rep(opB, '2026-10', 'completed', fieldsB), rep(opA, '2026-10', 'completed', fieldsA), rep(urban2, '2026-10', 'completed', { routes: {} })], '2026-10');
  assert.deepEqual(s.rows.slice(0, -1).map((r) => r[1]), ['A1', 'A2', 'B0', 'B1', 'B2']);
});

test('停駛業者：停駛後的月份不在應填報名單（#36）', () => {
  const stop = { ...opB, activeUntil: '2025-07' };
  assert.equal(isActive(stop, '2025-07'), true);
  assert.equal(isActive(stop, '2025-08'), false);
  assert.deepEqual(expectedOperators([opA, stop], '2025-08').map((o) => o.id), ['a']);
});
