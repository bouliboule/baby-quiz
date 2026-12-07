import qrcode from '../vendor/qrcode.mjs';
import { encodeGame, shuffle, randomId, byName, NTFY, topicOf } from './common.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'babyquiz:tv'; // {id, name, order, revealAt?}
const GRACE = 30; // seconds after the reveal during which guesses still count

let photos = [];      // [{name, url}] in slideshow order: photo #1 is photos[0]
let game = null;      // {id, n, names, t}
let answers = [];     // answers[i] = index in game.names of photo i+1
let revealAt = 0;     // unix seconds; 0 while answers are hidden
let current = 0;
let timer = null;
let paused = false;
let players = new Map(); // pid -> {name, g, time}
let source = null;

// The file name is the name shown: "alex.jpg" -> "Alex", "marie_d.jpg" -> "Marie D".
// Each word gets a capital first letter; the rest is kept as typed.
const nameOf = (file) => file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim()
  .replace(/(^|[\s-])(\p{L})/gu, (_, sep, c) => sep + c.toLocaleUpperCase());

const loadSaved = () => JSON.parse(localStorage.getItem(SAVED) || 'null');
const storeSaved = () => localStorage.setItem(SAVED, JSON.stringify(
  { id: game.id, name: game.t, order: photos.map((p) => p.name), revealAt }));
const gameName = () => $('gameName').value.trim();

// The game this browser ran last: picking the same photos carries it on
// (numbering, scoreboard, reveal). "Start from scratch" forgets it.
function showCurrent() {
  const saved = loadSaved();
  $('current').hidden = !saved;
  if (!saved) return;
  $('currentText').textContent = `Current game: “${saved.name || 'unnamed'}”, ${saved.order.length} photos` +
    (saved.revealAt ? ', answers revealed' : '') + '. Pick the same photos to carry on.';
  if (!gameName()) $('gameName').value = saved.name || '';
}
showCurrent();

function updateStart() {
  $('start').disabled = photos.length < 2 || !gameName();
  $('start').title = !gameName() ? 'Give the game a name first' : '';
}
$('gameName').addEventListener('input', updateStart);

$('files').addEventListener('change', (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith('image/'));
  const byNameMap = new Map(files.map((f) => [nameOf(f), f]));
  const dupes = files.length - byNameMap.size;
  const names = [...byNameMap.keys()].sort(byName);

  // Keep the same game if the TV page is reloaded with the same photos.
  const saved = loadSaved();
  const same = saved && saved.order.length === names.length &&
    saved.order.every((n) => byNameMap.has(n));
  const order = same ? saved.order : shuffle(names);

  photos = order.map((name) => ({ name, url: URL.createObjectURL(byNameMap.get(name)) }));
  game = { id: same ? saved.id : randomId(), n: photos.length, names };
  answers = photos.map((p) => names.indexOf(p.name));
  revealAt = (same && saved.revealAt) || 0;

  $('summary').textContent = `${photos.length} photos: ${names.join(', ')}` +
    (dupes ? ` (${dupes} duplicate name${dupes > 1 ? 's' : ''} ignored)` : '') +
    (same ? ` · same game as before${revealAt ? ', answers revealed' : ''}`
      : saved ? ' · a new game: it replaces the current one when you start' : '');
  updateStart();
});

$('reset').addEventListener('click', () => {
  if (!confirm('Start from scratch? The current game, its numbers and its scoreboard are dropped. Guesses already made will not count.')) return;
  localStorage.removeItem(SAVED);
  $('gameName').value = '';
  showCurrent();
  if (photos.length) $('files').dispatchEvent(new Event('change'));
  else updateStart();
  $('gameName').focus();
});

$('start').addEventListener('click', () => {
  game.t = gameName();
  storeSaved();
  document.title = `${game.t} · Who was that baby? · TV`;
  $('title').textContent = game.t;
  $('setup').hidden = true;
  $('show').hidden = false;
  document.documentElement.requestFullscreen?.().catch(() => {});
  drawQr();
  listen();
  show(0);
});

// Slideshow

function show(i) {
  current = (i + photos.length) % photos.length;
  const p = photos[current];
  $('photo').src = p.url;
  $('backdrop').style.backgroundImage = `url("${p.url}")`;
  $('number').textContent = `#${current + 1}`;
  $('answer').textContent = p.name;
  $('answer').hidden = !revealAt;
  restartTimer();
}

