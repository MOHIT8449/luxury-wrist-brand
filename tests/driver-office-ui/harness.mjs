// Serves a copy of the site from disk and opens a page with the fake Supabase client.
// Every request that is not to this local server is blocked and recorded (no live Supabase, no CDN).
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {join, extname, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO = join(HERE, '..', '..');
const FAKE = readFile(join(HERE, 'fake-supabase.js'), 'utf8');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml'};

export async function serve(root) {
  const srv = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try { const b = await readFile(join(root, path)); res.writeHead(200, {'content-type': TYPES[extname(path)] || 'application/octet-stream'}); res.end(b); }
    catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  return {base: `http://127.0.0.1:${srv.address().port}/`, close: () => new Promise(ok => srv.close(ok))};
}

// Fixed clock: 19 Dec 2026, 12:00 PM India time, so "today" and "minutes ago" never change between runs.
export const NOW = new Date('2026-12-19T06:30:00Z');

export async function open(browser, base, page, fx, {width = 1366, height = 900, query = '', missingModule = false, scale = 1, now = NOW} = {}) {
  const ctx = await browser.newContext({viewport: {width, height}, deviceScaleFactor: scale});
  const blocked = [];
  await ctx.addInitScript(() => { try { localStorage.setItem('lwbPeriod', JSON.stringify({k: 'today'})); } catch (e) {} });
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname !== '127.0.0.1') { blocked.push(u.hostname); return route.abort(); }
    if (u.pathname === '/vendor/supabase-js-2.119.0.js')
      return route.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(fx)};\n` + await FAKE});
    if (missingModule && u.pathname === '/driver-office-ui.js') return route.fulfill({status: 404, body: 'not found'});
    return route.continue();
  });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(now);
  const errors = [];
  p.on('pageerror', e => errors.push(String(e.message)));
  await p.goto(base + page + query);
  await settle(p);
  return {p, ctx, blocked, errors};
}

// Wait until the page finished its first load (message no longer "Connecting" / "Loading").
export async function settle(p) {
  await p.waitForFunction(() => { const m = document.getElementById('message'); return m && !/^(Connecting|Loading)/.test(m.textContent); }, null, {timeout: 8000}).catch(() => {});
  await p.waitForTimeout(250);
}

// What staff see + what was sent to the database.
export async function snap(p) {
  return p.evaluate(() => {
    const m = document.getElementById('message');
    const tabs = [...document.querySelectorAll('.tab')].map(t => ({s: t.dataset.status, n: t.querySelector('strong').textContent, active: t.classList.contains('active'), hidden: t.hidden}));
    const only = document.getElementById('only');
    // an emoji is shown as a line icon (lwb-icons.js): the wrapper is taken off, so the page's own words are compared
    const box = document.getElementById('list').cloneNode(true); box.querySelectorAll('.lx').forEach(x => x.replaceWith(x.textContent));
    // look-only table classes of lwb-tables.js
    box.querySelectorAll('.lt,.lt-n,.lt-s,.lt-dot').forEach(x => { x.classList.remove('lt', 'lt-n', 'lt-s', 'lt-dot'); if (!x.className) x.removeAttribute('class'); });
    // column names the shell adds to a cell when it turns a table into phone cards: added a frame later, so not compared
    box.querySelectorAll('[data-erp-l]').forEach(x => x.removeAttribute('data-erp-l'));
    const list = box.innerHTML.replace(/src="data:[^"]*"/g, 'src="DATA"');
    const buttons = [...document.querySelectorAll('#list button')].map(b => b.textContent + (b.disabled ? ' [disabled]' : ''));
    return {message: {text: m.textContent, cls: m.className, hidden: m.hidden}, tabs, only: {hidden: only.hidden, text: only.textContent},
      addNb: document.getElementById('addNb') ? document.getElementById('addNb').hidden : null, buttons, list,
      xss: window.__XSS || 0,
      // the page's own list / review / receive calls, in order; the top bar's background calls (bell, chat...) as a sorted set
      calls: (window.__CALLS || []).filter(c => PAGE(c)),
      // the Dial Book asks for the names on screen in groups that depend on timing: only that it asked is compared
      shell: [...(window.__CALLS || []).filter(c => !PAGE(c) && c.name !== 'lwb_dial_find').map(c => JSON.stringify(c)).sort(),
        ...((window.__CALLS || []).some(c => c.name === 'lwb_dial_find') ? ['lwb_dial_find'] : [])]};
    function PAGE(c) { return c.type === 'storage' || (c.type === 'rpc' ? /^lwb_(office_|review_|return_|gate_)/.test(c.name) : !/^(lwb_|user_profiles$)/.test(c.table) || false); }
  });
}

// Accept the ERP confirm / prompt box (erp-shell.js), typing `text` into a prompt.
export async function answer(p, text) {
  await p.waitForSelector('.erp-dlg-ok', {timeout: 4000});
  if (text != null) await p.fill('.erp-dlg-input', text);
  await p.click('.erp-dlg-ok');
  await p.waitForTimeout(300);
  await settle(p);
}
