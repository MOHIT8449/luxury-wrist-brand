// Screenshots of both pages at 390 px (phone) and 1366 px (web) with the fake data. node shots.mjs <site folder> <out folder>
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {serve, open} from './harness.mjs';
import {collectionsFx, returnsFx} from './fixtures.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const [root, out] = process.argv.slice(2); mkdirSync(out, {recursive: true});
const srv = await serve(root), b = await chromium.launch();
const SHOTS = [['collections', 'driver-collections.html', collectionsFx()], ['returns', 'driver-returns.html', returnsFx()],
  ['returns-verify', 'driver-returns.html', returnsFx(), '?verify=1'], ['collections-refused', 'driver-collections.html', collectionsFx({role: 'sales'})]];
try {
  for (const [name, page, fx, query] of SHOTS) for (const [w, h, tag] of [[1366, 900, 'web'], [390, 844, 'phone']]) {
    const {p, ctx} = await open(b, srv.base, page, fx, {width: w, height: h, query: query || ''});
    await p.screenshot({path: `${out}/${name}-${tag}.png`, fullPage: true}); await ctx.close();
  }
} finally { await b.close(); await srv.close(); }
console.log('screenshots ->', out);
