'use strict';

// Order logic shared by the Netlify Function (netlify/functions/order.mjs)
// and the local dev server (server.js): validation, pricing, Telegram, Google Sheets.

const crypto = require('crypto');
const WILAYAS = require('../public/data/wilayas.json');
const COMMUNES_FR = require('./communes-fr.json'); // Arabic -> French names, carriers need them

const env = () => ({
  token: process.env.TELEGRAM_BOT_TOKEN || '',
  // One or more chat ids, comma separated (e.g. your own id and a group id).
  chatIds: (process.env.TELEGRAM_CHAT_ID || '').split(',').map((s) => s.trim()).filter(Boolean),
  sheetUrl: process.env.GOOGLE_SCRIPT_URL || '',
  sheetSecret: process.env.GOOGLE_SCRIPT_SECRET || '',
  pixelId: process.env.META_PIXEL_ID || '',
  capiToken: process.env.META_CAPI_TOKEN || '',
  capiTestCode: process.env.META_TEST_EVENT_CODE || '',
});

// Prices are decided here, never trusted from the browser.
const OFFERS = {
  1: { label: 'العرض الأول: 10 قطع (2 ديباردور + 2 بوكسر + 6 جوارب)', pieces: 10, price: 1900 },
  2: { label: 'العرض الثاني: 20 قطعة (4 ديباردور + 4 بوكسر + 12 جوارب)', pieces: 20, price: 3300 },
  // /pack2 landing page
  10: { label: 'باك الراحة: 10 قطع (5 ديباردور + 5 بوكسر)', pieces: 10, price: 3400 },
};
const SIZES = ['M', 'L', 'XL', 'XXL'];
const WILAYA_BY_CODE = new Map(WILAYAS.map((w) => [w.code, w]));

// ---------- validation ----------

function normalizePhone(raw) {
  let p = String(raw || '').replace(/[\s\-.()]/g, '');
  p = p.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)); // Arabic-Indic digits
  if (p.startsWith('+213')) p = '0' + p.slice(4);
  else if (p.startsWith('00213')) p = '0' + p.slice(5);
  else if (p.startsWith('213') && p.length === 12) p = '0' + p.slice(3);
  return p;
}

function validateOrder(body) {
  const errors = {};
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 3 || name.length > 60 || !/^[\p{L}\s'.-]+$/u.test(name)) {
    errors.name = 'الرجاء إدخال الاسم الكامل (حروف فقط)';
  }
  const phone = normalizePhone(body.phone);
  if (!/^0[567]\d{8}$/.test(phone)) {
    errors.phone = 'رقم الهاتف غير صحيح: 10 أرقام ويبدأ بـ 05 أو 06 أو 07';
  }
  const offer = OFFERS[Number(body.offer)];
  if (!offer) errors.offer = 'اختر العرض';
  const size = String(body.size || '');
  if (!SIZES.includes(size)) errors.size = 'اختر المقاس';
  const wilaya = WILAYA_BY_CODE.get(String(body.wilaya || ''));
  if (!wilaya) errors.wilaya = 'اختر الولاية';
  const commune = String(body.commune || '').trim();
  if (wilaya && !wilaya.communes.includes(commune)) errors.commune = 'اختر البلدية';
  const delivery = body.delivery === 'desk' ? 'desk' : 'home';
  if (wilaya && delivery === 'desk' && wilaya.desk == null) {
    errors.delivery = 'التوصيل للمكتب غير متوفر في هذه الولاية';
  }
  const qty = Number.parseInt(body.qty, 10);
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) errors.qty = 'الكمية غير صحيحة';

  if (Object.keys(errors).length) return { errors };

  const shipping = delivery === 'desk' ? wilaya.desk : wilaya.home;
  const subtotal = offer.price * qty;
  return {
    order: {
      id: 'BS-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase(),
      createdAt: new Date().toISOString(),
      name,
      phone,
      offerId: Number(body.offer),
      offer: offer.label,
      pieces: offer.pieces * qty,
      size,
      qty,
      wilaya: `${wilaya.code} - ${wilaya.name}`,
      wilayaCode: wilaya.code,
      commune,
      communeFr: (COMMUNES_FR[wilaya.code] || {})[commune] || '',
      deliveryType: delivery,
      delivery: delivery === 'desk' ? 'مكتب التوصيل (Stop desk)' : 'إلى المنزل',
      subtotal,
      shipping,
      total: subtotal + shipping,
    },
  };
}

