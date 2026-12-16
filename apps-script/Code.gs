/**
 * Brother's Shop: orders sheet (Google Apps Script).
 *
 * - Receives orders from the store (doPost) into the "الطلبات" tab.
 * - Styled like the hatrick dp sheet: Cairo font, dark header, banded rows,
 *   status dropdowns with colors.
 * - "ZR Express" and "DHD" tabs log every parcel sent to each carrier.
 * - "الملخص" tab: live counts and totals.
 * - Menu "🚚 Brother's Shop": batch-send orders to ZR Express / DHD through their APIs.
 *
 * Setup:
 *   1. Paste this file into Extensions > Apps Script of the orders spreadsheet.
 *   2. Set SECRET below (same text as GOOGLE_SCRIPT_SECRET in Netlify). Save.
 *   3. Run the function "setup" once (Run button) and allow the permissions.
 *   4. Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy.
 *      The web app URL stays the same.
 *   5. In the sheet: menu 🚚 Brother's Shop > 🔑 to enter your ZR Express / DHD API keys.
 */

const SECRET = 'PUT_YOUR_OWN_SECRET_HERE'; // same text as GOOGLE_SCRIPT_SECRET in Netlify
const TZ = 'Africa/Algiers';
const SHOP_NAME = "Brother's Shop";

const ORDERS = 'الطلبات';
const SUMMARY = 'الملخص';
const ZR = 'ZR Express';
const DHD = 'DHD';
const MAX_ROWS = 3000;

const COLORS = {
  header: '#242121',
  band1: '#ffffff',
  band2: '#f5f2ec',
  tabOrders: '#e8a900',
  tabZr: '#27ae60',
  tabDhd: '#2d6cdf',
  tabSummary: '#242121',
};

const CONFIRM = [
  ['لم يتم التأكيد بعد', '#fff2cc', '#7f6000'],
  ['تم التأكيد', '#d9ead3', '#274e13'],
  ['مكالمة فائتة 1', '#fce4d6', '#9c3d10'],
  ['مكالمة فائتة 2', '#f4cccc', '#990000'],
  ['مكالمة فائتة 3', '#e6b8af', '#660000'],
  ['مجدول', '#d9eaf7', '#1155cc'],
  ['ملغى', '#e6e6e6', '#666666'],
];
const SHIPPING = [
  ['لم يتم الشحن بعد', '#fff2cc', '#7f6000'],
  ['تم الشحن', '#d9eaf7', '#1155cc'],
  ['في الطريق', '#cfe2f3', '#073763'],
  ['قيد التوصيل', '#d9d2e9', '#351c75'],
  ['تم التسليم', '#d9ead3', '#274e13'],
  ['مرتجع', '#f4cccc', '#990000'],
];
const CARRIERS = [
  [ZR, '#d9ead3', '#274e13'],
  [DHD, '#cfe2f3', '#073763'],
];

// Orders tab columns, in order (the sheet is right-to-left).
const COLS = [
  { key: 'sel', title: '✔', w: 42 },
  { key: 'name', title: 'الاسم', w: 160, bold: true },
  { key: 'phone', title: 'رقم الهاتف', w: 125, bold: true, fmt: '@' },
  { key: 'wilaya', title: 'الولاية', w: 140 },
  { key: 'commune', title: 'البلدية', w: 150 },
  { key: 'delivery', title: 'نوع التوصيل', w: 130 },
  { key: 'size', title: 'المقاس', w: 70, center: true, bold: true },
  { key: 'offer', title: 'العرض المختار', w: 250 },
  { key: 'pieces', title: 'عدد القطع', w: 80, center: true },
  { key: 'qty', title: 'الكمية', w: 70, center: true },
  { key: 'subtotal', title: 'سعر المنتج (دج)', w: 120, fmt: '#,##0 "دج"' },
  { key: 'shipping', title: 'سعر التوصيل (دج)', w: 120, fmt: '#,##0 "دج"' },
  { key: 'total', title: 'السعر الإجمالي (دج)', w: 135, fmt: '#,##0 "دج"', bold: true },
  { key: 'confirm', title: 'حالة التأكيد', w: 160, bold: true },
  { key: 'carrier', title: 'شركة التوصيل', w: 130, bold: true },
  { key: 'dstatus', title: 'حالة التوصيل', w: 150, bold: true },
  { key: 'tracking', title: 'رقم التتبع', w: 170, bold: true, fmt: '@' },
  { key: 'date', title: 'تاريخ الطلب', w: 140, fmt: 'dd/mm/yyyy HH:mm' },
  { key: 'id', title: 'رقم الطلب', w: 150, fmt: '@' },
  { key: 'notes', title: 'ملاحظات', w: 220 },
  { key: 'wcode', title: 'كود الولاية', w: 85, center: true, fmt: '@' },
  { key: 'communeFr', title: 'البلدية (FR)', w: 140 },
];
const C = {}; // key -> 1-based column number
COLS.forEach((c, i) => { C[c.key] = i + 1; });

