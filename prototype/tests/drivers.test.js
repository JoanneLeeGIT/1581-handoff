import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isDriverMonth, driverRefRocYear, previousDriverMonth, emptyDrivers, operatorRows, combine, checkDrivers, buildDriverRows, bandLabels,
} from '../js/drivers.js';
import { driverEntries } from '../js/export.js';

const sample = () => ({
  age: {
    male: { counts: [0, 1, 0, 0, 2, 0, 0, 0, 0, 0], avg: 38 },
    female: { counts: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0], avg: 57 },
  },
  seniority: {
    male: { counts: [2, 1, 0, 0, 0, 0], avg: 4 },
    female: { counts: [0, 0, 1, 0, 0, 0], avg: 12 },
  },
});

test('只有一月的月報要填駕駛員概況，統計標準時間是前一年底', () => {
  assert.equal(isDriverMonth('2027-01'), true);
  assert.equal(isDriverMonth('2027-02'), false);
  assert.equal(isDriverMonth('2026-11'), false);
  assert.equal(driverRefRocYear('2027-01'), 115);
  assert.equal(previousDriverMonth('2027-01'), '2026-01');
});

test('組別名稱照原表', () => {
  assert.deepEqual(bandLabels('age').slice(0, 2), ['未滿25歲', '25-未滿30歲']);
  assert.equal(bandLabels('age').at(-1), '65歲以上');
  assert.deepEqual(bandLabels('seniority'), ['未滿5年', '5年-未滿10年', '10年-未滿15年', '15年-未滿20年', '20年-未滿25年', '25年以上']);
});

test('業者合計列：人數相加、平均值依人數加權並取到小數一位', () => {
  const r = operatorRows(sample(), 'age');
  assert.equal(r.male.total, 3);
  assert.equal(r.female.total, 1);
  assert.equal(r.all.total, 4);
  assert.deepEqual(r.all.counts, [0, 1, 0, 0, 2, 0, 0, 1, 0, 0]);
  assert.equal(r.all.avg, 42.8); // (38*3 + 57*1) / 4 = 42.75
  assert.equal(combine([], 3).avg, 0);
});

test('合理的資料沒有問題', () => {
  assert.deepEqual(checkDrivers(sample()), []);
});

test('兩張表同一性別人數不同時要提示', () => {
  const d = sample();
  d.seniority.male.counts[0] = 5;
  const issues = checkDrivers(d);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].path, 'drivers.seniority.male.counts.0');
  assert.match(issues[0].message, /按年齡 3 人、按年資 6 人/);
});

test('平均值不檢查是否落在組別範圍內（#33）', () => {
  const d = sample();
  d.age.female.avg = 61; // 唯一一位在 55-未滿60歲，仍不算錯
  assert.deepEqual(checkDrivers(d), []);
});

test('沒有人數時平均值應為 0；平均值空白交給逐格檢查', () => {
  const d = sample();
  d.age.female = { counts: Array(10).fill(0), avg: 50 };
  d.seniority.female = { counts: Array(6).fill(0), avg: 0 };
  assert.match(checkDrivers(d)[0].message, /沒有駕駛，平均年齡應為 0/);
  const e = sample();
  e.age.male.avg = null;
  assert.deepEqual(checkDrivers(e), []);
});

test('完全沒填人數時要提示', () => {
  const issues = checkDrivers(emptyDrivers());
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /尚未填寫駕駛人數/);
});

test('匯出資料列：全縣總計、男、女，接著每家業者三列', () => {
  const entries = [
    { operator: { name: '甲客運' }, drivers: sample() },
    { operator: { name: '乙公所' }, drivers: { ...emptyDrivers(), age: { male: { counts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 2], avg: 68 }, female: { counts: Array(10).fill(0), avg: 0 } } } },
  ];
  const { rows, operatorRowIdx } = buildDriverRows(entries, 'age');
  assert.equal(rows.length, 9);
  assert.deepEqual(operatorRowIdx, [3, 6]);
  assert.deepEqual(rows[0].slice(0, 2), ['總　計', 6]);
  assert.equal(rows[0].at(-1), 51.2); // (38*3 + 57 + 68*2) / 6 = 51.17
  assert.deepEqual(rows[1].slice(0, 2), ['男　性', 5]);
  assert.equal(rows[1].at(-1), 50); // (38*3 + 68*2) / 5
  assert.equal(rows[3][0], '甲客運');
  assert.equal(rows[6][0], '乙公所');
  assert.equal(rows[8].at(-1), 0); // 乙公所沒有女性駕駛
});

test('駕駛員概況只匯出已送出月報（檢核中、待更新、已完成）的現行版本', () => {
  const v = (no, drivers) => ({ versionNo: no, fields: { drivers } });
  const entries = [
    { operator: { name: '甲' }, report: { yearMonth: '2027-01', reviewState: 'completed', currentVersion: 1, versions: [v(1, sample())] } },
    { operator: { name: '乙' }, report: { yearMonth: '2027-01', reviewState: 'changeRequested', currentVersion: 1, versions: [v(1, sample())] } },
    { operator: { name: '丁' }, report: { yearMonth: '2027-01', reviewState: 'reviewing', currentVersion: 1, versions: [v(1, sample())] } },
    { operator: { name: '丙' }, report: { yearMonth: '2027-01', reviewState: 'completed', currentVersion: 1, versions: [{ versionNo: 1, fields: {} }] } },
  ];
  assert.deepEqual(driverEntries(entries, '2027-01').map((e) => e.operator.name), ['甲', '丁']);
});
