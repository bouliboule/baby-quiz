// Cloudflare Worker: forwards phones' guesses to ntfy.sh.
//
// Since December 2026 ntfy.sh refuses messages published from web pages on
// other sites (HTTP 403, a CORS error in the browser). Requests from a server
// are still accepted, so phones post here and this Worker publishes for them.
// The TV still subscribes to ntfy.sh directly: subscribing from a page works.
//
// Accepts only: POST /babyquiz-<12-character game id>, a body of at most
// 8 KB, from the quiz's own pages. Optional secret NTFY_TOKEN: an ntfy.sh
// access token, so the 250 messages a day count against that account instead
// of Cloudflare's IP address, which other Workers share.

const ALLOWED_ORIGINS = ['https://bouliboule.github.io', 'http://localhost:8765'];
const TOPIC = /^\/(babyquiz-[a-z2-9]{12})$/;
const MAX_BODY = 8192;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const reply = (status, text) => new Response(text, { status, headers: { ...cors, 'Content-Type': 'text/plain' } });

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (!allowed) return reply(403, 'origin not allowed');
    if (request.method !== 'POST') return reply(405, 'POST only');
    const topic = new URL(request.url).pathname.match(TOPIC)?.[1];
    if (!topic) return reply(404, 'unknown topic');
    const body = await request.text();
    if (body.length > MAX_BODY) return reply(413, 'too large');

    const headers = env.NTFY_TOKEN ? { Authorization: `Bearer ${env.NTFY_TOKEN}` } : {};
    const r = await fetch(`https://ntfy.sh/${topic}`, { method: 'POST', body, headers });
    // Pass ntfy's status on: the phone retries on 429 (limit) and other errors.
    return reply(r.status, r.ok ? 'ok' : await r.text());
  },
};