const CARRIER_COLS = [
  { title: 'تاريخ الإرسال', w: 140, fmt: 'dd/mm/yyyy HH:mm' },
  { title: 'رقم التتبع', w: 180, bold: true, fmt: '@' },
  { title: 'رقم الطلب', w: 150, fmt: '@' },
  { title: 'الاسم', w: 160, bold: true },
  { title: 'رقم الهاتف', w: 125, bold: true, fmt: '@' },
  { title: 'الولاية', w: 140 },
  { title: 'البلدية', w: 150 },
  { title: 'نوع التوصيل', w: 130 },
  { title: 'المنتج', w: 250 },
  { title: 'المبلغ (دج)', w: 120, fmt: '#,##0 "دج"', bold: true },
  { title: 'حالة التوصيل', w: 150, bold: true },
];

// ---------------------------------------------------------------- web app

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (SECRET && body.secret !== SECRET) return json_({ ok: false, error: 'bad secret' });
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      addOrder_(body.order);
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json_({ ok: true, service: 'brothers-shop-orders' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function addOrder_(o) {
  const sh = ordersSheet_();
  const row = nextRow_(sh, C.name);
  const values = rowFromOrder_(o);
  sh.getRange(row, 1, 1, COLS.length).setValues([values]);
  sh.getRange(row, C.sel).insertCheckboxes();
}

function rowFromOrder_(o) {
  const v = {
    sel: false,
    name: o.name,
    phone: String(o.phone),
    wilaya: o.wilaya,
    commune: o.commune,
    delivery: o.deliveryType === 'desk' || /مكتب/.test(o.delivery) ? 'مكتب التوصيل' : 'إلى المنزل',
    size: o.size,
    offer: o.offer,
    pieces: o.pieces,
    qty: o.qty,
    subtotal: o.subtotal,
    shipping: o.shipping,
    total: o.total,
    confirm: 'لم يتم التأكيد بعد',
    carrier: defaultCarrier_(),
    dstatus: 'لم يتم الشحن بعد',
    tracking: '',
    date: o.createdAt ? new Date(o.createdAt) : new Date(),
    id: o.id,
    notes: '',
    wcode: String(o.wilayaCode || String(o.wilaya || '').split(' ')[0] || ''),
    communeFr: o.communeFr || '',
  };
  return COLS.map((c) => v[c.key]);
}

// ---------------------------------------------------------------- menu

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("🚚 Brother's Shop")
    .addItem('📤 إرسال الطلبات المؤكدة (كلها)', 'sendConfirmed')
    .addItem('📤 إرسال الطلبات المحددة ✔ فقط', 'sendSelected')
    .addSeparator()
    .addItem('🔑 مفاتيح ZR Express', 'setZrKeys')
    .addItem('🔑 مفتاح DHD', 'setDhdKey')
    .addItem('🚚 شركة التوصيل الافتراضية', 'setDefaultCarrier')
    .addSeparator()
    .addItem('🎨 إعادة تنسيق الجدول', 'setup')
    .addToUi();
}

// ---------------------------------------------------------------- setup / styling

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  const sh = ordersSheet_();
  migrateOldOrdersTab_(ss, sh);
  carrierSheet_(ZR);
  carrierSheet_(DHD);
  summarySheet_();
  ss.setActiveSheet(sh);
  ss.moveActiveSheet(1);
  try { onOpen(); } catch (_) { /* not run from the sheet UI */ }
}

function ordersSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ORDERS);
  if (sh && sh.getRange(1, 1).getValue() === COLS[0].title) return sh;
  if (!sh) sh = ss.insertSheet(ORDERS, 0);
  styleTable_(sh, COLS, COLORS.tabOrders, 3);

  const n = MAX_ROWS - 1;
  const list = (arr) => SpreadsheetApp.newDataValidation()
    .requireValueInList(arr.map((x) => x[0]), true).setAllowInvalid(false).build();
  sh.getRange(2, C.confirm, n).setDataValidation(list(CONFIRM));
  sh.getRange(2, C.dstatus, n).setDataValidation(list(SHIPPING));
  sh.getRange(2, C.carrier, n).setDataValidation(list(CARRIERS));

  const rules = []
    .concat(colorRules_(sh.getRange(2, C.confirm, n), CONFIRM))
    .concat(colorRules_(sh.getRange(2, C.dstatus, n), SHIPPING))
    .concat(colorRules_(sh.getRange(2, C.carrier, n), CARRIERS));
  // Whole row greyed out when cancelled.
  rules.push(SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(`=$${colLetter_(C.confirm)}2="ملغى"`)
    .setFontColor('#999999')
    .setRanges([sh.getRange(2, 2, n, C.total - 1)])
    .build());
  sh.setConditionalFormatRules(rules);
  return sh;
}

function carrierSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (sh && sh.getRange(1, 1).getValue() === CARRIER_COLS[0].title) return sh;
  if (!sh) sh = ss.insertSheet(name);
  styleTable_(sh, CARRIER_COLS, name === ZR ? COLORS.tabZr : COLORS.tabDhd, 3);
  const n = MAX_ROWS - 1;
  const col = CARRIER_COLS.findIndex((c) => c.title === 'حالة التوصيل') + 1;
  sh.getRange(2, col, n).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(SHIPPING.map((x) => x[0]), true).setAllowInvalid(false).build());
  sh.setConditionalFormatRules(colorRules_(sh.getRange(2, col, n), SHIPPING));
  return sh;
}

function styleTable_(sh, cols, tabColor, frozenCols) {
  if (sh.getMaxRows() < MAX_ROWS) sh.insertRowsAfter(sh.getMaxRows(), MAX_ROWS - sh.getMaxRows());
  if (sh.getMaxColumns() < cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), cols.length - sh.getMaxColumns());
  if (sh.getMaxColumns() > cols.length) sh.deleteColumns(cols.length + 1, sh.getMaxColumns() - cols.length);
  sh.setRightToLeft(true);
  sh.setTabColor(tabColor);
  sh.getBandings().forEach((b) => b.remove());

  const all = sh.getRange(1, 1, MAX_ROWS, cols.length);
  all.setFontFamily('Cairo').setFontSize(10).setVerticalAlignment('middle');

  const header = sh.getRange(1, 1, 1, cols.length);
  header.setValues([cols.map((c) => c.title)])
    .setBackground(COLORS.header).setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center').setWrap(true);
  sh.setRowHeight(1, 42);
  sh.setRowHeightsForced(2, MAX_ROWS - 1, 34);
  sh.setFrozenRows(1);
  sh.setFrozenColumns(frozenCols);

  cols.forEach((c, i) => {
    sh.setColumnWidth(i + 1, c.w);
    const r = sh.getRange(2, i + 1, MAX_ROWS - 1);
    if (c.fmt) r.setNumberFormat(c.fmt);
    if (c.bold) r.setFontWeight('bold');
    if (c.center) r.setHorizontalAlignment('center');
  });

  const band = all.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false);
  band.setHeaderRowColor(COLORS.header).setFirstRowColor(COLORS.band1).setSecondRowColor(COLORS.band2);
}

function colorRules_(range, list) {
  return list.map(([text, bg, fg]) => SpreadsheetApp.newConditionalFormatRule()
    .whenTextEqualTo(text).setBackground(bg).setFontColor(fg).setRanges([range]).build());
}

function summarySheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SUMMARY);
  if (!sh) sh = ss.insertSheet(SUMMARY, 1);
  sh.clear();
  sh.getBandings().forEach((b) => b.remove());
  sh.setRightToLeft(true).setTabColor(COLORS.tabSummary);
  sh.setColumnWidth(1, 220).setColumnWidth(2, 140).setColumnWidth(3, 30).setColumnWidth(4, 220).setColumnWidth(5, 140);

  const O = `'${ORDERS}'!`;
  const col = (k) => `${O}${colLetter_(C[k])}2:${colLetter_(C[k])}`;
  const title = sh.getRange('A1:E1').merge();
  title.setValue(`📊 ${SHOP_NAME} — ملخص الطلبات`).setBackground(COLORS.header).setFontColor('#ffffff')
    .setFontWeight('bold').setFontSize(14).setHorizontalAlignment('center');
  sh.setRowHeight(1, 46);

  const left = [
    ['إجمالي الطلبات', `=COUNTA(${col('id')})`],
    ['طلبات اليوم', `=COUNTIFS(${col('date')},">="&TODAY())`],
    ...CONFIRM.map(([s]) => [s, `=COUNTIF(${col('confirm')},"${s}")`]),
    ['نسبة التأكيد', `=IFERROR(COUNTIF(${col('confirm')},"تم التأكيد")/COUNTA(${col('id')}),0)`],
  ];
  const right = [
    ...SHIPPING.map(([s]) => [s, `=COUNTIF(${col('dstatus')},"${s}")`]),
    [`طرود ${ZR}`, `=COUNTIFS(${col('carrier')},"${ZR}",${col('tracking')},"<>")`],
    [`طرود ${DHD}`, `=COUNTIFS(${col('carrier')},"${DHD}",${col('tracking')},"<>")`],
    ['مبيعات مسلّمة (دج)', `=SUMIF(${col('dstatus')},"تم التسليم",${col('subtotal')})`],
    ['مبيعات مؤكدة (دج)', `=SUMIF(${col('confirm')},"تم التأكيد",${col('subtotal')})`],
  ];
  const put = (rows, c) => {
    sh.getRange(2, c, 1, 2).setValues([[c === 1 ? 'التأكيد' : 'التوصيل', '']]).setFontWeight('bold')
      .setBackground('#efefef');
    rows.forEach(([label, f], i) => {
      sh.getRange(3 + i, c).setValue(label);
      sh.getRange(3 + i, c + 1).setFormula(f).setHorizontalAlignment('center').setFontWeight('bold');
    });
    return rows.length;
  };
  const nl = put(left, 1);
  const nr = put(right, 4);
  sh.getRange(3 + nl - 1, 2).setNumberFormat('0%');
  sh.getRange(3 + nr - 2, 5, 2).setNumberFormat('#,##0 "دج"');
  const used = sh.getRange(1, 1, Math.max(nl, nr) + 2, 5);
  used.setFontFamily('Cairo').setVerticalAlignment('middle');
  sh.setRowHeightsForced(2, Math.max(nl, nr) + 1, 30);
  // Status labels coloured like the dropdowns.
  const paint = (list, c) => list.forEach(([s, bg, fg], i) => {
    const idx = (c === 1 ? 2 : 0) + i;
    sh.getRange(3 + idx, c).setBackground(bg).setFontColor(fg).setFontWeight('bold');
  });
  paint(CONFIRM, 1);
  paint(SHIPPING, 4);
}

