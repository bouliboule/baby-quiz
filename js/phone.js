import { decodeGame, RELAY, topicOf, randomId } from './common.js';

const $ = (id) => document.getElementById(id);

const game = await decodeGame(location.hash.slice(1));
const key = game && `babyquiz:${game.id}`;
// {pid, player, guesses: [{photoNumber: nameIndex}] per round, version, sentVersion, answers: [answer key or null] per round}
// version counts changes; the TV has them all once sentVersion catches up.
const state = game ? JSON.parse(localStorage.getItem(key) || 'null') ||
  { pid: randomId(8), player: '', guesses: [], version: 0, sentVersion: 0 } : null;
if (state) {
  // Saved before rounds existed: one round.
  if (!Array.isArray(state.guesses)) state.guesses = [state.guesses];
  if (typeof state.answers?.[0] === 'number') state.answers = [state.answers];
  state.answers ||= [];
  game.r.forEach((_, r) => { state.guesses[r] ||= {}; });
  // Opened a link with answer keys: lock those rounds for good.
  game.a?.forEach((a, r) => { if (a) state.answers[r] = a; });
}
save();

const rounds = game?.r || [];
const locked = (r) => !!state.answers[r];
const count = (r) => Object.keys(state.guesses[r]).length;
const complete = (r) => count(r) === rounds[r].n;

// The round on screen: the one just revealed when a reveal link is opened,
// else the first one still to finish.
let tab = 0;
if (game) {
  const lastRevealed = game.a ? game.a.map((a, r) => (a ? r : -1)).reduce((x, y) => Math.max(x, y)) : -1;
  const open = rounds.findIndex((_, r) => !locked(r) && !complete(r));
  tab = lastRevealed >= 0 ? lastRevealed : open >= 0 ? open : rounds.length - 1;
}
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
  for (const id of ['noGame', 'join', 'tabs', 'board', 'result']) $(id).hidden = true;
  if (!game) {
    // Packed links need DecompressionStream (iOS 16.4, Chrome 80 and later).
    if (location.hash.length > 1 && typeof DecompressionStream === 'undefined')
      $('noGame').querySelector('.big').textContent = 'This browser is too old for the quiz: update it, or try another phone.';
    $('noGame').hidden = false;
    return;
  }
  if (!state.player && !locked(tab)) { $('join').hidden = false; $('player').focus(); return; }

  $('title').textContent = rounds[tab].t;
  renderTabs();
  if (locked(tab)) return renderResult();

  renderStatus();
  const round = rounds[tab];
  const guesses = state.guesses[tab];
  $('grid').replaceChildren(...range(round.n).map((i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const guess = guesses[i];
    b.className = guess === undefined ? 'empty' : 'filled';
    b.innerHTML = `<b>#${i}</b><span></span>`;
    b.querySelector('span').textContent = guess === undefined ? '?' : round.names[guess];
    b.onclick = () => openPicker(i);
    li.append(b);
    return li;
  }));
  $('board').hidden = false;
}

function renderTabs() {
  if (rounds.length < 2) return;
  $('tabs').replaceChildren(...rounds.map((round, r) => {
    const b = document.createElement('button');
    b.className = r === tab ? 'chosen' : '';
    b.innerHTML = '<b></b><small></small>';
    b.querySelector('b').textContent = `Round ${r + 1}`;
    b.querySelector('small').textContent = locked(r) ? `${score(r)}/${round.n} right`
      : complete(r) ? 'all guessed ✓' : `${count(r)}/${round.n} guessed`;
    b.onclick = () => { tab = r; render(); scrollTo(0, 0); };
    return b;
  }));
  $('tabs').hidden = false;
}

function openPicker(i) {
  picking = i;
  const round = rounds[tab];
  $('pickerTitle').textContent = `#${i} · ${round.t}`;
  const usedBy = {};
  for (const [photo, idx] of Object.entries(state.guesses[tab])) if (+photo !== i) (usedBy[idx] ||= []).push('#' + photo);
  $('names').replaceChildren(...round.names.map((name, idx) => {
    const b = document.createElement('button');
    b.value = idx;
    b.textContent = name;
    if (state.guesses[tab][i] === idx) b.className = 'chosen';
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
  if (v === 'cancel' || v === '' || locked(tab)) return;
  if (v === 'clear') delete state.guesses[tab][picking];
  else state.guesses[tab][picking] = Number(v);
  // Only complete rounds are worth a message (see below).
  if (complete(tab)) changed();
  else { save(); render(); }
});

$('join').addEventListener('submit', (e) => {
  e.preventDefault();
  state.player = $('player').value.trim();
  if (!state.player) return;
  changed(0);
});

const score = (r) => range(rounds[r].n).filter((i) => state.guesses[r][i] === state.answers[r][i - 1]).length;

function renderResult() {
  const a = state.answers[tab];
  const round = rounds[tab];
  const right = score(tab);
  $('status').textContent = (state.player ? `${state.player}'s score` : 'Your score') + (rounds.length > 1 ? `, round ${tab + 1}` : '');
  $('score').textContent = right;
  $('scoreOf').textContent = ` / ${round.n}`;
  const done = rounds.map((_, r) => r).filter(locked);
  const total = done.length > 1
    ? ` Total over ${done.length} rounds: ${done.reduce((s, r) => s + score(r), 0)} / ${done.reduce((s, r) => s + rounds[r].n, 0)}.` : '';
  $('scoreText').textContent = `${Math.round((100 * right) / round.n)}% right.${total} The ranking is on the TV.`;
  $('review').replaceChildren(...range(round.n).map((i) => {
    const li = document.createElement('li');
    const guess = state.guesses[tab][i];
    const ok = guess === a[i - 1];
    li.className = ok ? 'ok' : 'ko';
    li.innerHTML = '<b></b><span></span><em></em>';
    li.querySelector('b').textContent = `#${i}`;
    li.querySelector('span').textContent = round.names[a[i - 1]];
    li.querySelector('em').textContent = ok ? '✓' : guess === undefined ? '— no guess' : `✗ ${round.names[guess]}`;
    return li;
  }));
  $('result').hidden = false;
}

// Guesses go to the TV round by round, once a round is complete: a player shows
// up on a round's scoreboard once they have finished it, and edits that leave a
// round half done cost no message. A message carries every round; the TV
// ignores the half-done ones.
const sendable = () => rounds.some((_, r) => complete(r));

function renderStatus() {
  if (!game || locked(tab) || !state.player) return;
  const sync = !complete(tab) ? 'guess them all to send this round'
    : retryAt > Date.now() ? 'not sent, retrying soon'
    : state.version === state.sentVersion ? 'sent to the TV ✓' : 'sending soon…';
  $('status').textContent = `${state.player} · ${count(tab)} of ${rounds[tab].n} guessed · ${sync}`;
}

// Sending: ntfy.sh allows 250 messages a day per IP, shared by every phone on
// the office Wi-Fi. So a phone sends only complete rounds, after 20 s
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
  if (!game || !state.player || sending || state.version === state.sentVersion || !sendable()) return;
  if (Date.now() < retryAt) return scheduleSync(0);
  sending = true;
  const version = state.version;
  const body = JSON.stringify({
    pid: state.pid, name: state.player,
    g: rounds.map((round, r) => range(round.n).map((i) => state.guesses[r][i] ?? -1)),
  });
  try {
    const r = await fetch(`${RELAY}/${topicOf(game.id)}`, { method: 'POST', body, keepalive });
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
// still accepts a round's guesses for a short grace period after its reveal.
scheduleSync(1000);
