// PagarGuru attendance -> ERP (Mohit, 11 Dec 2026). Secret: PAGARGURU_API_KEY (Supabase Edge Function secrets).
// Free "API Core" plan: read-only. Called by pg_cron (lwb-pg-employees daily, lwb-pg-attendance 11 AM / 3 PM / 9 PM IST)
// and by attendance.html "Sync now". Writes lwb_pg_employee / lwb_pg_attendance / lwb_pg_sync_log (service role).
// Body: {"action":"employees"} | {"action":"attendance","from":"YYYY-MM-DD","to":"YYYY-MM-DD","refresh_employees":true}
// Punch login (18 Dec 2026, lwb_punch_login_setup.sql):
//   {"action":"punch"} pg_cron lwb-pg-punch every 3 min: today's punch of the logins that must be punched in
//                      (lwb_punch_codes(); empty while Admin's switch is OFF).
//   {"action":"me"}    the person's own "Check my punch" button: today's punch of the caller only, once per 45 s;
//                      answers lwb_punch_state of the caller.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const PG_URL = "https://config.pagarguru.com/app_php/PagarGuru/requestAddAPI.php";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function pg(request_of: string, para: Record<string, string> = {}) {
  const api_key = Deno.env.get("PAGARGURU_API_KEY");
  if (!api_key) throw new Error("PAGARGURU_API_KEY secret missing");
  const r = await fetch(PG_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_of, request_para: { api_key, ...para } }),
  });
  const txt = await r.text();
  let j: any;
  try { j = JSON.parse(txt); } catch { throw new Error(`HTTP ${r.status}: ${txt.slice(0, 200)}`); }
  if (String(j.status) !== "1") throw new Error(j.message || `status ${j.status}`);
  return j.data ?? [];
}

const ts = (v: string) => (!v || v.startsWith("0000") ? null : v);
const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

async function log(action: string, ok: boolean, message: string, rows_count = 0) {
  await sb.from("lwb_pg_sync_log").insert({ action, ok, message, rows_count });
}

