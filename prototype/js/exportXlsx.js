// 縣府下載的 Excel：以 assets/templates/ 的交通部格式空白表為範本填入數字（FR-011、FR-031）。
// 傳入 ExcelJS（瀏覽器為 window.ExcelJS）與範本檔內容（ArrayBuffer／Buffer），回傳填好的 ExcelJS 活頁簿。
import { buildOperatorSheets, buildRouteSheet, GROUP_PREFIX } from './export.js';
import { STAT_KEYS } from './serviceMode.js';
import { buildDriverRows, driverRefRocYear } from './drivers.js';
import { fillRocText, fillBody } from './xlsxTemplate.js';
import { LINE_HEADER } from './lineReport.js';

export const TEMPLATES = {
  operator: { file: '20622-01-11-2_市區汽車客運業營運概況.xlsx', title: '花蓮縣市區汽車客運業營運概況' },
  age: { file: '20621-01-21-2_市區汽車客運駕駛員概況-按年齡及性別分.xlsx', title: '花蓮縣市區汽車客運駕駛員概況－按年齡及性別分' },
  seniority: { file: '20621-01-22-2_市區汽車客運駕駛員概況-按年資及性別分.xlsx', title: '花蓮縣市區汽車客運駕駛員概況－按年資及性別分' },
};

