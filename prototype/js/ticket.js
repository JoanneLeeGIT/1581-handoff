// 票證資料（每月上傳檔案，不是線上填報）的純函式規則（no DOM）。
// 每月資料在下個月 1–15 日間上傳（例：10 月資料 → 11/1–11/15）；15 日前未上傳，16 日起顯示逾期。
// 上架每季一次：季結束後的次月底（2、5、8、11 月底）上架該季資料（第 1 季 → 5 月底、第 2 季 → 8 月底、第 3 季 → 11 月底、第 4 季 → 隔年 2 月底）。
// 只有票證資料，準點率由 THI 另外計算。幸福巴士暫不納入票證資料。
// 派車單資料（2026-11-30 確認 #51）沿用同一套上傳、檢核流程：幸福巴士 2.0 與市民小巴（太魯閣客運）每季上傳一次。
// 各函式的 kind：'ticket'（票證，預設）或 'dispatch'（派車單）。

import { SCHEDULE, submitWindow, windowStatus, addMonths } from './schedule.js';

/** 截止日（每月幾日）；時程設定集中在 schedule.js。 */
export const TICKET_DEADLINE_DAY = SCHEDULE.ticket.deadlineDay;

// 2026-11-27 確認 #16：上傳後比照月報由系統管理者（原型為縣府交通科帳號）檢核；已完成後再上傳＝申請變更。
export const TICKET_STATUS = {
  notStarted: '未開始',
  open: '開放上傳',
  overdue: '逾期未繳',
  reviewing: '檢核中',
  needsUpdate: '待更新',
  completed: '已完成',
  changeRequested: '申請變更',
};

/** 哪些業者要上傳票證資料：幸福巴士暫不納入；市民小巴的票證在太魯閣客運的 TICP 檔裡，不另列（#52）。 */
export const needsTicket = (op) => Boolean(op) && op.type !== 'happybus' && op.type !== 'minibus';

/** 哪些業者要上傳派車單資料：幸福巴士 2.0、市民小巴（太魯閣客運（市民小巴），#52）。 */
export const needsDispatch = (op) => Boolean(op) && ((op.type === 'happybus' && op.happybusVersion === '2.0') || op.type === 'minibus');

/**
 * 上傳資料的種類。label：畫面名稱；needs：哪些業者要上傳；quarterly：每季一次（資料月份＝季末月）；
 * ext／accept：接受的檔案；ticp：是否檢查 TICP 欄位與檔名；publish：上架說明。
 */
export const FILE_KINDS = {
  // 2026-12-04：票證收 CSV、Excel、XML（檢查 TICP 欄位），另可上傳壓縮檔 ZIP、RAR（不檢查欄位，顯示「無法自動檢核，待人工檢核」）。
  ticket: { id: 'ticket', label: '票證資料', needs: needsTicket, quarterly: false, ext: ['csv', 'xlsx', 'xls', 'xml', 'zip', 'rar'], archive: ['zip', 'rar'], accept: '.csv,.xlsx,.xls,.xml,text/csv,text/xml,application/xml,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.zip,.rar,application/zip,application/x-zip-compressed,application/vnd.rar,application/x-rar-compressed', extText: 'CSV、Excel、XML（會檢查欄位），或壓縮檔 ZIP、RAR（不自動檢核，待人工檢核）', ticp: true,
    notRequired: '幸福巴士暫不需提供票證資料。', who: '市區公車、公路客運（市民小巴的票證併在太魯閣客運的檔案）' },
  dispatch: { id: 'dispatch', label: '派車單資料', needs: needsDispatch, quarterly: true, ext: ['csv', 'xlsx', 'xls', 'xml'], accept: '.csv,.xlsx,.xls,.xml,text/csv,text/xml,application/xml,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extText: 'CSV、Excel 或 XML（.csv、.xlsx、.xls、.xml）', ticp: false, dispatchCheck: true,
    notRequired: '只有幸福巴士 2.0 與市民小巴需要提供派車單資料。', who: '幸福巴士 2.0、太魯閣客運（市民小巴）' },
};
export const kindOf = (kind) => FILE_KINDS[kind] ?? FILE_KINDS.ticket;

/** 壓縮檔（ZIP、RAR）：不解壓、不檢查欄位，等系統管理者人工檢核（2026-12-04）。 */
export const isArchive = (name, kind = 'ticket') => (kindOf(kind).archive ?? []).includes(String(name ?? '').split('.').pop().toLowerCase()) && /\.[^.]+$/.test(name ?? '');

/** 這個月份格要不要上傳：派車單只有季末月（3、6、9、12 月）。 */
export const isKindMonth = (kind, key) => !kindOf(kind).quarterly || Number(String(key).slice(5, 7)) % 3 === 0;

