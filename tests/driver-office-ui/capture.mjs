// Records what both pages show and send for every scenario, from a copy of the site.
// node capture.mjs <site folder> <out.json>     (golden.json = the code before driver-office-ui.js)
import {writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {serve} from './harness.mjs';
import {SCENARIOS, runScenario} from './scenarios.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
const [root, out] = process.argv.slice(2);
const srv = await serve(root), b = await chromium.launch();
const res = {};
try { for (const s of SCENARIOS) { res[s.name] = await runScenario(b, srv.base, s); process.stdout.write('.'); } }
finally { await b.close(); await srv.close(); }
writeFileSync(out, JSON.stringify(res, null, 1) + '\n');
console.log('\n' + Object.keys(res).length + ' scenarios ->', out);
