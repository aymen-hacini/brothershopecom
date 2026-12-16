// Netlify Function: GET /api/config — public settings the page needs (no secrets).
export default async () => new Response(JSON.stringify({ pixelId: process.env.META_PIXEL_ID || '' }), {
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
});

export const config = { path: '/api/config' };