function migrateOldOrdersTab_(ss, sh) {
  const old = ss.getSheetByName('Orders');
  if (!old || old.getLastRow() < 2) return;
  const rows = old.getRange(2, 1, old.getLastRow() - 1, 15).getValues();
  rows.forEach((r) => {
    const [date, id, name, phone, offer, pieces, size, qty, wilaya, commune, delivery, subtotal, shipping, total] = r;
    if (!id || String(id) === 'TEST') return;
    let d = date;
    if (!(d instanceof Date)) {
      try { d = Utilities.parseDate(String(date), TZ, 'yyyy-MM-dd HH:mm'); } catch (_) { d = new Date(); }
    }
    addOrder_({
      createdAt: d.toISOString(), id, name, phone: String(phone).replace(/^'/, ''), offer, pieces, size, qty,
      wilaya, commune, delivery, subtotal, shipping, total,
      wilayaCode: String(wilaya).split(' ')[0],
    });
  });
  old.setName('Orders (قديم)');
  old.hideSheet();
}

// ---------------------------------------------------------------- settings

function props_() { return PropertiesService.getScriptProperties(); }
function defaultCarrier_() { return props_().getProperty('DEFAULT_CARRIER') || ZR; }

function ask_(title, prompt) {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt(title, prompt, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  return r.getResponseText().trim();
}

function setZrKeys() {
  const raw = ask_('ZR Express', 'الصق tenantId من لوحة ZR Express\n(أو الصق كامل نص المفتاح {"secretKey": ..., "tenantId": ...}):');
  if (!raw) return;
  let tenant = raw;
  let secret = '';
  try {
    const j = JSON.parse(raw);
    tenant = j.tenantId || '';
    secret = j.secretKey || '';
  } catch (_) { /* plain tenant id */ }
  if (!secret) secret = ask_('ZR Express', 'الصق secretKey:');
  if (!tenant || !secret) return;
  props_().setProperties({ ZR_TENANT: tenant.trim(), ZR_SECRET: secret.trim() });
  props_().deleteProperty('ZR_STATE');
  const ok = zrCheck_();
  SpreadsheetApp.getUi().alert(ok ? '✅ تم حفظ مفاتيح ZR Express وهي تعمل' : '⚠️ تم الحفظ لكن ZR Express رفض المفاتيح، تحقق منها');
}

function setDhdKey() {
  const token = ask_('DHD', 'الصق API Token من لوحة DHD (platform.dhd-dz.com):');
  if (!token) return;
  props_().setProperty('DHD_TOKEN', token);
  const ok = dhdCheck_();
  SpreadsheetApp.getUi().alert(ok ? '✅ تم حفظ مفتاح DHD وهو يعمل' : '⚠️ تم الحفظ لكن DHD رفض المفتاح، تحقق منه');
}

function setDefaultCarrier() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.alert('شركة التوصيل الافتراضية',
    `اضغط "Yes" لـ ${ZR} أو "No" لـ ${DHD}.\nالحالية: ${defaultCarrier_()}`, ui.ButtonSet.YES_NO_CANCEL);
  if (r === ui.Button.YES) props_().setProperty('DEFAULT_CARRIER', ZR);
  else if (r === ui.Button.NO) props_().setProperty('DEFAULT_CARRIER', DHD);
}

// ---------------------------------------------------------------- batch sending

function sendConfirmed() {
  batchSend_((r) => r[C.confirm - 1] === 'تم التأكيد', 'كل الطلبات المؤكدة التي لم تُرسل بعد');
}

function sendSelected() {
  batchSend_((r) => r[C.sel - 1] === true, 'الطلبات المحددة ✔');
}

function batchSend_(filter, label) {
  const ui = SpreadsheetApp.getUi();
  const sh = ordersSheet_();
  const last = nextRow_(sh, C.name) - 1;
  if (last < 2) { ui.alert('لا توجد طلبات'); return; }
  const data = sh.getRange(2, 1, last - 1, COLS.length).getValues();

  const picked = [];
  data.forEach((r, i) => {
    if (!filter(r)) return;
    if (String(r[C.tracking - 1]).trim()) return; // already sent
    if (r[C.confirm - 1] === 'ملغى') return;
    picked.push({ row: i + 2, r });
  });
  if (!picked.length) { ui.alert(`لا توجد طلبات للإرسال (${label}).`); return; }

  const byCarrier = { [ZR]: [], [DHD]: [] };
  picked.forEach((p) => { (byCarrier[p.r[C.carrier - 1]] || byCarrier[defaultCarrier_()]).push(p); });
  const ok = ui.alert('تأكيد الإرسال',
    `سيتم إرسال ${picked.length} طلب:\n${ZR}: ${byCarrier[ZR].length}\n${DHD}: ${byCarrier[DHD].length}\n\nمتابعة؟`,
    ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;

  const results = [];
  if (byCarrier[ZR].length) results.push(...zrSend_(byCarrier[ZR]));
  byCarrier[DHD].forEach((p) => results.push(dhdSend_(p)));

  const now = new Date();
  let sent = 0;
  const errors = [];
  results.forEach((res) => {
    const { p, carrier, tracking, error } = res;
    const r = p.r;
    if (tracking) {
      sent++;
      sh.getRange(p.row, C.tracking).setValue(tracking);
      sh.getRange(p.row, C.dstatus).setValue('تم الشحن');
      sh.getRange(p.row, C.carrier).setValue(carrier);
      sh.getRange(p.row, C.sel).setValue(false);
      const cs = carrierSheet_(carrier);
      const at = nextRow_(cs, 2);
      cs.getRange(at, 1, 1, CARRIER_COLS.length).setValues([[
        now, tracking, r[C.id - 1], r[C.name - 1], String(r[C.phone - 1]), r[C.wilaya - 1], r[C.commune - 1],
        r[C.delivery - 1], `${r[C.offer - 1]} — ${r[C.size - 1]}`, r[C.total - 1], 'تم الشحن',
      ]]);
    } else {
      errors.push(`${r[C.name - 1]} (${r[C.id - 1]}): ${error}`);
      sh.getRange(p.row, C.notes).setValue(`⚠️ ${carrier}: ${error}`);
    }
  });
  ui.alert('نتيجة الإرسال', `✅ تم إرسال ${sent} طلب` +
    (errors.length ? `\n\n⚠️ فشل ${errors.length}:\n${errors.slice(0, 10).join('\n')}` : ''), ui.ButtonSet.OK);
}

function isDesk_(r) { return /مكتب/.test(String(r[C.delivery - 1])); }
function product_(r) { return `${r[C.offer - 1]} | مقاس ${r[C.size - 1]} | x${r[C.qty - 1]}`; }
function communeOut_(r) { return String(r[C.communeFr - 1] || r[C.commune - 1]); }
function wilayaCode_(r) { return Number(String(r[C.wcode - 1] || String(r[C.wilaya - 1]).split(' ')[0])); }

// ---- ZR Express (api.zrexpress.app) ----------------------------------------
// Auth: X-Tenant (tenantId) + X-Api-Key (secretKey) from the ZR Express dashboard.

const ZR_API = 'https://api.zrexpress.app/api/v1/';

function zrHeaders_() {
  const p = props_().getProperties();
  if (!p.ZR_TENANT || !p.ZR_SECRET) throw new Error('أدخل مفاتيح ZR Express أولاً من القائمة 🔑');
  return { 'X-Tenant': p.ZR_TENANT, 'X-Api-Key': p.ZR_SECRET, accept: 'application/json' };
}

function zrPost_(path, body) {
  const res = UrlFetchApp.fetch(ZR_API + path, {
    method: 'post',
    contentType: 'application/json',
    headers: zrHeaders_(),
    payload: JSON.stringify(body || {}),
    muteHttpExceptions: true,
    followRedirects: false,
  });
  let data = {};
  try { data = JSON.parse(res.getContentText() || '{}'); } catch (_) { /* not JSON */ }
  return { code: res.getResponseCode(), data, text: res.getContentText() };
}

function zrCheck_() {
  try { return zrPost_('territories/search', { pageNumber: 1, pageSize: 1 }).code === 200; } catch (_) { return false; }
}

function zrAll_(path, body) {
  const items = [];
  for (let page = 1; page <= 20; page++) {
    const r = zrPost_(path, Object.assign({ pageNumber: page, pageSize: 1000 }, body || {}));
    if (r.code !== 200) throw new Error(`ZR ${path}: HTTP ${r.code} ${(r.data && (r.data.detail || r.data.title)) || ''}`);
    items.push(...(r.data.items || []));
    if (!r.data.hasNext) break;
  }
  return items;
}

const norm_ = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9؀-ۿ]/g, '');

