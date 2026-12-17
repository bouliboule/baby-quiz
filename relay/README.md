# Relay

A Cloudflare Worker that carries phones' guesses to the TV. Phones `POST /babyquiz-<game id>` their latest guesses; the Worker keeps them in a D1 database; the TV reads them with `GET /babyquiz-<game id>?since=<last id>` every 3 s. Only requests from `https://bouliboule.github.io` (and `http://localhost:8765` for testing) are served; messages are deleted after 12 hours.

It replaced ntfy.sh in December 2026: ntfy.sh stopped taking messages published from web pages, and its free quota is counted per IP address, which Cloudflare shares between Workers, so a relay in front of it hit "daily message quota reached".

Deployed at `https://baby-quiz-relay.hatgit.workers.dev` (`RELAY` in `js/common.js`), with the D1 database `baby-quiz` bound as `DB`. The free plan is enough: 100,000 requests a day, and the TV uses about 1,200 an hour.

## Deploy

With Node: `npx wrangler deploy` in this folder (`wrangler.toml` holds the binding).

From the dashboard:
1. Storage & databases → D1 → Create database, named `baby-quiz`.
2. Workers & Pages → Create → Start with Hello World, named `baby-quiz-relay`, deploy.
3. The Worker's Settings → Bindings → Add binding → D1 database: variable `DB`, database `baby-quiz`.
4. Edit code: replace it with `worker.js` and deploy. The table is created on the first request. The dashboard editor auto-closes brackets as you type, so typing the file in garbles it: paste it, or type it as one line without the `//` comments.

Check it:

    curl -X POST -H 'Origin: https://bouliboule.github.io' -d '{"pid":"x"}' <relay URL>/babyquiz-testtesttest
    curl -H 'Origin: https://bouliboule.github.io' '<relay URL>/babyquiz-testtesttest?since=0'
