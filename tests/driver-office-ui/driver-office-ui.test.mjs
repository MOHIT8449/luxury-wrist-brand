// Shared display helpers of Driver Collections + Driver Return Approval (driver-office-ui.js, Mohit 20 Dec 2026).
// Fake Supabase only: no live database, no real money. Run: npm install && node --test (from this folder).
// golden.json = what both pages showed and sent BEFORE the change (node capture.mjs <old copy> golden.json).
// 23 Dec 2026: the returns without a bill (short card, one reason per line, driver's PO) were captured again.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {serve, open, REPO} from './harness.mjs';
import {SCENARIOS, runScenario} from './scenarios.mjs';
import {collectionsFx, returnsFx} from './fixtures.mjs';
const require = createRequire(import.meta.url);
let chromium; try { ({chromium} = require('playwright')); } catch (e) {}
const skip = !chromium && 'playwright not installed';
const PAGES = ['driver-collections.html', 'driver-returns.html'];
const html = f => readFileSync(join(REPO, f), 'utf8');

test('script order: helpers load after erp-date.js, before the page script, with a version', () => {
  for (const f of PAGES) {
    const s = html(f);
    const tag = s.match(/<script src="driver-office-ui\.js\?v=([A-Za-z0-9._-]{1,40})"><\/script>/);
    assert.ok(tag, f + ': versioned, not deferred (sw.js keeps ?v= files)');
    const at = s.indexOf(tag[0]);
    assert.ok(s.indexOf('<script src="erp-date.js">') < at, f + ': after erp-date.js');
    assert.ok(at < s.indexOf('<script>\n'), f + ': before the page script');
    assert.ok(s.indexOf('if(!window.LWBDriverUI)') < s.indexOf('createClient('), f + ': load check runs before the database client');
    for (const dup of ['const fmt=n=>', 'function message(', 'function node(', 'function when('])
      assert.ok(!s.includes(dup), f + ': old copy of ' + dup + ' removed');
  }
});

test('helpers: same output as the old inline code for amounts, dates and text', {skip}, async () => {
  const srv = await serve(REPO), b = await chromium.launch();
  try {
    const p = await b.newPage();
    await p.goto(srv.base + 'offline.html');
    await p.addScriptTag({url: srv.base + 'erp-date.js'}); await p.addScriptTag({url: srv.base + 'driver-office-ui.js?v=t'});
    const r = await p.evaluate(() => {
      // the exact old code, copied from both pages before 20 Dec 2026
      const oldFmt = n => "₹" + Number(n || 0).toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
      const oldWhen = v => LWBDate.dt(v, "—");
      const amounts = [null, undefined, 0, -0, '', '0', 5900, 590, 5310, 310, -12.5, -99999999.995, 123456789.555, 1000.005, 0.004, 0.005,
        '4207.6', 'abc', NaN, Infinity, 1e21, true, [], {}];
      const dates = [null, undefined, '', 'not-a-date', '2026-12-19', '2026-12-19T06:30:00Z', '2026-12-31T18:29:59Z', 0, 1766125800000];
      const {fmt, when, node, message} = LWBDriverUI;
      const n1 = node('div', '<img src=x onerror="window.__XSS=1">', 'meta'), n2 = node('span', 0), n3 = node('b', null), n4 = node('i', undefined, '');
      const m = document.createElement('div'); m.id = 'message'; document.body.append(m);
      message('Saved', 'success'); const m1 = [m.textContent, m.className, m.hidden];
      message('', undefined); const m2 = [m.textContent, m.className, m.hidden];
      message('Failed: <b>x</b>', 'error'); const m3 = [m.innerHTML, m.className, m.hidden];
      return {fmt: amounts.map(a => [oldFmt(a), fmt(a)]), when: dates.map(d => [oldWhen(d), when(d)]),
        samples: {big: fmt(123456789.555), neg: fmt(-12.5), nul: fmt(null), due: fmt(5900 - 590 - 5000), noDate: when(null), day: when('2026-12-19T06:30:00Z')},
        node: [n1.outerHTML, n1.childElementCount, n2.textContent, n3.outerHTML, n4.outerHTML], msg: [m1, m2, m3],
        frozen: Object.isFrozen(LWBDriverUI), xss: window.__XSS || 0};
    });
    for (const [o, n] of r.fmt) assert.equal(n, o);
    for (const [o, n] of r.when) assert.equal(n, o);
    assert.deepEqual(r.samples, {big: '₹12,34,56,789.56', neg: '₹-12.50', nul: '₹0.00', due: '₹310.00', noDate: '—', day: '19/12/2026, 12:00 PM'});
    assert.equal(r.node[1], 0, 'markup stays text'); assert.equal(r.node[2], '0'); assert.equal(r.node[3], '<b></b>'); assert.equal(r.node[4], '<i></i>');
    assert.deepEqual(r.msg, [['Saved', 'success', false], ['', '', true], ['Failed: &lt;b&gt;x&lt;/b&gt;', 'error', false]]);
    assert.ok(r.frozen); assert.equal(r.xss, 0);
  } finally { await b.close(); await srv.close(); }
});