function restartTimer() {
  clearTimeout(timer);
  const bar = $('bar');
  bar.style.transition = 'none';
  bar.style.width = '0%';
  if (paused) return;
  const ms = Math.max(3, Number($('seconds').value) || 7) * 1000;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    bar.style.transition = `width ${ms}ms linear`;
    bar.style.width = '100%';
  }));
  timer = setTimeout(() => show(current + 1), ms);
}

function playUrl() {
  const g = revealAt ? { ...game, a: answers } : game;
  return new URL('index.html', location.href).href + '#' + encodeGame(g);
}

function drawQr() {
  const qr = qrcode(0, 'L');
  qr.addData(playUrl());
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  // After the reveal the full scoreboard sits beside the photos.
  $('show').classList.toggle('revealed', !!revealAt);
  $('joinText').textContent = revealAt ? 'Scan to see your answers' : 'Scan to play';
}

// Scoreboard: every message on the game's ntfy topic is one phone's latest
// guesses. since=all replays the topic (kept 12 h), so a reload loses nothing.

function listen() {
  source?.close();
  players = new Map();
  source = new EventSource(`${NTFY}/${topicOf(game.id)}/sse?since=all`);
  source.onopen = renderBoard;
  source.onerror = renderBoard;
  source.onmessage = (e) => {
    let m, p;
    try { m = JSON.parse(e.data); p = JSON.parse(m.message); } catch { return; }
    if (m.event !== 'message' || !p.pid || !Array.isArray(p.g)) return;
    if (revealAt && m.time > revealAt + GRACE) return; // too late to count
    const prev = players.get(p.pid);
    if (prev && prev.time > m.time) return;
    players.set(p.pid, { name: String(p.name || '?').slice(0, 40), g: p.g, time: m.time });
    renderBoard();
  };
}

function ranking() {
  return [...players.values()]
    .map((p) => ({ ...p, score: answers.filter((a, i) => p.g[i] === a).length }))
    // Ties: whoever sent their final answers first.
    .sort((x, y) => y.score - x.score || x.time - y.time);
}

function renderBoard() {
  const offline = source?.readyState !== EventSource.OPEN;
  // Before the reveal, list players by name: the order must not hint at scores.
  const list = revealAt ? ranking() : ranking().sort((x, y) => byName(x.name, y.name));
  // Phones send only once every photo has a guess (see phone.js).
  $('players').textContent = (offline ? '⚠ scoreboard offline · ' : '') + (revealAt
    ? `${list.length} player${list.length === 1 ? '' : 's'}` : `${list.length} finished`);
  const rows = revealAt ? list.slice(0, 34) : [];
  $('top').replaceChildren(...rows.map(row));
  $('top').classList.toggle('cols-2', rows.length > 14);
  $('ranking').replaceChildren(...list.map(row));
  $('rankingTitle').textContent = revealAt ? 'Scoreboard' : `${list.length} finished (scores at the reveal)`;
  $('ranking').classList.toggle('hidden-scores', !revealAt);
}

function row(p) {
  const li = document.createElement('li');
  li.innerHTML = '<span></span><b></b>';
  li.querySelector('span').textContent = p.name;
  li.querySelector('b').textContent = `${p.score}/${game.n}`;
  return li;
}

// Keys

document.addEventListener('keydown', (e) => {
  if ($('show').hidden) return;
  if (e.key === ' ') { paused = !paused; restartTimer(); }
  else if (e.key === 'ArrowRight') show(current + 1);
  else if (e.key === 'ArrowLeft') show(current - 1);
  else if (e.key === 'f' || e.key === 'F') document.documentElement.requestFullscreen?.();
  else if (e.key === 'l' || e.key === 'L') $('board').hidden = !$('board').hidden;
  else if (e.key === 'r' || e.key === 'R') toggleReveal();
  else return;
  e.preventDefault();
});

function toggleReveal() {
  if (!revealAt && !confirm('Reveal the answers? Guesses sent from now on no longer count.')) return;
  if (revealAt && !confirm('Hide the answers again? Guesses will count again until the next reveal.')) return;
  revealAt = revealAt ? 0 : Math.floor(Date.now() / 1000);
  storeSaved();
  drawQr();
  $('answer').hidden = !revealAt;
  listen(); // rescore from the start with the new cutoff
}
