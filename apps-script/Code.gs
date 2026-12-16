/**
 * Brother's Shop: Google Sheets order receiver.
 * Paste this into Extensions > Apps Script of your orders spreadsheet,
 * set SECRET below to the same value as GOOGLE_SCRIPT_SECRET on Render,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 */
const SECRET = 'PUT_YOUR_OWN_SECRET_HERE'; // same text as GOOGLE_SCRIPT_SECRET in Netlify
const SHEET_NAME = 'Orders';
const HEADERS = ['التاريخ', 'رقم الطلب', 'الاسم', 'الهاتف', 'العرض', 'عدد القطع', 'المقاس', 'الكمية',
  'الولاية', 'البلدية', 'التوصيل', 'سعر المنتج', 'سعر التوصيل', 'المجموع', 'الحالة'];

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (SECRET && body.secret !== SECRET) return json({ ok: false, error: 'bad secret' });
    const o = body.order;
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      let sh = ss.getSheetByName(SHEET_NAME);
      if (!sh) sh = ss.insertSheet(SHEET_NAME);
      if (sh.getLastRow() === 0) {
        sh.appendRow(HEADERS);
        sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
        sh.setFrozenRows(1);
        sh.setRightToLeft(true);
      }
      const date = Utilities.formatDate(new Date(o.createdAt), 'Africa/Algiers', 'yyyy-MM-dd HH:mm');
      sh.appendRow([date, o.id, o.name, "'" + o.phone, o.offer, o.pieces, o.size, o.qty,
        o.wilaya, o.commune, o.delivery, o.subtotal, o.shipping, o.total, 'جديد']);
    } finally {
      lock.releaseLock();
    }
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json({ ok: true, service: 'brothers-shop-orders' });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
