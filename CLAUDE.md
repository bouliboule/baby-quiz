# baby-quiz

Party quiz in up to three rounds (baby photos, desks, favourite snacks): photos loop on a TV, guests guess whose each is on their phones; points add up over the rounds. Static site for GitHub Pages; README.md explains the design.

- No build, no dependencies beyond `vendor/qrcode.mjs`. Plain ES modules. The only backend is `relay/`, a Cloudflare Worker deployed by hand.
- Live scoreboard through `relay/`: phones POST their guesses to it (`RELAY` in `js/common.js`), it keeps them in D1, the TV polls it. ntfy.sh is no longer used (it blocks publishing from web pages, and its free quota is per IP). Keep phone sends rare; see `js/phone.js` and the README.
- Never commit photos or colleagues' names: the repo is public. `.gitignore` blocks image files outside `vendor/`.
- Game state lives in the URL hash (`js/common.js` documents the format). Changing it breaks links already handed out, so only between parties.
- Test locally with `python3 -m http.server 8765`: tv.html (pick photos via the file input), then the phone URL the QR encodes.
- Remotes: `origin` on GitHub (Pages, from main), `server` for backups.

## Checks

```bash
node --test test/*.test.mjs
for f in js/*.js relay/*.js; do node --check "$f" || exit 1; done
```

- **Kind:** web
- **Look:** `python3 -m http.server 8765`: tv.html at TV size (pick photos from `test-photos/`), then the phone page its QR encodes, at phone width.
- **Setup:** nothing
- **Deploy:** merging to `main` on GitHub publishes https://bouliboule.github.io/baby-quiz/ within a few minutes. The relay is deployed by hand (`relay/README.md`), before a page that needs it, and never during a party.
- **Not covered:** the real relay (the page tests play a whole game against a made-up one; pages opened by hand use the real one, so don't send guesses there); several rounds in one game; a real TV with several phones
