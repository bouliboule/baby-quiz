# baby-quiz

Party quiz: baby photos loop on a TV, guests guess on their phones. Static site for GitHub Pages; README.md explains the design.

- No backend, no build, no dependencies beyond `vendor/qrcode.mjs`. Plain ES modules.
- Never commit photos or colleagues' names: the repo is public. `.gitignore` blocks image files outside `vendor/`.
- Game state lives in the URL hash (`js/common.js` documents the format). Changing it breaks links already handed out, so only between parties.
- Test locally with `python3 -m http.server 8765`: tv.html (pick photos via the file input), then the phone URL the QR encodes.
- Remotes: `origin` on GitHub (Pages, from main), `server` for backups.
