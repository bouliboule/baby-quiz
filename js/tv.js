import qrcode from '../vendor/qrcode.mjs';
import { encodeGame, shuffle, randomId, byName, RELAY, topicOf, ROUNDS } from './common.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'babyquiz:tv'; // {id, name, rounds: [{order}], revealAt: [], cur, left: []}
const GRACE = 30; // seconds after a round's reveal during which its guesses still count

// Setup: one slot per round in ROUNDS, filled from a folder of photos.
// Round titles, seconds per photo and round lengths (minutes, 0 for no limit)
// the host typed are kept in this browser.
const TITLES = 'babyquiz:tv-titles';
const SECONDS = 'babyquiz:tv-seconds';
const LENGTHS = 'babyquiz:tv-lengths';
const DEFAULT_SECONDS = 7;
const titles = JSON.parse(localStorage.getItem(TITLES) || '[]');
const seconds = JSON.parse(localStorage.getItem(SECONDS) || '[]');
const lengths = JSON.parse(localStorage.getItem(LENGTHS) || '[]');
const slots = ROUNDS.map((t, k) => ({ k, t: titles[k] || t, s: seconds[k] || DEFAULT_SECONDS, m: lengths[k] || 0,
  urls: new Map(), dupes: 0 })); // urls: name -> object URL
const clampSeconds = (v) => Math.min(60, Math.max(3, Math.round(Number(v)) || DEFAULT_SECONDS));
const clampMinutes = (v) => Math.min(120, Math.max(0, Math.round(Number(v) * 2) / 2 || 0)); // half minutes

let rounds = [];      // rounds played, in order: [{t, s, m, photos: [{name, url}], names, answers}]
                      // photo #1 is photos[0]; answers[i] = index in names of photo i+1
let game = null;      // {id, t, r: [{k, t, n, names}]}, as in common.js
let revealAt = [];    // revealAt[r]: unix seconds; 0 while round r's answers are hidden
let left = [];        // left[r]: ms of round r still to play; null when it has no length
let savedLeft = [];   // left as saved, when carrying on the same game
let clock = null;
let cur = 0;          // round on screen
let current = 0;      // photo on screen
let timer = null;
let paused = false;
let entries = [];     // entries[r]: pid -> {g, time}, the latest complete guesses for round r that count
let playerNames = new Map(); // pid -> name
let polls = 0;        // counts listen() calls: an older polling loop stops
let online = false;   // whether the last read from the relay worked

// The file name is the name shown: "alex.jpg" -> "Alex", "marie_d.jpg" -> "Marie D".
// Each word gets a capital first letter; the rest is kept as typed.
const nameOf = (file) => file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim()
  .replace(/(^|[\s-])(\p{L})/gu, (_, sep, c) => sep + c.toLocaleUpperCase());

function loadSaved() {
  const s = JSON.parse(localStorage.getItem(SAVED) || 'null');
  // Saved before rounds existed: one round.
  if (s && s.order) return { id: s.id, name: s.name, rounds: [{ order: s.order }], revealAt: [s.revealAt || 0], cur: 0 };
  return s;
}
const storeSaved = () => localStorage.setItem(SAVED, JSON.stringify({
  id: game.id, name: game.t, rounds: rounds.map((r) => ({ order: r.photos.map((p) => p.name) })), revealAt, cur, left }));
const gameName = () => $('gameName').value.trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The game this browser ran last: picking the same photos carries it on
// (numbering, scoreboard, reveals). "Start from scratch" forgets it.
function showCurrent() {
  const saved = loadSaved();
  $('current').hidden = !saved;
  if (!saved) return;
  const revealed = saved.revealAt.filter(Boolean).length;
  $('currentText').textContent = `Current game: “${saved.name || 'unnamed'}”, ` +
    saved.rounds.map((r) => r.order.length).join(' + ') + ' photos' +
    (revealed ? `, ${plural(revealed, 'round')} revealed` : '') + '. Pick the same photos to carry on.';
  if (!gameName()) $('gameName').value = saved.name || '';
}
showCurrent();

