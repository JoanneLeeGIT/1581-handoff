// 用縣府提供的交通部格式空白表當範本（assets/templates/*.xlsx）填入數字，保留原表的表頭、框線、字型、頁尾與編製說明。
// 只依賴傳進來的 ExcelJS 工作表物件（瀏覽器用 CDN 的 window.ExcelJS），不碰 DOM，Node 也能跑。

/** 把 '中華民國   年  月  日編製'、'中華民國       年底' 這類空白日期格換成實際日期。 */
export function fillRocText(ws, { yearMonth, rocYearEnd, today }) {
  // today 可傳 Date 或 'YYYY-MM-DD'（原型的「模擬今天」）
  const t = typeof today === 'string' ? new Date(`${today}T00:00:00`) : today ?? new Date();
  ws.eachRow((row) => row.eachCell((cell) => {
    // 有些格子是 rich text（部分文字不同字型），取出純文字再判斷
    const raw = cell.value;
    const v = typeof raw === 'string' ? raw : raw?.richText ? raw.richText.map((t) => t.text).join('') : null;
    if (!v || !v.trim().startsWith('中華民國')) return;
    if (v.includes('日編製')) {
      cell.value = `中華民國 ${t.getFullYear() - 1911} 年 ${t.getMonth() + 1} 月 ${t.getDate()} 日編製`;
    } else if (v.includes('年底') && rocYearEnd !== undefined) {
      cell.value = `中華民國 ${rocYearEnd} 年底`;
    } else if (v.includes('月') && yearMonth) {
      const [y, m] = yearMonth.split('-').map(Number);
      cell.value = `中華民國 ${y - 1911} 年 ${m} 月`;
    }
  }));
}

const parseRange = (r) => {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(r);
  return m && { c1: m[1], r1: Number(m[2]), c2: m[3], r2: Number(m[4]) };
};

/**
 * 在 beforeRow 之前插入 count 列，樣式複製 styleRow（列高、框線、數字格式）。
 * ExcelJS 插入列時不會移動下方的合併儲存格與列印範圍，這裡自己處理。
 */
export function insertRows(ws, beforeRow, count, styleRow) {
  if (count <= 0) return;
  const below = (ws.model.merges ?? []).map(parseRange).filter((m) => m && m.r1 >= beforeRow);
  for (const m of below) ws.unMergeCells(`${m.c1}${m.r1}:${m.c2}${m.r2}`);
  const src = ws.getRow(styleRow);
  const styles = [];
  src.eachCell({ includeEmpty: true }, (cell, col) => { styles[col] = JSON.parse(JSON.stringify(cell.style ?? {})); });
  ws.spliceRows(beforeRow, 0, ...Array.from({ length: count }, () => []));
  for (let i = 0; i < count; i += 1) {
    const row = ws.getRow(beforeRow + i);
    row.height = src.height;
    styles.forEach((s, col) => { if (s) row.getCell(col).style = JSON.parse(JSON.stringify(s)); });
  }
  for (const m of below) ws.mergeCells(`${m.c1}${m.r1 + count}:${m.c2}${m.r2 + count}`);
  const pa = ws.pageSetup?.printArea;
  const pm = pa && /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/.exec(pa.replace(/^.*!/, ''));
  if (pm && Number(pm[4]) >= beforeRow) ws.pageSetup.printArea = `${pm[1]}${pm[2]}:${pm[3]}${Number(pm[4]) + count}`;
}

/**
 * 把資料列寫進範本的表身（first..last 列，last 是有下框線的最後一列）。
 * 列數不夠時在 last 之前插入（下框線留在最後一列）；用不完的列清空（例如範本裡的「○○客運」「：」）。
 * rows＝[[A 欄值, B 欄值, ...]]，null／undefined 不寫。回傳實際的最後一列列號。
 */
export function fillBody(ws, { first, last, rows, styleRow = last - 1, cols }) {
  const avail = last - first + 1;
  const extra = rows.length - avail;
  if (extra > 0) insertRows(ws, last, extra, styleRow);
  const end = last + Math.max(0, extra);
  const width = cols ?? Math.max(...rows.map((r) => r.length));
  for (let r = first; r <= end; r += 1) {
    const vals = rows[r - first];
    for (let c = 1; c <= width; c += 1) {
      const v = vals?.[c - 1];
      ws.getCell(r, c).value = v === undefined ? null : v;
    }
  }
  return end;
}

/** 把某列 A 欄的對齊改成跟範本某一格一樣（業者名稱列靠左、男女列置中）。 */
export function copyAlignment(ws, fromAddr, row, col = 1) {
  const a = ws.getCell(fromAddr).alignment;
  ws.getCell(row, col).alignment = a ? { ...a } : undefined;
}