/** 派車單的季別：'2026-09' → '2026 年第 3 季' */
export const quarterLabel = (key) => `${key.slice(0, 4)} 年第 ${Math.ceil(Number(key.slice(5, 7)) / 3)} 季`;

/** 'YYYY-MM' → { year, month }；格式不對回傳 null */
export function parseMonth(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(key ?? '');
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return { year: Number(m[1]), month: Number(m[2]) };
}


/** '2026-10' → '2026 年 10 月' */
export function monthLabel(key) {
  const { year, month } = parseMonth(key);
  return `${year} 年 ${month} 月`;
}

/** 這個月的資料要在哪個月上傳（依 schedule.js，目前是下個月）：{ year, month } */
export const dueMonth = (key, kind = 'ticket') => addMonths(key, SCHEDULE[kind].monthsAfter);

/** 上傳期間：{ from: 'YYYY-MM-01', to: 'YYYY-MM-15' } */
export const dueWindow = (key, kind = 'ticket') => submitWindow(kind, key);

/** 月結束的隔天起就有完整資料，可以上傳。 */
export const availableFrom = (key, kind = 'ticket') => dueWindow(key, kind).from;

/** 這個月的資料在哪個月底上架：所屬季結束後的第二個月（上傳月的次月）。{ year, month } */
export function publishMonth(key, kind = 'ticket') {
  if (kind === 'dispatch') return addMonths(key, 2); // 派車單：上傳月的次月底上架
  const { month } = parseMonth(key);
  const quarterEnd = Math.ceil(month / 3) * 3;
  return addMonths(key, quarterEnd - month + 2);
}

/** 某業者某月的上傳紀錄，新的在前。 */
export function uploadsFor(uploads, operatorId, key) {
  return (uploads ?? [])
    .filter((u) => u.operatorId === operatorId && u.month === key)
    .sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
}

/**
 * 月狀態：有檢核紀錄時依檢核狀態（檢核中／待更新／已完成／申請變更）；有上傳但沒有檢核紀錄（舊資料）＝檢核中；
 * 都沒有時依日期：下個月 1 日前＝未開始、1–15 日＝開放上傳、16 日起＝逾期未繳。today 'YYYY-MM-DD'
 */
export function getTicketStatus(list, key, today, review, kind = 'ticket') {
  if (review?.reviewState) return review.reviewState;
  if (list?.length) return 'reviewing';
  if (!isKindMonth(kind, key)) return 'none';
  return windowStatus(kind, key, today);
}

// ---------- 檢核與申請變更（#16） ----------

/**
 * 業者上傳後的狀態：還沒完成前（含待更新）上傳＝檢核中；已完成或申請變更中再上傳＝申請變更（要寫原因）。
 * 回傳 { ok, reviewState, isChange } 或 { ok:false, error }。
 */
export function afterUpload(review, reason) {
  const st = review?.reviewState;
  const isChange = st === 'completed' || st === 'changeRequested';
  if (isChange && !String(reason ?? '').trim()) return { ok: false, error: '已完成的月份再上傳是申請變更，請填寫變更原因' };
  return { ok: true, reviewState: isChange ? 'changeRequested' : 'reviewing', isChange };
}

/** 系統管理者的檢核動作：from＝可以在哪些狀態做、to＝之後的狀態、needsMessage＝要寫留言。 */
export const TICKET_ACTIONS = {
  markCompleted: { label: '檢核完成', from: ['reviewing'], to: 'completed' },
  markNeedsUpdate: { label: '標為待更新', from: ['reviewing'], to: 'needsUpdate', needsMessage: true },
  approve: { label: '同意變更', from: ['changeRequested'], to: 'completed' },
  reject: { label: '駁回變更', from: ['changeRequested'], to: 'completed' },
  reopen: { label: '退回待更新', from: ['changeRequested'], to: 'needsUpdate', needsMessage: true },
};

export function applyTicketAction(review, action, message) {
  const a = TICKET_ACTIONS[action];
  if (!a) return { ok: false, error: `unknown action: ${action}` };
  const st = review?.reviewState ?? 'reviewing';
  if (!a.from.includes(st)) return { ok: false, error: `目前狀態「${TICKET_STATUS[st]}」不能${a.label}` };
  if (a.needsMessage && !String(message ?? '').trim()) return { ok: false, error: '請寫留言說明要更新的地方' };
  return { ok: true, reviewState: a.to };
}

/**
 * 以哪一次上傳為準：駁回的變更不算；申請變更還沒處理前，以申請前最新的那一次為準。
 * list 為新的在前（uploadsFor 的順序）。
 */
export function officialUpload(list) {
  return (list ?? []).find((u) => u.change !== 'pending' && u.change !== 'rejected') ?? null;
}

