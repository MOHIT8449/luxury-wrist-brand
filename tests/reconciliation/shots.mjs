// Screenshots with made-up figures: node shots.mjs <folder>
import {createRequire} from 'node:module';
import {serve, REPO} from '../driver-office-ui/harness.mjs';
import {FX, open} from './fixture.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || '/tmp', srv = await serve(REPO), br = await chromium.launch();
const shot = async (name, o, f) => { const {p, ctx} = await open(br, srv.base, 'reconciliation.html', FX(), {scale: 2, ...o}); if (f) await f(p); await p.waitForTimeout(400); await p.screenshot({path: `${out}/${name}.png`}); await ctx.close(); };
const phone = {width: 390, height: 844};
await shot('web-sales', {hash: '#sale'});
await shot('web-bank-check', {hash: '#bank'}, async p => { await p.locator('[data-m]').first().click(); await p.fill('#mN', 'Own transfer to HDFC 2210'); });
await shot('web-upi-verify', {hash: '#upi'}, p => p.locator('[data-v]').first().click());
await shot('phone-list', phone);
await shot('phone-sales', {...phone, hash: '#sale'});
await shot('phone-pallet', {...phone, hash: '#pallet'});
await br.close(); await srv.close();
