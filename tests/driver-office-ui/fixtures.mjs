// Synthetic data only (no real party, driver or money). Times are India time on 19 Dec 2026.
const XSS = '<img src=x onerror="window.__XSS=(window.__XSS||0)+1">';
export const T = '2026-12-19T06:30:00Z'; // 12:00 PM IST

// ---- driver-collections.html: lwb_office_list_driver_collections(p_status) ----
const col = (o) => ({order_id: 'o1', report_id: 'r1', order_no: 'PO-1001', party_name: 'SHREE GANESH TRADERS',
  driver_name: 'RAMESH', vehicle_no: 'GJ05AB1234', delivery_status: 'DELIVERED', status: 'PENDING', reported_at: T,
  payment_saved_at: T, gross: 5900, approved_return: 590, pending_return: 0, net: 5310, cash_notes: {500: 10},
  cash_amount: 5000, online_amount: 0, online_mode: null, online_reference: null, collected: 5000, outstanding: 310,
  online_photo_paths: [], ...o});
export const COLLECTIONS = {
  PENDING: [
    col({}),
    // markup in every text field, nulls for amounts and dates
    col({order_id: 'o2', report_id: 'r2', order_no: XSS + 'PO-1002', party_name: XSS + 'PATEL & SONS', driver_name: '<b>SURESH</b>',
      vehicle_no: null, reported_at: null, payment_saved_at: null, gross: null, approved_return: null, pending_return: null,
      net: null, cash_notes: null, cash_amount: null, online_amount: null, collected: null, outstanding: null}),
    // zero, negative, very large values, bad date text, UPI with photo, pending return
    col({order_id: 'o3', report_id: 'r3', order_no: 'PO-1003', party_name: 'BIG BAZAR WHOLESALE', reported_at: 'not-a-date',
      payment_saved_at: 'not-a-date', gross: 123456789.555, approved_return: 0, pending_return: 1000.005, net: 123455789.55,
      cash_notes: {2000: 0, 500: 3, 200: 1, 10: 0, coins: 7.5}, cash_amount: 1707.5, online_amount: 2500.1, online_mode: 'UPI',
      online_reference: '4312' + XSS, collected: 4207.6, outstanding: -12.5, online_photo_paths: ['p/1.jpg', 'p/2.jpg']}),
  ],
  OUTSTANDING: [col({order_id: 'o4', report_id: 'r4', order_no: 'PO-1004', status: 'NONE', party_name: 'ZERO DUE STORE',
    gross: 0, approved_return: 0, net: 0, cash_notes: {}, cash_amount: 0, collected: 0, outstanding: 0})],
  VERIFIED: [col({order_id: 'o5', report_id: 'r5', order_no: 'PO-1005', status: 'VERIFIED', party_name: 'MAHAVIR AGENCY',
    office_received: true, reviewed_by_name: 'ACCOUNTS ONE', reviewed_at: T, review_note: XSS + 'counted', bank_ref: 'UTR998877'})],
  REJECTED: [col({order_id: 'o6', report_id: 'r6', order_no: 'PO-1006', status: 'REJECTED', party_name: 'KRISHNA KIRANA',
    reviewed_by_name: null, reviewed_at: null, review_note: null})],
};

// ---- driver-returns.html ----
const ret = (o) => ({id: 'rt1', order_id: 'o1', order_no: 'PO-1001', party_name: 'SHREE GANESH TRADERS', driver_name: 'RAMESH',
  vehicle_no: 'GJ05AB1234', created_at: T, total_return_amount: 590, note: null,
  items: [{sku: 'RAJNIGANDHA 4G', reason: 'LEAKAGE', qty: 12, uom: 'PCS', qty_cases: 0.5, return_amount: 590}], ...o});