/** 舊資料沒有檢核紀錄：有上傳的月份視為已完成（示範資料與舊瀏覽器資料用）。 */
export function deriveTicketReviews(uploads) {
  const out = {};
  for (const u of uploads ?? []) out[`${u.operatorId}|${u.month}`] ??= { reviewState: 'completed', comments: [] };
  return out;
}
export const reviewKey = (operatorId, month) => `${operatorId}|${month}`;

// ---------- 檔案格式與 TICP 欄位檢查（#18） ----------

/**
 * TICP 格式必要欄位。暫定：尚未取得 TICP 票證資料格式規格，先列常見欄位供原型示範（待確認），
 * 拿到規格後只改這裡。比對時忽略大小寫與前後空白。
 */
export const TICP_FIELDS = [
  'ID', 'IDType', 'HolderType', 'TicketType', 'SubTicketType', 'PlateNumber', 'RouteUID', 'RouteName', 'SubRouteUID', 'SubRouteName',
  'Direction', 'FarePricingType', 'StopOrStation', 'BoardingStopUID', 'BoardingStopName', 'BoardingStopSequence', 'BoardingTime',
  'DeboardingStopUID', 'DeboardingStopName', 'DeboardingStopSequence', 'DeboardingTime', 'Price', 'Discount', 'TransferCode', 'DiscountInfo', 'PaymentPrice',
];

/**
 * TICP 檔名規則（「TICP檔案上傳說明」）：YYYYMM_ic_HUA_業者編號_序號.副檔名（xml、csv、xlsx、xls，壓縮檔 zip、rar 同樣命名）。
 * 例：202510_ic_HUA_0901_01.xml。回傳 { ok, month }（month＝檔名的資料月份 'YYYY-MM'）。
 */
export const TICP_NAME = /^(\d{4})(\d{2})_ic_HUA_[A-Za-z0-9]+_\d{2}\.(xml|csv|xlsx|xls|zip|rar)$/i;
export function checkTicpName(name, key) {
  const m = TICP_NAME.exec(String(name ?? '').trim());
  if (!m) return { ok: false, error: '檔名不符合 TICP 規則（例：202510_ic_HUA_0901_01.xml）' };
  const month = `${m[1]}-${m[2]}`;
  if (key && month !== key) return { ok: false, month, error: `檔名的資料月份是 ${m[1]}/${m[2]}，和上傳的月份不同` };
  return { ok: true, month };
}

/** 依表頭檢查是否符合 TICP 欄位：回傳 { ok, missing }。 */
/**
 * 派車單資料的欄位（#53，依「市民小巴預約單及營運資料索取」附表 1、2；雷門提供的派車單同附表 1）。
 * 每季要有兩種檔：派車單（每班一筆）、派車單明細（每位乘客或每張預約單一筆，以派車單號對照）。
 */
export const DISPATCH_TABLES = {
  order: { label: '派車單', fields: ['TAKE_DATE', 'OPERATOR', 'SENDORDER_ID', 'START_TIME', 'END_TIME', 'CAR_NUMBER', 'MILEAGE', 'NOTE'],
    zh: ['日期', '營運業者', '派車單號', '發車時間', '抵達時間', '車牌號碼', '班次里程', '備註'] },
  detail: { label: '派車單明細', fields: ['SENDORDER_ID', 'PASSENGER_ORDER_LIST_ID', 'TAKE_DATE', 'PAS_NAME', 'ID_TYPE', 'RESERVE_NUM', 'ACTUAL_NUM', 'START_PLACE', 'START_PLACE_LNG', 'START_PLACE_LAT',
    'START_VILLNAME', 'TAKE_TIME', 'END_PLACE', 'END_PLACE_LNG', 'END_PLACE_LAT', 'END_VILLNAME', 'AVR_TIME', 'TAKE_CONDITION', 'NOTE'] },
};

/** 派車單檔案的表頭比對：符合派車單或派車單明細其中一種。回傳 { ok, table, missing }（不符時列出較接近那一種缺的欄位）。 */
export function checkDispatchHeader(header) {
  const have = new Set((header ?? []).map((h) => String(h ?? '').trim().toUpperCase()));
  const res = Object.entries(DISPATCH_TABLES).map(([table, t]) => ({ table, missing: t.fields.filter((f, i) => !have.has(f) && !(t.zh && have.has(t.zh[i]))) }))
    .sort((a, b) => a.missing.length / DISPATCH_TABLES[a.table].fields.length - b.missing.length / DISPATCH_TABLES[b.table].fields.length);
  const best = res[0];
  return { ok: !best.missing.length, table: best.missing.length ? '' : best.table, missing: best.missing };
}