async function load(ExcelJS, buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

/** 業者別營運概況（表號 20622-01-11-2）：工作表 1 路線營運資料、工作表 2（續）車輛情形及包車出租。 */
export async function operatorWorkbook(ExcelJS, buffer, entries, yearMonth, today, expected) {
  const { sheet1, sheet2 } = buildOperatorSheets(entries, yearMonth, expected);
  const wb = await load(ExcelJS, buffer);
  const [ws1, ws2] = wb.worksheets;
  fillRocText(ws1, { yearMonth, today });
  fillRocText(ws2, { yearMonth, today });
  fillBody(ws1, { first: 10, last: 23, rows: sheet1.rows, cols: 19 });
  // 原表工作表 2 的包車出租客運人數佔 L、M 兩欄（合併），行駛延日車數在 N 欄
  const rows2 = sheet2.rows.map((r) => [...r.slice(0, 12), null, r[12]]);
  const end2 = fillBody(ws2, { first: 10, last: 23, rows: rows2, cols: 14 });
  for (let r = 10; r <= end2; r += 1) ws2.mergeCells(r, 12, r, 13);
  return { wb, count: sheet1.rows.length - 1 };
}

/** 駕駛員概況年報（按年齡 20621-01-21-2／按年資 20621-01-22-2）。entries＝[{ operator, drivers }]。 */
export async function driverWorkbook(ExcelJS, buffer, entries, dim, yearMonth, today) {
  // 沒有資料的應填報業者（#36）人數為 0
  const wb = await load(ExcelJS, buffer);
  const ws = wb.worksheets[0];
  fillRocText(ws, { rocYearEnd: driverRefRocYear(yearMonth), today });
  const { rows, operatorRowIdx } = buildDriverRows(entries, dim);
  const leftAlign = ws.getCell('A10').alignment;
  const centerAlign = ws.getCell('A11').alignment;
  const end = fillBody(ws, { first: 7, last: 17, rows, cols: rows[0].length });
  for (let r = 10; r <= end; r += 1) {
    const isOp = operatorRowIdx.includes(r - 7);
    ws.getCell(r, 1).alignment = { ...((isOp ? leftAlign : centerAlign) ?? {}) };
  }
  return { wb, count: entries.length };
}

// ---------- 多個月份合成一個檔案（2026-11-30 確認 #46） ----------

/** 複製工作表到另一本活頁簿（含儲存格樣式、合併、欄寬、列印設定）。 */
function copySheet(wb, src, name) {
  const ws = wb.addWorksheet(name);
  const model = src.model;
  ws.model = { ...model, mergeCells: model.merges, id: ws.id, name, orderNo: ws.orderNo };
  return ws;
}

/**
 * 同一種表格的多個月份放在同一個 Excel：parts＝[{ wb, sheets: [{ index, name }] }]（依月份順序），
 * 每個月的資料工作表依序複製過來；範本的「編製說明」只放一份在最後。只有一個月份時直接用那一本。
 */
export function combineWorkbooks(ExcelJS, parts) {
  if (parts.length === 1) return parts[0].wb;
  const out = new ExcelJS.Workbook();
  for (const p of parts) for (const s of p.sheets) copySheet(out, p.wb.worksheets[s.index], s.name);
  const notes = parts[0]?.wb.worksheets.find((w) => w.name === '編製說明');
  if (notes) copySheet(out, notes, notes.name);
  return out;
}

// ---------- 路線別（縣府自行彙整格式，沒有交通部範本，直接畫） ----------

const FONT = '新細明體';
const thin = { style: 'thin' };
const medium = { style: 'medium' };
// 欄寬與數字格式照縣府「花蓮縣市區汽車客運業營運概況(路線別)」
const STAT_FMT = {
  avgSeats: '#,##0_ ', trips: '#,##0_ ', lowFloorTrips: '#,##0_ ', emptyTrips: '#,##0_ ', operatingKm: '#,##0.0_ ',
  passengers: '#,##0_ ', passengerKm: '#,##0.0_ ', revenue: '#,##0_ ', eTicketPassengers: '#,##0_ ', eTicketRevenue: '#,##0_ ',
};
const STAT_WIDTH = { avgSeats: 10.9, trips: 9.3, lowFloorTrips: 16.7, emptyTrips: 9.1, operatingKm: 16, passengers: 12.1, passengerKm: 14.4, revenue: 14, eTicketPassengers: 16.7, eTicketRevenue: 16.4 };
const STAT_HEAD = {
  avgSeats: ['平均座位數', '(個)'], trips: ['營業行車次數(班次)', '小計'], lowFloorTrips: [null, '低地板公車或具升降設備公車'],
  emptyTrips: ['未載客', '(班次)'], operatingKm: ['營業行駛里程', '(車公里)'], passengers: ['客運人數', '(人次)'],
  passengerKm: ['延人公里', '(人公里)'], revenue: ['客運收入', '(新台幣元)'], eTicketPassengers: ['電子票證人數', '(人次)'], eTicketRevenue: ['電子票證收入', '(新台幣元)'],
};
const ATTRS = ['免收費', '公路轉市區', '幸福巴士', '幸福小黃', '台灣好行'];

/**
 * 路線別營運概況（2026-11-27 確認 #12）：照縣府自行彙整的版面——第 1 列標題、第 2 列統計期、第 3–5 列三層表頭，
 * 第 6 列起每條路線一列，最後「總   計」列（A:J 合併，統計欄用 SUM 公式）。sheetName 例「11505_ALL」。
 */
export function routeWorkbook(ExcelJS, entries, yearMonth, { operatorId, sheetName, wb = new ExcelJS.Workbook() } = {}) {
  // wb：傳入時把這個月份加成既有活頁簿的一張工作表（多個月份放同一個檔案，#46）
  const sheet = buildRouteSheet(entries, yearMonth, operatorId);
  if (sheet.rows.length <= 1) return { wb, count: 0 }; // 只有總計列＝沒有路線
  const ws = wb.addWorksheet(sheetName ?? '路線別');
  const { groups } = sheet;
  const nCols = 10 + groups.length * STAT_KEYS.length + 1;
  const font = (size, bold = false) => ({ name: FONT, size, bold });
  const center = { horizontal: 'center', vertical: 'middle', wrapText: true };

  ws.columns = [5.3, 11.7, 16.1, 16.1, 9, 4.4, 4.4, 4.4, 4.4, 4.4, ...groups.flatMap(() => STAT_KEYS.map((k) => STAT_WIDTH[k])), 37.4]
    .map((width) => ({ width }));
  ws.mergeCells(1, 1, 1, nCols);
  Object.assign(ws.getCell(1, 1), { value: '市區汽車客運路線別營運概況', font: font(18, true), alignment: { horizontal: 'center', vertical: 'middle' } });
  ws.mergeCells(2, 1, 2, nCols);
  Object.assign(ws.getCell(2, 1), { value: sheet.statPeriod, font: font(14), alignment: { horizontal: 'left', vertical: 'middle' } });
  [29.25, 24, 33, 33, 29.25].forEach((h, i) => { ws.getRow(i + 1).height = h; });

  // 表頭
  const head = (r1, c1, r2, c2, text) => {
    if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
    const c = ws.getCell(r1, c1);
    c.value = text;
  };
  head(3, 1, 5, 2, '路線別');
  head(3, 3, 4, 4, '起訖站名稱');
  ws.getCell(5, 3).value = '起站';
  ws.getCell(5, 4).value = '訖站';
  head(3, 5, 5, 5, '月底營業里程');
  ATTRS.forEach((t, i) => head(3, 6 + i, 5, 6 + i, t));
  groups.forEach((g, gi) => {
    const c0 = 11 + gi * STAT_KEYS.length;
    head(3, c0, 3, c0 + STAT_KEYS.length - 1, `${GROUP_PREFIX[g]}部份`);
    STAT_KEYS.forEach((k, i) => {
      const [h4, h5] = STAT_HEAD[k];
      if (k === 'trips') head(4, c0 + i, 4, c0 + i + 1, h4);
      else if (h4) ws.getCell(4, c0 + i).value = h4;
      ws.getCell(5, c0 + i).value = h5;
    });
  });
  head(3, nCols, 5, nCols, '備註');
  for (let r = 3; r <= 5; r += 1) {
    for (let c = 1; c <= nCols; c += 1) {
      const cell = ws.getCell(r, c);
      cell.font = font(11, true);
      cell.alignment = center;
    }
  }

  // 資料列
  const first = 6;
  const data = sheet.rows.slice(0, -1);
  data.forEach((row, i) => {
    const r = ws.getRow(first + i);
    r.height = 19.9;
    row.forEach((v, c) => {
      const cell = r.getCell(c + 1);
      cell.value = v;
      cell.font = font(12);
      const isStat = c >= 10 && c < nCols - 1;
      if (c === 4) cell.numFmt = '#,##0.00_ ';
      if (isStat) cell.numFmt = STAT_FMT[STAT_KEYS[(c - 10) % STAT_KEYS.length]];
      cell.alignment = c === 0 || c === 1 || c === 2 || c === 3 || c === nCols - 1
        ? { horizontal: c === 0 ? 'center' : 'left', vertical: 'middle', wrapText: c === nCols - 1 || c === 1 }
        : { horizontal: c >= 5 && c <= 9 ? 'center' : 'right', vertical: 'middle' };
    });
  });
  // 總計列
  const tr = first + data.length;
  ws.mergeCells(tr, 1, tr, 10);
  Object.assign(ws.getCell(tr, 1), { value: '總   計', font: font(12, true), alignment: { horizontal: 'center', vertical: 'middle' } });
  const totals = sheet.rows.at(-1);
  for (let c = 11; c < nCols; c += 1) {
    const col = ws.getColumn(c).letter;
    const cell = ws.getCell(tr, c);
    cell.value = data.length ? { formula: `SUM(${col}${first}:${col}${tr - 1})`, result: totals[c - 1] } : 0;
    cell.font = font(12);
    cell.numFmt = STAT_FMT[STAT_KEYS[(c - 11) % STAT_KEYS.length]];
    cell.alignment = { vertical: 'middle' };
  }
  ws.getRow(tr).height = 19.9;

  // 框線：內部細線，外框粗線
  for (let r = 3; r <= tr; r += 1) {
    for (let c = 1; c <= nCols; c += 1) {
      ws.getCell(r, c).border = {
        top: r === 3 ? medium : thin, bottom: r === tr ? medium : thin,
        left: c === 1 ? medium : thin, right: c === nCols ? medium : thin,
      };
    }
  }
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 5 }];
  ws.pageSetup = { orientation: 'landscape', paperSize: 8, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:5' };
  return { wb, count: data.length };
}

