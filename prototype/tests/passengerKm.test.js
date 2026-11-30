import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computePassengerKm, FORMULAS, DEFAULT_FORMULA, SOURCES, sumValues, formulaText, withKmNote, stripKmNote, kmSourceOf, kmSettingsOf, kmSettingLabel } from '../js/passengerKm.js';

test('四種推估公式：客運收入 ÷ 2.5、客運人數 × 月底營業里程 × 0.5／0.75／1', () => {
  assert.deepEqual(Object.keys(FORMULAS), ['revenue', 'coef05', 'coef075', 'coef1']);
  assert.equal(DEFAULT_FORMULA, 'coef075');
  assert.deepEqual(computePassengerKm({ source: 'computed', formula: 'revenue', revenue: 1000 }), { ok: true, value: 400 });
  assert.deepEqual(computePassengerKm({ source: 'computed', formula: 'coef05', passengers: 100, monthEndMileage: 20 }), { ok: true, value: 1000 });
  assert.deepEqual(computePassengerKm({ source: 'computed', formula: 'coef075', passengers: 100, monthEndMileage: 20 }), { ok: true, value: 1500 });
  assert.deepEqual(computePassengerKm({ source: 'computed', formula: 'coef1', passengers: 100, monthEndMileage: 20 }), { ok: true, value: 2000 });
});

test('沒指定或不認得的公式用預設（× 0.75）；結果取到小數兩位', () => {
  assert.equal(computePassengerKm({ source: 'computed', passengers: 3, monthEndMileage: 18.35 }).value, 41.29);
  assert.equal(computePassengerKm({ source: 'computed', formula: 'x', passengers: 3, monthEndMileage: 18.35 }).value, 41.29);
});

test('自行填寫：直接用業者填的數字', () => {
  const r = computePassengerKm({ source: 'manual', passengers: 1000, monthEndMileage: 20, manualValue: 123.4 });
  assert.deepEqual(r, { ok: true, value: 123.4 });
});

test('缺資料或負數時不計算', () => {
  assert.equal(computePassengerKm({ source: 'computed', formula: 'coef1', monthEndMileage: 20 }).ok, false);
  assert.equal(computePassengerKm({ source: 'computed', formula: 'coef1', passengers: -1, monthEndMileage: 20 }).ok, false);
  assert.equal(computePassengerKm({ source: 'computed', formula: 'coef1', passengers: 5 }).ok, false);
  assert.equal(computePassengerKm({ source: 'computed', formula: 'revenue' }).ok, false);
  assert.equal(computePassengerKm({ source: 'manual' }).ok, false);
  assert.equal(computePassengerKm({ source: 'manual', manualValue: -2 }).ok, false);
  assert.deepEqual(SOURCES, ['manual', 'computed']);
  assert.equal(computePassengerKm({ source: 'auto', passengers: 1, monthEndMileage: 1 }).ok, false);
});

test('備註自動帶入公式說明，改公式時取代、業者自己寫的文字保留', () => {
  const one = [{ title: '固定班次', source: 'computed', formula: 'coef05' }];
  assert.equal(formulaText('coef05'), '客運人數 × 月底營業里程 × 0.5（短程村里巡迴）');
  const n1 = withKmNote('暫時行駛至太魯閣', one);
  assert.equal(n1, '暫時行駛至太魯閣 【延人公里】客運人數 × 月底營業里程 × 0.5（短程村里巡迴）');
  const n2 = withKmNote(n1, [{ title: '固定班次', source: 'computed', formula: 'revenue' }]);
  assert.equal(n2, '暫時行駛至太魯閣 【延人公里】客運收入 ÷ 2.5');
  assert.equal(withKmNote(n2, [{ title: '固定班次', source: 'manual' }]), '暫時行駛至太魯閣');
  const both = withKmNote('', [{ title: '固定班次', source: 'computed', formula: 'coef1' }, { title: '預約班次', source: 'manual' }]);
  assert.equal(both, '【延人公里】固定班次：客運人數 × 月底營業里程 × 1（點到點預約專車）');
  assert.equal(stripKmNote(both), '');
});

test('sumValues 取到小數兩位', () => {
  assert.equal(sumValues([0.1, 0.2]), 0.3);
});

test('新填的格子沒有預設公式（unset）；舊資料只有數字時視為系統計算（#40）', () => {
  assert.equal(kmSourceOf(undefined), 'unset');
  assert.equal(kmSourceOf({ passengerKm: null }), 'unset');
  assert.equal(kmSourceOf({ passengerKm: 12 }), 'computed');
  assert.equal(kmSourceOf({ passengerKm: 12, passengerKmSource: 'manual' }), 'manual');
  assert.equal(kmSourceOf({ passengerKmSource: 'computed', passengerKmFormula: 'coef1' }), 'computed');
});

test('跟上個月相同設定：取出各路線各組的來源與公式（#40）', () => {
  const fields = { routes: {
    A1: { fixed: { passengerKm: 10, passengerKmSource: 'computed', passengerKmFormula: 'coef05' }, reserved: { passengerKm: 3, passengerKmSource: 'manual' } },
    A2: { fixed: { passengerKm: 8 } },
    A3: { fixed: { passengerKm: null } },
  } };
  assert.deepEqual(kmSettingsOf(fields), {
    A1: { fixed: { source: 'computed', formula: 'coef05' }, reserved: { source: 'manual', formula: null } },
    A2: { fixed: { source: 'computed', formula: DEFAULT_FORMULA } },
  });
  assert.deepEqual(kmSettingsOf(undefined), {});
  assert.equal(kmSettingLabel({ source: 'manual' }), '自行填寫');
  assert.equal(kmSettingLabel({ source: 'computed', formula: 'revenue' }), FORMULAS.revenue.menu);
});