// One block per round: title, folder picker, what was picked.
$('rounds').replaceChildren(...slots.map((slot, k) => {
  const box = document.createElement('fieldset');
  box.className = 'round';
  box.innerHTML = `<legend>Round ${k + 1}</legend>
    <input class="round-name" maxlength="40" autocomplete="off">
    <label class="button small">Choose folder<input type="file" accept="image/*" webkitdirectory multiple hidden></label>
    <div class="timing">
      <label class="field">Seconds per photo <input class="round-seconds" type="number" min="3" max="60" step="1"></label>
      <label class="field">Round length <input class="round-length" type="number" min="0" max="120" step="0.5" placeholder="none"> min</label>
    </div>
    <p class="summary"></p>`;
  const title = box.querySelector('.round-name');
  title.value = slot.t;
  title.placeholder = slot.t;
  title.addEventListener('input', () => {
    slot.t = title.value.trim() || ROUNDS[k];
    localStorage.setItem(TITLES, JSON.stringify(slots.map((s) => s.t)));
  });
  const secs = box.querySelector('.round-seconds');
  secs.value = slot.s;
  secs.addEventListener('input', () => {
    slot.s = clampSeconds(secs.value);
    localStorage.setItem(SECONDS, JSON.stringify(slots.map((s) => s.s)));
  });
  secs.addEventListener('change', () => {
    slot.s = secs.value = clampSeconds(secs.value);
    localStorage.setItem(SECONDS, JSON.stringify(slots.map((s) => s.s)));
  });
  const mins = box.querySelector('.round-length');
  mins.value = slot.m || '';
  mins.addEventListener('input', () => {
    slot.m = clampMinutes(mins.value);
    localStorage.setItem(LENGTHS, JSON.stringify(slots.map((s) => s.m)));
  });
  mins.addEventListener('change', () => {
    slot.m = clampMinutes(mins.value);
    mins.value = slot.m || '';
    localStorage.setItem(LENGTHS, JSON.stringify(slots.map((s) => s.m)));
  });
  box.querySelector('input[type=file]').addEventListener('change', (e) => {
    // Only the folder's own photos, not those in folders inside it.
    const files = [...e.target.files].filter((f) => f.type.startsWith('image/') &&
      (f.webkitRelativePath || f.name).split('/').length <= 2);
    for (const url of slot.urls.values()) URL.revokeObjectURL(url);
    slot.urls = new Map();
    for (const f of files) if (!slot.urls.has(nameOf(f))) slot.urls.set(nameOf(f), URL.createObjectURL(f));
    slot.dupes = files.length - slot.urls.size;
    const names = [...slot.urls.keys()].sort(byName);
    box.querySelector('.summary').textContent = !names.length ? 'No photos in that folder.'
      : `${plural(names.length, 'photo')}: ${names.join(', ')}` +
        (slot.dupes ? ` (${plural(slot.dupes, 'duplicate name')} ignored)` : '') +
        (names.length < 2 ? ' · needs at least 2 photos' : '');
    prepare();
  });
  return box;
}));

// Builds the game from the rounds that have photos. Keeps the same game if the
// TV page is reloaded with the same photos in every round.
function prepare() {
  const used = slots.filter((s) => s.urls.size >= 2);
  const saved = loadSaved();
  const same = saved && used.length && saved.rounds.length === used.length &&
    used.every((s, r) => saved.rounds[r].order.length === s.urls.size &&
      saved.rounds[r].order.every((n) => s.urls.has(n)));

  rounds = used.map((s, r) => {
    const names = [...s.urls.keys()].sort(byName);
    const order = same ? saved.rounds[r].order : shuffle(names);
    return { k: s.k, t: s.t, names, photos: order.map((name) => ({ name, url: s.urls.get(name) })),
      answers: order.map((name) => names.indexOf(name)) };
  });
  game = used.length ? { id: same ? saved.id : randomId(), r: rounds.map(({ k, t, names }) => ({ k, t, n: names.length, names })) } : null;
  revealAt = rounds.map((_, r) => (same && saved.revealAt[r]) || 0);
  savedLeft = (same && saved.left) || [];
  cur = same ? Math.min(saved.cur || 0, rounds.length - 1) : 0;

  $('summary').textContent = !used.length ? '' :
    `${plural(rounds.length, 'round')}, ${rounds.map((r) => r.photos.length).join(' + ')} photos` +
    (same ? ` · same game as before${revealAt.some(Boolean) ? `, ${plural(revealAt.filter(Boolean).length, 'round')} revealed` : ''}`
      : saved ? ' · a new game: it replaces the current one when you start' : '');
  updateStart();
}

function updateStart() {
  $('start').disabled = !game || !gameName();
  $('start').title = !gameName() ? 'Give the game a name first' : !game ? 'Pick at least 2 photos for a round' : '';
}
$('gameName').addEventListener('input', updateStart);

$('reset').addEventListener('click', () => {
  if (!confirm('Start from scratch? The current game, its numbers and its scoreboard are dropped. Guesses already made will not count.')) return;
  localStorage.removeItem(SAVED);
  $('gameName').value = '';
  showCurrent();
  prepare();
  $('gameName').focus();
});

$('start').addEventListener('click', () => {
  game.t = gameName();
  // Round titles and seconds may have changed since the photos were picked.
  rounds.forEach((r, k) => { r.t = slots[r.k].t; r.s = slots[r.k].s; r.m = slots[r.k].m; game.r[k].t = r.t; });
  // A round carried on keeps the time it had left, within its (maybe new) length.
  left = rounds.map((r, k) => !r.m ? null : Math.min(r.m * 60000, savedLeft[k] ?? Infinity));
  storeSaved();
  document.title = `${game.t} · Who was that baby? · TV`;
  $('title').textContent = game.t;
  $('setup').hidden = true;
  $('show').hidden = false;
  document.documentElement.requestFullscreen?.().catch(() => {});
  listen();
  goTo(cur);
  runClock();
});

