// Shared by the TV and the phone pages.
//
// A game travels in the URL hash, never to a server. In the pages it reads
//   {id, t, r, a?}
//   id    random game id (phones keep guesses per id; names the ntfy topic)
//   t     game name, shown on the TV and the phones ("Work Xmas party")
//   r     rounds, played in order: [{k, t, n, names}]
//           k     which of ROUNDS it is (0 babies, 1 desks, 2 snacks)
//           t     round title ("Whose desk is this?")
//           n     number of photos, numbered 1..n on the TV
//           names everyone with a photo in that round, sorted alphabetically
//   a     answer keys, only once a round is revealed: a[r] is null while
//         round r is hidden, else a[r][i] = index in names of photo i+1
// The QR must stay easy to scan from across the room, so the hash is packed:
//   index.html#z<code>  where <code> is base64url(deflate-raw(JSON {id, t, p, r, a?}))
//   p     everyone in any round, sorted alphabetically: each name once
//   r     [{k, i, t?}]  i: indices in p of the round's names; t only if not ROUNDS[k]
// Links from before packing (#eyJ..., base64url(JSON)) still read, and those
// from before rounds ({id, t, n, names, a?}) read as one round.

// The rounds the TV offers, in play order. Each is skipped if no photos are picked.
export const ROUNDS = ['Who was that baby?', 'Whose desk is this?', 'Whose favourite snack?'];

const toB64 = (bytes) => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (code) => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeGame(game) {
  const p = [...new Set(game.r.flatMap((r) => r.names))].sort(byName);
  const packed = { id: game.id, t: game.t, p, r: game.r.map((r) => {
    const o = { k: r.k, i: r.names.map((n) => p.indexOf(n)) };
    if (r.t !== ROUNDS[r.k]) o.t = r.t;
    return o;
  }) };
  if (game.a) packed.a = game.a;
  return 'z' + toB64(await pipe(new TextEncoder().encode(JSON.stringify(packed)), new CompressionStream('deflate-raw')));
}

export async function decodeGame(code) {
  try {
    let game;
    if (code.startsWith('z')) {
      const g = JSON.parse(new TextDecoder().decode(await pipe(fromB64(code.slice(1)), new DecompressionStream('deflate-raw'))));
      game = { id: g.id, t: g.t, a: g.a, r: g.r.map((r) => ({ k: r.k, t: r.t || ROUNDS[r.k] || '', n: r.i.length, names: r.i.map((j) => g.p[j]) })) };
    } else {
      game = JSON.parse(new TextDecoder().decode(fromB64(code)));
      if (!game.r && Array.isArray(game.names)) {
        game.r = [{ k: 0, t: ROUNDS[0], n: game.n, names: game.names }];
        if (game.a) game.a = [game.a];
      }
    }
    if (!game.id || !Array.isArray(game.r) || !game.r.length ||
      !game.r.every((r) => Array.isArray(r.names) && r.n > 0 && r.names.every((n) => typeof n === 'string'))) return null;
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
// subscribes and scores them. Messages: {pid, name, g} where
// g[r][i] = name index guessed for photo i+1 of round r, or -1.
// ntfy.sh blocks publishing from web pages, so phones post through RELAY, a
// Cloudflare Worker that publishes for them (relay/). ntfy.sh allows 250
// messages a day: phones send rarely (see phone.js).
export const NTFY = 'https://ntfy.sh';
export const RELAY = 'https://baby-quiz-relay.SUBDOMAIN.workers.dev'; // set after deploying relay/
export const topicOf = (id) => `babyquiz-${id}`;

export const byName = (x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' });
