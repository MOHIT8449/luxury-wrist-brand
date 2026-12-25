// A page kept from before an update must not stay on screen (Gate Pass, 23 Dec 2026). Real erp-shell.js and sw.js, small test page.
// Run: npm install && node --test (CHROMIUM=path for another browser, SHOTS=folder for screenshots).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const TYPE = {html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json'};
let ver = 1, gets = 0, shell, b, srv, base;
const guard = async () => { const s = await readFile(REPO + 'erp-shell.js', 'utf8'); return s.slice(s.indexOf('/* Old page guard')); };
const page = () => `<!doctype html><meta name="viewport" content="width=device-width"><title>t</title><script src="/guard.js?v=1"></script><h1 id="v">v${ver}</h1><input id="i"><a href="/other.html">next</a><script>window.PAGE=${ver}</script><script>/*__CF$ ${Math.random()}*/</script>`;
before(async () => {
  shell = await guard();
  srv = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x').pathname; let body;
    if (u === '/t.html') { gets++; body = page(); } else if (u === '/other.html') body = '<title>o</title><p>other</p>'; else if (u === '/guard.js') body = shell;
    else try { body = await readFile(REPO + u.slice(1)); } catch { r.writeHead(404); return r.end(); }
    // the same answer headers as Cloudflare Pages: keep a copy, but ask again
    const tag = '"' + createHash('md5').update(u === '/t.html' ? 'v' + ver : body).digest('hex') + '"', h = {'content-type': TYPE[u.split('.').pop()] || 'application/octet-stream', etag: tag, 'cache-control': 'public, max-age=0, must-revalidate'};
    if (q.headers['if-none-match'] === tag) { r.writeHead(304, h); return r.end(); }
    r.writeHead(200, h); r.end(body);
  });
  await new Promise(k => srv.listen(0, '127.0.0.1', k)); base = `http://127.0.0.1:${srv.address().port}`;
  b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {});
});
after(async () => { await b?.close(); srv?.close(); });
const v = p => p.evaluate(() => window.PAGE);
const back = async (guardOn, sw) => {
  shell = guardOn ? await guard() : ''; ver = 1; const ctx = await b.newContext(), p = await ctx.newPage();
  if (sw) { await p.goto(base + '/other.html'); await p.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; }); await p.goto(base + '/other.html'); await p.waitForFunction(() => !!navigator.serviceWorker.controller); }
  await p.goto(base + '/t.html'); await p.waitForTimeout(700); await p.goto(base + '/other.html'); ver = 2; await p.goBack(); await p.waitForTimeout(900);
  const n = await v(p); await ctx.close(); return n;
};
test('cause: Back shows the kept old page; with the guard, or with sw.js, the new one', async () => {
  assert.equal(await back(false, false), 1, 'the browser alone shows the old page'); assert.equal(await back(true, false), 2, 'guard'); assert.equal(await back(false, true), 2, 'service worker');
});
test('same page: no reload. Open page + update: untouched reloads once, touched asks', async () => {
  shell = await guard(); ver = 1; const ctx = await b.newContext({viewport: {width: 390, height: 700}}), p = await ctx.newPage();
  await p.clock.install(); await p.goto(base + '/t.html'); await p.clock.runFor(1000); await p.waitForTimeout(300); gets = 0;
  await p.clock.runFor(601000); await p.waitForTimeout(300); assert.equal(gets, 1, 'one check, no reload');
  ver = 2; await p.clock.runFor(601000); await p.waitForFunction(() => window.PAGE === 2);
  await p.clock.runFor(1000); await p.waitForTimeout(200); await p.fill('#i', '3701'); await p.click('#v');
  ver = 3; await p.clock.runFor(601000); await p.waitForSelector('#lwbOld'); assert.equal(await v(p), 2); assert.equal(await p.inputValue('#i'), '3701', 'typed text stays');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.click('#lwbOld button'); await p.waitForFunction(() => window.PAGE === 3); assert.equal(await p.locator('#lwbOld').count(), 0); await ctx.close();
});
test('every real page is seen as current (no needless refresh)', async () => {
  const src = (await guard()), pages = []; for (const f of await readdir(REPO)) if (f.endsWith('.html') && (await readFile(REPO + f, 'utf8')).includes('erp-shell.js')) pages.push(f);
  assert.ok(pages.length > 30); const ctx = await b.newContext(), bad = [];
  await ctx.route('**/*', async r => { const u = new URL(r.request().url()); if (u.origin !== base) return r.abort(); if (u.pathname.endsWith('erp-shell.js')) return r.fulfill({contentType: 'text/javascript', body: src}); if (u.pathname.endsWith('.js')) return r.fulfill({contentType: 'text/javascript', body: ''}); return r.continue(); });
  const one = async f => { const p = await ctx.newPage(); let n = 0; p.on('request', q => { if (q.isNavigationRequest() && q.frame() === p.mainFrame() && new URL(q.url()).pathname === '/' + f) n++; });
    await p.goto(base + '/' + f, {waitUntil: 'domcontentloaded'}).catch(() => {}); await p.waitForTimeout(900); if (n > 1) bad.push(f); await p.close(); };
  while (pages.length) await Promise.all(pages.splice(0, 6).map(one)); assert.deepEqual(bad, []); await ctx.close();
});
