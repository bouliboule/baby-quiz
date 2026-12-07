import qrcode from '../vendor/qrcode.mjs';
import { encodeGame, shuffle, randomId, byName } from './common.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'babyquiz:tv';

let photos = [];      // [{name, url}] in slideshow order: photo #1 is photos[0]
let game = null;      // {id, n, names}
let current = 0;
let timer = null;
let paused = false;
let revealed = false;

// "marie_d.jpg" -> "marie d"
const nameOf = (file) => file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();

$('files').addEventListener('change', (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith('image/'));
  const byNameMap = new Map(files.map((f) => [nameOf(f), f]));
  const dupes = files.length - byNameMap.size;
  const names = [...byNameMap.keys()].sort(byName);

  // Keep the same numbering if the TV page is reloaded with the same photos.
  const saved = JSON.parse(localStorage.getItem(SAVED) || 'null');
  const same = saved && saved.order.length === names.length &&
    saved.order.every((n) => byNameMap.has(n));
  const order = same ? saved.order : shuffle(names);
  const id = same ? saved.id : randomId();
  localStorage.setItem(SAVED, JSON.stringify({ id, order }));

  photos = order.map((name) => ({ name, url: URL.createObjectURL(byNameMap.get(name)) }));
  game = { id, n: photos.length, names };

  $('summary').textContent = `${photos.length} photos: ${names.join(', ')}` +
    (dupes ? ` (${dupes} duplicate name${dupes > 1 ? 's' : ''} ignored)` : '') +
    (same ? ' · same numbering as before' : '');
  $('start').disabled = photos.length < 2;
  $('reshuffle').hidden = !same;
});

$('reshuffle').addEventListener('click', () => {
  if (!confirm('New numbers mean guesses already made on phones will no longer match. Continue?')) return;
  localStorage.removeItem(SAVED);
  $('files').dispatchEvent(new Event('change'));
});

$('start').addEventListener('click', () => {
  $('setup').hidden = true;
  $('show').hidden = false;
  document.documentElement.requestFullscreen?.().catch(() => {});
  drawQr();
  show(0);
});

function playUrl(withAnswers) {
  const g = withAnswers ? { ...game, a: photos.map((p) => game.names.indexOf(p.name)) } : game;
  return new URL('index.html', location.href).href + '#' + encodeGame(g);
}

function drawQr() {
  const qr = qrcode(0, 'L');
  qr.addData(playUrl(revealed));
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  $('joinText').textContent = revealed ? 'Scan to see your score' : 'Scan to play';
}

function show(i) {
  current = (i + photos.length) % photos.length;
  const p = photos[current];
  $('photo').src = p.url;
  $('backdrop').style.backgroundImage = `url("${p.url}")`;
  $('number').textContent = `#${current + 1}`;
  $('answer').textContent = p.name;
  $('answer').hidden = !revealed;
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

document.addEventListener('keydown', (e) => {
  if ($('show').hidden) return;
  if (e.key === ' ') { paused = !paused; restartTimer(); }
  else if (e.key === 'ArrowRight') show(current + 1);
  else if (e.key === 'ArrowLeft') show(current - 1);
  else if (e.key === 'f' || e.key === 'F') document.documentElement.requestFullscreen?.();
  else if (e.key === 'r' || e.key === 'R') {
    if (!revealed && !confirm('Reveal the answers on screen and in the QR code?')) return;
    revealed = !revealed;
    drawQr();
    $('answer').hidden = !revealed;
  } else return;
  e.preventDefault();
});
