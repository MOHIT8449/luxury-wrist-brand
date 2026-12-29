// The real accounts-books.html with a fake database: no live data, no login.
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const REPO = fileURLToPath(new URL('../../', import.meta.url));
const CC = 'c1', RJ = 'c2', day = n => new Date(Date.UTC(2026, 11, 25) - n * 864e5).toISOString().slice(0, 10);
export const TODAY = '2026-12-25';
// N parties with 1 to 3 bills each, and the special ones: advance, opening only, alternate names, Cash Sale buyer, Viha
export function data(N) {
  const orders = [], led = [], opening = [], groups = [];let no = 0;
  const bill = (party, due, d) => {no++;const o = {order_id: 'o' + no, order_no: 'LXY-' + String(no).padStart(5, '0'), party, parent: party, company_id: CC, invoice_no: String(4000 + no), invoice_date: day(d), bill_amount: due, due, driver: 0, office: 0, credit_notes: 0, approved_return: 0, debit_notes: 0, status: 'delivered', bills: []};
    orders.push(o);led.push({entry_date: day(d), entry_kind: 'TALLY_BILL', customer_name: party, ref_no: o.invoice_no, order_no: o.order_no, debit: due, credit: 0, note: '', created_at: day(d), company_id: CC})};
  bill('SHREE JAGDISH TRADER (BARDOLI)', 778675, 10);groups.push({member: 'ARATI TRADERS', parent: 'SHREE JAGDISH TRADER (BARDOLI)'}, {member: 'ROHIT TRADERS', parent: 'SHREE JAGDISH TRADER (BARDOLI)'});
  led.push({entry_date: day(3), entry_kind: 'PARTY_PAYMENT', customer_name: 'SHREE JAGDISH TRADER (BARDOLI)', ref_no: 'UPI 123', order_no: null, debit: 0, credit: 285912, note: '', created_at: day(3), company_id: CC});
  opening.push({parent: 'MARCUS FOOD AND BEVERAGES', company_id: CC, amount: 253547});led.push({entry_date: '2026-04-01', entry_kind: 'OPENING', customer_name: 'MARCUS FOOD AND BEVERAGES', debit: 253547, credit: 0, created_at: '2026-04-01', company_id: CC});
  bill('VIHA ENTERPRISE', 212400, 1);bill('RAMESH PATEL (9876543210)', 4850, 2);
  orders.push({...orders.at(-1), order_id: 'ux', order_no: 'LXY-90001', invoice_no: null, due: 3200, status: 'loaded', bill_amount: 0});
  for (let i = 1; i <= N; i++) for (let j = 0; j <= i % 3; j++) bill('PARTY ' + String(i).padStart(3, '0') + ' GENERAL STORE (KAMREJ)', 900 + (N - i) * 410 + j * 35, (i * 7 + j * 5) % 100);
  return {lwb_party_billing: {today: TODAY, orders, groups, advance_b: [{parent: 'SHREE JAGDISH TRADER (BARDOLI)', company_id: CC, amount: 285912}], openings_b: opening, receipts: [], companies: [{id: CC, name: 'COCA-COLA', color: '#c62828'}, {id: RJ, name: 'RAJNIGANDHA', color: '#235695'}]},
    lwb_party_ledger_bj: led, lwb_party_return_list: [], lwb_receipt_date_log_list: [], lwb_ledger_cancelled: [], lwb_payment_claim_pending: [['ARATI TRADERS', 45000, 8, 'UPI', CC], ['SHREE JAGDISH TRADER (BARDOLI)', 143158, 2, 'BANK', CC],
      ['SHREE JAGDISH TRADER (BARDOLI)', 900, 8, 'UPI', RJ], ['VIHA ENTERPRISE', 500, 0, 'UPI', CC]].map(([party, amount, d, mode, company_id], i) => ({id: 'w' + i, party, amount, pay_date: day(d), mode, company_id, by: 'HARSH', at: day(0)}))};
}
const TYPE = {html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png'};
export async function open(browser, N, query = '?v=out', viewport = {width: 1280, height: 900}, change = d => d) {
  const ctx = await browser.newContext({viewport, deviceScaleFactor: 2}), D = change(data(N));
  await ctx.addInitScript(() => {try {localStorage.setItem('lwbBrand', 'c1')} catch (e) {} window.print = () => {window.__printed = 1}});
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url()), f = u.pathname.slice(1);
    if (u.host !== 'erp.test') return r.abort();
    let body;
    if (f.startsWith('vendor/supabase')) body = 'window.__D=' + JSON.stringify(D) + `;window.supabase={createClient(){const q=()=>{const o={then:(a,b)=>Promise.resolve({data:[],error:null}).then(a,b)};return new Proxy(o,{get:(t,k)=>k==='then'?t.then:()=>q()})};
      return {rpc:(n,a)=>((window.__calls=window.__calls||[]).push([n,a]),n in __D)?Promise.resolve({data:__D[n],error:null}):Promise.resolve({data:null,error:{message:'does not exist'}}),from:q,auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}},channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){}}}};`;
    else if (f === 'erp-shell.js') body = 'window.ERPShell={alert:m=>{window.__alert=m},toast(){},esc:String};';
    else if (existsSync(join(REPO, f)) && f) body = readFileSync(join(REPO, f));
    else return r.fulfill({status: 404, body: ''});
    if (f === 'sales-common.js') body += "\nLWBSales.start=async()=>({role:window.__D.__role||'admin'});";
    r.fulfill({contentType: TYPE[f.split('.').pop()] || 'application/octet-stream', body});
  });
  const p = await ctx.newPage(), errors = [];p.on('pageerror', e => errors.push(String(e)));
  await p.goto('https://erp.test/accounts-books.html' + query);
  await p.waitForSelector('#box .ab-t, #box .ab-empty');
  return {ctx, p, errors};
}
export async function print(ctx, p) {
  const [w] = await Promise.all([ctx.waitForEvent('page'), p.click('#prBtn')]);
  await w.waitForSelector('footer');return w;
}