function goTo(r) {
  cur = (r + rounds.length) % rounds.length;
  $('board').hidden = true;
  storeSaved();
  $('roundTitle').textContent = (rounds.length > 1 ? `Round ${cur + 1} · ` : '') + rounds[cur].t;
  drawQr();
  renderBoard();
  renderClock();
  show(0);
}

// Slideshow

function show(i) {
  const photos = rounds[cur].photos;
  current = (i + photos.length) % photos.length;
  const p = photos[current];
  $('photo').src = p.url;
  $('backdrop').style.backgroundImage = `url("${p.url}")`;
  $('number').textContent = `#${current + 1}`;
  $('answer').textContent = p.name;
  $('answer').hidden = !revealAt[cur];
  restartTimer();
}

function restartTimer() {
  clearTimeout(timer);
  const bar = $('bar');
  bar.style.transition = 'none';
  bar.style.width = '0%';
  if (paused || timeUp()) return;
  const ms = rounds[cur].s * 1000;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    bar.style.transition = `width ${ms}ms linear`;
    bar.style.width = '100%';
  }));
  timer = setTimeout(() => show(current + 1), ms);
}

// Round clock: runs while a round is on screen, unpaused and unrevealed. When it
// reaches 0 the slideshow stops (arrows still move by hand) until the reveal,
// after which the photos loop again with their names. It goes by the wall clock,
// so it keeps time while the browser throttles or suspends the page.
const timeUp = () => !revealAt[cur] && left[cur] === 0;

function runClock() {
  clearInterval(clock);
  let last = Date.now();
  clock = setInterval(() => {
    const now = Date.now();
    const dt = now - last;
    last = now;
    if (paused || revealAt[cur] || !left[cur]) return;
    const before = Math.ceil(left[cur] / 1000);
    left[cur] = Math.max(0, left[cur] - dt);
    if (Math.ceil(left[cur] / 1000) === before) return;
    storeSaved();
    renderClock();
    if (timeUp()) restartTimer();
  }, 200);
}

function renderClock() {
  const ms = left[cur];
  const off = revealAt[cur] || ms == null;
  $('clock').hidden = off;
  if (off) return;
  const s = Math.ceil(ms / 1000);
  $('clock').textContent = s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left` : 'Time’s up!';
  $('clock').classList.toggle('up', !s);
}

// The QR carries the answer keys of the rounds revealed so far.
async function playUrl() {
  const g = revealAt.some(Boolean) ? { ...game, a: rounds.map((r, k) => (revealAt[k] ? r.answers : null)) } : game;
  return new URL('index.html', location.href).href + '#' + await encodeGame(g);
}

let qrDraws = 0;
async function drawQr() {
  // After the reveal the full scoreboard sits beside the photos.
  $('show').classList.toggle('revealed', !!revealAt[cur]);
  $('joinText').textContent = revealAt[cur] ? 'Scan to see your answers' : 'Scan to play';
  const draw = ++qrDraws;
  const url = await playUrl();
  if (draw !== qrDraws) return; // a newer QR is on its way
  const qr = qrcode(0, 'L');
  qr.addData(url);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

// Scoreboard: every message the relay keeps for the game is one phone's latest
// guesses for every round. The TV reads them all from the start (kept 12 h),
// so a reload loses nothing, then every POLL ms the new ones. A round counts a
// phone's guesses only once they are complete, and only up to GRACE seconds
// after that round's reveal.
const POLL = 3000;

async function listen() {
  const run = ++polls;
  entries = rounds.map(() => new Map());
  playerNames = new Map();
  let since = 0;
  while (run === polls) {
    try {
      const r = await fetch(`${RELAY}/${topicOf(game.id)}?since=${since}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const list = await r.json();
      if (run !== polls) return;
      for (const m of list) { since = Math.max(since, m.id); receive(m); }
      online = true;
      if (list.length === 500) continue; // more to read
    } catch {
      online = false;
    }
    renderBoard();
    await new Promise((done) => setTimeout(done, POLL));
  }
}

// m: {id, time, message}, time in unix seconds.
function receive(m) {
  let p;
  try { p = JSON.parse(m.message); } catch { return; }
  if (!p.pid || !Array.isArray(p.g)) return;
  const g = Array.isArray(p.g[0]) ? p.g : [p.g]; // sent before rounds existed: one round
  let used = false;
  rounds.forEach((round, r) => {
    const gr = g[r];
    if (!Array.isArray(gr) || gr.length !== round.photos.length || gr.some((x) => !(x >= 0))) return;
    if (revealAt[r] && m.time > revealAt[r] + GRACE) return; // too late to count
    const prev = entries[r].get(p.pid);
    if (prev && prev.time > m.time) return;
    entries[r].set(p.pid, { g: gr, time: m.time });
    used = true;
  });
  if (used) playerNames.set(p.pid, String(p.name || '?').slice(0, 40));
}