// Territory ids, stop-desk hubs and the "ready to dispatch" state, loaded once per batch.
function zrRefs_() {
  const terr = zrAll_('territories/search', { includeUnavailable: false });
  const wilayas = {};
  const communes = {};
  terr.forEach((t) => {
    if (String(t.level).toLowerCase() === 'wilaya') wilayas[Number(t.code)] = t;
  });
  terr.forEach((t) => {
    if (String(t.level).toLowerCase() !== 'wilaya' && t.parentId) {
      (communes[t.parentId] = communes[t.parentId] || []).push(t);
    }
  });
  let hubs = [];
  try { hubs = zrAll_('hubs/search', {}); } catch (_) { /* only needed for stop desk */ }
  let readyState = props_().getProperty('ZR_STATE') || '';
  if (!readyState) {
    try {
      const wf = zrPost_('workflows/search', { pageNumber: 1, pageSize: 50 }).data.items || [];
      const flow = wf.find((w) => w.isDefault) || wf[0];
      const st = flow && (flow.states || []).find((x) =>
        /ready.?to.?dispatch|pret.?a.?expedier|prete?.?a.?expedier/i.test(norm_(x.name) + ' ' + norm_(x.description)));
      if (st) readyState = st.id;
    } catch (_) { /* fall back to ZR's default state */ }
  }
  return { wilayas, communes, hubs, readyState };
}

