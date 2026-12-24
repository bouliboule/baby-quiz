import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUNDS, decodeGame, encodeGame, randomId, shuffle, topicOf } from '../js/common.js';

const game = () => ({ id: 'abcdefghjkmn', t: 'Work Xmas party', r: [
  { k: 0, t: ROUNDS[0], n: 3, names: ['Ana', 'Élodie', 'Zoë'] },
  { k: 2, t: 'Snack time', n: 2, names: ['Bob', 'Élodie'] },
] });
const old = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('a game survives the trip through the link', async () => {
  const code = await encodeGame(game());
  assert.match(code, /^z[\w-]+$/); // safe in a URL
  const back = await decodeGame(code);
  assert.deepEqual(back.r, game().r);
  assert.deepEqual([back.id, back.t, back.a], [game().id, game().t, undefined]);
});

test('answers travel only once a round is revealed', async () => {
  const back = await decodeGame(await encodeGame({ ...game(), a: [[2, 0, 1], null] }));
  assert.deepEqual(back.a, [[2, 0, 1], null]);
});

test('links handed out before still open', async () => {
  assert.deepEqual((await decodeGame(old(game()))).r, game().r);
  const first = await decodeGame(old({ id: 'x', t: 'Party', n: 2, names: ['Ana', 'Bob'], a: [1, 0] }));
  assert.deepEqual(first.r, [{ k: 0, t: ROUNDS[0], n: 2, names: ['Ana', 'Bob'] }]);
  assert.deepEqual(first.a, [[1, 0]]);
});

test('a broken link is no game, never an exception', async () => {
  for (const code of ['', 'z', 'zzzz', 'eyJ', '%%%', old({}), old({ id: 'x', r: [] }), old({ id: 'x', r: [{ n: 1, names: [3] }] })]) {
    assert.equal(await decodeGame(code), null, code);
  }
});

test('a full office fits in a QR code', async () => {
  const names = Array.from({ length: 40 }, (_, i) => `Colleague Number${i}`);
  const code = await encodeGame({ id: randomId(), t: 'Work Xmas party', r: [0, 1, 2].map((k) => ({ k, t: ROUNDS[k], n: 40, names })) });
  assert.ok(code.length < 900, `${code.length} characters`);
});

test('ids are ones the relay accepts, and shuffling loses nobody', () => {
  for (let i = 0; i < 200; i++) assert.match(topicOf(randomId()), /^babyquiz-[a-z2-9]{12}$/);
  const list = [1, 2, 3, 4, 5];
  assert.deepEqual(shuffle(list).sort(), list);
  assert.deepEqual(list, [1, 2, 3, 4, 5]);
});
