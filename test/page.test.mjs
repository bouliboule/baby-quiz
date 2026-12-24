// A whole game in a real browser: the TV on one side, a phone on the other, and a made-up relay between them.
// Nothing reaches the real relay, and the photos are drawn here: no photo of anyone.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from './browser.mjs';
import { RELAY } from '../js/common.js';
import qrcode from '../vendor/qrcode.mjs';

const PEOPLE = ['alex', 'camille', 'jordan', 'marie_d'];
let site, folder;
before(async () => {
  site = await open({ root: new URL('../', import.meta.url) });
  folder = join(mkdtempSync(join(tmpdir(), 'baby-quiz-')), 'babies');
  mkdirSync(folder);
  PEOPLE.forEach((p, i) => writeFileSync(join(folder, `${p}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="hsl(${i * 90} 60% 60%)"/></svg>`));
});
after(async () => { await site?.close(); if (folder) rmSync(join(folder, '..'), { recursive: true, force: true }); });

// Keeps each phone's latest message, as relay/ does.
const makeRelay = () => {
  const messages = [];
  let id = 0;
  return { messages, stub: (url, { method, body }) => {
    if (url.origin != RELAY) return null;
    if (method == 'POST') {
      const { pid } = JSON.parse(body), old = messages.findIndex((m) => JSON.parse(m.message).pid == pid);
      if (old >= 0) messages.splice(old, 1);
      messages.push({ id: ++id, time: Math.floor(Date.now() / 1000), message: body });
      return { ok: true };
    }
    return { type: 'application/json', body: JSON.stringify(messages.filter((m) => m.id > +url.searchParams.get('since'))) };
  } };
};

const startTv = async (relay, name = 'Test party') => {
  const tv = await site.page({ path: '/tv.html', width: 1920, height: 1080, stub: relay.stub });
  await tv.files('#rounds input[type=file]', [folder]);
  await tv.until(() => /4 photos/.test(document.querySelector('#rounds .summary').textContent), 'the photos');
  assert.equal(await tv.run(() => document.getElementById('start').disabled), true, 'a game needs a name');
  await tv.type('#gameName', name);
  await tv.click('#start');
  await tv.until(() => document.querySelector('#qr svg'), 'the QR code');
  return tv;
};
// The page notes a pick just after its list closes: a test that taps on at once would overtake it.
const picked = (phone, i) => phone.until((n) => document.querySelector(`#grid li:nth-child(${n}) .filled`), `guess ${i}`, i);
// The link in the TV's QR code: made here from the game the TV saved, and compared with the code on screen.
const link = async (tv, revealed) => {
  const saved = await tv.run(() => JSON.parse(localStorage.getItem('babyquiz:tv')));
  const order = saved.rounds[0].order, names = [...order].sort((a, b) => a.localeCompare(b));
  const answers = order.map((n) => names.indexOf(n));
  const game = { id: saved.id, t: saved.name, r: [{ k: 0, t: 'Who was that baby?', n: names.length, names }], ...(revealed && { a: [answers] }) };
  const path = `/index.html#${await tv.run((g) => import('/js/common.js').then((m) => m.encodeGame(g)), game)}`; // packed by the browser: Node packs it differently
  const qr = qrcode(0, 'L');
  qr.addData(site.url + path);
  qr.make();
  const drawn = /d="([^"]+)"/.exec(qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }))[1];
  await tv.until((d) => document.querySelector('#qr path').getAttribute('d') == d, 'a QR code with the right link', drawn);
  return { path, names, answers };
};