function zrParcel_(r, refs) {
  const w = refs.wilayas[wilayaCode_(r)];
  if (!w) throw new Error(`الولاية ${wilayaCode_(r)} غير موجودة في ZR`);
  const c = matchCommune_(communeOut_(r), refs.communes[w.id] || [], 'name');
  if (!c) throw new Error(`البلدية "${communeOut_(r)}" غير موجودة في ZR، اكتب اسمها بالفرنسية في عمود البلدية (FR)`);
  const desk = isDesk_(r);
  const parcel = {
    customer: {
      customerId: Utilities.getUuid(),
      name: String(r[C.name - 1]).slice(0, 100),
      phone: { number1: '+213' + String(r[C.phone - 1]).replace(/^0/, '') },
    },
    deliveryAddress: {
      street: communeOut_(r),
      city: w.name,
      district: c.name,
      country: 'algeria',
      cityTerritoryId: w.id,
      districtTerritoryId: c.id,
    },
    orderedProducts: [{
      productName: String(r[C.offer - 1]).replace(/\|/g, '-').slice(0, 100),
      unitPrice: Math.round(Number(r[C.subtotal - 1]) / Math.max(1, Number(r[C.qty - 1]))),
      quantity: Math.max(1, Number(r[C.qty - 1])),
      stockType: 'none',
    }],
    amount: Number(r[C.total - 1]),
    description: product_(r).replace(/\|/g, '-').slice(0, 250),
    deliveryType: desk ? 'pickup-point' : 'home',
    externalId: String(r[C.id - 1]),
  };
  if (desk) {
    const hubs = refs.hubs.filter((h) => h.address && h.address.cityTerritoryId === w.id &&
      (h.isPickupPoint || /stop/i.test(String(h.type))));
    const hub = hubs.find((h) => h.address.districtTerritoryId === c.id) || hubs[0];
    if (!hub) throw new Error(`لا يوجد مكتب ZR (Stop desk) في ${w.name}`);
    parcel.hubId = hub.id;
  }
  if (refs.readyState) parcel.stateId = refs.readyState;
  return parcel;
}

function zrSend_(list) {
  let refs;
  try { refs = zrRefs_(); } catch (e) { return list.map((p) => ({ p, carrier: ZR, error: e.message })); }
  const out = [];
  const ready = [];
  list.forEach((p) => {
    try { ready.push({ p, parcel: zrParcel_(p.r, refs) }); } catch (e) { out.push({ p, carrier: ZR, error: e.message }); }
  });
  for (let i = 0; i < ready.length; i += 50) {
    const chunk = ready.slice(i, i + 50);
    try {
      const res = zrPost_('parcels/bulk', { parcels: chunk.map((x) => x.parcel) });
      const ok = res.data.successes || [];
      const bad = res.data.failures || [];
      chunk.forEach((x, j) => {
        const s = ok.find((o) => o.index === j) || ok.find((o) => o.externalId === x.parcel.externalId);
        const f = bad.find((o) => o.index === j) || bad.find((o) => o.externalId === x.parcel.externalId);
        if (s && s.trackingNumber) out.push({ p: x.p, carrier: ZR, tracking: s.trackingNumber });
        else {
          const why = (f && f.errorMessage) || res.data.detail || res.data.title ||
            (res.data.errors && JSON.stringify(res.data.errors)) || `HTTP ${res.code}`;
          out.push({ p: x.p, carrier: ZR, error: String(why).slice(0, 200) });
        }
      });
    } catch (e) {
      chunk.forEach((x) => out.push({ p: x.p, carrier: ZR, error: e.message }));
    }
  }
  return out;
}

// ---- DHD (Ecotrack API) ---------------------------------------------------

// dhd.ecotrack.dz redirects here; a redirect would turn the POST into a GET.
const DHD_API = 'https://platform.dhd-dz.com/api/v1/';

function dhdHeaders_() {
  const t = props_().getProperty('DHD_TOKEN');
  if (!t) throw new Error('أدخل مفتاح DHD أولاً من القائمة 🔑');
  return { Authorization: 'Bearer ' + t };
}

function dhdCheck_() {
  try {
    return UrlFetchApp.fetch(DHD_API + 'get/wilayas', { headers: dhdHeaders_(), muteHttpExceptions: true, followRedirects: false })
      .getResponseCode() === 200;
  } catch (_) { return false; }
}

