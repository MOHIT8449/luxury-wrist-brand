// LWB driver "Out for delivery" WhatsApp (lwb_driver_trip_wa_setup.sql), Mohit 10 Dec 2026.
// Called only by the database (vehicle left the godown, or Admin "Test WhatsApp") with the daily-report secret.
// Each message: PO, party, vehicle, cases, party map link, and a "📍 Reached" link/button that opens
// https://luxurywristbrand.com/driver-delivery.html?reach=<order id> (saves the driver's phone GPS there).
//   Real send: approved template lwb_driver_out_for_delivery (4 body values + URL button with the order id).
//   Admin test / template not approved yet: a normal text message (WhatsApp delivers it only inside the
//   24-hour window, i.e. if that person sent any message to the business number in the last 24 hours).
// Secrets (same as the daily reports): WA_ACCESS_TOKEN, WA_PHONE_NUMBER_ID, optional WA_GRAPH_VERSION.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
function sameSecret(a, b) { if (!a || !b || a.length !== b.length) return false; let v = 0; for (let i = 0; i < a.length; i++) v |= a.charCodeAt(i) ^ b.charCodeAt(i); return v === 0; }
const SITE = 'https://luxurywristbrand.com';
const graph = () => 'https://graph.facebook.com/' + (Deno.env.get('WA_GRAPH_VERSION') || 'v26.0') + '/' + Deno.env.get('WA_PHONE_NUMBER_ID');
async function post(body) {
  const r = await fetch(graph() + '/messages', { method: 'POST',
    headers: { Authorization: 'Bearer ' + Deno.env.get('WA_ACCESS_TOKEN'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }), signal: AbortSignal.timeout(20000) });
  if (!r.ok) {
    let j = null; try { j = await r.json(); } catch { /* no body */ }
    const e = j?.error || {};
    throw Object.assign(Error(((e.code ? e.code + ': ' : '') + (e.error_data?.details || e.message || ('HTTP ' + r.status))).slice(0, 280)), { code: Number(e.code || 0) });
  }
  return (await r.json())?.messages?.[0]?.id || '';
}
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || '-';
const reachUrl = m => SITE + '/driver-delivery.html?reach=' + encodeURIComponent(m.order_id);
const text = m => [
  '🚚 *Out for delivery*' + (m.test ? ' (TEST)' : ''),
  'PO: *' + clean(m.order_no) + '*',
  'Party: *' + clean(m.party) + '*',
  'Vehicle: ' + clean(m.vehicle),
  m.cases ? 'Cases: ' + clean(m.cases) + ' CS' : '',
  '',
  m.map ? '📍 Party location: ' + m.map : '📍 Party location is not saved yet. Your Reached tap will save it.',
  '',
  'When you reach the party, tap this link (📍 Reached). Your phone location is saved:',
  reachUrl(m),
].filter((x, i) => x !== '' || i === 5 || i === 7).join('\n');
const viaText = m => post({ to: m.to, type: 'text', text: { preview_url: false, body: text(m) } });
const viaTemplate = (m, c) => post({ to: m.to, type: 'template', template: { name: c.template, language: { code: c.lang },
  components: [
    { type: 'body', parameters: [clean(m.order_no), clean(m.party), clean(m.vehicle), clean(m.cases || '-')].map(t => ({ type: 'text', text: t })) },
    { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(m.order_id) }] }] } });
const TEMPLATE_PROBLEM = [132000, 132001, 132005, 132007, 132012, 132015, 132016];

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST required' });
  try {
    const { data: c, error } = await db.from('lwb_daily_wa_config').select('webhook_secret').eq('id', 1).single();
    if (error || !c) return json(503, { error: 'Run lwb_daily_whatsapp_setup.sql first' });
    if (!sameSecret(req.headers.get('x-lwb-wa-secret') || '', c.webhook_secret)) return json(401, { error: 'Unauthorized' });
    if (!Deno.env.get('WA_ACCESS_TOKEN') || !Deno.env.get('WA_PHONE_NUMBER_ID')) return json(503, { error: 'WhatsApp is not configured' });
    const body = await req.json();
    const tpl = { template: String(body?.template || 'lwb_driver_out_for_delivery'), lang: String(body?.lang || 'en') };
    const list = Array.isArray(body?.messages) ? body.messages.slice(0, 50) : [];
    let sent = 0, failed = 0;
    for (const m of list) {
      if (!/^91[6-9]\d{9}$/.test(String(m?.to || '')) || !/^[0-9a-f-]{36}$/i.test(String(m?.order_id || ''))) continue;
      let wa = '', how = '';
      try {
        if (m.test) {
          // Test: inside the 24 h window (Admin wrote to the business number) -> normal text (full message);
          // else the template, because Meta accepts a text outside 24 h but never delivers it.
          if (m.window) {
            try { wa = await viaText(m); how = 'text'; }
            catch (e) { if (e.code === 131047) { wa = await viaTemplate(m, tpl); how = 'template'; } else throw e; }
          } else { wa = await viaTemplate(m, tpl); how = 'template'; }
        } else {
          try { wa = await viaTemplate(m, tpl); how = 'template'; }
          catch (e) { if (TEMPLATE_PROBLEM.includes(e.code)) { wa = await viaText(m); how = 'text'; } else throw e; }
        }
        sent++;
        await db.rpc('lwb_trip_wa_mark', { p_id: m.id, p_ok: true, p_how: how, p_wa_id: wa, p_error: null });
      } catch (e) {
        failed++;
        const msg = e.code === 131047 ? 'Outside 24 hours: first send any message (hi) to the business WhatsApp number, or get the template approved'
          : TEMPLATE_PROBLEM.includes(e.code) ? (m.test && !m.window ? 'Send "hi" on WhatsApp to the business number first (template not approved yet): ' : 'Template lwb_driver_out_for_delivery not approved yet: ') + e.message : e.message;
        await db.rpc('lwb_trip_wa_mark', { p_id: m.id, p_ok: false, p_how: how || null, p_wa_id: null, p_error: msg });
      }
    }
    return json(200, { sent, failed });
  } catch (e) {
    return json(500, { error: String(e?.message || e) });
  }
});
