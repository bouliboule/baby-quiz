import { decodeGame } from './common.js';

const $ = (id) => document.getElementById(id);

const game = decodeGame(location.hash.slice(1));
const key = game && `babyquiz:${game.id}`;
// {player, guesses: {photoNumber: nameIndex}, answers?: [...]}
const state = game ? JSON.parse(localStorage.getItem(key) || 'null') || { player: '', guesses: {} } : null;
if (game?.a) state.answers = game.a; // opened the reveal link: lock guesses for good
save();

let picking = 0; // photo number being guessed

function save() {
  if (state) localStorage.setItem(key, JSON.stringify(state));
}

function render() {
  for (const id of ['noGame', 'join', 'board', 'result']) $(id).hidden = true;
  if (!game) { $('noGame').hidden = false; return; }
  if (state.answers) return renderResult();
  if (!state.player) { $('join').hidden = false; $('player').focus(); return; }

  const done = Object.keys(state.guesses).length;
  $('status').textContent = `${state.player} · ${done} of ${game.n} guessed`;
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
  save();
  render();
});

$('join').addEventListener('submit', (e) => {
  e.preventDefault();
  state.player = $('player').value.trim();
  if (!state.player) return;
  save();
  render();
});

function renderResult() {
  const a = state.answers;
  const right = range(game.n).filter((i) => state.guesses[i] === a[i - 1]).length;
  $('status').textContent = state.player ? `${state.player}'s score` : 'Your score';
  $('score').textContent = right;
  $('scoreOf').textContent = ` / ${game.n}`;
  $('scoreText').textContent = `${Math.round((100 * right) / game.n)}% right. Show this screen to the host.`;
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

function range(n) {
  return Array.from({ length: n }, (_, i) => i + 1);
}

// A new game or reveal link opened in this same tab.
addEventListener('hashchange', () => location.reload());

render();
