// Shared by the TV and the phone pages.
//
// A game travels in the URL hash, never to a server:
//   index.html#<code>  where <code> is base64url(JSON {id, n, names, a?})
//   id    random game id (phones keep guesses per id; names the ntfy topic)
//   n     number of photos, numbered 1..n on the TV
//   names everyone with a photo, sorted alphabetically
//   t     game name, shown on the TV and the phones ("Work Xmas party")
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

// Unguessable: the game id also names the public ntfy.sh topic.
export function randomId(length = 12) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => chars[b % chars.length]).join('');
}

// Live scoreboard: phones publish their guesses to a ntfy.sh topic, the TV
// subscribes and scores them. No account. Messages: {pid, name, g} where
// g[i] = name index guessed for photo i+1, or -1.
// ntfy.sh allows 250 messages a day per IP, and phones on the office Wi-Fi
// share one: phones send rarely (see phone.js).
export const NTFY = 'https://ntfy.sh';
export const topicOf = (id) => `babyquiz-${id}`;

export const byName = (x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' });