// ---------- outbound ----------

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

async function sendTelegram(o) {
  const { token, chatIds } = env();
  if (!token || chatIds.length === 0) throw new Error('Telegram not configured');
  const text = [
    `🛒 <b>طلب جديد</b> #${escapeHtml(o.id)}`,
    '',
    `👤 الاسم: <b>${escapeHtml(o.name)}</b>`,
    `📞 الهاتف: <a href="tel:${o.phone}">${o.phone}</a>`,
    `📦 ${escapeHtml(o.offer)}`,
    `📏 المقاس: <b>${o.size}</b>  ·  الكمية: <b>${o.qty}</b>`,
    `📍 ${escapeHtml(o.wilaya)} / ${escapeHtml(o.commune)}`,
    `🚚 ${escapeHtml(o.delivery)}`,
    '',
    `💵 المنتج: ${o.subtotal} دج`,
    `🚛 التوصيل: ${o.shipping} دج`,
    `💰 <b>المجموع: ${o.total} دج</b>`,
  ].join('\n');

  const results = await Promise.allSettled(chatIds.map(async (chatId) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(`Telegram ${res.status}: ${data.description || 'error'}`);
  }));
  if (!results.some((r) => r.status === 'fulfilled')) {
    throw new Error(results.map((r) => r.reason && r.reason.message).join('; '));
  }
}

async function sendSheet(o) {
  const { sheetUrl, sheetSecret } = env();
  if (!sheetUrl) throw new Error('Google Sheet not configured');
  const res = await fetch(sheetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: sheetSecret, order: o }),
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  const txt = await res.text();
  let data = {};
  try { data = JSON.parse(txt); } catch (_) { /* Apps Script returned HTML */ }
  if (!res.ok || !data.ok) throw new Error(`Sheet ${res.status}: ${data.error || txt.slice(0, 120)}`);
}

// ---------- Meta Conversions API (server-side Purchase) ----------

const GRAPH = 'https://graph.facebook.com/v26.0';
const sha = (v) => crypto.createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex');

async function sendCapi(o, meta = {}) {
  const { pixelId, capiToken, capiTestCode } = env();
  if (!pixelId || !capiToken) return 'skipped';
  const parts = o.name.split(' ');
  const user = {
    ph: [sha('213' + o.phone.slice(1))],
    external_id: [sha(o.phone)],
    fn: [sha(parts[0])],
    country: [sha('dz')],
  };
  if (parts.length > 1) user.ln = [sha(parts.slice(1).join(' '))];
  if (o.communeFr) user.ct = [sha(o.communeFr.replace(/[^a-z]/gi, ''))];
  if (meta.ip) user.client_ip_address = meta.ip;
  if (meta.ua) user.client_user_agent = meta.ua;
  if (meta.fbp) user.fbp = meta.fbp;
  if (meta.fbc) user.fbc = meta.fbc;
  const body = {
    data: [{
      event_name: 'Purchase',
      event_time: Math.floor(Date.now() / 1000),
      event_id: o.id, // same id as the browser pixel event, so Meta counts it once
      action_source: 'website',
      event_source_url: meta.url || undefined,
      user_data: user,
      custom_data: {
        currency: 'DZD',
        value: o.total,
        content_type: 'product',
        content_ids: [`offer-${o.offerId}`],
        content_name: o.offer,
        num_items: o.pieces,
        order_id: o.id,
      },
    }],
  };
  if (capiTestCode) body.test_event_code = capiTestCode;
  const res = await fetch(`${GRAPH}/${pixelId}/events?access_token=${encodeURIComponent(capiToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Meta ${res.status}: ${(data.error && data.error.message) || 'error'}`);
  return data;
}

// ---------- tiny rate limiter (per IP, in memory) ----------

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 5;
}

// ---------- http ----------

// ---------- one entry point for any host ----------

