/* LUXURY WRIST BRAND ERP — Ctrl K search (Mohit, 17 Dec 2026).
   "Party ka naam likhte hi wahin se naya order, payment entry ya ledger khol sakein."
   Loaded by erp-shell.js on every ERP page. Opens with Ctrl K / Cmd K, or a tap / click on the top-bar search.

   One box finds:
     1. Parties (Customer / Party Master; RLS decides what each login can see — a salesman only his parties)
     2. For the marked party: New order · Receive payment · Ledger · Outstanding — only the ones this login
        may open (same page list as the menu); the page itself checks again
     3. Recent orders of that party (last 5)
     4. Pages / modules (same matching as Module Search)
   Empty box: recent parties and quick actions. ↑ ↓ move, Enter opens, Tab jumps section, Esc closes.
   A word that matches nothing (e.g. a Cashbook code) is handed back to the shell (onWord) as before.
   Read only: nothing is written to the database. */
(function(){
  if(window.LWBCmdK)return;
  const D=document,RKEY="lwbCmdRecent";
  const css=`
.lwb-ck{position:fixed;inset:0;z-index:2147482500;background:rgba(11,30,54,.42);display:flex;align-items:flex-start;justify-content:center;padding:9vh 12px 12px;box-sizing:border-box;font:14px/1.4 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.lwb-ck[hidden]{display:none}
.lwb-ck *{box-sizing:border-box}
.lwb-ck .bx{width:640px;max-width:100%;max-height:78vh;display:flex;flex-direction:column;background:#fff;color:#102947;border-radius:14px;box-shadow:0 24px 60px rgba(11,30,54,.35);overflow:hidden;border-top:3px solid #ff6a13}
.lwb-ck .in{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #e1e4e7}
.lwb-ck .in svg{width:20px;height:20px;color:#1a4170;flex:none}
.lwb-ck .in input{flex:1;min-width:0;border:0!important;outline:0!important;box-shadow:none!important;text-transform:none!important;height:auto!important;min-height:0!important;margin:0!important;font:500 16px/1.3 inherit;font-family:inherit;color:#102947;background:transparent!important;padding:4px 0!important}
.lwb-ck kbd{font:600 11px/1 inherit;font-family:inherit;border:1px solid #d1d8e0;border-bottom-width:2px;border-radius:5px;padding:3px 6px;color:#54677e;background:#f7f8f9;white-space:nowrap}
.lwb-ck .x{border:0;background:#f3f4f5;color:#313c49;border-radius:8px;height:30px;padding:0 10px;font:600 12px inherit;font-family:inherit;cursor:pointer}
.lwb-ck .ls{overflow-y:auto;overscroll-behavior:contain;padding:4px 0 6px}
.lwb-ck .g{font-size:11px;font-weight:700;color:#54677e;text-transform:uppercase;letter-spacing:.06em;padding:10px 16px 4px;display:flex;gap:8px;align-items:center}
.lwb-ck .g .n{font-weight:600;text-transform:none;letter-spacing:0;color:#7d90a8}
.lwb-ck a.it{display:flex;align-items:center;gap:10px;padding:8px 16px;min-height:40px;color:#313c49;text-decoration:none;cursor:pointer}
.lwb-ck a.it .ic{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:#eaeef4;color:#1a4170;flex:none}
.lwb-ck a.it .ic svg{width:16px;height:16px}
.lwb-ck a.it.pa .ic{background:#fff3eb;color:#b84300}
.lwb-ck a.it.ac .ic{background:#1a4170;color:#fff}
.lwb-ck a.it .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lwb-ck a.it .t b{color:#102947;font-weight:650}
.lwb-ck a.it .s{margin-left:auto;color:#54677e;font-size:12px;white-space:nowrap;flex:none;text-align:right}
.lwb-ck a.it .s b{color:#102947;font-weight:700}
.lwb-ck a.it .s .due{color:#c4231d;font-weight:700}
.lwb-ck a.it.on{background:#eaeef4;box-shadow:inset 3px 0 0 #ff6a13}
.lwb-ck a.it.on .t b{color:#1a4170}
.lwb-ck a.it:hover{background:#f4f5f7}
.lwb-ck mark{background:none;color:#b84300;font-weight:800}
.lwb-ck .pill{display:inline-block;font-size:11px;font-weight:700;padding:1px 7px;border-radius:20px;margin-left:6px;vertical-align:1px}
.lwb-ck .p-ok{background:#e8f6ee;color:#0f7a43}.lwb-ck .p-w{background:#fff4e2;color:#a85f00}.lwb-ck .p-b{background:#fdeeed;color:#c4231d}.lwb-ck .p-n{background:#eef0f2;color:#313c49}
.lwb-ck .em{padding:18px 16px;color:#54677e;text-align:center}
.lwb-ck .ft{display:flex;gap:14px;padding:8px 16px;border-top:1px solid #e1e4e7;background:#f7f8f9;font-size:12px;color:#54677e;flex-wrap:wrap}
.lwb-ck .ft span{display:inline-flex;gap:5px;align-items:center}
.lwb-ck .ft .r{margin-left:auto}
.lwb-ck .in input.q:focus,.lwb-ck .in input.q:focus-visible{outline:0!important;box-shadow:none!important;border:0!important}
.lwb-ck .in:focus-within{background:#fff3eb}
.lwb-ck .bx{width:880px}
.lwb-ck .cats{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px;border-bottom:1px solid #eef0f2}
.lwb-ck .cats button{border:0;border-radius:999px;padding:5px 11px;font:600 13px/1.2 inherit;font-family:inherit;color:#313c49;background:#f1f2f4;cursor:pointer}
.lwb-ck .cats button:hover{background:#e1e7ef}
.lwb-ck .cats button.on{background:#1a4170;color:#fff}
.lwb-ck .tg{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:2px 4px;padding:2px 10px 4px}
.lwb-ck a.it.tl{position:relative;flex-direction:column;justify-content:flex-start;gap:5px;padding:6px 2px;min-height:0;border-radius:10px;text-align:center;font-size:12px;font-weight:500;line-height:1.2;color:#313c49}
.lwb-ck a.it.tl .ic{width:40px;height:40px;border-radius:50%;background:#1a4170;color:#fff;box-shadow:0 2px 6px rgba(26,65,112,.22)}
.lwb-ck a.it.tl .ic svg{width:19px;height:19px}
.lwb-ck a.it.tl.mn .ic{background:#ff6a13;color:#1d1503}
.lwb-ck a.it.tl .t{white-space:normal;overflow:visible;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lwb-ck a.it.tl.on{box-shadow:inset 0 0 0 2px #ff6a13}
.lwb-ck a.it.tl .bd{position:absolute;top:1px;left:calc(50% + 9px);min-width:20px;height:18px;padding:0 5px;border-radius:9px;background:#c4231d;color:#fff;font:700 11px/18px inherit;font-family:inherit;border:2px solid #fff}
.lwb-ck .g.tg-h{color:#1a4170;text-transform:none;letter-spacing:0;font-size:13.5px;padding:10px 16px 2px}
@media (max-width:640px){
  .lwb-ck .tg{grid-template-columns:repeat(4,minmax(0,1fr));padding:2px 6px 4px}
  .lwb-ck .cats{padding:8px 10px}
  .lwb-ck .cats button{padding:5px 10px;font-size:12.5px}
  .lwb-ck .g.tg-h{padding:10px 12px 2px}
  .lwb-ck{padding:0;align-items:stretch}
  .lwb-ck .bx{max-height:none;height:100%;border-radius:0;border-top:0}
  .lwb-ck .in{padding:10px 12px;border-bottom:2px solid #ff6a13}
  .lwb-ck .in kbd{display:none}
  .lwb-ck .ls{flex:1}
  .lwb-ck a.it{padding:9px 12px;min-height:48px}
  .lwb-ck .g{padding:12px 12px 4px}
  .lwb-ck .ft{display:none}
}
@media (min-width:641px){.lwb-ck .x{display:none}}
@media (prefers-reduced-motion:no-preference){.lwb-ck .bx{animation:lwbCkIn .14s ease-out}@keyframes lwbCkIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}}`;
  const P={
    search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>',
    party:'<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    cash:'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>',
    book:'<path d="M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM8 7h8"/>',
    due:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    doc:'<path d="M6 2h9l5 5v15H6zM14 2v6h6"/>',
    page:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    cart:'<path d="M3 4h2l2.4 11h10.2L20 7H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>',
    list:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
    truck:'<path d="M2 6h11v10H2zM13 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
    target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>',
    phone:'<path d="M5 3h4l2 5-2.5 1.5a11 11 0 006 6L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z"/>',
    rupee:'<path d="M7 4h10M7 8h10M7 4c6 0 6 8 0 8h-.5L14 20"/>',
    cin:'<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>',
    cout:'<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 19h16"/>',
    bank:'<path d="M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
    cheque:'<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 14h5M14 14l4-4"/>',
    wallet:'<path d="M4 7h15a1.5 1.5 0 011.5 1.5V18a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 18V6.5A1.5 1.5 0 015 5h12"/><circle cx="16" cy="13.5" r="1.2"/>',
    factory:'<path d="M3 20V10l6 3V10l6 3V6h6v14z"/>',
    user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    cal:'<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    hand:'<path d="M3 13h4l4 2h4a2 2 0 010 4H9"/><path d="M15 17l5-3a1.8 1.8 0 012 2.7L16 21H7l-4-2"/>',
    bill:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    check:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12.5l2.5 2.5 5-6"/>',
    tax:'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h4M9 10v5M13 15l2-5 2 5"/>',
    stock:'<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
    box:'<rect x="3" y="7" width="18" height="13" rx="1.5"/><path d="M3 11h18M9 15h6M7 7l2-3h6l2 3"/>',
    gate:'<path d="M4 21V5h16v16M4 10h16M9 10v11M15 10v11"/>',
    swap:'<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    moon:'<path d="M20 14A8 8 0 0110 4a8 8 0 1010 10z"/>',
    alert:'<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17v.5"/>',
    pin:'<path d="M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    inbox:'<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1.5 2.5h5L16 13h5"/>',
    claim:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M12 11v4M12 18v.4"/>',
    tag:'<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.4"/>',
    layers:'<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    tasks:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.2 1.2L6.8 5M3.5 12l1.2 1.2 2.1-2.2M3.5 18l1.2 1.2 2.1-2.2"/>',
    chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    lock:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
    hist:'<path d="M3 12a9 9 0 103-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    mega:'<path d="M3 10v4h3l6 4V6L6 10z"/><path d="M16 9a4 4 0 010 6"/>',
    star:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'};
  /* ICICI-style category tiles (Mohit, 18 Dec 2026): empty box = category chips + round icon tiles
     (Most used, Sales, Payments, Accounts, Stock & Dispatch, Purchase, Masters, Admin); typing finds tiles too.
     Tile = [title, icon, href, keywords, need]. Shown only when this login may open the page (need = pages,
     any one is enough; default = the href's file). A tile opens the right tab straight away (?tab= / ?v= / ?new=). */
  const AD="accounts-dashboard.html",PB="party-billing.html",AB="accounts-books.html",ACC=[AD,PB];
  const CATS=[
    ["sales","Sales",[
      ["New PO","cart","order-entry.html","new order po entry"],
      ["PO / Sales list","list","warehouse-orders.html","po list orders approval rajnigandha slip parchi"],
      ["My orders","list","my-sales.html#orders","po list orders"],
      ["Website orders","globe","web-orders.html","online web customer"],
      ["Direct dispatch","truck","direct-vehicle.html","company truck direct vehicle"],
      ["Returns","undo","driver-returns.html","return credit note sales return"],
      ["Sales targets","target","sales-targets.html","target achievement"],
      ["Sales tracking","chart","sales-tracking.html","party buying tracking"],
      ["Party call list","phone","party-calls.html","call"],
      ["My sales","chart","my-sales.html","sale"]]],
    ["pay","Payments",[
      ["Sales Head task","list","sales-head.html","sales head payment follow up promise outstanding report"],
      ["Receive payment","rupee",AB+"?v=out&pay=1","receive payment party collection jama",[AB]],
      ["Receive payment","rupee",AD+"?new=PAY","receive payment party collection jama",["!"+AB,AD]],
      ["Cash in","cin",AD+"?new=IN","cash in entry jama",ACC],
      ["Cash out","cout",AD+"?new=OUT","cash out expense kharcha payment",ACC],
      ["Bank deposit","bank",AD+"?new=DEPOSIT","deposit bank",ACC],
      ["Cheques","cheque",AD+"?tab=cheques","cheque",ACC],
      ["Receipts","list",AB+"?v=rec","receipt register",[AB]],
      ["Party payments","users",AB+"?v=sum","party payments received",[AB]],
      ["Driver collection","wallet","driver-collections.html","driver cash collection"],
      ["Vehicle Return","truck","vehicle-return.html","vehicle return back driver mark delivered payment settle"],
      ["Staff advance","user",AD+"?tab=staff","staff advance upad salary ledger",ACC]]],
    ["acc","Accounts",[
      ["Party ledger","book",AB+"?v=led","ledger khata statement party",[AB]],
      ["Party ledger","book","party-ledger.html","ledger khata statement party",["!"+AB,"party-ledger.html"]],
      ["Outstanding","due",AB+"?v=out","outstanding due baki ageing bill wise",[AB]],
      ["Day book","cal",AB+"?v=day","day book daybook",[AB]],
      ["Cash day book","cal",AD+"?tab=book","cash book day book cash ledger",ACC],
      ["Cash handover","hand",AD+"?tab=close","close day handover",ACC],
      ["Bills to make","bill",PB+"?tab=make","tally bill make",[PB]],
      ["Bills made","check",PB+"?tab=made","tally bills made invoice",[PB]],
      ["Bank check","bank",AD+"?tab=verify","bank check verify match",ACC],
      ["GST","tax",PB+"?tab=gst","gst gstr",[PB]],
      ["Staff ledger","book",AD+"?tab=staff","staff ledger salary advance",ACC],
      ["Vehicle ledger","truck",AD+"?tab=veh","vehicle ledger diesel",ACC],
      ["STTS ledger","book","stts-ledger.html","stts ledger scheme claim"],
      ["Reconciliation","check","reconciliation.html","reconciliation reconcile match mismatch verify all"],
      ["Bank statement","list","bank-statement.html","bank statement"],
      ["Bank payments to confirm","bank","bank-payments.html","bank payment upi neft utr screenshot confirm sales head"],
      ["Finance home","chart","finance.html","finance money p&l profit"],
      ["Attendance","users","attendance.html","attendance salary hajri"],
      ["Documents","doc","documents.html","documents gst pan licence"],
      ["RTGS Form (Akhand Anand)","doc","rtgs-form.html","rtgs neft bank form cheque print"]]],
    ["stock","Stock & Dispatch",[
      ["Stock now","stock","inventory.html","stock inventory"],
      ["Loading","box","loading-dispatch.html","loading dispatch"],
      ["Gate pass","gate","gate-pass.html","gate pass"],
      ["Stock transfer","swap","stock-transfer.html","stock transfer"],
      ["Night audit","moon","stock-audit.html","night stock audit"],
      ["Damage","alert","damage-register.html","damage leakage"],
      ["Live trips","pin","driver-trip.html","trip live driver"],
      ["GPS vehicles","pin","vehicle-gps.html","gps vehicle"],
      ["Transport","truck","transport-allocation.html","transport assignment"],
      ["Vehicle report","truck","vehicle-report.html","vehicle report"],
      ["My deliveries","pin","driver-delivery.html","delivery pod"],
      ["Daily labour","users","labour.html","labour majdoor"],
      ["Godown report","list","godown-report.html","godown report"]]],
    ["pur","Purchase",[
      ["New purchase","inbox","goods-inward.html","purchase goods inward new"],
      ["Purchase list","list","purchase-register.html","purchase register"],
      ["ECRS order","truck","ecrs.html","ecrs acrs company order"],
      ["Claims","claim","purchase-claims.html","claim damage"]]],
    ["mas","Masters",[
      ["Party master","user","customer-master.html","party customer master"],
      ["SKU / listings","tag","listings.html","sku listings rate list scheme slab grade landing pack"],
      ["Rajnigandha rates","rupee","rajni-rates.html","rajnigandha rate list"],
      ["Pallet ledger","layers","sheet-pallet.html","sheet pallet ledger"],
      ["Vehicles","truck","fleet-master.html#vehicles","vehicle master"],
      ["Employees","users","fleet-master.html#employees","employee staff master"],
      ["Suppliers","factory","supplier-master.html","supplier"],
      ["Company / brand","factory","companies.html","company brand"],
      ["Fixed assets","box","fixed-assets.html","assets"]]],
    ["adm","Admin",[
      ["Approvals","shield","approvals.html","approval approve pending"],
      ["Tasks","tasks","tasks.html","task tasks task center todo work assign pending overdue kaam टास्क काम ટાસ્ક કામ"],
      ["Owner Control","chart","owner-control.html","owner all sales purchase return ledger outstanding money expense notification popup"],
      ["Reports","chart","reports.html","report register"],
      ["Dial book","phone","dial-book.html","phone call contact"],
      ["Complaint box","mega","complaint-box.html","complaint"],
      ["Manage users","lock","users.html","users login access"],
      ["Staff app use","users","staff-app.html","staff app"],
      ["User activity","chart","user-activity.html","user activity heatmap staff work log"],
      ["Settings","gear","settings.html","settings"],
      ["Change history","hist","change-history.html","history audit"]]]];
  const MAIN_SET=new Set(["New PO","Receive payment","Party ledger","Stock now","New purchase","Party master","Approvals"]),MAIN=t=>MAIN_SET.has(t.t);
  const MOST_DEF=["New PO","Receive payment","Party ledger","Outstanding","Approvals","Stock now","Loading","Cash day book","Bills to make","My orders","Live trips","My deliveries","Tasks"];
  P.users=P.party;
  const ico=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(P[k]||P.page)+"</svg>";
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const clean=s=>String(s==null?"":s).replace(/\s+/g," ").trim();
  const norm=s=>clean(s).toLowerCase().replace(/श्री/g,"shree ").replace(/\b(shri|sri|shre)\b/g,"shree").replace(/\s+/g," ").trim();
  const words=q=>norm(q).split(" ").filter(Boolean);
  const inr=n=>"₹"+Math.round(Number(n)||0).toLocaleString("en-IN");
  function hl(text,ws){let t=esc(text);ws.filter(w=>w.length>0).forEach(w=>{const re=new RegExp("("+w.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+")","ig");t=t.replace(re,"<mark>$1</mark>")});return t}

  // ---- data ----
  function client(){
    if(!window.supabase||!window.supabase.createClient)return null;
    if(!client.c)client.c=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o");
    return client.c;
  }
  function uid(){try{const a=JSON.parse(localStorage.getItem("sb-qstgwhbgbznxemajtave-auth-token")||"null");return (a&&a.user&&a.user.id)||""}catch(e){return ""}}
  let parties=null,pLoad=null,pTried=false; // pTried: one wait per opening, so a failed read never loops
  function loadParties(){
    const u=uid();if(parties&&parties.u===u)return Promise.resolve(parties);
    if(pLoad)return pLoad;
    try{const c=JSON.parse(sessionStorage.getItem("lwbCkP:"+u)||"null");if(c&&c.u===u&&Date.now()-c.t<30*60e3){parties=c;return Promise.resolve(c)}}catch(e){}
    pLoad=(async()=>{
      try{
        const db=client();if(!db||!u)return null;
        const r=await db.from("lwb_customer_master").select("customer_name,city,area").eq("is_active",true).order("customer_name").limit(5000);
        const seen=new Set(),list=[];
        for(const x of (r&&r.data)||[]){const n=clean(x.customer_name);if(!n||seen.has(n.toLowerCase()))continue;seen.add(n.toLowerCase());list.push({n,k:norm(n),c:clean(x.area||x.city||"")})}
        parties={t:Date.now(),u,list};
        if(list.length)try{sessionStorage.setItem("lwbCkP:"+u,JSON.stringify(parties))}catch(e){}
        return parties;
      }catch(e){return null}finally{pLoad=null}
    })();
    return pLoad;
  }
  const ordCache=new Map();
  async function loadOrders(name){
    if(ordCache.has(name))return ordCache.get(name);
    const db=client();if(!db)return [];
    try{
      const r=await db.from("orders").select("id,order_no,order_date,status,total_amount").eq("customer_name",name).order("order_date",{ascending:false}).limit(5);
      const rows=(r&&r.data)||[];ordCache.set(name,rows);return rows;
    }catch(e){return []}
  }
  function recent(){try{return JSON.parse(localStorage.getItem(RKEY)||"[]").filter(x=>typeof x==="string").slice(0,5)}catch(e){return []}}
  function remember(n){try{const a=[n,...recent().filter(x=>x!==n)].slice(0,8);localStorage.setItem(RKEY,JSON.stringify(a))}catch(e){}}

  // ---- what this login may open ----
  let cfg={items:[],role:"",can:()=>false,find:null,onWord:null};
  function partyActions(n){
    const c=cfg.can,e=encodeURIComponent(n),out=[],role=cfg.role;
    if(c("order-entry.html")&&role!=="driver")out.push({i:"plus",t:"New order for <b>"+esc(n)+"</b>",h:"order-entry.html?party="+e,s:"N",ac:1});
    if(c("accounts-books.html")){
      if(role==="admin"||role==="accounts")out.push({i:"cash",t:"Receive payment from <b>"+esc(n)+"</b>",h:"accounts-books.html?v=out&party="+e+"&pay=1",s:"P"});
      out.push({i:"book",t:"Ledger · <b>"+esc(n)+"</b>",h:"accounts-books.html?v=led&party="+e,s:"L"});
      out.push({i:"due",t:"Outstanding bills · <b>"+esc(n)+"</b>",h:"accounts-books.html?v=out&party="+e,s:"O"});
    }else if(c("party-ledger.html"))out.push({i:"book",t:"Ledger · <b>"+esc(n)+"</b>",h:"party-ledger.html?party="+e,s:"L"});
    return out;
  }
  function orderHref(o){
    if(cfg.can("warehouse-orders.html"))return "warehouse-orders.html?find="+encodeURIComponent(o.order_no||"");
    if(cfg.can("my-sales.html"))return "my-sales.html#orders";
    return "";
  }
  function stPill(s){
    const v=String(s||"").toLowerCase();
    const k=/deliver|complete/.test(v)?"ok":/cancel|reject/.test(v)?"b":/pending|draft|wait/.test(v)?"w":"n";
    return v?'<span class="pill p-'+k+'">'+esc(v.replace(/_/g," "))+"</span>":"";
  }
  const dmy=d=>{const x=String(d||"").slice(0,10).split("-");return x.length===3?x[2]+"/"+x[1]:""};

  // ---- category tiles ----
  const UKEY="lwbCkUse",base=h=>String(h||"").split(/[?#]/)[0];
  function tileOk(t){
    const need=t[4]||[base(t[2])],c=cfg.can;
    if(t[2]==="order-entry.html"&&cfg.role==="driver")return false;
    return need.filter(n=>n[0]!=="!").some(n=>c(n))&&need.filter(n=>n[0]==="!").every(n=>!c(n.slice(1)));
  }
  let tilesC=null;
  function myCats(){
    if(tilesC)return tilesC;
    const seen=new Set();
    tilesC=CATS.map(([k,name,list])=>(name=k==="adm"&&cfg.role!=="admin"?"More":name,{k,name,items:list.filter(tileOk).filter(t=>{const id=k+":"+t[0];if(seen.has(id))return false;seen.add(id);return true})
      .map(t=>({t:t[0],i:t[1],h:t[2],kw:norm(t[0]+" "+(t[3]||"")+" "+name),id:k+":"+t[0],cat:name}))})).filter(c=>c.items.length);
    return tilesC;
  }
  const uses=()=>{try{return JSON.parse(localStorage.getItem(UKEY)||"{}")||{}}catch(e){return {}}};
  function bump(id){try{const u=uses();u[id]=(u[id]||0)+1;localStorage.setItem(UKEY,JSON.stringify(u))}catch(e){}}
  function mostUsed(){
    const all=myCats().flatMap(c=>c.items),u=uses(),out=[],names=new Set();
    const add=t=>{if(t&&!names.has(t.t)&&out.length<8){names.add(t.t);out.push(t)}};
    all.filter(t=>u[t.id]>0).sort((a,b)=>u[b.id]-u[a.id]).forEach(add);
    MOST_DEF.forEach(n=>add(all.find(t=>t.t===n)));
    all.forEach(add);
    return out;
  }
  // the page open now counts as one use of its tile (once per page load)
  let bumped=false;
  function bumpHere(){
    if(bumped)return;bumped=true;
    const f=location.pathname.split("/").pop()||"dashboard.html",here=f+location.search+location.hash;
    const all=myCats().flatMap(c=>c.items);
    const t=all.find(x=>x.h===here)||all.find(x=>x.h===f)||all.find(x=>base(x.h)===f&&!/[?#]/.test(x.h));
    if(t)bump(t.id);
  }
  // badges: Approvals waiting (same count as the Approvals page), read at most every 3 minutes
  const badge={};
  let bTried=0;
  function loadBadges(){
    if(Date.now()-bTried<180e3)return;bTried=Date.now();
    if(!myCats().some(c=>c.items.some(t=>t.h==="approvals.html")))return;
    try{const c=JSON.parse(sessionStorage.getItem("lwbCkB:"+uid())||"null");if(c&&Date.now()-c.t<180e3){Object.assign(badge,c.b);return}}catch(e){}
    const run=async()=>{
      const db=client();if(!db||!window.LWBApprovals)return;
      try{const s=await LWBApprovals.load(db,{uid:uid(),role:cfg.role});const n=(s||[]).reduce((a,x)=>a+(x.count||0),0);
        badge["approvals.html"]=n;try{sessionStorage.setItem("lwbCkB:"+uid(),JSON.stringify({t:Date.now(),b:badge}))}catch(e){}
        if(root&&!root.hidden&&!inp.value.trim()&&!focusParty)render()}catch(e){}
    };
    if(window.LWBApprovals)run();
    else{const s=D.createElement("script");s.src="approvals.js?v=20261230r";s.onload=run;D.head.appendChild(s)}
  }
  function drawCats(){
    const cs=myCats();if(cat!=="all"&&!cs.some(c=>c.k===cat))cat="all";
    cats.innerHTML=[{k:"all",name:"All"}].concat(cs).map(c=>'<button type="button" data-c="'+c.k+'" class="'+(c.k===cat?"on":"")+'">'+esc(c.k==="stock"?"Stock":c.name)+"</button>").join("");
  }
  function tileSec(title,list,ws,gold){
    if(!list.length)return "";
    let h='<div class="g tg-h">'+esc(title)+'</div><div class="tg">';
    list.forEach(t=>{const n=rows.length;rows.push({h:t.h,g:title,tile:t.id});
      const b=badge[t.h];
      h+='<a class="it tl'+(gold&&gold(t)?" mn":"")+'" role="option" data-n="'+n+'" href="'+esc(t.h)+'" title="'+esc(t.t+" · "+t.cat)+'"><span class="ic">'+ico(t.i)+"</span>"+(b?'<span class="bd">'+b+"</span>":"")+'<span class="t">'+hl(t.t,ws||[])+"</span></a>"});
    return h+"</div>";
  }

  // ---- UI ----
  let root,inp,ls,cats,cat="all",rows=[],pos=0,openedAt=0,lastQ=null,focusParty="";
  function build(){
    if(root)return;
    const st=D.createElement("style");st.id="lwb-ck-css";st.textContent=css;D.head.appendChild(st);
    root=D.createElement("div");root.className="lwb-ck";root.hidden=true;root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","Search");root.dataset.nosuggest="";root.dataset.nocaps="";
    root.innerHTML='<div class="bx"><div class="in">'+ico("search")+'<input class="q" type="text" autocomplete="off" spellcheck="false" placeholder="Party, order no. or page… e.g. shree, ledger" aria-label="Search party, order or page"><kbd>Esc</kbd><button type="button" class="x">Close</button></div>'+
      '<div class="cats" role="tablist" aria-label="Category"></div><div class="ls" role="listbox"></div>'+
      '<div class="ft"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>←</kbd><kbd>→</kbd> category</span><span><kbd>Tab</kbd> next section</span><span class="r">Ctrl K from any page</span></div></div>';
    D.body.appendChild(root);
    inp=root.querySelector("input");ls=root.querySelector(".ls");cats=root.querySelector(".cats");
    cats.addEventListener("click",e=>{const b=e.target.closest("[data-c]");if(!b)return;cat=b.dataset.c;render();inp.focus()});
    root.addEventListener("mousedown",e=>{if(e.target===root)close()});
    root.querySelector(".x").onclick=close;
    inp.addEventListener("input",()=>{focusParty="";render()});
    inp.addEventListener("keydown",key);
    ls.addEventListener("mousemove",e=>{const a=e.target.closest("a.it");if(a){const n=Number(a.dataset.n);if(n!==pos){pos=n;mark()}}});
    ls.addEventListener("click",e=>{const a=e.target.closest("a.it");if(!a)return;e.preventDefault();go(Number(a.dataset.n))});
  }
  function mark(){ls.querySelectorAll("a.it").forEach(a=>{const on=Number(a.dataset.n)===pos;a.classList.toggle("on",on);a.setAttribute("aria-selected",String(on));if(on)a.scrollIntoView({block:"nearest"})})}
  function go(n){
    const r=rows[n];if(!r)return;
    if(r.party&&!r.h){focusParty=r.party;remember(r.party);render();return}
    if(r.party)remember(r.party);
    if(r.tile)bump(r.tile);
    if(r.h){close();location.href=r.h}
  }
  function key(e){
    if(focusParty&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&/^[npolNPOL]$/.test(e.key)){const n=rows.findIndex(r=>r.k===e.key.toUpperCase());e.preventDefault();if(n>=0)go(n);return}
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();if(focusParty){focusParty="";render()}else close();return}
    if((e.key==="ArrowLeft"||e.key==="ArrowRight")&&!inp.value&&!focusParty){e.preventDefault();const ks=["all"].concat(myCats().map(c=>c.k));
      cat=ks[(ks.indexOf(cat)+(e.key==="ArrowRight"?1:ks.length-1))%ks.length];render();return}
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();if(!rows.length)return;pos=(pos+(e.key==="ArrowDown"?1:rows.length-1))%rows.length;mark();return}
    if(e.key==="Tab"&&rows.length){e.preventDefault();const g=rows[pos]&&rows[pos].g;let n=pos;for(let i=1;i<=rows.length;i++){const j=(pos+(e.shiftKey?-i:i)+rows.length)%rows.length;if(rows[j].g!==g){n=j;break}}
      if(e.shiftKey){const g2=rows[n].g;while(n>0&&rows[n-1].g===g2)n--}pos=n;mark();return}
    if(e.key==="Enter"){e.preventDefault();
      if(rows[pos])return go(pos);
      const w=inp.value.trim();if(w&&cfg.onWord&&/^[A-Za-z0-9_-]{3,64}$/.test(w)){close();cfg.onWord(w)}
    }
  }
  function section(title,list,note){
    if(!list.length)return "";
    let h='<div class="g">'+esc(title)+(note?'<span class="n">'+esc(note)+"</span>":"")+"</div>";
    list.forEach(r=>{r.g=title;const n=rows.length;rows.push(r);
      h+='<a class="it'+(r.cls?" "+r.cls:"")+'" role="option" data-n="'+n+'" href="'+esc(r.h||"#")+'"><span class="ic">'+ico(r.i)+'</span><span class="t">'+r.t+'</span><span class="s">'+(r.s||"")+"</span></a>"});
    return h;
  }
  let seq=0;
  async function render(){
    const my=++seq,q=inp.value,ws=words(q);rows=[];pos=0;let h="";
    drawCats();cats.hidden=!!focusParty;
    const P=parties&&parties.u===uid()?parties.list:null;
    if(focusParty){
      h+=section("Party",[{i:"party",cls:"pa",t:"<b>"+esc(focusParty)+"</b>",party:focusParty,h:"",s:"press a letter · Esc back"}]);
      h+=section("Do it for this party",partyActions(focusParty).map(a=>({...a,k:a.s,cls:a.ac?"ac":"",party:focusParty,s:a.s?"<kbd>"+a.s+"</kbd>":""})));
      h+='<div data-ord></div>';
      ls.innerHTML=h;pos=Math.min(1,rows.length-1);mark();
      fillOrders(my,focusParty);return;
    }
    if(!ws.length){
      const cs=myCats();
      if(cat==="all"){
        h+=section("Recent parties",recent().slice(0,3).map(n=>({i:"clock",cls:"pa",t:"<b>"+esc(n)+"</b>",party:n,s:"open actions ›"})));
        h+=tileSec("⭐ Most used",mostUsed(),null,MAIN);
      }
      cs.filter(c=>cat==="all"||c.k===cat).forEach(c=>{h+=tileSec(c.name,c.items,null,MAIN)});
      if(!rows.length)h+='<div class="em">Type a party name, order no. or page name</div>';
      ls.innerHTML=h;mark();
      if(!P)loadParties();
      return;
    }
    // parties
    let pm=[];
    if(P){
      for(const p of P){if(ws.every(w=>p.k.includes(w))){pm.push({p,s:(p.k.startsWith(ws[0])?0:p.k.includes(" "+ws[0])?1:2)});}}
      pm.sort((a,b)=>a.s-b.s||a.p.n.localeCompare(b.p.n));
    }
    const top=pm.slice(0,5).map(x=>x.p);
    h+=section("Parties",top.map(p=>({i:"party",cls:"pa",t:"<b>"+hl(p.n,ws)+"</b>",party:p.n,s:(p.c?esc(p.c)+" · ":"")+"actions ›"})),pm.length>5?pm.length+" found":"");
    // actions for the best party
    if(top[0])h+=section("Do it for "+top[0].n,partyActions(top[0].n).map(a=>({...a,cls:a.ac?"ac":"",party:top[0].n,s:""})));
    // order no.
    const oq=q.trim();
    if(/\d{3,}/.test(oq)&&(cfg.can("warehouse-orders.html")||cfg.can("my-sales.html")))h+=section("Order",[{i:"doc",t:"Find order <b>"+esc(oq)+"</b> in PO list",h:cfg.can("warehouse-orders.html")?"warehouse-orders.html?find="+encodeURIComponent(oq):"my-sales.html#orders"}]);
    // pages
    const tm=myCats().filter(c=>cat==="all"||c.k===cat).flatMap(c=>c.items).filter(t=>ws.every(w=>t.kw.includes(w)));
    tm.sort((a,b)=>(norm(a.t).includes(ws[0])?0:1)-(norm(b.t).includes(ws[0])?0:1));
    h+=tileSec("Pages",tm.slice(0,16),ws,MAIN);
    const got=new Set(tm.map(t=>t.h));
    const pages=(cfg.find?cfg.find(cfg.items,q):[]).filter(i=>!got.has(i.h)).slice(0,tm.length?4:6);
    h+=section(tm.length?"More pages":"Pages",pages.map(i=>({i:"page",t:"<b>"+hl(i.t,ws)+"</b>",h:i.h,s:esc(i.g||"Home")})));
    if(top[0]&&orderHref({}))h+='<div data-ord></div>';
    if(!rows.length)h+='<div class="em">'+(P||pTried?"Nothing found for “"+esc(q.trim())+"”":"Loading parties…")+"</div>";
    ls.innerHTML=h;mark();
    if(!P&&!pTried){pTried=true;loadParties().then(r=>{if(r&&my===seq&&!root.hidden)render()})}
    else if(top[0]&&orderHref({}))fillOrders(my,top[0].n);
  }
  async function fillOrders(my,name){
    if(!orderHref({}))return;
    const list=await loadOrders(name);
    if(my!==seq||root.hidden)return;
    const slot=ls.querySelector("[data-ord]");if(!slot||!list.length)return;
    const keep=pos;
    let h="";const start=rows.length;
    const rs=list.map(o=>({i:"doc",t:"<b>"+esc(o.order_no||"PO")+"</b>",h:orderHref(o),party:name,s:esc(dmy(o.order_date))+" · <b>"+inr(o.total_amount)+"</b>"+stPill(o.status)}));
    h=section("Recent orders · "+name,rs);
    slot.outerHTML=h;pos=keep;mark();
    void start;
  }
  function open(seed){
    build();
    if(!root.hidden){inp.focus();return}
    focusParty="";pTried=false;root.hidden=false;D.body.style.overflow="hidden";openedAt=Date.now();
    inp.value=seed||"";try{inp.focus()}catch(e){}render();
    setTimeout(()=>{inp.focus();if(seed)inp.setSelectionRange(inp.value.length,inp.value.length)},0);
    loadParties().then(r=>{if(r&&!root.hidden)render()});
    loadBadges();
  }
  function close(){if(!root||root.hidden)return;root.hidden=true;D.body.style.overflow="";seq++}
  function mount(o){cfg={...cfg,...o};tilesC=null;try{bumpHere()}catch(e){}}
  D.addEventListener("keydown",e=>{
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&String(e.key).toLowerCase()==="k"){e.preventDefault();e.stopPropagation();if(root&&!root.hidden)close();else open("")}
  },true);
  window.LWBCmdK={open,close,mount,isOpen:()=>!!root&&!root.hidden};
})();
