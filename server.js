'use strict';

// Brother's Shop: one-page COD store.
// Zero-dependency Node server (Node 18+): serves /public and handles POST /api/order,
// forwarding each order to Telegram and to a Google Sheet (via an Apps Script web app).

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
// One or more chat ids, comma separated (e.g. your own id and a group id).
const TELEGRAM_CHAT_IDS = (process.env.TELEGRAM_CHAT_ID || '')
  .split(',').map((s) => s.trim()).filter(Boolean);
const GOOGLE_SCRIPT_URL = process.env.GOOGLE_SCRIPT_URL || '';
const GOOGLE_SCRIPT_SECRET = process.env.GOOGLE_SCRIPT_SECRET || '';

const PUBLIC_DIR = path.join(__dirname, 'public');

// Prices are decided here, never trusted from the browser.
const OFFERS = {
  1: { label: 'العرض الأول: 10 قطع (2 ديباردور + 2 بوكسر + 6 جوارب)', pieces: 10, price: 1900 },
  2: { label: 'العرض الثاني: 20 قطعة (4 ديباردور + 4 بوكسر + 12 جوارب)', pieces: 20, price: 2900 },
  3: { label: 'العرض الثالث: 44 قطعة (10 ديباردور + 10 بوكسر + 24 جوارب)', pieces: 44, price: 5900 },
};
const SIZES = ['M', 'L', 'XL', 'XXL'];
const WILAYAS = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'data', 'wilayas.json'), 'utf8'));
const WILAYA_BY_CODE = new Map(WILAYAS.map((w) => [w.code, w]));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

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
      commune,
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
  if (!TELEGRAM_BOT_TOKEN || TELEGRAM_CHAT_IDS.length === 0) throw new Error('Telegram not configured');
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

  const results = await Promise.allSettled(TELEGRAM_CHAT_IDS.map(async (chatId) => {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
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
  if (!GOOGLE_SCRIPT_URL) throw new Error('Google Sheet not configured');
  const res = await fetch(GOOGLE_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: GOOGLE_SCRIPT_SECRET, order: o }),
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  const txt = await res.text();
  let data = {};
  try { data = JSON.parse(txt); } catch (_) { /* Apps Script returned HTML */ }
  if (!res.ok || !data.ok) throw new Error(`Sheet ${res.status}: ${data.error || txt.slice(0, 120)}`);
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

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 10_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleOrder(req, res) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (_) {
    return sendJson(res, 400, { ok: false, message: 'طلب غير صالح' });
  }

  // Honeypot: bots fill the hidden "website" field. Pretend success, send nothing.
  if (body.website) return sendJson(res, 200, { ok: true, id: 'BS-OK' });

  if (rateLimited(ip)) {
    return sendJson(res, 429, { ok: false, message: 'عدد كبير من الطلبات، حاول بعد قليل أو اتصل بنا' });
  }

  const { order, errors } = validateOrder(body);
  if (errors) return sendJson(res, 422, { ok: false, errors });

  const [tg, sheet] = await Promise.allSettled([sendTelegram(order), sendSheet(order)]);
  if (tg.status === 'rejected') console.error(`[order ${order.id}] telegram failed:`, tg.reason.message);
  if (sheet.status === 'rejected') console.error(`[order ${order.id}] sheet failed:`, sheet.reason.message);

  if (tg.status === 'rejected' && sheet.status === 'rejected') {
    console.error(`[order ${order.id}] LOST ORDER:`, JSON.stringify(order));
    return sendJson(res, 502, { ok: false, message: 'تعذر إرسال الطلب، حاول مرة أخرى أو اتصل بنا' });
  }
  console.log(`[order ${order.id}] ok total=${order.total} wilaya=${order.wilaya}`);
  return sendJson(res, 200, { ok: true, id: order.id, total: order.total });
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  if (urlPath.endsWith('/')) filePath = path.join(filePath, 'index.html');

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      // Unknown paths fall back to the landing page.
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const cache = ext === '.html' ? 'no-cache' : 'public, max-age=604800';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.url === '/health') return sendJson(res, 200, { ok: true });
  if (req.url === '/api/order') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false });
    return handleOrder(req, res).catch((e) => {
      console.error('order handler crashed:', e);
      sendJson(res, 500, { ok: false, message: 'خطأ في الخادم' });
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false });
  return serveStatic(req, res);
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Brother's Shop running on :${PORT}`);
    if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_IDS.length) console.warn('! TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set');
    if (!GOOGLE_SCRIPT_URL) console.warn('! GOOGLE_SCRIPT_URL not set');
  });
}

module.exports = { validateOrder, normalizePhone, server };