// Takes the parsed JSON body and client IP, returns { status, body } to send back.
async function processOrder(body, ip, ua) {
  if (!body || typeof body !== 'object') {
    return { status: 400, body: { ok: false, message: 'طلب غير صالح' } };
  }
  // Honeypot: bots fill the hidden "website" field. Pretend success, send nothing.
  if (body.website) return { status: 200, body: { ok: true, id: 'BS-OK', total: 0 } };

  if (rateLimited(ip || 'unknown')) {
    return { status: 429, body: { ok: false, message: 'عدد كبير من الطلبات، حاول بعد قليل أو اتصل بنا' } };
  }

  const { order, errors } = validateOrder(body);
  if (errors) return { status: 422, body: { ok: false, errors } };

  const meta = {
    ip, ua,
    fbp: typeof body.fbp === 'string' ? body.fbp.slice(0, 200) : '',
    fbc: typeof body.fbc === 'string' ? body.fbc.slice(0, 300) : '',
    url: typeof body.pageUrl === 'string' && /^https?:\/\//.test(body.pageUrl) ? body.pageUrl.slice(0, 500) : '',
  };
  const [tg, sheet, capi] = await Promise.allSettled([sendTelegram(order), sendSheet(order), sendCapi(order, meta)]);
  if (capi.status === 'rejected') console.error(`[order ${order.id}] meta capi failed:`, capi.reason.message);
  if (tg.status === 'rejected') console.error(`[order ${order.id}] telegram failed:`, tg.reason.message);
  if (sheet.status === 'rejected') console.error(`[order ${order.id}] sheet failed:`, sheet.reason.message);

  if (tg.status === 'rejected' && sheet.status === 'rejected') {
    console.error(`[order ${order.id}] LOST ORDER:`, JSON.stringify(order));
    return { status: 502, body: { ok: false, message: 'تعذر إرسال الطلب، حاول مرة أخرى أو اتصل بنا' } };
  }
  console.log(`[order ${order.id}] ok total=${order.total} wilaya=${order.wilaya}`);
  return { status: 200, body: { ok: true, id: order.id, total: order.total } };
}

// Health check for GET /api/order: says what is configured and reachable, never the values.
async function checkSetup(testKey) {
  const e = env();
  const out = {
    telegramToken: !!e.token,
    telegramChatIds: e.chatIds.length,
    sheetUrl: e.sheetUrl ? (e.sheetUrl.endsWith('/exec') ? 'ok' : 'must end with /exec') : 'missing',
    sheetSecret: !!e.sheetSecret,
    metaPixelId: e.pixelId || 'missing',
    metaCapiToken: !!e.capiToken,
  };
  try {
    const r = await fetch(`https://api.telegram.org/bot${e.token}/getMe`, { signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    out.telegramBot = d.ok ? '@' + d.result.username : (d.description || 'error');
  } catch (err) { out.telegramBot = 'error: ' + err.message; }
  if (e.pixelId && e.capiToken) {
    try {
      const r = await fetch(`${GRAPH}/${e.pixelId}?fields=name&access_token=${encodeURIComponent(e.capiToken)}`,
        { signal: AbortSignal.timeout(8000) });
      const d = await r.json();
      out.metaPixel = d.name ? `ok (${d.name})` : ((d.error && d.error.message) || `HTTP ${r.status}`);
    } catch (err) { out.metaPixel = 'error: ' + err.message; }
  }
  if (e.sheetUrl) {
    try {
      const r = await fetch(e.sheetUrl, { redirect: 'follow', signal: AbortSignal.timeout(10000) });
      const t = await r.text();
      out.sheetScript = t.includes('brothers-shop-orders') ? 'ok' : `not reachable as Anyone (HTTP ${r.status})`;
    } catch (err) { out.sheetScript = 'error: ' + err.message; }
  }
  // With ?test=<GOOGLE_SCRIPT_SECRET>, write one TEST row and show the script's exact answer.
  if (testKey && e.sheetSecret && testKey === e.sheetSecret) {
    try {
      const r = await fetch(e.sheetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ secret: e.sheetSecret, order: {
          id: 'TEST', createdAt: new Date().toISOString(), name: 'TEST', phone: '0500000000', offer: 'TEST',
          pieces: 0, size: '-', qty: 0, wilaya: '-', commune: '-', delivery: '-', subtotal: 0, shipping: 0, total: 0,
        } }),
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      out.sheetTestStatus = r.status;
      out.sheetTestAnswer = (await r.text()).slice(0, 300);
    } catch (err) { out.sheetTestAnswer = 'error: ' + err.message; }
  }
  return out;
}

module.exports = { sendCapi, checkSetup, processOrder, validateOrder, normalizePhone, env };
