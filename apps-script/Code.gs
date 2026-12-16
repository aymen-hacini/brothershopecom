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
  const token = ask_('ZR Express', 'الصق Token من لوحة ZR Express (Procolis):');
  if (!token) return;
  const key = ask_('ZR Express', 'الصق Key من لوحة ZR Express:');
  if (!key) return;
  props_().setProperties({ ZR_TOKEN: token, ZR_KEY: key });
  const ok = zrCheck_();
  SpreadsheetApp.getUi().alert(ok ? '✅ تم حفظ مفاتيح ZR Express وهي تعمل' : '⚠️ تم الحفظ لكن ZR Express رفض المفاتيح، تحقق منها');
}

function setDhdKey() {
  const token = ask_('DHD', 'الصق API Token من لوحة DHD (dhd.ecotrack.dz):');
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

// ---- ZR Express (Procolis API) -------------------------------------------

function zrHeaders_() {
  const p = props_().getProperties();
  if (!p.ZR_TOKEN || !p.ZR_KEY) throw new Error('أدخل مفاتيح ZR Express أولاً من القائمة 🔑');
  return { token: p.ZR_TOKEN, key: p.ZR_KEY };
}

function zrCheck_() {
  try {
    const res = UrlFetchApp.fetch('https://procolis.com/api_v1/token', { headers: zrHeaders_(), muteHttpExceptions: true });
    return res.getResponseCode() === 200 && /activ/i.test(res.getContentText());
  } catch (_) { return false; }
}

function zrSend_(list) {
  let headers;
  try { headers = zrHeaders_(); } catch (e) { return list.map((p) => ({ p, carrier: ZR, error: e.message })); }
  const out = [];
  for (let i = 0; i < list.length; i += 50) {
    const chunk = list.slice(i, i + 50);
    const colis = chunk.map(({ r }) => ({
      Tracking: '',
      TypeLivraison: isDesk_(r) ? '1' : '0',
      TypeColis: '0',
      Confrimee: '1', // (sic) the API's own spelling
      Client: String(r[C.name - 1]),
      MobileA: String(r[C.phone - 1]),
      MobileB: '',
      Adresse: `${communeOut_(r)}, ${r[C.wilaya - 1]}`,
      IDWilaya: String(wilayaCode_(r)),
      Commune: communeOut_(r),
      Total: String(r[C.total - 1]),
      Note: String(r[C.notes - 1] || '').replace(/^⚠️.*$/, ''),
      TProduit: product_(r),
      id_Externe: String(r[C.id - 1]),
      Source: SHOP_NAME,
    }));
    try {
      const res = UrlFetchApp.fetch('https://procolis.com/api_v1/add_colis', {
        method: 'post',
        contentType: 'application/json',
        headers,
        payload: JSON.stringify({ Colis: colis }),
        muteHttpExceptions: true,
      });
      const body = JSON.parse(res.getContentText() || '{}');
      const back = body.Colis || [];
      chunk.forEach((p, j) => {
        const b = back.find((x) => String(x.id_Externe) === String(p.r[C.id - 1])) || back[j] || {};
        if (b.MessageRetour === 'Good' && b.Tracking) out.push({ p, carrier: ZR, tracking: b.Tracking });
        else out.push({ p, carrier: ZR, error: b.MessageRetour || `HTTP ${res.getResponseCode()}` });
      });
    } catch (e) {
      chunk.forEach((p) => out.push({ p, carrier: ZR, error: e.message }));
    }
  }
  return out;
}

// ---- DHD (Ecotrack API) ---------------------------------------------------

const DHD_API = 'https://dhd.ecotrack.dz/api/v1/';

function dhdHeaders_() {
  const t = props_().getProperty('DHD_TOKEN');
  if (!t) throw new Error('أدخل مفتاح DHD أولاً من القائمة 🔑');
  return { Authorization: 'Bearer ' + t };
}

function dhdCheck_() {
  try {
    return UrlFetchApp.fetch(DHD_API + 'get/wilayas', { headers: dhdHeaders_(), muteHttpExceptions: true })
      .getResponseCode() === 200;
  } catch (_) { return false; }
}

function dhdSend_(p) {
  const r = p.r;
  try {
    const res = UrlFetchApp.fetch(DHD_API + 'create/order', {
      method: 'post',
      contentType: 'application/json',
      headers: dhdHeaders_(),
      payload: JSON.stringify({
        reference: String(r[C.id - 1]),
        nom_client: String(r[C.name - 1]),
        telephone: String(r[C.phone - 1]),
        adresse: `${communeOut_(r)}, ${r[C.wilaya - 1]}`,
        commune: communeOut_(r),
        code_wilaya: wilayaCode_(r),
        montant: Number(r[C.total - 1]),
        remarque: '',
        produit: product_(r),
        type: 1,
        stop_desk: isDesk_(r) ? 1 : 0,
      }),
      muteHttpExceptions: true,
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
