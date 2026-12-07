# Who was that baby?

A party quiz. Baby photos of colleagues loop on a TV, each with a number. Guests scan a QR code and, whenever they like, guess on their phone who each number is. At the end the host reveals the answers: the TV shows the scoreboard, each phone shows its own answers.

Static site on GitHub Pages. No server of our own, no accounts: guesses reach the TV through [ntfy.sh](https://ntfy.sh), a free public messaging service.

## How it works

- **TV** (`tv.html`, on a laptop plugged into the TV): the host names the game ("Work Xmas party": the TV and the phones show it) and picks the photo files from the laptop. Photos are never uploaded: they stay in that browser. Each file is named after its person, and that name is shown with a capital first letter (`alex.jpg` is "Alex", `marie_d.jpg` is "Marie D"); the TV numbers the photos in a random order and loops them.
- **Join QR** (corner of the TV): links to `index.html#<game>`. The game (an id, its name, the photo count and the names, sorted alphabetically) travels in the URL hash, so it never reaches any server.
- **Phone** (`index.html`): the guest types their name, then taps a number and picks a name. Guesses are kept in the phone's browser (`localStorage`), changeable any time.
- **Live scoreboard**: once every photo has a guess, each phone posts its latest guesses to a ntfy.sh topic named after the game id (random, 12 characters). The TV listens to that topic, keeps each phone's latest message, and scores it. During the game the TV only shows how many people have finished; `L` opens their names.
- **Reveal**: the host presses `R` on the TV. Names appear under the photos, and the full ranking moves in beside them (up to 34 players, in two columns past 14). `L` still shows it full screen. Guesses sent more than 30 s after the reveal don't count, and neither do players who never guessed every photo. Ties go to whoever sent their final answers first. The QR now carries the answer key: guests scan it again to see their own answers, and their phone locks.

### ntfy.sh limits

ntfy.sh allows 250 messages a day **per IP address**, and all phones on the office Wi-Fi share one. So a phone sends only once every photo has a guess, then after 20 s without changes or when it is locked or switched away from. Its status line says whether the TV has its latest guesses. If the limit is hit, phones retry every 2 minutes; guests on mobile data have their own allowance. Messages stay on ntfy.sh for 12 hours, so the TV can be reloaded without losing the scoreboard.

## Privacy

The repo and the website hold no photos and no names. Photos stay on the TV laptop; colleagues' names exist only in the QR codes shown at the party. ntfy.sh receives each player's name and their guesses as numbers (never the names guessed), on a topic only the QR code reveals; anyone who knows the topic could read it. Messages expire after 12 hours.

## Running the party

1. Name each photo file after its person. Put them in one folder on the laptop.
2. Open `https://<user>.github.io/baby-quiz/tv.html` on the laptop (it must be the online URL, so the QR points to it). Name the game, choose the photos, set seconds per photo, start.
3. Keys: `Space` pause, `←` `→` previous/next, `F` full screen, `R` reveal, `L` scoreboard.
4. Reloading the TV page keeps the same game (numbering, scoreboard, reveal), as long as the same photos are picked again. "Start from scratch" drops it: new numbers, an empty scoreboard, a new name. Use it after a test run, before the party.

Guests must open the reveal link in the same browser they guessed in (scanning with the phone camera both times does this).

## Develop

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765/tv.html. No build step. To test, pick the stick-figure photos in `test-photos/` (made locally, ignored by git like every image).

`vendor/qrcode.mjs` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 (MIT), vendored to draw the QR codes without a network call.
