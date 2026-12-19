// Dashboard quick buttons open the right page (Mohit, 19 Dec 2026): "Cash Out" opened Ledger & Outstanding.
// Checks every quick button of the computer home (lwb-home.js) and the phone home (lwb-app.js).
// Run: node --test (from this folder). No packages needed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const read=f=>readFileSync(root+f,'utf8');
const quick=f=>{const m=read(f).match(/const QUICK=(\[[\s\S]*?\]\]);/);assert.ok(m,'QUICK list in '+f);return JSON.parse(m[1])};
const books=read('accounts-books.html');
const SECS=JSON.parse(books.match(/const SECS=(\[[\s\S]*?\]\]);/)[1]).map(s=>s[0]);
const REMOVED=['sales.html','po-maker.html','sales-outstanding.html','sales-invoice-test.html'];
const WANT={'New PO':'order-entry.html','New Party':'customer-master.html#new','Receipt':'accounts-books.html?v=rec',
  'Cash Out':'accounts-dashboard.html?new=OUT','Cashier':'accounts-dashboard.html#cash','Dispatch':'loading-dispatch.html',
  'Stock':'inventory.html','Ledger':'accounts-books.html?v=led','Bills':'party-billing.html','Payment':'accounts-books.html?v=out&pay=1'};

for(const f of ['lwb-home.js','lwb-app.js'])test(f+' quick buttons open the right page',()=>{
  for(const [label,href] of quick(f)){
    const page=href.split(/[?#]/)[0],q=new URLSearchParams(href.split('?')[1]?.split('#')[0]||'');
    assert.ok(existsSync(root+page),label+': '+page+' exists');
    assert.ok(!REMOVED.includes(page),label+': not a removed page');
    if(page==='accounts-books.html')assert.ok(SECS.includes(q.get('v')),label+': '+href+' names a real tab (bare link opens Outstanding)');
    if(q.get('new'))assert.ok(['IN','OUT','DEPOSIT','CLOSE','PAY'].includes(q.get('new')),label+': ?new= is known');
    if(WANT[label])assert.equal(href,WANT[label],label);
  }
});
test('Collection on the home banner opens Receipts',()=>{
  assert.match(read('lwb-home.js'),/data-k="c"\]'\);if\(cb\)cb\.onclick=\(\)=>\{location\.href="accounts-books\.html\?v=rec"\}/);
});
