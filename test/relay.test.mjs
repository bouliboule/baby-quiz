import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

// Cloudflare's D1 is SQLite: the same few calls, on a database in memory.
function d1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args),
    run: async () => db.prepare(sql).run(...args),
  });
  return { db, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}
const PAGE = 'https://bouliboule.github.io';
const TOPIC = '/babyquiz-abcdefghjkmn';
let env, relay, n = 0;
const call = async (path, { origin = PAGE, ...init } = {}) => {
  const res = await relay.fetch(new Request('https://relay.test' + path, { ...init, headers: origin ? { Origin: origin } : {} }), env);
  return { status: res.status, cors: res.headers.get('Access-Control-Allow-Origin'), data: res.status === 204 ? null : await res.json() };
};
const post = (body, path = TOPIC) => call(path, { method: 'POST', body });
// a fresh copy each time: it remembers that it made its table
beforeEach(async () => { env = { DB: d1() }; relay = (await import(`../relay/worker.js?${n++}`)).default; });

test('the TV reads what phones sent, and only what is new', async () => {
  await post('one'); const { data: second } = await post('two');
  assert.deepEqual((await call(TOPIC)).data.map((m) => m.message), ['one', 'two']);
  await post('three');
  assert.deepEqual((await call(`${TOPIC}?since=${second.id}`)).data.map((m) => m.message), ['three']);
});

test('games do not see each other', async () => {
  await post('mine');
  assert.deepEqual((await call('/babyquiz-zzzzzzzzzzzz')).data, []);
});

test('only the quiz pages may use it', async () => {
  for (const origin of ['https://example.com', null]) {
    const res = await call(TOPIC, { origin });
    assert.deepEqual([res.status, res.cors], [403, null]);
  }
  assert.equal((await call(TOPIC)).cors, PAGE);
});

test('wrong addresses, methods and sizes are refused', async () => {
  assert.equal((await call('/other')).status, 404);
  assert.equal((await call(TOPIC, { method: 'DELETE' })).status, 405);
  assert.equal((await post('x'.repeat(8193))).status, 413);
  assert.equal((await post('x'.repeat(8192))).status, 200);
  assert.equal((await call(TOPIC, { method: 'OPTIONS' })).status, 204);
});

test('messages older than 12 hours are hidden, then deleted', async () => {
  const kept = () => env.DB.db.prepare('SELECT body FROM msgs').all().map((m) => m.body);
  const chance = mock.method(Math, 'random', () => 0.9); // now and then a message sweeps the old ones
  await post('old');
  env.DB.db.exec('UPDATE msgs SET time = time - 12 * 3600 - 5');
  await post('new');
  assert.deepEqual((await call(TOPIC)).data.map((m) => m.message), ['new']);
  assert.deepEqual(kept(), ['old', 'new']);
  chance.mock.mockImplementation(() => 0);
  await post('sweep');
  assert.deepEqual(kept(), ['new', 'sweep']);
  mock.restoreAll();
});
