'use strict';

// Local dev server (production runs on Netlify: public/ + netlify/functions/order.mjs).
// Serves /public and POST /api/order with the same logic as the Netlify Function.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { processOrder, env } = require('./lib/order');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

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
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (_) { body = null; }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const out = await processOrder(body, ip, req.headers['user-agent'] || '');
  sendJson(res, out.status, out.body);
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  if (urlPath.endsWith('/')) filePath = path.join(filePath, 'index.html');
  // Netlify-style pretty URLs: /pack2 -> public/pack2.html
  if (!path.extname(filePath) && fs.existsSync(filePath + '.html')) filePath += '.html';
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) filePath = path.join(PUBLIC_DIR, 'index.html');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

http.createServer((req, res) => {
  if (req.url === '/api/config') return sendJson(res, 200, { pixelId: env().pixelId });
  if (req.url === '/api/order') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false });
    return handleOrder(req, res).catch((e) => {
      console.error('order handler crashed:', e);
      sendJson(res, 500, { ok: false, message: 'خطأ في الخادم' });
    });
  }
  return serveStatic(req, res);
}).listen(PORT, () => {
  const e = env();
  console.log(`Brother's Shop (dev) on http://localhost:${PORT}`);
  if (!e.token || !e.chatIds.length) console.warn('! TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set');
  if (!e.sheetUrl) console.warn('! GOOGLE_SCRIPT_URL not set');
});
