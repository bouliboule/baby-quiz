# Relay

Phones can't publish to ntfy.sh from the quiz page any more (ntfy.sh blocks publishing from web pages on other sites since December 2026). This Cloudflare Worker publishes for them: phones POST their guesses to it, it forwards them to ntfy.sh. The TV keeps listening to ntfy.sh directly.

It only forwards `POST /babyquiz-<game id>` from `https://bouliboule.github.io` (and `http://localhost:8765` for testing), bodies up to 8 KB.

## Deploy (free plan is enough)

1. Cloudflare dashboard → Workers & Pages → Create → Worker. Name it `baby-quiz-relay`, deploy the starter, then Edit code: replace it with `worker.js` and deploy. (Or, with Node: `npx wrangler deploy` in this folder.)
2. Note its URL, `https://baby-quiz-relay.<your subdomain>.workers.dev`, and put it in `RELAY` in `js/common.js`.
3. Recommended: make a free ntfy.sh account, create an access token (Account → Access tokens), and add it to the Worker as a secret named `NTFY_TOKEN` (Settings → Variables and Secrets → Add, type Secret). Without it, the 250 messages a day are counted on Cloudflare's IP address, which other Workers share.

Check it: `curl -i -X POST -H 'Origin: https://bouliboule.github.io' -d test <relay URL>/babyquiz-testtesttest` answers `200 ok`.