/**
 * 路線營運月報（公路客運、太魯閣客運市民小巴，2026-11-30 確認 #51）：照「業者名稱營運月報」的「月報範例」工作表——
 * 第 1 列欄位名稱，第 2 列起一條路線一列，多個月份依序往下接（同太魯閣客運市民小巴營運月報的做法）。
 * 客座公里、每公里乘客數、每公里營收、運輸效率用公式（同範例檔），並附上計算結果。rows：buildLineRows 的結果（各月份接在一起）。
 */
export function lineWorkbook(ExcelJS, rows, { sheetName = '月報' } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  const font = (bold = false) => ({ name: FONT, size: 12, bold });
  ws.columns = [6, 5, 12, 12, 16, 9, 10, 12, 12, 16, 8, 8, 11, 9, 11, 11, 11, 12, 11, 10, 20, 12].map((width) => ({ width }));
  const head = ws.getRow(1);
  LINE_HEADER.forEach((t, i) => {
    const c = head.getCell(i + 1);
    c.value = t;
    c.font = font(true);
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } };
  });
  head.height = 33;
  // 公式欄：P＝K×M、R＝O÷M、S＝Q÷M、T＝O÷P（欄位順序見 LINE_COLS）
  const FORMULA = { 15: (r) => `K${r}*M${r}`, 17: (r) => `IF(M${r}=0,"",O${r}/M${r})`, 18: (r) => `IF(M${r}=0,"",Q${r}/M${r})`, 19: (r) => `IF(P${r}=0,"",O${r}/P${r})` };
  const FMT = { 5: '0.00', 12: '#,##0.0', 14: '#,##0.0', 15: '#,##0.00', 16: '#,##0', 17: '0.00', 18: '0.00', 19: '0.0000' };
  rows.forEach((row, i) => {
    const r = ws.getRow(i + 2);
    row.forEach((v, c) => {
      const cell = r.getCell(c + 1);
      cell.value = FORMULA[c] && v !== null ? { formula: FORMULA[c](i + 2), result: v } : v;
      cell.font = font();
      if (FMT[c]) cell.numFmt = FMT[c];
      cell.alignment = { vertical: 'middle', horizontal: typeof v === 'number' || FORMULA[c] ? 'right' : 'left' };
    });
  });
  for (let r = 1; r <= rows.length + 1; r += 1) {
    for (let c = 1; c <= LINE_HEADER.length; c += 1) ws.getCell(r, c).border = { top: thin, bottom: thin, left: thin, right: thin };
  }
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];
  return { wb, count: rows.length };
}