const revealed = () => rounds.map((_, r) => r).filter((r) => revealAt[r]);

// Total over the revealed rounds. Ties: whoever sent their final answers first.
function ranking() {
  const done = revealed();
  const pids = new Set(done.flatMap((r) => [...entries[r].keys()]));
  return [...pids].map((pid) => {
    const scores = rounds.map((round, r) => {
      const e = entries[r].get(pid);
      return !revealAt[r] ? null : e ? round.answers.filter((a, i) => e.g[i] === a).length : 0;
    });
    const time = Math.max(...done.map((r) => entries[r].get(pid)?.time || 0));
    return { name: playerNames.get(pid) || '?', scores, total: scores.reduce((s, x) => s + (x || 0), 0), time };
  }).sort((x, y) => y.total - x.total || x.time - y.time);
}

function renderBoard() {
  if (!game) return;
  const offline = !online;
  const shown = !!revealAt[cur];
  const max = revealed().reduce((s, r) => s + rounds[r].photos.length, 0);
  // Before the reveal, list who finished this round by name: the order must not hint at scores.
  const list = shown ? ranking()
    : [...entries[cur].keys()].map((pid) => ({ name: playerNames.get(pid) || '?' })).sort((x, y) => byName(x.name, y.name));
  const total = revealed().length > 1 ? ` · total of ${plural(revealed().length, 'round')}` : '';
  // Phones send a round only once every photo has a guess (see phone.js).
  $('players').textContent = (offline ? '⚠ scoreboard offline · ' : '') +
    (shown ? plural(list.length, 'player') + total : `${list.length} finished`);
  const rows = shown ? list.slice(0, 34) : [];
  $('top').replaceChildren(...rows.map((p) => row(p, max, false)));
  $('top').classList.toggle('cols-2', rows.length > 14);
  $('top').style.setProperty('--rows', Math.ceil(rows.length / 2));
  $('ranking').style.setProperty('--rows', Math.max(1, Math.ceil(list.length / 2)));
  $('ranking').replaceChildren(...list.map((p) => row(p, max, true)));
  $('rankingTitle').textContent = shown ? `Scoreboard${total}` : `${list.length} finished (scores at the reveal)`;
  $('ranking').classList.toggle('hidden-scores', !shown);
}

// detail: each revealed round's score before the total, when there are several.
function row(p, max, detail) {
  const li = document.createElement('li');
  li.innerHTML = '<span></span><small></small><b></b>';
  li.querySelector('span').textContent = p.name;
  const parts = (p.scores || []).filter((x) => x !== null);
  if (detail && parts.length > 1) li.querySelector('small').textContent = parts.join(' + ');
  li.querySelector('b').textContent = p.scores ? `${p.total}/${max}` : '';
  return li;
}

// A click anywhere on the full-screen scoreboard closes it.
$('board').addEventListener('click', () => { $('board').hidden = true; });

// Keys

document.addEventListener('keydown', (e) => {
  if ($('show').hidden) return;
  if (e.key === ' ') { paused = !paused; restartTimer(); }
  else if (e.key === 'ArrowRight') show(current + 1);
  else if (e.key === 'ArrowLeft') show(current - 1);
  else if (e.key === 'f' || e.key === 'F') document.documentElement.requestFullscreen?.();
  else if (e.key === 'l' || e.key === 'L') $('board').hidden = !$('board').hidden;
  else if (e.key === 'Escape' && !$('board').hidden) $('board').hidden = true;
  else if (e.key === 'r' || e.key === 'R') toggleReveal();
  else if ((e.key === 'n' || e.key === 'N') && cur < rounds.length - 1) goTo(cur + 1);
  else if ((e.key === 'p' || e.key === 'P') && cur > 0) goTo(cur - 1);
  else return;
  e.preventDefault();
});

function toggleReveal() {
  const what = rounds.length > 1 ? `round ${cur + 1}'s answers` : 'the answers';
  if (!revealAt[cur] && !confirm(`Reveal ${what}? Guesses for it sent from now on no longer count.`)) return;
  if (revealAt[cur] && !confirm(`Hide ${what} again? Guesses for it will count again until the next reveal.`)) return;
  revealAt[cur] = revealAt[cur] ? 0 : Math.floor(Date.now() / 1000);
  storeSaved();
  drawQr();
  renderClock();
  restartTimer();
  $('answer').hidden = !revealAt[cur];
  listen(); // rescore from the start with the new cutoff
}
