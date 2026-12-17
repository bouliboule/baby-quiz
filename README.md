# Who was that baby?

A party quiz in up to three rounds: colleagues' baby photos, then photos of their desks, then of their favourite snacks. Photos loop on a TV, each with a number. Guests scan a QR code and, whenever they like, guess on their phone whose each number is. At the end of each round the host reveals its answers: the TV shows the scoreboard, a running total over the rounds revealed so far, and each phone shows its own answers.

Static site on GitHub Pages. Guesses reach the TV through [ntfy.sh](https://ntfy.sh), a free public messaging service. ntfy.sh no longer takes messages published from web pages, so phones post them through a small Cloudflare Worker that publishes for them (`relay/`, deploy steps in its README).

## How it works

- **TV** (`tv.html`, on a laptop plugged into the TV): the host names the game ("Work Xmas party": the TV and the phones show it), and for each round picks a folder of photos on the laptop, can retitle it ("Whose desk is this?"), and sets how many seconds each of its photos stays on screen (7 by default) and, optionally, the round's length in minutes. The photos loop until that length is reached; then the slideshow stops on "Time's up!" (arrows still move by hand) until the host reveals the round. The clock shows beside the photos, stops with `Space`, and keeps its place when the host moves between rounds or reloads the page. Without a length the photos loop until the reveal. A round left empty is skipped. Photos are never uploaded: they stay in that browser. Each file is named after its person, and that name is shown with a capital first letter (`alex.jpg` is "Alex", `marie_d.jpg` is "Marie D"); only the folder's own files count, not those in folders inside it. The TV numbers each round's photos in a random order and loops them; `N` moves to the next round, `P` back.
- **Join QR** (corner of the TV): links to `index.html#<game>`. The game (an id, its name, and per round its title, photo count and names, sorted alphabetically) travels in the URL hash, so it never reaches any server. One QR serves every round. The hash is packed (each name once, deflated) so the QR stays easy to scan from across the room; phones need iOS 16.4 or a recent Android browser to unpack it.
- **Phone** (`index.html`): the guest types their name, then picks a round tab, taps a number and picks a name. Guesses are kept in the phone's browser (`localStorage`), changeable any time until that round is revealed.
- **Live scoreboard**: once every photo of a round has a guess, the phone posts its latest guesses, for every round, through the relay to a ntfy.sh topic named after the game id (random, 12 characters). The TV listens to that topic, keeps each phone's latest complete guesses per round, and scores them. Until a round is revealed the TV only shows how many people have finished it; `L` opens their names.
- **Reveal**: the host presses `R` on the TV, for the round on screen. Names appear under the photos, and the ranking moves in beside them: total points over the rounds revealed so far (up to 34 players, in two columns past 14). `L` shows it full screen, with each round's points. A round's guesses sent more than 30 s after its reveal don't count, and neither do players who never guessed every photo of it (0 points for that round). Ties go to whoever sent their final answers first. The QR now carries the revealed rounds' answer keys: guests scan it again to see their own answers, and those rounds lock on their phone.

### ntfy.sh limits

ntfy.sh allows 250 messages a day, counted on the relay's ntfy.sh access token if it has one (see `relay/README.md`), otherwise on the Cloudflare IP address it publishes from, which other Workers share. So a phone sends only when a change leaves a round complete, after 20 s without changes or when it is locked or switched away from: about one message per player per round, so 15 players over three rounds use about 50, plus one for each later change of mind. Tested with 15 players sending at once: every message arrived. Its status line says whether the TV has its latest guesses. If the limit is hit, phones retry every 2 minutes. Messages stay on ntfy.sh for 12 hours, so the TV can be reloaded without losing the scoreboard.

## Privacy

The repo and the website hold no photos and no names. Photos stay on the TV laptop; colleagues' names exist only in the QR codes shown at the party. ntfy.sh (through the relay, which keeps nothing) receives each player's name and their guesses as numbers (never the names guessed), on a topic only the QR code reveals; anyone who knows the topic could read it. Messages expire after 12 hours.

## Running the party

1. Name each photo file after its person. One folder per round on the laptop: babies, desks, snacks.
2. Open `https://<user>.github.io/baby-quiz/tv.html` on the laptop (it must be the online URL, so the QR points to it). Name the game, choose each round's folder and set its seconds per photo and length, start.
3. Keys: `Space` pause, `←` `→` previous/next photo, `F` full screen, `R` reveal the round, `L` scoreboard, `N` `P` next/previous round. Play a round, reveal it, then `N`.
4. Reloading the TV page keeps the same game (numbering, scoreboard, reveals, current round), as long as the same folders are picked again. "Start from scratch" drops it: new numbers, an empty scoreboard, a new name. Use it after a test run, before the party.

Guests must open the reveal link in the same browser they guessed in (scanning with the phone camera both times does this).

## Develop

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765/tv.html. No build step. To test, pick the stick-figure photos in `test-photos/` for round 1, and `test-photos/desks/` and `test-photos/snacks/` for the others (made locally, ignored by git like every image).

`vendor/qrcode.mjs` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 (MIT), vendored to draw the QR codes without a network call.