test('a game from the QR code to the scoreboard', async () => {
  const relay = makeRelay(), tv = await startTv(relay);
  assert.equal(await tv.run(() => document.getElementById('answer').hidden), true, 'no name before the reveal');
  const { path, names, answers } = await link(tv);
  assert.deepEqual(names, ['Alex', 'Camille', 'Jordan', 'Marie D']);

  const phone = await site.page({ path, width: 390, height: 844, touch: true, stub: relay.stub });
  assert.equal(await phone.text('#gameName'), 'Test party');
  await phone.type('#player', 'Sam', 'Enter');
  // Everything right but the first two, which are swapped.
  const guesses = [answers[1], answers[0], answers[2], answers[3]];
  for (const [i, g] of guesses.entries()) {
    assert.equal(relay.messages.length, 0, 'nothing is sent before the round is complete');
    await phone.click(`#grid li:nth-child(${i + 1}) button`);
    await phone.click(`#names button[value="${g}"]`);
    await picked(phone, i + 1);
  }
  assert.deepEqual(await phone.tooWide(), []);
  await phone.until(() => /sent to the TV/.test(document.getElementById('status').textContent), 'the guesses to be sent');
  assert.deepEqual(JSON.parse(relay.messages[0].message).g, [guesses]);
  await phone.reload();
  await phone.until(() => document.querySelectorAll('#grid .filled').length == 4, 'the guesses after a reload');

  await tv.until(() => document.getElementById('players').textContent == '1 finished', 'the phone on the TV');
  await tv.key('r');
  assert.match(tv.asked[0], /^Reveal/);
  await tv.until(() => /Sam/.test(document.getElementById('top').textContent), 'the scoreboard');
  assert.match(await tv.text('#top'), /2\/4/);
  assert.equal(await tv.run(() => document.getElementById('answer').hidden), false);

  const after = await link(tv, true);
  await phone.go(after.path).catch(() => {}); // same page, new hash: it reloads itself
  await phone.until(() => !document.getElementById('result').hidden, 'the result');
  assert.equal(await phone.text('#score'), '2');
  assert.equal(await phone.run(() => document.querySelectorAll('#review .ok').length), 2);
  assert.deepEqual([...tv.errors, ...phone.errors], []);
  await Promise.all([tv.close(), phone.close()]);
});

test('the TV moves with the keys and carries on after a reload', async () => {
  const relay = makeRelay(), tv = await startTv(relay), number = () => tv.text('#number');
  assert.equal(await number(), '#1');
  await tv.key('ArrowRight');
  assert.equal(await number(), '#2');
  await tv.key('ArrowLeft');
  await tv.key('ArrowLeft');
  assert.equal(await number(), '#4');
  const before = await tv.run(() => localStorage.getItem('babyquiz:tv'));
  await tv.reload();
  await tv.files('#rounds input[type=file]', [folder]);
  await tv.until(() => /same game as before/.test(document.getElementById('summary').textContent), 'the same game');
  await tv.click('#start');
  assert.equal(await tv.run(() => localStorage.getItem('babyquiz:tv')), before, 'same numbers, same game');
  assert.deepEqual(tv.errors, []);
  await tv.close();
});

test('the relay is down: the TV says so, and the phone keeps the guesses', async () => {
  const relay = makeRelay(), down = { stub: () => null }, tv = await startTv(down);
  await tv.until(() => /offline/.test(document.getElementById('players').textContent), 'the warning');
  const { path } = await link(tv), phone = await site.page({ path, width: 390, height: 844, touch: true, stub: down.stub });
  await phone.type('#player', 'Sam', 'Enter');
  for (const i of [1, 2, 3, 4]) { await phone.click(`#grid li:nth-child(${i}) button`); await phone.click(`#names button[value="${i - 1}"]`); await picked(phone, i); }
  await phone.until(() => /not sent, retrying/.test(document.getElementById('status').textContent), 'the warning on the phone');
  assert.equal(await phone.run(() => document.querySelectorAll('#grid .filled').length), 4);
  assert.equal(relay.messages.length, 0);
  await Promise.all([tv.close(), phone.close()]);
});

test('a phone without a game link says what to do', async () => {
  const phone = await site.page({ width: 390, height: 844, touch: true });
  assert.match(await phone.text('#noGame'), /Scan the QR code/);
  assert.deepEqual(phone.errors, []);
  await phone.close();
});