async function syncEmployees() {
  const data = await pg("PGA_EMPLOYEE_DETAILS_GET");
  const rows = data.map((e: any) => ({
    employee_code: e.employee_code, employee_name: e.employee_name, mobile: e.employee_number,
    designation: e.designation, branch: e.branch_name, department: e.department_name,
    joining_date: e.joining_date, active: e.active, raw: e, synced_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error } = await sb.from("lwb_pg_employee").upsert(rows);
    if (error) throw new Error(error.message);
  }
  return rows.length;
}

async function syncAttendance(from: string, to: string, only?: string[]) {
  let codes: string[];
  if (only) codes = only;
  else {
    const { data } = await sb.from("lwb_pg_employee").select("employee_code").eq("active", "Yes");
    codes = (data ?? []).map((d: any) => d.employee_code as string);
  }
  let n = 0; const errs: string[] = [];
  for (const code of codes) {
    try {
      const rows = (await pg("PGA_ATTENDANCE_LOG_GET", { empl_code: code, from_date: from, end_date: to })).map((a: any) => ({
        empl_code: a.fempl_code || code, att_date: a.fdate, day_type: a.fday_type, status: a.fstatus,
        status2: a.fstatus2, in_time: ts(a.fin_time), out_time: ts(a.fout_time),
        work_hours: Number(a.ftot_work) || 0, pg_added_at: ts(a.fmysql_add), raw: a,
        synced_at: new Date().toISOString(),
      }));
      if (rows.length) {
        const { error } = await sb.from("lwb_pg_attendance").upsert(rows);
        if (error) throw new Error(error.message);
      }
      n += rows.length;
    } catch (e) { errs.push(`${code}: ${(e as Error).message}`); }
  }
  return { n, errs, employees: codes.length };
}

Deno.serve(async (req) => {
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const action = body.action || "employees";
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  if (action === "me") {
    try {
      const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: u } = await sb.auth.getUser(jwt);
      const uid = u?.user?.id;
      if (!uid) return Response.json({ ok: false, error: "Please log in again" }, { status: 401 });
      const { data: code } = await sb.rpc("lwb_punch_code", { p_user: uid });
      if (code) {
        const tag = `me:${code}`;
        const { data: last } = await sb.from("lwb_pg_sync_log").select("ran_at").eq("action", tag)
          .order("id", { ascending: false }).limit(1);
        const ago = last?.length ? Date.now() - Date.parse(last[0].ran_at) : 1e9;
        if (ago >= 45e3) {
          const r = await syncAttendance(today, today, [code as string]);
          await log(tag, r.errs.length === 0, r.errs[0] || "ok", r.n);
        }
      }
      const { data: state } = await sb.rpc("lwb_punch_state", { p_user: uid });
      return Response.json({ ok: true, state });
    } catch (e) {
      return Response.json({ ok: false, error: "Could not read your punch state. Try again." }, { status: 500 });
    }
  }
  // Who may start a sync (security checklist, Mohit, 19 Dec 2026): the database's own timer (pg_cron sends
  // x-lwb-cron = lwb_security_config.cron_secret, lwb_security_ip_limits.sql) or an active Admin / Accounts
  // login (attendance.html). Before that SQL ran (no cron_secret yet) it stays open as before.
  try {
    const { data: cfg } = await sb.from("lwb_security_config").select("cron_secret").eq("id", 1).maybeSingle();
    const cronSecret = String(cfg?.cron_secret || "");
    const sent = req.headers.get("x-lwb-cron") || "";
    if (cronSecret && !(sent.length === cronSecret.length && sent === cronSecret)) {
      const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: u } = await sb.auth.getUser(jwt);
      const uid = u?.user?.id;
      const { data: pr } = uid ? await sb.from("user_profiles").select("role,active").eq("id", uid).maybeSingle() : { data: null };
      if (!pr?.active || !["admin", "accounts"].includes(String(pr.role || "").toLowerCase()))
        return Response.json({ ok: false, error: "Only Admin or Accounts can sync attendance" }, { status: 403 });
    }
  } catch {
    return Response.json({ ok: false, error: "Could not check the login" }, { status: 500 });
  }
  try {
    // keep within the plan's request limit: one run per 3 minutes (punch: every 3 min by pg_cron, so 2.5 min here)
    const { data: last } = await sb.from("lwb_pg_sync_log").select("ran_at").eq("action", action).eq("ok", true)
      .order("id", { ascending: false }).limit(1);
    if (last?.length && Date.now() - Date.parse(last[0].ran_at) < (action === "punch" ? 150e3 : 3 * 60e3)) {
      return Response.json({ ok: true, skipped: true });
    }
    if (action === "employees") {
      const n = await syncEmployees();
      await log(action, true, "ok", n);
      return Response.json({ ok: true, employees: n });
    }
    if (action === "punch") {
      const { data: codes, error } = await sb.rpc("lwb_punch_codes");
      if (error) throw new Error(error.message);
      if (!codes?.length) return Response.json({ ok: true, skipped: true, reason: "switch off or nobody" });
      const r = await syncAttendance(today, today, codes as string[]);
      await log(action, r.errs.length === 0, r.errs.slice(0, 5).join(" | ") || `ok ${today}`, r.n);
      return Response.json({ ok: true, rows: r.n, employees: r.employees, errors: r.errs.slice(0, 5) });
    }
    if (action === "attendance") {
      const from = isDay(body.from) ? body.from : today, to = isDay(body.to) ? body.to : today;
      if (from > to || Date.parse(to) - Date.parse(from) > 62 * 864e5) throw new Error("Pick up to 2 months");
      if (body.refresh_employees) { try { await syncEmployees(); } catch { /* attendance still runs */ } }
      const r = await syncAttendance(from, to);
      await log(action, r.errs.length === 0, r.errs.slice(0, 5).join(" | ") || `ok ${from}..${to}`, r.n);
      return Response.json({ ok: true, rows: r.n, employees: r.employees, errors: r.errs.slice(0, 5) });
    }
    return Response.json({ ok: false, error: "unknown action" }, { status: 400 });
  } catch (e) {
    await log(action, false, (e as Error).message);
    return Response.json({ ok: false, error: "Sync failed. See the sync log." }, { status: 500 });
  }
});