test('both pages: same screen, messages, buttons and database calls as before (44 scenarios)', {skip}, async () => {
  const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
  const srv = await serve(REPO), b = await chromium.launch();
  try {
    for (const s of SCENARIOS) {
      const now = JSON.parse(JSON.stringify(await runScenario(b, srv.base, s)));
      assert.deepEqual(now, golden[s.name], 'changed: ' + s.name);
      assert.deepEqual(now.blocked, ['fonts.googleapis.com'], s.name + ': nothing else left this computer');
      assert.ok(!JSON.stringify(now).includes('"xss":1'), s.name + ': no markup ran');
    }
    assert.equal(SCENARIOS.length, Object.keys(golden).length);
  } finally { await b.close(); await srv.close(); }
});

test('helpers file missing: reload message, controls off, no list / save call', {skip}, async () => {
  const srv = await serve(REPO), b = await chromium.launch();
  try {
    for (const [page, fx] of [['driver-collections.html', collectionsFx({role: 'admin'})], ['driver-returns.html', returnsFx({role: 'admin'})]]) {
      for (const width of [390, 1366]) {
        const {p, ctx, errors} = await open(b, srv.base, page, fx, {width, missingModule: true});
        const r = await p.evaluate(() => { const message = document.getElementById("message"); return {m: message.textContent, cls: message.className, hidden: message.hidden,
          on: [...document.querySelectorAll('main button,main input,main select')].filter(x => !x.disabled).map(x => x.id || x.textContent),
          rpc: (window.__CALLS || []).filter(c => c.type === 'rpc' && /^lwb_(office_|review_|return_|gate_)/.test(c.name)).map(c => c.name),
          list: document.getElementById("list").children.length}; });
        assert.equal(r.m, 'This page did not load fully. Check the internet and reload the page.', page);
        assert.equal(r.cls, 'error'); assert.equal(r.hidden, false);
        assert.deepEqual(r.on, [], page + ': every control is off');
        assert.deepEqual(r.rpc, [], page + ': nothing loaded or saved');
        assert.equal(r.list, 0);
        assert.deepEqual(errors, ['driver-office-ui.js did not load']);
        await ctx.close();
      }
    }
  } finally { await b.close(); await srv.close(); }
});

// The change undoes cleanly: reverse-applying it to the current files gives back the old pages exactly.
test('rollback: the change reverses cleanly', {skip: !process.env.BASE_REF && 'set BASE_REF=<commit before the change>'}, () => {
  const git = (...a) => execFileSync('git', a, {cwd: REPO, encoding: 'utf8'});
  const diff = git('diff', process.env.BASE_REF, '--', ...PAGES, 'driver-office-ui.js');
  assert.ok(diff.length > 0, 'there is a change to undo');
  execFileSync('git', ['apply', '-R', '--check', '-'], {cwd: REPO, input: diff});
});

test('long lists: search off-screen rows, append in order and cancel an older search on tab switch', {skip}, async () => {
  const srv = await serve(REPO), b = await chromium.launch();
  try {
    for (const [page, fx, method, status, other] of [
      [PAGES[0], collectionsFx(), 'lwb_office_list_driver_collections', 'PENDING', 'VERIFIED'],
      [PAGES[1], returnsFx(), 'lwb_office_list_driver_returns', 'PENDING_OFFICE', 'APPROVED']
    ]) {
      const records = fx.rpc[method].map[status];
      records.data = Array.from({length: 49}, (_, i) => ({...records.data[0], order_id: 'ord'+i,
        order_no: 'PO-'+(1000+i), id: 'row'+i, party_name: 'Sample Store '+i}));
      const {p, ctx, errors} = await open(b, srv.base, page, fx, {width: 390});
      const cards = p.locator('#list .card'), more = p.locator('#list > button');
      assert.equal(await p.textContent('#count'+status), '49');
      assert.equal(await cards.count(), 24);
      await more.click();
      assert.equal(await cards.count(), 48);
      await more.click();
      assert.equal(await cards.count(), 49);
      assert.equal(await more.count(), 0);
      assert.equal(new Set(await p.locator('#list .party').allTextContents()).size, 49);
      await p.fill('#search', 'sample PO-1048');
      await p.waitForFunction(() => document.querySelectorAll('#list .card').length === 1);
      assert.match(await cards.first().textContent(), /PO-1048/);
      await p.fill('#search', '');
      assert.equal(await cards.count(), 24);
      await p.evaluate(other => {
        const input = document.getElementById('search');
        input.value = 'po';
        input.dispatchEvent(new Event('input'));
        document.querySelector('.tab[data-status='+other+']').click();
      }, other);
      await p.waitForTimeout(180);
      assert.equal(await p.locator('.tab.active').getAttribute('data-status'), other);
      assert.equal(await p.locator('#list[inert]').count(), 0);
      assert.equal(await p.evaluate(method => __CALLS.filter(c => c.name === method).length, method),
        Object.keys(fx.rpc[method].map).length);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await b.close(); await srv.close(); }
});
