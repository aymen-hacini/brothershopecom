// Netlify Function: POST /api/order
import orderLib from '../../lib/order.js';

const { processOrder, checkSetup } = orderLib;

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export default async (req, context) => {
  if (req.method === 'GET') return json(200, await checkSetup(new URL(req.url).searchParams.get('test')));
  if (req.method !== 'POST') return json(405, { ok: false });
  const raw = await req.text();
  if (raw.length > 10000) return json(413, { ok: false });
  let body;
  try { body = JSON.parse(raw); } catch (_) { return json(400, { ok: false, message: 'طلب غير صالح' }); }
  const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || '';
  const ua = req.headers.get('user-agent') || '';
  const { status, body: out } = await processOrder(body, ip, ua);
  return json(status, out);
};

export const config = { path: '/api/order' };
