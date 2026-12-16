// Shared by the TV and the phone pages.
//
// A game travels in the URL hash, never to a server:
//   index.html#<code>  where <code> is base64url(JSON {id, t, r, a?})
//   id    random game id (phones keep guesses per id; names the ntfy topic)
//   t     game name, shown on the TV and the phones ("Work Xmas party")
//   r     rounds, played in order: [{t, n, names}]
//           t     round title ("Whose desk is this?")
//           n     number of photos, numbered 1..n on the TV
//           names everyone with a photo in that round, sorted alphabetically
//   a     answer keys, only once a round is revealed: a[r] is null while
//         round r is hidden, else a[r][i] = index in names of photo i+1
// Links from before rounds ({id, t, n, names, a?}) read as one round.

// The rounds the TV offers, in play order. Each is skipped if no photos are picked.
export const ROUNDS = ['Who was that baby?', 'Whose desk is this?', 'Whose favourite snack?'];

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
    if (!game.r && Array.isArray(game.names)) {
      game.r = [{ t: ROUNDS[0], n: game.n, names: game.names }];
      if (game.a) game.a = [game.a];
    }
    if (!game.id || !Array.isArray(game.r) || !game.r.length ||
      !game.r.every((r) => Array.isArray(r.names) && r.n > 0)) return null;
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
// g[r][i] = name index guessed for photo i+1 of round r, or -1.
// ntfy.sh allows 250 messages a day per IP, and phones on the office Wi-Fi
// share one: phones send rarely (see phone.js).
export const NTFY = 'https://ntfy.sh';
export const topicOf = (id) => `babyquiz-${id}`;

export const byName = (x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' });
