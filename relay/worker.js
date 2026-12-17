// Cloudflare Worker: carries phones' guesses to the TV, kept in a D1 database.
//
// ntfy.sh refuses what web pages publish (since December 2026),
// and its free quota is counted per IP address,
// which Cloudflare shares between Workers. So the quiz keeps its own messages.
//
// POST /babyquiz-<game id>: a phone's latest guesses (at most 8 KB).
// GET /babyquiz-<game id>?since=<id>: the TV reads the messages after id,
// as [{id, time, message}], time in unix seconds.
// Only from the quiz's own pages. Messages are deleted after 12 hours.
// Needs a D1 binding named DB; the table is created on first use.

const ALLOWED_ORIGINS = ['https://bouliboule.github.io', 'http://localhost:8765'];
const TOPIC = /^\/(babyquiz-[a-z2-9]{12})$/;
const MAX_BODY = 8192;
const KEEP = 12 * 3600;
let ready = null;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (!allowed) return reply(403, { error: 'origin not allowed' });
    const url = new URL(request.url);
    const topic = url.pathname.match(TOPIC)?.[1];
    if (!topic) return reply(404, { error: 'unknown topic' });
    ready ||= env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, time INTEGER NOT NULL, body TEXT NOT NULL)'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS msgs_topic ON msgs (topic, id)'),
    ]).catch((e) => { ready = null; throw e; }); // try again on the next request
    await ready;
    const now = Math.floor(Date.now() / 1000);

    if (request.method === 'GET') {
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const { results } = await env.DB.prepare('SELECT id, time, body AS message FROM msgs WHERE topic = ? AND id > ? AND time > ? ORDER BY id LIMIT 500')
        .bind(topic, since, now - KEEP).all();
      return reply(200, results);
    }
    if (request.method !== 'POST') return reply(405, { error: 'GET or POST only' });
    const body = await request.text();
    if (body.length > MAX_BODY) return reply(413, { error: 'too large' });
    const row = await env.DB.prepare('INSERT INTO msgs (topic, time, body) VALUES (?, ?, ?) RETURNING id').bind(topic, now, body).first();
    if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM msgs WHERE time < ?').bind(now - KEEP).run();
    return reply(200, { id: row.id, time: now });
  },
};
