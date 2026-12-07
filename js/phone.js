import { decodeGame, NTFY, topicOf, randomId } from './common.js';

const $ = (id) => document.getElementById(id);

const game = decodeGame(location.hash.slice(1));
const key = game && `babyquiz:${game.id}`;
// {pid, player, guesses: {photoNumber: nameIndex}, version, sentVersion, answers?: [...]}
// version counts changes; the TV has them all once sentVersion catches up.
const state = game ? JSON.parse(localStorage.getItem(key) || 'null') ||
  { pid: randomId(8), player: '', guesses: {}, version: 0, sentVersion: 0 } : null;
if (game?.a) state.answers = game.a; // opened the reveal link: lock guesses for good
save();

let picking = 0; // photo number being guessed

if (game?.t) {
  $('gameName').textContent = game.t;
  $('gameName').hidden = false;
  document.title = `${game.t} · Who was that baby?`;
}

function save() {
  if (state) localStorage.setItem(key, JSON.stringify(state));
}

function render() {
  for (const id of ['noGame', 'join', 'board', 'result']) $(id).hidden = true;
  if (!game) { $('noGame').hidden = false; return; }
  if (state.answers) return renderResult();
  if (!state.player) { $('join').hidden = false; $('player').focus(); return; }

  renderStatus();
  $('grid').replaceChildren(...range(game.n).map((i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const guess = state.guesses[i];
    b.className = guess === undefined ? 'empty' : 'filled';
    b.innerHTML = `<b>#${i}</b><span></span>`;
    b.querySelector('span').textContent = guess === undefined ? '?' : game.names[guess];
    b.onclick = () => openPicker(i);
    li.append(b);
    return li;
  }));
  $('board').hidden = false;
}

function openPicker(i) {
  picking = i;
  $('pickerTitle').textContent = `Who is #${i}?`;
  const usedBy = {};
  for (const [photo, idx] of Object.entries(state.guesses)) if (+photo !== i) (usedBy[idx] ||= []).push('#' + photo);
  $('names').replaceChildren(...game.names.map((name, idx) => {
    const b = document.createElement('button');
    b.value = idx;
    b.textContent = name;
    if (state.guesses[i] === idx) b.className = 'chosen';
    if (usedBy[idx]) {
      const tag = document.createElement('small');
      tag.textContent = usedBy[idx].join(' ');
      b.append(tag);
    }
    return b;
  }));
  $('picker').returnValue = '';
  $('picker').showModal();
}

$('picker').addEventListener('close', () => {
  const v = $('picker').returnValue;
  if (v === 'cancel' || v === '') return;
  if (v === 'clear') delete state.guesses[picking];
  else state.guesses[picking] = Number(v);
  changed();
});

$('join').addEventListener('submit', (e) => {
  e.preventDefault();
  state.player = $('player').value.trim();
  if (!state.player) return;
  changed(0);
});

function renderResult() {
  const a = state.answers;
  const right = range(game.n).filter((i) => state.guesses[i] === a[i - 1]).length;
  $('status').textContent = state.player ? `${state.player}'s score` : 'Your score';
  $('score').textContent = right;
  $('scoreOf').textContent = ` / ${game.n}`;
  $('scoreText').textContent = `${Math.round((100 * right) / game.n)}% right. The ranking is on the TV.`;
  $('review').replaceChildren(...range(game.n).map((i) => {
    const li = document.createElement('li');
    const guess = state.guesses[i];
    const ok = guess === a[i - 1];
    li.className = ok ? 'ok' : 'ko';
    li.innerHTML = '<b></b><span></span><em></em>';
    li.querySelector('b').textContent = `#${i}`;
    li.querySelector('span').textContent = game.names[a[i - 1]];
    li.querySelector('em').textContent = ok ? '✓' : guess === undefined ? '— no guess' : `✗ ${game.names[guess]}`;
    return li;
  }));
  $('result').hidden = false;
}

// Guesses go to the TV only once every photo has one: a player shows up on
// the scoreboard when they have finished, and half-done sets cost no message.
const complete = () => Object.keys(state.guesses).length === game.n;

function renderStatus() {
  if (!game || state.answers || !state.player) return;
  const done = Object.keys(state.guesses).length;
  const sync = !complete() ? (state.sentVersion ? 'guess them all to send your changes' : 'guess them all to send')
    : retryAt > Date.now() ? 'not sent, retrying soon'
    : state.version === state.sentVersion ? 'sent to the TV ✓' : 'sending soon…';
  $('status').textContent = `${state.player} · ${done} of ${game.n} guessed · ${sync}`;
}

// Sending: ntfy.sh allows 250 messages a day per IP, shared by every phone on
// the office Wi-Fi. So a phone sends only complete sets of guesses, after 20 s
// without changes, or when it is locked or switched away from.
let syncTimer = null;
let sending = false;
let retryAt = 0;

function changed(delay = 20000) {
  state.version++;
  save();
  render();
  scheduleSync(delay);
}

function scheduleSync(delay) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, Math.max(delay, retryAt - Date.now()));
}

async function sync(keepalive = false) {
  if (!game || !state.player || sending || state.version === state.sentVersion || !complete()) return;
  if (Date.now() < retryAt) return scheduleSync(0);
  sending = true;
  const version = state.version;
  const body = JSON.stringify({
    pid: state.pid, name: state.player, g: range(game.n).map((i) => state.guesses[i] ?? -1),
  });
  try {
    const r = await fetch(`${NTFY}/${topicOf(game.id)}`, { method: 'POST', body, keepalive });
    if (r.ok) { state.sentVersion = version; retryAt = 0; }
    else retryAt = Date.now() + (r.status === 429 ? 120000 : 30000);
  } catch {
    retryAt = Date.now() + 30000;
  }
  sending = false;
  save();
  renderStatus();
  if (state.version !== state.sentVersion) scheduleSync(0);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') sync(true);
});

function range(n) {
  return Array.from({ length: n }, (_, i) => i + 1);
}

// A new game or reveal link opened in this same tab.
addEventListener('hashchange', () => location.reload());

render();
// Send unsent guesses, also right after the reveal link was opened: the TV
// still accepts guesses for a short grace period after the reveal.
scheduleSync(1000);