export const RETURNS = {
  PENDING_OFFICE: [
    ret({}),
    ret({id: 'rt2', order_id: 'o2', order_no: XSS + 'PO-1002', party_name: XSS + 'PATEL & SONS', driver_name: null, vehicle_no: null,
      created_at: null, total_return_amount: null, note: '<script>alert(1)</script> leaked',
      items: [{sku: XSS + 'COKE 300ML', reason: 'UNKNOWN_' + XSS, qty: 0, uom: 'CASE', qty_cases: 0, return_amount: 0}]}),
    ret({id: 'rt3', order_id: 'o3', order_no: 'PO-1003', party_name: 'BIG BAZAR WHOLESALE', created_at: 'not-a-date',
      total_return_amount: -99999999.995, items: [{sku: 'COKE 2L', reason: 'GASLESS', qty: 3, uom: 'CASE', qty_cases: 3, return_amount: -99999999.995}]}),
  ],
  APPROVED: [ret({id: 'rt4', order_id: 'o4', order_no: 'PO-1004', reviewed_by_name: 'GM ONE', reviewed_at: T, review_note: 'ok'}),
    ret({id: 'rt5', order_id: 'o5', order_no: 'PO-1005', reviewed_by_name: 'GM ONE', reviewed_at: T})],
  REJECTED: [ret({id: 'rt6', order_id: 'o6', order_no: 'PO-1006', reviewed_by_name: null, reviewed_at: null, review_note: XSS})],
};
const vl = (o) => ({id: 'rt4', order_id: 'o4', order_no: 'PO-1004', party: 'SHREE GANESH TRADERS', vehicle_no: 'gj-05 ab 1234',
  salesman: 'VIJAY', driver: 'RAMESH', status: 'WAITING', count_by: 'GM ONE', count_at: '2026-12-19T05:30:00Z', count_note: XSS,
  can_verify: true, can_count: false, lines: [{item_id: 'i1', sku_name: 'RAJNIGANDHA 4G', per: 24, driver: 36, good: 24, damage: 6, gasless: 0, leak: 0, short: 6}], ...o});
export const VERIFY_LIST = [vl({}), vl({id: 'rt7', order_id: 'o7', order_no: 'PO-1007', status: 'VERIFIED', can_verify: false, verify_by: 'SALES HEAD', verify_at: T})];
export const GATE_LIST = [{id: 'g1', return_no: 'GR-0001', party: 'OLD PARTY & CO', status: 'WAITING', bill_ref: '7012', can_verify: false,
  can_count: true, can_cancel: true, count_by: 'GM ONE', count_at: T, lines: [{sku_name: 'COKE 300ML', per: 24, good: 30, damage: 0, gasless: 0, leak: 0}]}];

const byStatus = (lists) => ({by: 'p_status', map: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, {data: v}]))});
export function collectionsFx({role = 'accounts', active = true, lists = COLLECTIONS, listError = null, user = true, rpc = {}} = {}) {
  return {user: user ? {id: 'u-test-1'} : null, profile: {role, active},
    rpc: {lwb_office_list_driver_collections: listError ? {data: null, error: listError} : byStatus(lists),
      lwb_review_driver_collection: {data: null}, lwb_office_receive_driver_payment: {data: null}, ...rpc}};
}
export function returnsFx({role = 'manager', active = true, lists = RETURNS, listError = null, verify = true, rpc = {}} = {}) {
  return {user: {id: 'u-test-1'}, profile: {role, active},
    tables: {dispatch_assignments: [{order_id: 'o3', loading_manager_id: 'someone-else', id: 1}]},
    rpc: {lwb_office_list_driver_returns: listError ? {data: null, error: listError} : byStatus(lists),
      lwb_return_verify_list: verify ? {data: VERIFY_LIST} : {data: null, error: 'function lwb_return_verify_list does not exist'},
      lwb_gate_return_list: {data: GATE_LIST}, lwb_gate_me: {data: {is_holder: false}},
      lwb_office_return_receipts: {data: [{return_id: 'rt5', received_by_name: 'GM ONE', received_at: T, received_note: XSS}]},
      lwb_office_driver_return_photos: {data: [{return_id: 'rt1', photo_paths: ['r/1.jpg']}]},
      lwb_review_driver_return: {data: null}, lwb_return_verify: {data: {lines: 1, skipped: []}}, ...rpc}};
}
