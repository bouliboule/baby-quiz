// Shared by the TV and the phone pages.
//
// A game travels in the URL hash, never to a server:
//   index.html#<code>  where <code> is base64url(JSON {id, n, names, a?})
//   id    random game id (phones keep guesses per id)
//   n     number of photos, numbered 1..n on the TV
//   names everyone with a photo, sorted alphabetically
//   a     answer key, only in the reveal link: a[i] = index in names of photo i+1

export function encodeGame(game) {
  const bytes = new TextEncoder().encode(JSON.stringify(game));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeGame(code) {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const game = JSON.parse(new TextDecoder().decode(bytes));
    if (!game.id || !Array.isArray(game.names) || !(game.n > 0)) return null;
    return game;
  } catch {
    return null;
  }
}

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function randomId() {
  return Math.random().toString(36).slice(2, 8);
}

export const byName = (x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' });
