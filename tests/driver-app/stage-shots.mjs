// Screenshots of the driver's stages (boxes, trip, loading, map): node stage-shots.mjs <folder>
import {createRequire} from 'node:module';
import {serve, open, REPO, fx, NEXT, LOAD, RET} from './harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright'), dir = process.argv[2];
const srv = await serve(REPO), b = await chromium.launch();
await Promise.all([['phone', {width: 390, height: 844, scale: 2}], ['web', {width: 1366, height: 800, scale: 2}]].map(async ([k, o]) => {
  const go = async f => { const r = await open(b, srv.base, f, o); await r.p.waitForTimeout(1500); const tip = r.p.getByRole('button', {name: 'OK', exact: true}); if (await tip.count()) await tip.first().click({timeout: 3000}).catch(() => {}); return r; };
  const shot = async (p, n, full) => { await p.mouse.move(1, 700); await p.waitForTimeout(400); await p.screenshot({path: `${dir}/${n}-${k}.png`, fullPage: !!full}); };
  await Promise.all([
    go(fx({extra: NEXT, returns: RET})).then(async ({p, errors, move}) => {
      await shot(p, '1-dashboard', true);
      for (const [x, n] of [['pend', '2-pending'], ['ret', '3-return'], ['next', '4-next-trip']]) { await p.click(`[data-box=${x}]`); await shot(p, n); await p.click('[data-da=today]'); await p.waitForTimeout(200); }
      await p.click('.da-row[data-ord] >> nth=1'); await shot(p, '7-order'); await p.evaluate(() => closeOrd());
      await p.click('[data-da=drive]'); await p.waitForTimeout(700); await move(21.21, 72.88); await p.evaluate(() => { map.zoomOut(1); pos.spd = 34; pos.at = Date.now(); LWBDriverApp.speed(); }); await p.waitForTimeout(500);
      await p.evaluate(() => { pos.spd = 34; pos.at = Date.now(); LWBDriverApp.speed(); }); await shot(p, '6-map'); console.log(k, errors);
    }),
    go(fx({status: 'NONE', extra: NEXT.map(x => ({...x, stage: x.trip === '6' ? 'LOAD' : 'NEXT'})), load: LOAD})).then(({p}) => shot(p, '5-loading')),
    go(fx({status: 'READY', load: LOAD})).then(({p}) => shot(p, '5b-gate', true)),
  ]);
}));
await b.close(); await srv.close();
