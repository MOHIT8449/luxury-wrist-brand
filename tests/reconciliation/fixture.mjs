import {readFile} from 'node:fs/promises';
// Made-up names and figures only (this repository is public). Clock: 19 Dec 2026, 12:00 PM India time.
const FAKE = readFile(new URL('../driver-office-ui/fake-supabase.js', import.meta.url), 'utf8');
export async function open(browser, base, page, fx, {width = 1366, height = 900, scale = 1, hash = ''} = {}) {
  const ctx = await browser.newContext({viewport: {width, height}, deviceScaleFactor: scale, isMobile: width < 600, hasTouch: width < 600}), errors = [];
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1') return r.abort();
    if (u.pathname.startsWith('/vendor/supabase-js')) return r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(fx)};\n` + await FAKE});
    return r.continue();
  });
  const p = await ctx.newPage(); await p.clock.setFixedTime(new Date('2026-12-19T06:30:00Z'));
  p.on('pageerror', e => errors.push(e.message)); await p.goto(base + page + hash);
  if (page === 'reconciliation.html') await p.waitForSelector('#list .rc-s', {state: 'attached'}); else await p.waitForTimeout(1500);
  return {p, ctx, errors};
}
const c = (ok, wait, open, checked, open_amt = 0, wait_amt = 0) => ({ok, wait, open, checked, open_amt, wait_amt});
const it = (sec, k, d, party, ref, a, b, st, why, x = {}) => ({sec, k, d: '2026-12-' + d, party, ref, a, b, st, why, sig: why + '|' + a, ...x});
export const FX = () => ({user: {id: 'u1'}, profile: {id: 'u1', role: 'accounts', active: true, full_name: 'Accounts One'},
  tables: {
    lwb_sp_settings: [{id: 1, start_date: '2026-12-01'}],
    lwb_sp_stmt_uploads: [{id: 1, uploaded_at: '2026-12-18T06:00:00Z', from_date: '2026-12-01', to_date: '2026-12-17', opening_pallets: 0, opening_sheets: 0}],
    lwb_sp_stmt: [{id: 1, line_date: '2026-12-05', entry_type: 'Dispatch', inv_no: '26V009', ref_doc: 'D1', vehicle_no: 'GJ05AA1111', leap: 20, own: 0, chep: 0, sheets: 40},
      {id: 2, line_date: '2026-12-12', entry_type: 'Dispatch', inv_no: '26V014', ref_doc: 'D2', vehicle_no: 'GJ05AA2222', leap: 24, own: 0, chep: 0, sheets: 30}],
    lwb_sp_entries: [{id: 1, entry_date: '2026-12-05', entry_type: 'COMPANY_IN', ref_no: '26V009', vehicle_no: 'GJ05AA1111', pallets: 20, sheets: 40, note: ''},
      {id: 2, entry_date: '2026-12-12', entry_type: 'COMPANY_IN', ref_no: '26V014', vehicle_no: 'GJ05AA2222', pallets: 22, sheets: 30, note: ''}],
    lwb_sp_stmt_remarks: [], lwb_goods_inward: [{id: 1, invoice_no: '26V009', supplier_name: 'COMPANY', received_date: '2026-12-05', vehicle_no: 'GJ05AA1111'}]},
  rpc: {lwb_acc_recon_mark: {data: 1}, lwb_acc_recon_unmark: {data: true}, lwb_acc_verify_line: {data: true}, lwb_tally_bill_verify: {data: 1},
    lwb_acc_recon_board: {data: {from: '2026-11-04', to: '2026-12-19', start: '2026-11-04', today: '2026-12-19', last_count: null, marks: [],
      banks: [{id: 1, name: 'ICICI 0154', to: '2026-12-18'}, {id: 2, name: 'HDFC 2210', to: '2026-12-17'}, {id: 3, name: 'VARACHHA 0509', to: null}],
      sections: {bank: c(412, 0, 3, 8, 268500), upi: c(286, 11, 2, 1, 31500, 94200), neft: c(98, 3, 0, 0, 0, 185000), cheque: c(14, 2, 0, 0, 0, 40000), cdm: c(41, 6, 1, 0, 150000, 420000), bankout: c(9, 0, 0, 0), cash: c(30, 1, 1, 0, 2300, 61000),
        driver: c(122, 2, 0, 0, 0, 9400), sale: c(764, 1, 3, 1, 96320, 48200), purchase: c(71, 4, 2, 0, 812400, 390000), ret: c(52, 3, 1, 0, 1840, 5200), damage: c(18, 1, 0, 0), load: c(640, 0, 0, 0), delivery: c(820, 7, 0, 0, 0, 310000), stock: c(0, 0, 0, 0)},
      items: [
        it('bank', 'b1', 17, 'NEFT-DEMO TRADERS SURAT', 'N351260001', 150000, null, 'OPEN', 'Money came in the bank, no ERP entry', {grp: 'ICICI 0154', link: 'bank-statement.html'}),
        it('bank', 'b2', 16, 'UPI/635100001/DEMO STORE', '635100001', 18500, null, 'OPEN', 'Money came in the bank, no ERP entry', {grp: 'HDFC 2210', link: 'bank-statement.html'}),
        it('bank', 'b3', 15, 'TRF TO OWN ACCOUNT', 'T0091', -100000, null, 'OPEN', 'Money went out of the bank, no ERP entry', {grp: 'ICICI 0154', link: 'bank-statement.html'}),
        it('upi', 'ENTRY:e1', 14, 'DEMO GENERAL STORE', '634800021', 21500, null, 'OPEN', 'Not found in the bank statement', {act: 'BANK', src: 'ENTRY', sid: 'e1', by: 'Cashier One', link: 'accounts-dashboard.html#verify'}),
        it('upi', 'ENTRY:e2', 12, 'SAMPLE COLD DRINKS', '634600008', 10000, null, 'OPEN', 'Not found in the bank statement', {act: 'BANK', src: 'ENTRY', sid: 'e2', by: 'Cashier One', link: 'accounts-dashboard.html#verify'}),
        it('sale', 'o1', 18, 'SHREE SAMPLE AGENCY', 'PO-1204 · Bill 4471', 48200, 47900, 'OPEN', 'Bill is less than the loaded value', {link: 'party-billing.html?tab=made&m=bills'}),
        it('sale', 'o2', 17, 'DEMO GENERAL STORE', 'PO-1198 · Bill 4460', 36120, 37020, 'OPEN', 'Bill is more than the loaded value', {link: 'party-billing.html?tab=made&m=bills'}),
        it('sale', 'o3', 15, 'TEST BEVERAGES', 'PO-1181', 12000, null, 'OPEN', 'No Tally bill', {link: 'party-billing.html?tab=make&m=bills'}),
        it('sale', 'o4', 11, 'SAMPLE COLD DRINKS', 'PO-1150 · Bill 4402', 22400, 22000, 'OPEN', 'Bill is less than the loaded value', {note: 'Rate cut agreed by Sales Head', cby: 'Accounts One', cat: '2026-12-18T09:20:00Z'}),
        it('sale', 'o9', 18, 'DEMO GENERAL STORE', 'PO-1207 · Bill 4475', 48200, 48200, 'WAIT', 'Bill made by the Cashier, Accounts to verify', {act: 'BILL', sid: 'o9', by: 'Cashier One'}),
      ]}}}});
