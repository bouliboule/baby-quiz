// Drives a real browser from the tests, with nothing to install: Node talks to Chrome over its own debugging protocol.
// This is a copy: the original is ~/bin/claude-config/kit/browser.mjs. Change it there, then copy it to the projects that use it.
//
// The page can reach nothing but the project's own files. Every other address goes to `stub`, and fails if stub doesn't answer.
//
//   const site = await open({ root });
//   const page = await site.page({ path: '/', width: 390, height: 844, touch: true, stub: (url) => url.host == 'api.example.com' && { hello: 1 } });
//   await page.click('#start'); await page.until(() => document.title == 'Started', 'the title');
//   assert.deepEqual(page.errors, []); await site.close();
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.pdf': 'application/pdf' };
const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, ' ': 32 };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// CHROME says which browser to use. Otherwise the newest one Playwright left on this computer, then an installed Chrome.
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const found = [];
  for (const dir of [join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright')]) {
    if (!existsSync(dir)) continue;
    const versions = readdirSync(dir).filter((n) => /^chromium(_headless_shell)?-\d+$/.test(n)).sort((a, b) => b.split('-')[1] - a.split('-')[1] || /headless/.test(b) - /headless/.test(a));
    for (const v of versions) for (const sub of readdirSync(join(dir, v))) {
      found.push(join(dir, v, sub, 'chrome-headless-shell'), join(dir, v, sub, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'), join(dir, v, sub, 'chrome'));
    }
  }
  found.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium');
  const chrome = found.find((p) => existsSync(p));
  if (!chrome) throw new Error('The browser tests need Chrome. Install it from https://www.google.com/chrome, or give the path of one in CHROME.');
  return chrome;
}

// Serves the files in root the way GitHub Pages does: folders give their index.html, and a missing file is a 404.
function serve(root, site) {
  return createServer((req, res) => {
    if (site.offline) return req.socket.destroy();
    const { pathname } = new URL(req.url, 'http://x');
    if (site.changed[pathname]) return res.writeHead(200, { 'content-type': TYPES[extname(pathname)], 'cache-control': 'no-store' }).end(site.changed[pathname]);
    let file = normalize(join(root, decodeURIComponent(pathname)));
    if (file.startsWith(normalize(root)) && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (pathname == '/favicon.ico' && !existsSync(file)) return res.writeHead(204).end(); // a full Chrome always asks for one
    if (!file.startsWith(normalize(root)) || !existsSync(file)) return res.writeHead(404).end('Not found');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
  });
}

/** root: the folder to serve (a path or a file: URL). Returns { url, page(), close(), offline, changed }: set offline to true and the site stops answering;
 * changed['/sw.js'] = '…' serves that text instead of the file. */
export async function open({ root }) {
  const site = { offline: false, changed: {} };
  const server = serve(root instanceof URL || String(root).startsWith('file:') ? fileURLToPath(root) : root, site);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  site.url = `http://test.localhost:${server.address().port}`; // not plain localhost: some pages skip their service worker there

  const profile = mkdtempSync(join(tmpdir(), 'browser-test-'));
  let chrome;
  const tidy = async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try { chrome = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE *.localhost', // nothing gets out, whatever the page tries
    ...(process.platform == 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) { await tidy(); throw e; }
  const address = await new Promise((ok, no) => {
    let said = '';
    const late = setTimeout(() => no(new Error(`Chrome did not start: ${said}`)), 30000);
    chrome.stderr.on('data', (d) => { said += d; const m = /ws:\/\/\S+/.exec(said); if (m) { clearTimeout(late); ok(m[0]); } });
    chrome.on('error', (e) => { clearTimeout(late); no(e); });
    chrome.on('exit', (code) => { clearTimeout(late); no(new Error(`Chrome stopped (${code}): ${said}`)); });
  }).catch(async (e) => { chrome.kill('SIGKILL'); await tidy(); throw e; }); // or the tests would never end

  const socket = new WebSocket(address), waiting = new Map(), listeners = new Map();
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  let lastId = 0, gone = false;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) return listeners.get(m.sessionId)?.(m.method, m.params);
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? w.no(new Error(`${w.method}: ${m.error.message}`)) : w.ok(m.result);
  };
  socket.onclose = () => { gone = true; for (const w of waiting.values()) w.no(new Error('Chrome stopped in the middle of the tests')); waiting.clear(); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    if (gone) return no(new Error('Chrome stopped in the middle of the tests'));
    waiting.set(++lastId, { ok, no, method });
    socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
  });

  // Answers a request that isn't for the site itself: `stub(url, { method, body })` gives an object (sent as JSON), { status, type, body }, or nothing (the request fails).
  async function answer(sessionId, { requestId, request }, stub) {
    const headers = [{ name: 'access-control-allow-origin', value: '*' }, { name: 'access-control-allow-headers', value: '*' }, { name: 'access-control-allow-methods', value: '*' }];
    const reply = (status, type, body) => send('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [...headers, { name: 'content-type', value: type }], body: Buffer.from(body).toString('base64') }, sessionId);
    try {
      if (request.method == 'OPTIONS') return await reply(204, 'text/plain', '');
      const a = await stub(new URL(request.url), { method: request.method, body: request.postData, headers: request.headers })
        || (request.url.startsWith('https://fonts.googleapis.com/') && { type: 'text/css' }); // web fonts: the page does without
      if (!a) return await send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }, sessionId);
      if (a.type || a.status) return await reply(a.status ?? 200, a.type ?? 'text/plain', a.body ?? '');
      await reply(200, 'application/json', JSON.stringify(a));
    } catch (e) {
      await send('Fetch.failRequest', { requestId, errorReason: 'Failed' }, sessionId).catch(() => {});
    }
  }

  /** A page with a storage of its own. `errors` fills with everything that goes wrong in it, `asked` with the questions it asked (all answered yes). */
  site.page = async ({ path = '/', width = 1280, height = 860, touch = false, dark = false, stub = () => null, before } = {}) => {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId), errors = [], asked = [];
    const outside = (s) => send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }, { urlPattern: 'http://*' }] }, s);
    const request = (s, p) => (p.request.url.startsWith(site.url) ? send('Fetch.continueRequest', { requestId: p.requestId }, s).catch(() => {}) : answer(s, p, stub));
    listeners.set(sessionId, async (method, p) => {
      if (method == 'Fetch.requestPaused') request(sessionId, p);
      if (method == 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
      if (method == 'Runtime.consoleAPICalled' && /^(error|warning|assert)$/.test(p.type)) errors.push(`console.${p.type}: ${p.args.map((a) => a.description ?? a.value).join(' ')}`);
      if (method == 'Log.entryAdded' && /^(error|warning)$/.test(p.entry.level) && !/GPU stall|swiftshader|GL Driver Message|willReadFrequently/i.test(p.entry.text)) errors.push(`${p.entry.source}: ${p.entry.text} ${p.entry.url ?? ''}`);
      if (method == 'Page.javascriptDialogOpening') { asked.push(p.message); cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
      if (method == 'Target.attachedToTarget') { // a worker: same rules for what it asks the network
        const s = p.sessionId;
        listeners.set(s, (m, q) => { if (m == 'Fetch.requestPaused') request(s, q); });
        await outside(s).catch(() => {});
        send('Runtime.runIfWaitingForDebugger', {}, s).catch(() => {});
      }
    });
    await Promise.all([cdp('Page.enable'), cdp('Runtime.enable'), cdp('Log.enable'), outside(sessionId), cdp('Emulation.setFocusEmulationEnabled', { enabled: true }),
      cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }),
      cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch }),
      cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] })]);
    if (touch) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    if (before) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${before})()` });

    /** Runs a function in the page with these arguments, and brings back what it returns. */
    const run = async (f, ...args) => {
      const r = await cdp('Runtime.evaluate', { expression: `(${f})(${args.map((a) => JSON.stringify(a) ?? 'undefined').join()})`, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    /** Waits until the function gives something true in the page. `what` names it in the error. */
    const until = async (f, what, ...args) => {
      for (const end = Date.now() + 20000; ;) {
        let failed;
        const v = await run(f, ...args).catch((e) => { failed = e; });
        if (v) return v;
        if (Date.now() > end) throw failed ?? new Error(`Waited 20 s for ${what}. The page says: ${await run(() => document.body.innerText.slice(0, 400))}`);
        await wait(40);
      }
    };
    const go = async (to = path) => {
      await run(() => { window.leaving = true; }).catch(() => {});
      await cdp('Page.navigate', { url: new URL(to, site.url).href });
      await until(() => !window.leaving && location.href != 'about:blank' && document.readyState == 'complete', 'the page');
    };
    const reload = async () => {
      await run(() => { window.leaving = true; });
      await cdp('Page.reload');
      await until(() => !window.leaving && document.readyState == 'complete', 'the page to come back');
    };
    // Where to click an element: fails when it isn't shown, or when something covers it.
    const place = (selector) => run((sel) => {
      const e = document.querySelector(sel);
      if (!e) throw new Error(`Not there: ${sel}`);
      let r, top;
      const reachable = () => {
        r = e.getBoundingClientRect();
        top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.width > 0 && (e.contains(top) || top?.closest('label')?.contains(e) || top?.closest('label')?.control == e);
      };
      if (!reachable()) { e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); if (!reachable()) throw new Error(`${sel} is ${r.width ? `covered by ${top?.id || top?.className || top?.tagName}` : 'not shown'}`); }
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, selector);
    const mouse = (type, x, y, buttons) => cdp('Input.dispatchMouseEvent', { type, x, y, button: buttons || type == 'mouseReleased' ? 'left' : 'none', buttons, clickCount: 1 });
    /** Clicks a point; with a second point, drags to it. */
    const tap = async (x, y, x2 = x, y2 = y) => {
      await mouse('mouseMoved', x, y, 0);
      await mouse('mousePressed', x, y, 1);
      if (x2 != x || y2 != y) for (let i = 1; i <= 5; i++) await mouse('mouseMoved', x + (x2 - x) * i / 5, y + (y2 - y) * i / 5, 1);
      await mouse('mouseReleased', x2, y2, 0);
    };
    const click = async (selector) => { const p = await place(selector); await tap(p.x, p.y); };
    const key = async (k) => {
      const text = k == 'Enter' ? '\r' : k.length == 1 ? k : undefined;
      const code = KEYS[k] ?? k.toUpperCase().charCodeAt(0);
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, windowsVirtualKeyCode: code, text });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code });
    };
    /** Replaces what a field holds, then leaves it. */
    const type = async (selector, text, then = 'Tab') => {
      await click(selector);
      await run((sel) => document.querySelector(sel).select(), selector);
      await key('Backspace');
      if (text) await cdp('Input.insertText', { text });
      if (then) await key(then);
    };
    /** Picks an entry of a list by its value. */
    const choose = (selector, value) => run((sel, v) => {
      const e = document.querySelector(sel);
      if (![...e.options].some((o) => o.value == v)) throw new Error(`${sel} has no ${v}`);
      e.value = v;
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
    }, selector, value);
    /** Gives files to a file input. */
    const files = async (selector, paths) => {
      const { result } = await cdp('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });
      await cdp('DOM.setFileInputFiles', { files: paths, objectId: result.objectId });
    };
    /** The text of an element, whatever case the style draws it in. */
    const text = (selector) => run((sel) => document.querySelector(sel).textContent.replace(/\s+/g, ' ').trim(), selector);
    /** What sticks out of the page on the right, so that it scrolls sideways. Nothing should. */
    const tooWide = () => run(() => {
      const w = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= w) return [];
      const out = [...document.body.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 3).map((e) => `<${e.tagName.toLowerCase()} id="${e.id}" class="${e.getAttribute('class') ?? ''}">`);
      return [`${document.documentElement.scrollWidth} px of page on ${w} px of screen`, ...out]; // text can stick out of an element that doesn't
    });
    /** A PNG of what is on screen, or of one element of it. */
    const picture = async (selector) => {
      const clip = selector && await run((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 }; }, selector);
      return Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) })).data, 'base64');
    };
    const close = () => send('Target.disposeBrowserContext', { browserContextId });

    await go();
    return { run, until, go, reload, click, tap, key, type, choose, files, text, tooWide, picture, cdp, errors, asked, close };
  };

  site.close = async () => {
    const stopped = new Promise((done) => chrome.on('exit', done));
    await send('Browser.close').catch(() => {});
    socket.close();
    await Promise.race([stopped, wait(4000).then(() => chrome.kill('SIGKILL'))]);
    await tidy();
  };
  return site;
}

/** For stub: files from a CDN, fetched once and then kept in `folder` (leave it out of git). */
export const cdn = (folder, allowed) => async (url) => {
  if (!allowed.test(url.href)) return null;
  const file = join(folder, createHash('sha256').update(url.href).digest('hex').slice(0, 24));
  if (!existsSync(file)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${file}.type`, r.headers.get('content-type'));
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return { type: readFileSync(`${file}.type`, 'utf8'), body: readFileSync(file) };
};