// DHD's own commune list for one wilaya, so names are sent with DHD's exact spelling.
const DHD_COMMUNES_ = {};
function dhdCommunes_(code) {
  if (DHD_COMMUNES_[code]) return DHD_COMMUNES_[code];
  const res = UrlFetchApp.fetch(DHD_API + 'get/communes?wilaya_id=' + code, {
    headers: dhdHeaders_(), muteHttpExceptions: true, followRedirects: false,
  });
  if (res.getResponseCode() !== 200) throw new Error(`DHD communes: HTTP ${res.getResponseCode()}`);
  const body = JSON.parse(res.getContentText() || '{}');
  const raw = Array.isArray(body) ? body : Object.values(body.data || body);
  const list = raw.filter((c) => c && c.nom && (c.wilaya_id == null || Number(c.wilaya_id) === Number(code)));
  DHD_COMMUNES_[code] = list;
  return list;
}

// Closest names, to show in the error when nothing matches.
function closest_(name, list, key, n) {
  const w = norm_(name);
  return list.map((x) => [lev_(norm_(x[key]), w), x[key]]).sort((a, b) => a[0] - b[0]).slice(0, n).map((x) => x[1]);
}

function lev_(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

// Finds the commune in a list by name: exact (ignoring accents, hyphens, spaces, case),
// then contained, then closest spelling (small typos like Aissa / Aissi).
function matchCommune_(name, list, key) {
  const w = norm_(name).replace(/^(el|al)/, '');
  const n = (x) => norm_(x[key]).replace(/^(el|al)/, '');
  let hit = list.find((x) => n(x) === w);
  if (!hit) hit = list.find((x) => n(x).length > 3 && (n(x).indexOf(w) >= 0 || w.indexOf(n(x)) >= 0));
  if (!hit && w.length > 3) {
    let best = null;
    let bestD = 99;
    list.forEach((x) => { const dd = lev_(n(x), w); if (dd < bestD) { bestD = dd; best = x; } });
    if (best && bestD <= Math.max(2, Math.floor(w.length / 5))) hit = best;
  }
  return hit || null;
}

function dhdSend_(p) {
  const r = p.r;
  try {
    const code = wilayaCode_(r);
    const list = dhdCommunes_(code);
    if (!list.length) throw new Error(`DHD لا يوصل إلى الولاية ${code}`);
    const desk = isDesk_(r);
    let c = matchCommune_(communeOut_(r), list, 'nom');
    if (!c) {
      throw new Error(`البلدية "${communeOut_(r)}" غير موجودة عند DHD (${list.length} بلدية في الولاية ${code}). ` +
        `الأقرب: ${closest_(communeOut_(r), list, 'nom', 3).join(' / ')} — اكتب الاسم الصحيح في عمود البلدية (FR)`);
    }
    if (Number(c.is_active) === 0) throw new Error(`DHD لا يوصل حالياً إلى بلدية ${c.nom}`);
    if (desk && Number(c.has_stop_desk) !== 1) {
      // Stop desk: use the wilaya's commune that has a DHD office.
      const office = list.find((x) => Number(x.has_stop_desk) === 1 && Number(x.is_active) !== 0);
      if (!office) throw new Error(`لا يوجد مكتب DHD في الولاية ${code}`);
      c = office;
    }
    const res = UrlFetchApp.fetch(DHD_API + 'create/order', {
      method: 'post',
      contentType: 'application/json',
      headers: dhdHeaders_(),
      payload: JSON.stringify({
        reference: String(r[C.id - 1]),
        nom_client: String(r[C.name - 1]),
        telephone: String(r[C.phone - 1]),
        adresse: `${c.nom}, ${r[C.wilaya - 1]}`,
        commune: c.nom,
        code_wilaya: code,
        montant: Number(r[C.total - 1]),
        remarque: '',
        produit: product_(r),
        type: 1,
        stop_desk: desk ? 1 : 0,
      }),
      muteHttpExceptions: true,
      followRedirects: false,
    });
    const body = JSON.parse(res.getContentText() || '{}');
    if (body.success && body.tracking) return { p, carrier: DHD, tracking: body.tracking };
    const msg = body.message || (body.errors && JSON.stringify(body.errors)) || `HTTP ${res.getResponseCode()}`;
    return { p, carrier: DHD, error: String(msg).slice(0, 200) };
  } catch (e) {
    return { p, carrier: DHD, error: e.message };
  }
}

// ---------------------------------------------------------------- helpers

// First empty row, judged by one column (checkbox columns don't count).
function nextRow_(sh, col) {
  const last = sh.getLastRow();
  if (last < 2) return 2;
  const v = sh.getRange(2, col, last - 1, 1).getValues();
  let i = v.length;
  while (i > 0 && String(v[i - 1][0]) === '') i--;
  return i + 2;
}

function colLetter_(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
