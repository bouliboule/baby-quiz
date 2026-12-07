# Who was that baby?

A party quiz. Baby photos of colleagues loop on a TV, each with a number. Guests scan a QR code and, whenever they like, guess on their phone who each number is. At the end the host reveals the answers and every phone shows its own score.

Static site, no server, no accounts. Hosted on GitHub Pages.

## How it works

- **TV** (`tv.html`, on a laptop plugged into the TV): the host picks the photo files from the laptop. Photos are never uploaded: they stay in that browser. Each file is named after its person (`Marie D.jpg`); the TV numbers the photos in a random order and loops them.
- **Join QR** (corner of the TV): links to `index.html#<game>`. The game (an id, the photo count and the names, sorted alphabetically) travels in the URL hash, so it never reaches any server.
- **Phone** (`index.html`): the guest types their name, then taps a number and picks a name. Guesses are kept in the phone's browser (`localStorage`), changeable any time.
- **Reveal**: the host presses `R` on the TV. Names appear under the photos and the QR now carries the answer key. Guests scan it again: their phone scores their guesses, locks them, and shows the score. Highest score wins; guests show their screen to the host.

## Privacy

The repo and the website hold no photos and no names. Photos stay on the TV laptop; names exist only in the QR codes shown at the party.

## Running the party

1. Name each photo file after its person. Put them in one folder on the laptop.
2. Open `https://<user>.github.io/baby-quiz/tv.html` on the laptop (it must be the online URL, so the QR points to it). Choose the photos, set seconds per photo, start.
3. Keys: `Space` pause, `←` `→` previous/next, `F` full screen, `R` reveal.
4. Reloading the TV page keeps the same numbering, as long as the same photos are picked again.

Guests must open the reveal link in the same browser they guessed in (scanning with the phone camera both times does this).

## Develop

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765/tv.html. No build step.

`vendor/qrcode.mjs` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 (MIT), vendored to draw the QR codes without a network call.
