// Screenshots for the PR: node shots.mjs <folder>
import {createRequire} from 'node:module';
import {serve, open, REPO, fx, slide} from './harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright'), dir = process.argv[2];
const srv = await serve(REPO), b = await chromium.launch();
await Promise.all([['phone', {width: 390, height: 844, scale: 2}], ['web', {width: 1366, height: 800, scale: 2}]].map(async ([k, o]) => {
  const {p, move, errors} = await open(b, srv.base, fx(), o); await p.waitForTimeout(1500); const tip = p.getByRole('button', {name: 'OK', exact: true}); if (await tip.count()) await tip.first().click({timeout: 3000}).catch(() => {}); const s = n => p.mouse.move(1, 700).then(() => p.waitForTimeout(400).then(() => p.screenshot({path: `${dir}/${n}-${k}.png`})));
  await s('1-today'); await p.click('[data-da=drive]'); await p.waitForTimeout(700); await move(21.21, 72.88); await s('2-driving');
  await move(21.2, 72.86); await s('3-reached'); await slide(p); await s('4-delivered');
  await p.click('.da-page [data-da=drive]'); await move(21.19, 72.81); await slide(p);
  await p.click('.da-page [data-da=drive]'); await p.waitForTimeout(500); await s('5-shop-not-saved');
  await p.click('[data-da=noloc]'); await slide(p); await s('6-all-delivered');
  await p.evaluate(() => window.__office('Sachin godown', 'Pick up 20 cases', 21.08, 72.88)); await p.evaluate(() => load()); await p.waitForTimeout(300);
  await p.click('.da-page [data-da=place]'); await p.fill('#daFind', 'om'); await p.waitForTimeout(600); await s('7-another-place');
  await p.click('.da-page [data-da=today]'); await p.click('.da-now [data-da=drive]'); await p.waitForTimeout(700); await s('8-return'); console.log(k, errors);
  const o2 = await open(b, srv.base, fx({role: 'admin'}), o); o2.p.setDefaultTimeout(8000);
  await o2.p.waitForTimeout(1500); const ok = o2.p.locator('.lwb-wn-ok'); if (await ok.count()) await ok.click({timeout: 5000}).catch(() => {});
  await o2.p.evaluate(() => { window.__office('Sachin godown', 'Pick up 20 cases'); return load(); }); await o2.p.waitForTimeout(400); await o2.p.screenshot({path: `${dir}/9-office-${k}.png`});
  await o2.p.click('[data-sidesend]'); await o2.p.fill('#sdName', 'om'); await o2.p.waitForTimeout(500); await o2.p.screenshot({path: `${dir}/10-office-send-${k}.png`}); console.log(o2.errors);
}));
await b.close(); await srv.close();