export function checkTicpHeader(header) {
  const have = new Set((header ?? []).map((h) => String(h ?? '').trim().toLowerCase()));
  const missing = TICP_FIELDS.filter((f) => !have.has(f.toLowerCase()));
  return { ok: !missing.length, missing };
}

/**
 * XML 票證檔：根元素底下每個子元素是一筆資料，第一筆的子元素名稱當作欄位。
 * doc 為 DOMParser 解析後的 Document（畫面傳入）。回傳 { rows, header }。
 */
export function readXmlRecords(doc) {
  const root = doc?.documentElement;
  if (!root || root.nodeName === 'parsererror' || doc.getElementsByTagName('parsererror').length) throw new Error('XML 格式不正確');
  const records = [...root.children];
  const header = records[0] ? [...records[0].children].map((c) => c.nodeName) : [];
  return { rows: records.length, header };
}

/**
 * 同一個月份裡「目前有效」的檔案（TICP 更新機制）：新上傳的檔案和舊檔同名＝取代舊檔，名稱不同＝新增資料。
 * list 為新的在前；申請變更中、被駁回的那次上傳不算。回傳 [{ ...file, uploadedAt }]，依檔名排序。
 */
export function effectiveFiles(list) {
  const map = new Map();
  for (const u of [...(list ?? [])].reverse()) {
    if (u.change === 'pending' || u.change === 'rejected') continue;
    for (const f of uploadFiles(u)) map.set(f.fileName, { ...f, uploadedAt: u.uploadedAt });
  }
  return [...map.values()].sort((a, b) => a.fileName.localeCompare(b.fileName));
}

/** 這次上傳的某個檔案後來被同名檔取代了沒有。 */
export const isReplaced = (list, upload, fileName) => (list ?? []).some((u) => u !== upload && u.uploadedAt > upload.uploadedAt
  && u.change !== 'pending' && u.change !== 'rejected' && uploadFiles(u).some((f) => f.fileName === fileName));

/** 是否晚於期限上傳（用上傳時間的日期比對，台灣時間）。 */
export function isLate(upload, key, kind = 'ticket') {
  return localDate(upload.uploadedAt) > dueWindow(key, kind).to;
}

/** ISO 時間 → 台灣日期 'YYYY-MM-DD'（原型固定 UTC+8）。 */
export function localDate(iso) {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

/** 可以上傳的時機：該月已結束（含逾期後補傳、已上傳後更新）。 */
export const canUploadNow = (key, today, kind = 'ticket') => isKindMonth(kind, key) && today >= availableFrom(key, kind);

/** 從試算表的列（陣列的陣列）計算資料筆數：略過空白列，第一列視為表頭。 */
export function countDataRows(rows) {
  const filled = (rows ?? []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));
  return Math.max(0, filled.length - 1);
}

/**
 * 接受的檔案：票證收 CSV、Excel、XML，另可上傳 ZIP、RAR 壓縮檔（2026-12-04，取代 #44 的只收 XML／ZIP）；
 * 派車單收 CSV、Excel、XML。圖片、PDF、Word 等一律不收。
 */
export const TICKET_FILE_EXT = FILE_KINDS.ticket.ext;
export const TICKET_FILE_ACCEPT = FILE_KINDS.ticket.accept;
export const isTicketFile = (name, kind = 'ticket') => kindOf(kind).ext.includes(String(name ?? '').split('.').pop().toLowerCase()) && /\.[^.]+$/.test(name ?? '');

/** 一次上傳的檔案清單。舊紀錄只有單一 fileName／size／rows，轉成一個檔案。 */
export const uploadFiles = (u) => (u?.files?.length ? u.files : u ? [{ fileName: u.fileName, size: u.size, rows: u.rows }] : []);

/** 把同一批的檔案合併（同檔名以後加入的為準），回傳 { files, rows, size }。 */
export function mergeFiles(files) {
  const map = new Map();
  for (const f of files ?? []) map.set(f.fileName, f);
  const list = [...map.values()];
  const manual = list.filter((f) => f.manual).length;
  return { files: list, rows: list.reduce((s, f) => s + (f.rows ?? 0), 0), size: list.reduce((s, f) => s + (f.size ?? 0), 0), ...(manual ? { manual } : {}) };
}

/** 筆數文字：壓縮檔沒有自動計算筆數，標示待人工檢核。files 為檔案清單（或單一上傳紀錄）。 */
export function rowsText(filesOrUpload) {
  const files = Array.isArray(filesOrUpload) ? filesOrUpload : uploadFiles(filesOrUpload);
  const auto = files.filter((f) => !f.manual);
  const n = auto.reduce((s, f) => s + (f.rows ?? 0), 0).toLocaleString('en-US');
  if (!auto.length) return '筆數待人工檢核';
  return files.length > auto.length ? `${n} 筆＋壓縮檔待人工檢核` : `${n} 筆`;
}
