/* LUXURY WRIST BRAND ERP — shared app shell.
   ERPShell.mount({role, name, onLogout}) adds the top bar (menu button,
   breadcrumb, module search, user) and the role-based side menu.
   Menu visibility is navigation only; Supabase RLS/RPC checks stay the
   real permission check on every page. */
(function(){
  // Quick unlock (quick-unlock.js): while the ERP is locked after 15 idle minutes, every ERP
  // page goes to the lock screen first, and a lock in another tab locks this tab too.
  // 👁 View as user (view-as.js, Mohit 7 Dec 2026): Admin sees the site as another login, view only.
  // While it is on: purple strip with Exit, Logout = Exit, no idle logout, no task siren / phone alerts.
  // Shared Gate Pass tablet (gate-tablet.js, Mohit 28 Dec 2026): this browser opens only the gate pages.
  const tabOn=()=>{try{return !!localStorage.getItem("lwbTablet")}catch(e){return false}};
  if(tabOn()&&!/\/(gate-pass|driver-returns)(\.html)?$/.test(location.pathname)){document.documentElement.style.visibility="hidden";location.replace("gate-tablet.html")}
  const vaOn=()=>{try{return !!localStorage.getItem("lwbViewAs")}catch(e){return false}};
  if(vaOn()&&!window.LWBViewAs&&!document.querySelector('script[src*="view-as.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"view-as.js?v=20261218md";(document.head||document.documentElement).appendChild(s);
  }
  // LWB loading sign (lwb-loader.js, Mohit 11 Dec 2026; thin ring design 18 Dec 2026): every "Loading…" on ERP pages shows the LWB logo with a thin turning gold ring.
  if(!window.LWBLoader&&!document.querySelector('script[src*="lwb-loader.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"lwb-loader.js?v=20261218r";(document.head||document.documentElement).appendChild(s);
  }
  const toLock=()=>{document.documentElement.style.visibility="hidden";location.replace("login.html?lock=1")};
  try{if(localStorage.getItem("lwbLocked"))toLock()}catch(e){}
  window.addEventListener("storage",e=>{if(e.key==="lwbLocked"&&e.newValue)toLock()});
  // With fingerprint unlock ON for this login on this phone, a Logout button (top bar or a page's
  // own) LOCKS instead, so the next open needs only the fingerprint. "Login with password instead"
  // on the lock screen still ends the session fully.
  function unlockUid(){
    try{
      const t=JSON.parse(localStorage.getItem("sb-qstgwhbgbznxemajtave-auth-token")||"null");
      const uid=t&&t.user&&t.user.id;return uid&&lockOn(uid)?uid:"";
    }catch(e){return ""}
  }
  // LWB Android app: "?apk=<build>" on its first page (builds since 22 Dec 2026) or its own referrer (older: "old").
  // Kept for this tab. "" = Chrome, or the ERP added to the home screen from Chrome (no app, Chrome's own permissions).
  function apkBuild(){
    try{
      const q=/[?&]apk=(\d+)/.exec(location.search);
      if(q)sessionStorage.setItem("lwbApk",q[1]);
      else if(/^android-app:\/\/com\.luxurywristbrand\.erp/i.test(document.referrer||"")&&!sessionStorage.getItem("lwbApk"))sessionStorage.setItem("lwbApk","old");
      return sessionStorage.getItem("lwbApk")||"";
    }catch(e){return ""}
  }
  apkBuild();
  // Fingerprint (lwbUnlock) or MPIN (lwbMpin) on for this login on this phone.
  // Website in a browser: never locks (Logout and 15 idle minutes log out). Only the Android app
  // (quick-unlock.js isApp) locks with MPIN / fingerprint.
  function appMode(){
    try{
      if(/^android-app:\/\//i.test(document.referrer||""))sessionStorage.setItem("lwbApp","1");
      if(sessionStorage.getItem("lwbApp")==="1")return true;
      return /Android/i.test(navigator.userAgent)&&["standalone","fullscreen","minimal-ui"].some(m=>matchMedia("(display-mode: "+m+")").matches);
    }catch(e){return false}
  }
  function lockOn(uid){
    if(!appMode())return false;
    try{
      const on=JSON.parse(localStorage.getItem("lwbUnlock")||"null"),pin=JSON.parse(localStorage.getItem("lwbMpin")||"null");
      return !!(uid&&((on&&on.uid===uid&&on.cred)||(pin&&pin.uid===uid)));
    }catch(e){return false}
  }
  function lockNow(uid,why){
    try{localStorage.setItem("lwbLocked",JSON.stringify({uid,why,back:why==="logout"?"dashboard.html":location.pathname.replace(/^\//,"")+location.search+location.hash,at:Date.now()}))}catch(e){}
    try{localStorage.removeItem("lwbLastActive")}catch(e){}
    location.replace("login.html?lock=1");
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest&&e.target.closest("button,a");
    if(!b||!(b.classList.contains("erp-logout")||b.id==="logout"||/^\s*logout\s*$/i.test(b.textContent||"")))return;
    // Logout while viewing as a user logs out fully (view and Admin); ✕ Exit on the strip goes back to Admin.
    if(vaOn()&&window.LWBViewAs){e.preventDefault();e.stopImmediatePropagation();window.LWBViewAs.exit(null,true);return}
    // Phone alerts stop only on a real Logout tap (erp-push.js), not on the 15-minute idle logout.
    try{localStorage.setItem("lwbPushLogout",String(Date.now()))}catch(e){}
    const uid=unlockUid();if(!uid)return;
    e.preventDefault();e.stopImmediatePropagation();
    lockNow(uid,"logout");
  },true);
  // Shared "i" info icon (erp-info.js): help text opens on click instead of filling the page.
  if(!window.ERPInfo&&!document.querySelector('script[src*="erp-info.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"erp-info.js";
    (document.head||document.documentElement).appendChild(s);
  }
  // Maintenance mode (erp-maintenance.js): Admin's top bar switch; everyone else sees
  // "System under maintenance" while it is ON (the database refuses them anyway).
  if(!window.LWBMaintenance&&!document.querySelector('script[src*="erp-maintenance.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"erp-maintenance.js";
    (document.head||document.documentElement).appendChild(s);
  }
  // Save / Submit stays above the phone keyboard (erp-kb.js, Mohit 29 Dec 2026).
  if(!window.LWBKb&&!document.querySelector('script[src*="erp-kb.js"]')){
    const base=(document.currentScript&&document.currentScript.src||"").replace(/[^/]*$/,"");
    const k=document.createElement("script");k.src=base+"erp-kb.js?v=20261229kb";k.defer=true;document.head.appendChild(k);
  }
  // "No internet" strip with "Check again" (erp-net.js, Mohit 21 Dec 2026): shows when the net drops or the
  // database cannot be reached; the page is not reloaded, so what the user typed stays.
  if(!window.LWBNet&&!document.querySelector('script[src*="erp-net.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"erp-net.js?v=20261229kb";
    (document.head||document.documentElement).appendChild(s);
  }
  // Typed text in CAPITAL letters on every page (erp-caps.js).
  if(!window.ERPCaps&&!document.querySelector('script[src*="erp-caps.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"erp-caps.js";
    (document.head||document.documentElement).appendChild(s);
  }
  // Back returns to the same place in a list; script errors are counted for Admin (erp-care.js, 26 Dec 2026).
  if(!window.LWBCare&&!document.querySelector('script[src*="erp-care.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"erp-care.js?v=20261226a";
    // Errors before that file is there wait in this list.
    const q=window.__lwbErr=[];["error","unhandledrejection"].forEach(t=>addEventListener(t,e=>{if(window.__lwbErr===q)q.push(e)},true));
    (document.head||document.documentElement).appendChild(s);
  }
  // Excel-style filter on every list table + page search (erp-autofilter.js, 20 Nov 2026).
  if(!window.LWBAuto&&!document.querySelector('script[src*="erp-autofilter.js"]')){
    const cur=document.currentScript,base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"erp-autofilter.js?v=20261218lx";
    (document.head||document.documentElement).appendChild(s);
  }
  const ICON={
    home:'<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    cart:'<path d="M3 4h2l2.4 11h10.2L20 7H6.2"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
    check:'<path d="M4 12l5 5L20 6"/>',
    box:'<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
    truck:'<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    bill:'<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
    cash:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
    book:'<path d="M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 8h6"/>',
    pin:'<path d="M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    note:'<path d="M5 3h10l4 4v14H5z"/><path d="M9 12h6M9 16h6"/>',
    users:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c3 0 6 2 6 5"/>',
    tag:'<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    inbox:'<path d="M3 13l3-9h12l3 9v7H3z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
    factory:'<path d="M3 21V10l6 4V10l6 4V5h6v16z"/>',
    layers:'<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    stock:'<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-8h10v8"/><path d="M7 17h10"/>',
    chart:'<path d="M4 20V11"/><path d="M10 20V5"/><path d="M16 20v-6"/><path d="M2 20h20"/>',
    target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    phone:'<path d="M5 3h4l2 5-3 2a11 11 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    chat:'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    megaphone:'<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
    print:'<path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z"/>',
    edit:'<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
    keyboard:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/>',
    tasks:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>',
    shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',
    lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
  };
  const svg=(name)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+(ICON[name]||ICON.box)+'</svg>';

  // Same role lists as the dashboard cards and each page's own role check.
  // Side menu (Mohit, 16 Nov 2026): Dashboard, Approvals, Tasks and Complaint Box stay on top; every other
  // group is one row that opens and closes (one open at a time, the open page's group opens by itself).
  const GROUP_ICON={"Sales":"chart","Purchase":"inbox","Stock & Dispatch":"truck","Accounts":"cash","Bills & Documents":"note","Masters":"users","Admin":"gear","View only":"note"};
  const MENU=[
    {group:"",items:[{t:"Dashboard",h:"dashboard.html",i:"home",r:"*"},
      // Owner Control (Mohit, 29 Dec 2026): sales, purchase, returns, ledger, outstanding, money and expenses on one page.
      {t:"Owner Control",h:"owner-control.html",i:"chart",top:1,r:"admin",k:"owner control all in one sales purchase return returns ledger outstanding money in hand cash expense expenses notifications popup party wise salesman wise brand wise"},
      // Approvals (Mohit, 7 Nov 2026): everything waiting for Admin / Sales Head OK, one card each (approvals.js).
      {t:"Approvals",h:"approvals.html",i:"shield",top:1,r:"admin manager",k:"approval approve permission pending verify check bank payment trip rent rate market order po change stock"},
      // Search "task" / "task center" / टास्क / ટાસ્ક opens Tasks first (Mohit, 19 Dec 2026).
      {t:"Tasks",h:"tasks.html",i:"tasks",r:"*",no:"driver",top:1,a:"task tasks taskcenter",k:"task center todo to do work assign assigned pending late overdue team kaam kam टास्क काम ટાસ્ક કામ"},
      // Dial Book (Mohit, 27 Nov 2026): parties, team, purchase truck drivers with a Call button + call log (dial-book.js).
      // Always a 📞 button in the top bar (phone too), so not drawn in the side menu.
      {t:"Dial Book",h:"dial-book.html",i:"phone",r:"admin manager accounts sales warehouse cashier transport",k:"dial book phone call contact contacts number mobile driver truck gaadi party team staff call log record whatsapp location",nm:"admin manager accounts sales warehouse cashier transport"},
      {t:"Complaint Box",h:"complaint-box.html",i:"megaphone",r:"*",no:"driver",top:1},
      // Keyboard Shortcuts (Mohit, 5 Nov 2026): every role sees the keys of the pages it can open.
      {t:"Keyboard Shortcuts",h:"keyboard-shortcuts.html",i:"keyboard",r:"*",k:"keyboard shortcut keys help hotkey",
       // Not in the side menu (Mohit, 7 Nov 2026): the keyboard button in the top bar opens it; still in Module Search.
       nm:"admin manager sales warehouse transport accounts driver"}]},
    {group:"Sales",items:[
      // One "PO / Sales" item (Mohit, 4 Nov 2026): the list, with "+ New PO" on top of it. New PO itself
      // (order-entry.html) is not drawn in the side menu (nm) but stays in search, Manage Users and the
      // phone bottom bar; while it is open its list item is lit (par).
      // (Sales Head / Admin: the approval + driver list; Godown Manager / Accounts: same list, view only;
      // Salesman: his own orders with PO given > Approved > Dispatched > Delivered).
      {t:"New PO / Sales Order",h:"order-entry.html",i:"cart",r:"admin manager sales",k:"new order entry po",pt:"PO / Sales Order (new PO)",nm:"admin manager sales",par:"warehouse-orders.html my-sales.html#orders"},
      {t:"PO / Sales",h:"warehouse-orders.html",i:"note",r:"admin manager accounts",k:"po approval driver warehouse orders",pt:"PO / Sales List (all POs; approve for Admin / Sales Head)"},
      // Direct Vehicle (Mohit, 23 Nov 2026): company truck straight to the party; party advance, final +/- qty, balance.
      {t:"Direct Vehicle",h:"direct-vehicle.html",i:"truck",r:"admin manager accounts",k:"direct dispatch direct vehicle company truck party advance balance baki final qty plus minus ecrs"},
      {t:"PO / Sales",h:"my-sales.html#orders",i:"note",r:"sales",k:"my orders modify",pt:"PO / Sales List (Salesman's own orders)"},
      // Website Orders (Mohit, 20 Nov 2026): orders customers send from luxurywristbrand.com/order.html (lwb_web_order_setup.sql).
      {t:"Website Orders",h:"web-orders.html",i:"cart",r:"admin manager",k:"website online customer order web shop retailer whatsapp link",pt:"Website Orders (customer orders from the website)"},
      // Rajnigandha (Mohit, 4 Nov 2026): no own menu items. A Rajnigandha PO prints its slip from PO / Sales
      // (Print) and gets its driver + vehicle there; its rate list opens from its rows in All Listings.
      {t:"Rajnigandha Rate List",h:"rajni-rates.html",i:"bill",r:"admin",k:"rajnigandha rate landing min max profit margin approval",nm:"admin",par:"listings.html"},
      {t:"My Sales",h:"my-sales.html",i:"chart",r:"sales"},
      // Party Rate Offer (Mohit, 16 Nov 2026): rate per case given to one party, category-wise, with (i) past rates.
      // Removed from menu (Mohit, 6 Dec 2026): party rates are done in Order Entry > Rate card; the page opens from its "More ↗" link.
      // Outstanding (Mohit, 20 Nov 2026): Sales Head sees unpaid / part-paid bills, party-wise dues, ledger; tells Accounts.
      // Outstanding & Ledger for Sales Head (20 Nov 2026) is now the same Ledger & Outstanding page, view only (27 Nov 2026).
      // Head of all sales (Mohit, 28 Dec 2026): payment follow-up of every seller's parties + the 8 PM report to Admin (lwb_payment_head_setup.sql).
      // Admin, and the one Sales Head on top of Team tree (extraPages, flag set by head-sales.js); the database checks again.
      {t:"Sales Head Task",h:"sales-head.html",i:"check",r:"admin",k:"sales head task report harsh payment follow up vehicle driver sales today outstanding promise date call party answer"},
      {t:"Party Call List",h:"party-calls.html",i:"phone",r:"admin manager sales"},
      // Party Mobile Pending (Mohit, 21 Nov 2026): parties without a mobile number; fill here, task closes by itself.
      {t:"Party Mobile Pending",h:"party-mobile.html",i:"phone",r:"admin manager sales",k:"mobile number missing phone party contact fill pending task"},
      // Party Owner + PAN (Mohit, 10 Dec 2026): owner name (must) + PAN (optional) of every party; task closes by itself.
      {t:"Party Owner + GST / PAN",h:"party-owner.html",i:"users",r:"admin manager sales",k:"owner name proprietor pan card gst gstin registered contact person party fill pending task kyc"},
      // Shop Location + Photo (Mohit, 22 Dec 2026): salesman pins the shop and takes its photo; task closes by itself.
      {t:"Shop Location + Party Map",h:"party-shops.html",i:"pin",r:"admin manager sales",k:"photo area map taluka area wise party location pin gps map shop godown photo address direction pending task salesman visit"},
      {t:"Outside Market Stock",h:"market-report.html",i:"pin",r:"admin manager sales"},
      // Sales Targets (Mohit, 2 Dec 2026): Company > Admin > Sales Head > Salesman targets (month / 2 weeks / week / day / custom,
      // value, volume, SKU-wise), focus parties, team report. Salesman: My Target; Sales Head: team; Admin: Setup + Report.
      {t:"Sales Targets",h:"sales-targets.html",i:"target",r:"admin manager sales",k:"target achievement daily weekly monthly fortnight sku wise volume focus party leaderboard company report rank",pt:"Sales Targets (My Target / Team / Setup / Report)"},
      {t:"Sales Tracking",h:"sales-tracking.html",i:"chart",r:"admin manager"},
      // Party Buying (Mohit, 17 Nov 2026): party / SKU / category-wise buying, never bought, not in N days, stopped. Tab of Sales Tracking.
      {t:"Party Buying",h:"party-buying.html",i:"chart",r:"admin manager",k:"party sku item category wise sale not buying never bought non selling stopped days since last",nm:"admin manager",par:"sales-tracking.html"},
      {t:"Sales Team Setup",h:"sales-team.html",i:"users",r:"admin manager"},
      // One "Returns" item (Mohit, 4 Nov 2026): Sales Return and Credit Note are tabs on top of it (PAGE_TABS);
      // they leave the side menu only for roles that also have Driver Returns (Salesman keeps Sales Return).
      {t:"Returns",h:"driver-returns.html",i:"undo",r:"admin accounts manager warehouse sales",pt:"Driver Returns Approval"},
      // Cashier enters a sales return here, Accounts / Admin verify it (Mohit, 25 Dec 2026, sales-return-cash.js).
      {t:"Sales Return",h:"sales-return.html",i:"undo",r:"admin sales cashier accounts",nm:"admin accounts",par:"driver-returns.html",k:"sales return goods back party cashier credit"},
      {t:"Credit Note Preview",h:"credit-note.html",i:"note",r:"admin accounts",nm:"admin accounts",par:"driver-returns.html"}]},
    // Purchase in one place (Mohit, 2 Nov 2026): entry, the list of every purchase bill (like the PO list),
    // ECRS and damage claims. (The scanned sales bill PDFs moved to Accounts, 16 Nov 2026.)
    {group:"Purchase",items:[
      // One "Purchase" item (Mohit, 4 Nov 2026): the list, with "+ New Purchase" on top. Purchase Entry is
      // not drawn in the side menu (nm) but stays in search and Manage Users; its list item is lit (par).
      {t:"New Purchase (Goods Inward)",h:"goods-inward.html",i:"inbox",r:"admin manager",k:"goods inward purchase bill new entry",pt:"Purchase Entry (Goods Inward)",nm:"admin manager",par:"purchase-register.html"},
      {t:"Purchase",h:"purchase-register.html",i:"note",r:"admin manager warehouse accounts",k:"purchase register bills verify damage photo",pt:"Purchase List / Register"},
      // ECRS (Mohit, 16 Nov 2026): company's daily allowed quantity, our truck orders (Order 1, 2, 3), payment.
      {t:"ECRS Order",h:"ecrs.html",i:"note",r:"admin manager",k:"ecrs acrs company order truck pallet gr discount rtgs coca cola"},
      {t:"Purchase Claims",h:"purchase-claims.html",i:"inbox",r:"admin manager",k:"damage leakage shortage claim"}]},
    // Collapsible groups (Mohit, 16 Nov 2026): Inventory, Dispatch and Delivery in one group.
    {group:"Stock & Dispatch",items:[
      // One "Inventory" item (Mohit, 4 Nov 2026): the other stock pages are tabs on top of it (PAGE_TABS),
      // still found by Module Search and ticked in Manage Users.
      {t:"Inventory",h:"inventory.html",i:"stock",r:"admin manager warehouse accounts",vo:"accounts",pt:"Inventory / Stock Report"},
      {t:"Goods in Transit",h:"stock-transit.html",i:"truck",r:"admin manager warehouse",nm:"admin manager warehouse",par:"inventory.html"},
      {t:"Damage Register",h:"damage-register.html",i:"undo",r:"admin manager warehouse accounts",vo:"accounts",k:"damage leakage breakage gasless loose repack destroy claim godown"},
      {t:"Stock Transfer / Damage",h:"stock-transfer.html",i:"undo",r:"admin manager warehouse accounts",vo:"accounts",nm:"admin manager warehouse accounts",par:"inventory.html"},
      {t:"Night Stock Audit",h:"stock-audit.html",i:"stock",r:"admin manager warehouse accounts",vo:"accounts",nm:"admin manager warehouse accounts",par:"inventory.html"},
      {t:"Opening Stock",h:"opening-stock.html",i:"box",r:"admin",nm:"admin",par:"inventory.html"},
      {t:"Godown Report",h:"godown-report.html",i:"note",r:"admin manager warehouse"},
      // Daily Labour (Mohit, 26 Nov 2026): Godown Manager's one-day market labour (name, mobile, wage), morning plan, night cash.
      {t:"Daily Labour",h:"labour.html",i:"users",r:"admin manager warehouse accounts cashier",k:"daily labour dihadi dihari dahadi majdoor mazdoor majduri hamal market labour one day casual wage hajri attendance chhutak bahar se labour",vo:"accounts"},
      {t:"Loading & Dispatch",h:"loading-dispatch.html",i:"box",r:"admin manager warehouse"},
      // Gate Pass (Mohit, 30 Nov 2026): one Godown Manager holds today's gate duty (hand over like the cash box, no cash):
      // Out for delivery at the gate, market return check, purchase vehicle check + mismatch, gate register.
      {t:"Gate Pass",h:"gate-pass.html",i:"truck",r:"admin manager warehouse",k:"gate pass gatepass gate duty out for delivery vehicle out exit market return check purchase vehicle check mismatch short damage leakage gasless gate register in out handover chowkidar security"},
      {t:"Transport Assignment",h:"transport-allocation.html",i:"truck",r:"admin manager transport"},
      // Vehicle Report (Mohit, 23 Nov 2026): per vehicle / driver for the day: tons loaded, cases delivered, parties, fixed driver.
      {t:"Vehicle Report",h:"vehicle-report.html",i:"truck",r:"admin manager transport accounts",k:"vehicle report driver dashboard ton tons cases delivered trip today gadi truck fixed driver",vo:"accounts"},
      {t:"Driver Delivery / POD",h:"driver-delivery.html",i:"pin",r:"admin manager driver accounts",nm:"accounts driver"},
      // Driver trip, Porter / Rapido style (Mohit, 16 Dec 2026): driver = gate OTP, route map, next stop, back to godown;
      // Admin / Sales Head / Godown Manager = every trip live + gate OTP (lwb_driver_trip_setup.sql).
      {t:"My Trip / Live Trips",h:"driver-trip.html",i:"truck",r:"admin manager warehouse driver",k:"trip my trip live trips porter rapido driver route map navigate google maps traffic gate otp start trip next stop reached return godown back wapas",pt:"My Trip (driver) / Live Trips"},
      {t:"Live Tracking",h:"live-tracking.html",i:"pin",r:"admin"},
      // GPS Vehicles (Mohit, 9 Dec 2026): all vehicles from the Reflect Tracker GPS on one map (ignition, speed, place, km).
      {t:"GPS Vehicles",h:"vehicle-gps.html",i:"pin",r:"admin manager warehouse",k:"gps vehicle tracking reflect tracker gadi truck location ignition speed km map live"}]},
    {group:"Accounts",items:[
      // Finance home (Mohit, 20 Nov 2026): one money page for Admin / Accounts / Cashier: money now, work waiting,
      // brand-wise and party-wise split, money in / out, rough P&L, expenses; every number opens what makes it.
      {t:"Finance Home",h:"finance.html",i:"chart",r:"admin accounts cashier",k:"finance home money position cash flow cash in hand bank balance profit loss p&l expenses brand wise party wise to collect to pay company payable work waiting notifications alerts control centre center hisab",pt:"Finance Home (money, brand-wise, P&L)"},
      // Accounts in one place (Mohit, 19 Nov 2026): Billing & Outstanding + Accounts Dashboard = one "Accounts" page
      // (one header, one tab row, acc-hub.js). Billing tabs are party-billing.html, Cash & Bank tabs accounts-dashboard.html.
      // Split by work (Mohit, 20 Nov 2026), same two files, view in the hash (acc-hub.js):
      // Accounts · Tally (Yogesh bhai: Tally bills, bank check, GST + cash), Cashier (cash only), Party & Collections (Admin).
      // ONE Accounts (Mohit, 19 Dec 2026): one "Accounts" item; the cashier one and the Party tick (r:"", only ticked
      // Accounts logins get it) stay so Manage Users ticks keep working; the page shows one merged tab row (acc-hub.js).
      {t:"Accounts",h:"party-billing.html",i:"bill",r:"admin accounts",k:"accounts tally bills to make bills made party ledger statement khata tally bill merge sales bill gst gstr gstr-1 gstr-3b gst paid filed bank check verify bank entry cheque po change credit note return cash in cash out bank deposit close day day book",pt:"Accounts (Bills, Party, Bank, Cash)"},
      {t:"Accounts",h:"accounts-dashboard.html#cash",i:"cash",r:"cashier",k:"cashier cash in cash out bank deposit close day day book cash book cash ledger cash in hand cheque handover staff advance upad salary vehicle expense party payment received",pt:"Accounts for Cashier (Cash In / Out, Day book)"},
      // Cashier makes Tally bills too (Mohit, 11 Dec 2026): Bills to make / Bills made in the Cashier view; Accounts verifies them.
      {t:"Bills to make",h:"party-billing.html#cash",i:"bill",r:"cashier",k:"bills to make tally bill bill banana bills made invoice no cashier bill verify",pt:"Bills to make (Cashier)"},
      {t:"Party · To collect",h:"party-billing.html#party",i:"users",r:"",k:"party payment received pending outstanding to collect collection party ledger statement khata advance returns party groups acrs ecrs",pt:"Party & Collections (To collect, Ledger, ACRS)"},
      // Ledger & Outstanding (Mohit, 20 Nov 2026): Tally "Display" books in one page, Ctrl+Alt+L from anywhere.
      {t:"Ledger & Outstanding",h:"accounts-books.html",i:"book",r:"admin accounts manager",k:"ledger outstanding receivable receivables bill wise party wise ageing overdue 30 60 90 days receipt register receipts payment received party payment summary day book voucher khata statement tally ctrl alt l kasar party ledger hisab khatabook baki udhar",a:"ledger outstanding khata hisab baki udhar",pt:"Ledger & Outstanding (Ctrl+Alt+L)"},
      {t:"Accounts",h:"accounts-dashboard.html",i:"cash",r:"admin accounts",hide:1,par:"party-billing.html"},
      // Reconciliation (Mohit, 23 Dec 2026): sale, purchase, return, bank, cash, UPI, RTGS, damage, pallets … matched in one place.
      {t:"Reconciliation",h:"reconciliation.html",i:"check",r:"admin accounts",k:"reconciliation reconcile reco match mismatch verify tally sale purchase return bank cash upi rtgs neft cheque damage pallet sheet stock difference check all",pt:"Reconciliation (all entries matched in one place)"},
      {t:"Bank Statement",h:"bank-statement.html",i:"book",r:"admin accounts"},
      // Bank payment entered by the Sales Head with UTR + screenshot; Accounts / cashier confirm it (Mohit, 22 Dec 2026).
      {t:"Bank Payments to Confirm",h:"bank-payments.html",i:"cash",r:"admin manager accounts cashier",k:"bank payment received upi neft rtgs utr screenshot confirm verify pending sales head party payment enter",pt:"Bank payments (Sales Head enters, Accounts / cashier confirm)"},
      // Attendance (Mohit, 11 Dec 2026): PagarGuru attendance (auto 11 AM / 3 PM / 9 PM), salary of the month from paid days.
      {t:"Attendance",h:"attendance.html",i:"users",r:"admin accounts",k:"attendance pagarguru pagar guru hajri haziri present absent half day punch in out late salary from attendance paid days staff"},
      // Punch Login (Mohit, 18 Dec 2026): ERP only while punched in on PagarGuru; Admin switch, links, open for today.
      {t:"Punch Login",h:"punch-login.html",i:"lock",r:"admin",k:"punch login pagarguru punch in punch out erp lock band khula login only after punch attendance security"},
      // STTS Ledger (Mohit, 13 Nov 2026): company Sales Register + STTS Ledger checked bill by bill against the Rate List scheme.
      {t:"STTS Ledger",h:"stts-ledger.html",i:"note",r:"admin accounts manager",k:"stts ledger scheme claim free bottle oms sales register dms hccb mer company claim short"},
      // Tax invoice in the Tally layout (Mohit, 11 Nov 2026): off until Admin turns it on (today only / till off)
      // for the ticked roles; others find it in search, Accounts also from Bills to make.
      // Company documents (Mohit, 11 Nov 2026): GST / PAN / Aadhaar / licences, renewal reminders, share to a party.
      {t:"Documents",h:"documents.html",i:"note",r:"admin accounts",k:"documents company kyc gst certificate pan aadhaar licence license renewal expiry reminder gstr-1 gstr-3b fssai gumasta share whatsapp party"},
      // Akhand Anand Bank RTGS form (Mohit, 21 Dec 2026): fixed details saved once; amount + cheque no., then print the bank form. Sales Head too (Mohit, 24 Dec 2026).
      {t:"RTGS Form (Akhand Anand)",h:"rtgs-form.html",i:"bill",r:"admin accounts manager",k:"rtgs neft form akhand anand bank cheque print transfer payment remittance beneficiary ifsc document"},
      {t:"Tax Invoice Print",h:"tax-invoice.html",i:"bill",r:"admin accounts manager",k:"tax invoice gst bill print tally format cgst sgst hsn accounts absent",nm:"accounts manager"},
      // Every accounts page in one group (Mohit, 16 Nov 2026).
      {t:"Driver Collections",h:"driver-collections.html",i:"cash",r:"admin manager accounts",nm:"accounts"},
      // Vehicle Return (Mohit, 25 + 28 Dec 2026): POs out for delivery, every driver; the Cashier (plus Admin) marks Delivered or opens the payment.
      {t:"Vehicle Return",h:"vehicle-return.html",i:"truck",r:"admin cashier",k:"vehicle return driver no app no phone mark delivered settle cash credit goods returned free vehicle"},
      {t:"Sheet & Pallet Ledger",h:"sheet-pallet.html",i:"layers",r:"admin manager accounts warehouse",vo:"accounts"},
      {t:"Sales Bill PDFs",h:"sales-bill-scans.html",i:"bill",r:"admin accounts manager",k:"scan pdf sales bill invoice register upload",vo:"accounts"},
      {t:"Daily Summary",h:"daily-report.html",i:"stock",r:"admin manager accounts",nm:"accounts"},
      {t:"WhatsApp Reports",h:"whatsapp-reports.html",i:"note",r:"admin",nm:"accounts"},
      {t:"Money Overview",h:"money-overview.html",i:"cash",r:"admin accounts",hide:1},
      {t:"Tally Bill & Invoice No.",h:"accounts-invoice.html",i:"bill",r:"admin accounts",hide:1},
      {t:"Tally Bill Check",h:"tally-check.html",i:"bill",r:"admin accounts",hide:1},
      {t:"Tally Party Mapping",h:"party-mapping.html",i:"users",r:"admin accounts",hide:1},
      {t:"Cashbook",h:"cashbook.html",i:"cash",r:"admin",hide:1}]},
    {group:"Masters",items:[
      {t:"Customer / Party Master",h:"customer-master.html",i:"users",r:"admin manager"},
      {t:"All Listings",h:"listings.html",i:"tag",r:"admin manager",k:"listings flipkart sku master rate list slab rate rate scheme mepd oms new pack stock inventory free booked landing grade margin edit",pt:"All Listings (SKU, stock, landing, all rates on one page)"},
      // Accounts adds new SKUs here (Mohit, 29 Dec 2026); Admin / Sales Head use All Listings, which shows landing.
      {t:"SKU Master",h:"sku-master.html",i:"tag",r:"admin manager accounts",hide:"admin manager",k:"sku master add new sku item product listing"},
      {t:"Company / Brand",h:"companies.html",i:"factory",r:"admin manager accounts",vo:"accounts"},
      {t:"Supplier Master",h:"supplier-master.html",i:"factory",r:"admin manager"},
      {t:"Vehicle Master",h:"fleet-master.html#vehicles",i:"truck",r:"admin manager transport"},
      {t:"Drivers",h:"fleet-master.html#drivers",i:"users",r:"transport"},
      {t:"Employee Master",h:"fleet-master.html#employees",i:"users",r:"admin manager"},
      {t:"Fixed Assets",h:"fixed-assets.html",i:"box",r:"admin manager accounts",vo:"accounts"}]},
    {group:"Admin",items:[
      {t:"Settings",h:"settings.html",i:"gear",r:"admin manager"},
      {t:"Manage Users",h:"users.html",i:"lock",r:"admin"},
      // Staff App Use (Mohit, 16 Dec 2026): every employee, drivers first: login made, app used today, online /
      // inactive, today's work, driver ready for a trip (lwb_staff_app_board_setup.sql). Admin only.
      {t:"Staff App Use",h:"staff-app.html",i:"users",r:"admin",k:"staff app use usage active inactive online offline login installed driver ready trip assign last seen employee 42 kaun app chala raha activity dashboard"},
      // User Activity (Mohit, 22 Dec 2026): heatmap of who works when, outcomes and the log, from the change log. Admin only.
      {t:"User Activity",h:"user-activity.html",i:"chart",r:"admin",k:"user activity heatmap who works when hour day actions approved edited deleted rejected log staff performance"},
      // View as user (Mohit, 7 Dec 2026): see the site exactly as one login sees it, view only (view-as.js).
      {t:"View as User",h:"users.html#viewas",i:"users",r:"admin",k:"view as user see what staff sees login as preview check user view nadim salesman"},
      // 📱 Mobile Demo (Mohit, 18 Dec 2026): any role's phone app in a phone frame on the PC; every save there is a dummy entry (view-as.js demo).
      {t:"Mobile Demo",h:"mobile-demo.html",i:"users",r:"admin",k:"mobile demo phone view preview app dummy entry practice training test godown manager salesman driver role app kaise dikhta"},
      {t:"Team Work Report",h:"team-report.html",i:"users",r:"admin manager"},
      // Change History (Mohit, 5 Nov 2026): who added / edited / deleted what. Admin only.
      {t:"Change History",h:"change-history.html",i:"undo",r:"admin",k:"history audit log who edited changed deleted added employee activity"},
      // Brand Data Reset (Mohit, 4 Nov 2026): Admin removes one brand's data till today for a fresh start.
      // Not in the side menu (nm); opens from the Settings card and Module Search.
      {t:"Brand Data Reset",h:"brand-reset.html",i:"lock",r:"admin",k:"reset delete clear brand rajnigandha fresh start opening data",nm:"admin",par:"settings.html"},
      // Order History Days (Mohit, 13 Nov 2026): per role, days after delivery an order stays in its lists.
      {t:"Order History Days",h:"order-history-days.html",i:"note",r:"admin",k:"order history days delivered visible hide old orders salesman driver sales head accounts role",nm:"admin",par:"settings.html"},
      {t:"Accounts Fresh Start",h:"accounts-reset.html",i:"lock",r:"admin",k:"reset delete clear accounts cash book entries opening cash bank balance fresh start",nm:"admin",par:"settings.html"}]},
    // Reports (Mohit, 24 Nov 2026): every report in one place; Admin only, last in the side menu.
    {group:"",items:[{t:"Reports",h:"reports.html",i:"chart",r:"admin",k:"report reports register sales report purchase report date wise party wise sku wise item wise salesman wise supplier wise expense report cash in out register excel export mis summary"}]}
  ];


  // ERP popups. window.alert / confirm / prompt are replaced by styled popups
  // that return Promises, so callers use: await alert(..), if(!await confirm(..)).
  const nativeAlert=window.alert.bind(window),nativeConfirm=window.confirm.bind(window),nativePrompt=window.prompt.bind(window);
  let queue=Promise.resolve();
  function kindOf(text){
    const t=String(text||"").toLowerCase();
    if(/(fail|error|could not|cannot|can't|not saved|not completed|invalid|required|only for|access only|not found|inactive|must |exceeds|unable|maximum|please select|please enter|enter a valid|\benter |at least one)/.test(t))return "error";
    if(/(success|saved|submitted|approved|posted|created|updated|completed|done|cleared|assigned)/.test(t))return "success";
    return "info";
  }
  const TITLE={success:"Done",error:"Please check",info:"Message",confirm:"Please confirm",danger:"Please confirm",prompt:"Enter details"};
  const MARK={success:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',error:'<path d="M12 7v6"/><path d="M12 17h.01"/>',info:'<path d="M12 11v6"/><path d="M12 7h.01"/>',
    confirm:'<path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><path d="M12 17h.01"/>',prompt:'<path d="M4 20h4L19 9l-4-4L4 16z"/>'};
  MARK.danger=MARK.error;
  function open(kind,text,opts){
    opts=opts||{};
    return new Promise(done=>{
      const back=document.createElement("div");back.className="erp-dlg-back";
      const box=document.createElement("div");box.className="erp-dlg "+kind;box.setAttribute("role",kind==="confirm"||kind==="danger"||kind==="prompt"?"alertdialog":"dialog");box.setAttribute("aria-modal","true");
      const ic=document.createElement("div");ic.className="erp-dlg-ic";ic.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'+MARK[kind]+'</svg>';
      const h=document.createElement("h3");h.textContent=opts.title||TITLE[kind];
      const lines=String(text==null?"":text).split("\n");
      const first=document.createElement("p");first.className="erp-dlg-lead";
      const rest=document.createElement("p");rest.className="erp-dlg-text";
      // First paragraph is the headline; details below in a softer box.
      const cut=lines.findIndex(l=>!l.trim());
      first.textContent=(cut>0?lines.slice(0,cut):lines).join("\n");
      const detail=cut>0?lines.slice(cut).join("\n").trim():"";
      rest.textContent=detail;
      box.append(ic,h,first);if(detail)box.append(rest);
      let input=null;
      if(kind==="prompt"){input=document.createElement("textarea");input.rows=2;input.className="erp-dlg-input";input.placeholder=opts.placeholder||"Type here";input.value=opts.value||"";box.append(input)}
      const row=document.createElement("div");row.className="erp-dlg-actions";
      // "Delete this draft?" -> buttons [No, keep it] [Yes, delete], and the safe one is ready first (25 Dec 2026):
      // the button says what it does, and Enter pressed too early does not delete.
      const verb=kind==="danger"?(/^\s*(delete|remove|cancel|reject|clear)\b/i.exec(first.textContent)||[])[1]:"";
      const ok=document.createElement("button");ok.type="button";ok.className="erp-dlg-ok";
      ok.textContent=opts.ok||(verb?"Yes, "+verb.toLowerCase():kind==="danger"?"Yes, continue":kind==="confirm"?"Yes, continue":kind==="prompt"?"Submit":"OK");
      const asks=kind==="confirm"||kind==="danger"||kind==="prompt";
      let no=null;
      if(asks){no=document.createElement("button");no.type="button";no.className="erp-dlg-no";no.textContent=opts.cancel||(!verb?"Cancel":/^reject$/i.test(verb)?"No, go back":"No, keep it");row.append(no)}
      row.append(ok);box.append(row);back.append(box);
      const last=document.activeElement;
      // A page popup opened with showModal() sits in the browser's top layer, above any z-index,
      // and makes the rest of the page unclickable. Then this popup goes in its own modal <dialog>
      // so it opens on top and works (Mohit, 6 Dec 2026: Draft delete confirm was hidden behind Drafts).
      let host=null;
      try{if(document.querySelector("dialog:modal")&&HTMLDialogElement.prototype.showModal){
        host=document.createElement("dialog");host.className="erp-dlg-host";
        host.addEventListener("cancel",e=>e.preventDefault());
        host.append(back);document.body.append(host);host.showModal();
      }}catch(e){host=null}
      if(!host)document.body.append(back);
      requestAnimationFrame(()=>back.classList.add("show"));
      (input||(verb?no:ok)).focus();
      function close(v){
        back.classList.remove("show");document.removeEventListener("keydown",key,true);
        setTimeout(()=>{if(host){try{host.close()}catch(e){}host.remove()}else back.remove()},160);
        try{last&&last.focus&&last.focus()}catch(e){}
        done(v);
      }
      function key(e){
        if(e.key==="Escape"){e.preventDefault();close(kind==="prompt"?null:asks?false:undefined)}
        else if(e.key==="Enter"&&!(input&&e.shiftKey)){e.preventDefault();(verb&&document.activeElement!==ok?no:ok).click()}
        else if(e.key==="Tab"){const f=[input,no,ok].filter(Boolean),i=f.indexOf(document.activeElement);e.preventDefault();f[(i+(e.shiftKey?f.length-1:1))%f.length].focus()}
      }
      document.addEventListener("keydown",key,true);
      ok.onclick=()=>close(kind==="prompt"?input.value:asks?true:undefined);
      if(no)no.onclick=()=>close(kind==="prompt"?null:false);
      if(!asks)back.addEventListener("click",e=>{if(e.target===back)close()});
    });
  }
  function show(kind,text,opts){
    if(!document.body)return Promise.resolve(kind==="prompt"?nativePrompt(text):kind==="confirm"||kind==="danger"?nativeConfirm(text):nativeAlert(text));
    const run=queue.then(()=>open(kind,text,opts));
    queue=run.then(()=>{},()=>{});
    return run;
  }
  // A clear "it is done" popup with a green tick and OK (Mohit, 17 Nov 2026: after Approve there was no sign).
  function erpDone(text,opts){return show("success",text,Object.assign({ok:"OK"},opts||{}))}
  const DANGER=/(cancel|reject|remove|delete|clear)/i;
  function erpAlert(text,opts){
    const kind=(opts&&opts.kind)||kindOf(text);
    // A successful save needs a short acknowledgement, not a blocking dialog.
    if(kind==="success"&&document.body){
      const root=document.querySelector(".erp-main main, main.erp-main, .erp-main")||document.body;
      let line=root.querySelector(".erp-save-feedback");
      if(!line){line=document.createElement("div");line.className="erp-save-feedback";line.setAttribute("role","status");root.prepend(line)}
      clearTimeout(line._hide);line.hidden=false;line.textContent=String(text||"");
      line._hide=setTimeout(()=>{line.hidden=true},4500);
      window.LWBMotion?.done();   // tick on the button that saved
      return Promise.resolve();
    }
    return show(kind,text,opts);
  }
  function erpConfirm(text,opts){return show((opts&&opts.danger)||(!opts&&DANGER.test(String(text).split("\n")[0]))?"danger":"confirm",text,opts)}
  function erpPrompt(text,value,opts){return show("prompt",text,Object.assign({value:typeof value==="string"?value:""},opts||{}))}
  window.alert=erpAlert;window.confirm=erpConfirm;window.prompt=erpPrompt;

  // Explicit action feedback (save / validation) stays available to each page.
  function toast(text,kind){
    let wrap=document.querySelector(".erp-toasts");
    if(!wrap){wrap=document.createElement("div");wrap.className="erp-toasts";wrap.setAttribute("aria-live","polite");document.body.append(wrap)}
    const t=document.createElement("div");t.className="erp-toast "+(kind||"success");
    t.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">'+MARK[kind||"success"]+'</svg>';
    const span=document.createElement("span");span.textContent=text;t.append(span);
    wrap.append(t);requestAnimationFrame(()=>t.classList.add("show"));
    if((kind||"success")==="success"&&kindOf(text)==="success")window.LWBMotion?.done();
    setTimeout(()=>{t.classList.remove("show");setTimeout(()=>t.remove(),250)},4200);
  }
  // no = a page of every role, except these (Mohit, 23 Dec 2026: no Tasks and Complaint Box for drivers).
  function allowed(item,role){if(item.no&&item.no.split(" ").includes(role))return false;return item.r==="*"||item.r.split(" ").includes(role)}
  // menuFor(role) = the role's default pages; menuFor(role,hidden) also drops
  // the pages Admin unticked for one user (Manage Users > Pages).
  // extra = pages of OTHER roles Admin ticked for this user.
  // vo = roles that only look at the page (no entry / edit there). Accounts (Mohit, 4 Nov 2026): its menu keeps
  // cash, bank, orders and returns (5 Nov 2026: PO / Sales List and Billing & Outstanding with Bills to make are
  // back in the Accounts side menu, Sales Bill PDFs under View only); the other pages it may still open sit at the bottom under "View only".
  const viewOnlyItem=(i,role)=>!!i.vo&&i.vo.split(" ").includes(role);
  // nm = not in the side menu for these roles, but still allowed and found by Module Search / Dashboard search.
  const noMenuItem=(i,role)=>!!i.nm&&i.nm.split(" ").includes(role);
  // GPS Vehicles (Mohit, 9 Dec 2026): only these real roles, never through extra pages.
  const GPS_ROLES=["admin","manager","warehouse"];
  function menuFor(role,hidden,extra){
    const off=new Set((hidden||[]).filter(h=>h!=="dashboard.html")),plus=new Set(extra||[]),vo=[],nm=[];
    const out=MENU.map(g=>({group:g.group,items:g.items.filter(i=>{
      if(role!=="admin"&&i.h==="live-tracking.html")return false;
      if(i.h==="vehicle-gps.html"&&!GPS_ROLES.includes(role))return false;
      const ok=(allowed(i,role)&&!off.has(i.h))||plus.has(i.h);
      if(ok&&noMenuItem(i,role)){nm.push({...i,g:g.group});return false}
      if(ok&&viewOnlyItem(i,role)){vo.push(i);return false}
      return ok})})).filter(g=>g.items.length);
    if(vo.length)out.push({group:"View only",items:vo});
    if(nm.length)out.push({group:"More",items:nm,so:1});   // search only, not drawn in the side menu
    return out;
  }
  // true when this role may only look at this page (pages hide their entry / edit buttons).
  function viewOnly(role,page){
    page=String(page||location.pathname.split("/").pop()||"").split(/[?#]/)[0];role=String(role||"").toLowerCase();
    return MENU.some(g=>g.items.some(i=>i.h.split("#")[0]===page&&viewOnlyItem(i,role)));
  }
  // Module Search (Mohit, 27 Nov 2026): "ledger" must open Ledger & Outstanding first. Hindi / Hinglish
  // spellings become the menu's English word; a = words that put this page on top of the results.
  const SEARCH_ALIAS={"लेजर":"ledger","लेज़र":"ledger","लेजर्स":"ledger","ledgar":"ledger","lejar":"ledger","leger":"ledger","ledjer":"ledger","legder":"ledger","ledeger":"ledger",
    "खाता":"khata","खाते":"khata","khaata":"khata","khatabook":"khata","hisaab":"hisab","हिसाब":"hisab",
    "आउटस्टैंडिंग":"outstanding","outstandig":"outstanding","outstading":"outstanding","outstnding":"outstanding","बकाया":"baki","बाकी":"baki","baaki":"baki","उधार":"udhar","udhaar":"udhar"};
  const searchWords=q=>String(q||"").toLowerCase().trim().split(/\s+/).filter(Boolean).map(w=>SEARCH_ALIAS[w]||w);
  function findModules(list,q){
    const words=searchWords(q);if(!words.length)return [];
    return list.map((i,n)=>{
      const t=String(i.t||"").toLowerCase(),a=String(i.a||"").toLowerCase().split(" ").filter(Boolean),
        all=(t+" "+(i.g||"")+" "+(i.pt||"")+" "+(i.k||"")+" "+a.join(" ")).toLowerCase();
      if(!words.every(w=>all.includes(w)))return null;
      const inT=words.every(w=>t.includes(w)),s=(words.every(w=>a.some(x=>x.startsWith(w)))?0:t.startsWith(words[0])?2:inT?4:6)+(inT?0:1)-(t.startsWith(words[0])?.5:0);
      return {i,s,n};
    }).filter(Boolean).sort((x,y)=>x.s-y.s||x.n-y.n).map(x=>x.i);
  }
  // Ledger button in the top bar was taken out again (Mohit, 27 Nov 2026): Ledger & Outstanding opens from the
  // menu, Module Search ("ledger" / "khata" / "लेजर") or Ctrl+Alt+L.
  const allPages=()=>MENU.map(g=>({group:g.group,items:g.items.map(i=>({t:i.pt||i.t,h:i.h}))}));

  // Pages hidden from the logged-in user. Cached so the menu is right at once,
  // then re-read from lwb_user_page_access on every page.
  const ACCESS_KEY="lwbHiddenPages";
  function sessionUid(){
    try{const t=JSON.parse(localStorage.getItem("sb-qstgwhbgbznxemajtave-auth-token")||"null");return(t&&t.user&&t.user.id)||""}catch(e){return""}
  }
  function access(){
    try{const c=JSON.parse(localStorage.getItem(ACCESS_KEY)||"null");const sid=sessionUid();if(c&&Array.isArray(c.hidden)&&(!sid||c.uid===sid))return c}catch(e){}
    return null;
  }
  // Dashboard is always open for every login (Mohit 7 Dec 2026: Godown Manager had no Dashboard in the menu after an old untick).
  function hiddenPages(){const c=access();return c?c.hidden.filter(h=>h!=="dashboard.html"):[]}
  // Today's cashier (Mohit, 26 Nov 2026): the Sales Head who holds the cash box now (Cash handover, Received ✓)
  // gets the Cashier page as if Admin had ticked it (lwb_acc_duty_cashier_setup.sql, lwb_acc_on_duty()).
  // It goes away by itself when he hands the box on and the next person presses Received ✓.
  const DUTY_KEY="lwbDutyCash",DUTY_PAGES=["accounts-dashboard.html#cash","party-billing.html#cash","sales-return.html","vehicle-return.html"];
  // Assigned in the morning (Mohit, 26 Dec 2026, lwb_acc_cashier_duty_setup.sql): the assigned person has it at once, and the
  // permanent Cashier page tick of another Sales Head rests that day (rest).
  const dutyRest=()=>{try{const c=JSON.parse(localStorage.getItem(DUTY_KEY)||"null");const sid=sessionUid();return !!(c&&c.rest&&!c.on&&(!sid||c.uid===sid))}catch(e){return false}};
  function dutyInfo(){
    try{const c=JSON.parse(localStorage.getItem(DUTY_KEY)||"null");const sid=sessionUid();if(c&&c.on&&(!sid||c.uid===sid))return c}catch(e){}
    return null;
  }
  const onDuty=()=>!!dutyInfo();
  // The Cashier page tick (accounts-dashboard.html#cash) brings Vehicle Return with it (Mohit, 25 Dec 2026).
  function extraPages(){const c=access();let x=c&&Array.isArray(c.extra)?c.extra:[];
    if(dutyRest())x=x.filter(h=>h!=="accounts-dashboard.html#cash"&&h!=="party-billing.html#cash");
    if(x.includes("accounts-dashboard.html#cash"))x=x.concat(["vehicle-return.html","sales-return.html"].filter(h=>!x.includes(h)));
    try{const h=localStorage.getItem("lwbHeadSales");if(h&&h===sessionUid()&&!x.includes("sales-head.html"))x=x.concat("sales-head.html")}catch(e){}
    return onDuty()?x.concat(DUTY_PAGES.filter(h=>!x.includes(h))):x}
  // hide:1 pages (Cashbook) are never listed in the menu, search or dashboard; they open only
  // from their own private link. menuFor still has them, so Manage Users can tick them.
  // 🙈 Payment hide (Mohit, 7 Dec 2026, lwb_pay_hide_setup.sql): one secret Admin switch (code word in Module Search +
  // owner's WhatsApp OTP, pay-hide.html). While ON nobody (Admin too) sees any payment / accounting page or number;
  // the database refuses those calls too (lwb_pay_hide_blocks). The ON / OFF is cached here so the menu is right at once,
  // then read again on every page (payHideCheck); <html class="pay-hidden"> lets pages / CSS drop money parts.
  const PAY_KEY="lwbPayHide";
  const PAY_PAGES=["finance.html","accounts-dashboard.html","party-billing.html","accounts-books.html","bank-statement.html","bank-payments.html",
    "reconciliation.html","driver-collections.html","vehicle-return.html","sales-head.html","money-overview.html","accounts-invoice.html","tally-check.html","party-mapping.html","cashbook.html",
    "owner-control.html","party-ledger.html","payment-collection.html","sales-return.html","accounts-reset.html","daily-report.html","whatsapp-reports.html","stts-ledger.html"];
  // While ON the word "Accounts" is not shown anywhere (Mohit 7 Dec 2026): the group left (bills, documents) is
  // "Bills & Documents", and the Accounts / Cashier login shows as "Office".
  const PAY_GROUP="Bills & Documents";
  const payGroup=g=>payHidden()&&g==="Accounts"?PAY_GROUP:g;
  const payRoleName=r=>payHidden()&&["accounts","cashier"].includes(String(r||"").toLowerCase())?"Office":"";
  // A tap opens the next page (Mohit, 1 Jan 2027: Accounts opened Login, then the Dashboard). On an iPhone every call still
  // running on the old page then fails at once, and the old page took that as "not logged in" / "no access" and sent the
  // user to Login or the Dashboard instead of the page tapped. While a page is leaving, a cut-off call is not answered;
  // if the page is still here after 8 s (the next page did not open), the error is given as usual.
  if(window.fetch&&!window.__lwbLeaveFetch){window.__lwbLeaveFetch=1;const f9=window.fetch;let gone=0;
    const go=()=>{gone=Date.now()},left=()=>gone?8000-(Date.now()-gone):0;
    if(window.navigation&&navigation.addEventListener)navigation.addEventListener("navigate",e=>{if(!e.hashChange&&!(e.destination&&e.destination.sameDocument)&&e.downloadRequest==null)go()});
    addEventListener("beforeunload",go);addEventListener("pagehide",go);addEventListener("pageshow",()=>{gone=0});
    addEventListener("click",e=>{const a=!e.defaultPrevented&&e.target&&e.target.closest&&e.target.closest("a[href]");
      if(a&&!a.target&&!a.hasAttribute("download")&&/^https?:$/.test(a.protocol)&&a.href.split("#")[0]!==location.href.split("#")[0])go()});
    window.fetch=function(){return f9.apply(this,arguments).catch(async e=>{
      if(e&&e.name!=="AbortError"){await new Promise(r=>setTimeout(r,0));const w=left();if(w>0)await new Promise(r=>setTimeout(r,w))}
      throw e})}}
  function payHidden(){try{return localStorage.getItem(PAY_KEY)==="1"}catch(e){return false}}
  const payPage=h=>PAY_PAGES.includes(String(h||"").split(/[?#]/)[0]);
  // A page left open when the switch goes ON: the first refused call (hint lwb_ph) reloads it at once, so it closes
  // before any error shows; payHideCheck also re-reads the switch every 30 s.
  if(window.fetch&&!window.__lwbPhFetch){window.__lwbPhFetch=1;const f0=window.fetch;
    window.fetch=function(){const u=String((arguments[0]&&arguments[0].url)||arguments[0]||"");return f0.apply(this,arguments).then(r=>{
      if(r.status===404&&/supabase\.co\/rest\//.test(u)&&!payHidden())r.clone().text().then(t=>{if(/"hint"\s*:\s*"lwb_ph"/.test(t)){try{localStorage.setItem(PAY_KEY,"1")}catch(e){}location.reload()}}).catch(()=>{});
      return r})}}
  // Gate tablet: a call refused because the login is locked or over goes back to the lock screen at once.
  if(window.fetch&&tabOn()&&!window.__lwbTabFetch){window.__lwbTabFetch=1;const f2=window.fetch;
    window.fetch=function(){return f2.apply(this,arguments).then(r=>{
      if(r.status===403&&window.__lwbTabletCheck)r.clone().text().then(t=>{if(/"hint"\s*:\s*"lwb_gate_tablet"/.test(t))window.__lwbTabletCheck()}).catch(()=>{});
      return r})}}
  // Punch login: a call refused with hint lwb_punch opens the "Punch in first" screen (punchGuard). Hooked here,
  // before any Supabase client is made, because the client keeps the fetch it found when it was made.
  if(window.fetch&&!window.__lwbPunchFetch){window.__lwbPunchFetch=1;const f1=window.fetch;
    window.fetch=function(){const u=String((arguments[0]&&arguments[0].url)||arguments[0]||"");return f1.apply(this,arguments).then(r=>{
      if(r.status===403&&window.__lwbPunchRun&&/supabase\.co\/rest\//.test(u))r.clone().text().then(t=>{if(/"hint"\s*:\s*"lwb_punch"/.test(t))window.__lwbPunchRun()}).catch(()=>{});
      return r})}}
  if(payHidden()){document.documentElement.classList.add("pay-hidden");
    const st=document.createElement("style");st.textContent=".pay-hidden #billMore,.pay-hidden .c-pay,.pay-hidden .erp-cashier,.pay-hidden .lwb-cr{display:none!important}";(document.head||document.documentElement).appendChild(st)}
  function menuForMe(role){return menuFor(role,hiddenPages(),extraPages()).map(g=>({group:payGroup(g.group),so:g.so,items:g.items.filter(i=>!(i.hide===1||String(i.hide||"").split(" ").includes(role))&&!(payHidden()&&payPage(i.h)))})).filter(g=>g.items.length)}
  const herePage=()=>(location.pathname.split("/").pop()||"dashboard.html").replace(/^$/,"dashboard.html");
  const withHtml=p=>/\.html$/.test(p)?p:p+".html";
  // Role a page should treat this user as. His own role when the page is his;
  // when Admin ticked this page of another role for him, that page's role.
  function pageRole(role,page){
    page=withHtml(page||herePage());
    if(role!=="admin"&&page==="live-tracking.html")return role;
    if(page==="vehicle-gps.html")return role;
    const items=MENU.flatMap(g=>g.items).filter(i=>i.h.split("#")[0]===page);
    if(!items.length||items.some(i=>allowed(i,role)))return role;
    const ex=extraPages();if(!ex.some(h=>h.split("#")[0]===page))return role;
    // the ticked page itself decides (party-billing.html#cash = Cashier, party-billing.html = Accounts)
    const rs=(items.find(i=>ex.includes(i.h))||items[0]).r.split(" ");return rs.find(r=>r!=="admin")||rs[0];
  }
  // Same, but re-reads the ticks first when the cached ones do not open this page.
  async function pageRoleFresh(role,page){
    if(String(role||"").toLowerCase()==="manager"){await refreshAccess(role);return pageRole(role,page)}  // cash box may have moved
    const r=pageRole(role,page);if(r!==role)return r;
    await refreshAccess();return pageRole(role,page);
  }
  function esc(v){return String(v==null?"":v).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}

  // Phone: "Add to Home screen" opens the ERP like an app.
  function appMeta(){
    // Service worker: needed for "Install app" and the Android app; it caches nothing.
    if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
    if(document.querySelector('link[rel="manifest"]'))return;
    const add=(tag,attrs)=>{const n=document.createElement(tag);for(const k in attrs)n.setAttribute(k,attrs[k]);document.head.appendChild(n)};
    add("link",{rel:"manifest",href:"manifest.webmanifest"});
    add("meta",{name:"theme-color",content:"#102947"});
    add("link",{rel:"apple-touch-icon",href:"app-icon-192.png"});
    add("meta",{name:"apple-mobile-web-app-capable",content:"yes"});
  }

  const DIAL_ROLES=["admin","manager","accounts","sales","warehouse","cashier","transport"];
  const DRV_OFF=["tasks.html","complaint-box.html"];
  const GM_OFF=["goods-inward.html","warehouse-orders.html","sales-return.html","tax-invoice.html","fleet-master.html","fixed-assets.html"];
  // Older pages (data-auto) stay on "Loading…" (erp-shell.css) until the top bar and menu are in place,
  // so the plain old-looking page never flashes first after a refresh (Mohit, 24 Nov 2026).
  const READY=()=>document.documentElement.classList.add("erp-ready");
  setTimeout(READY,8000);
  function mount(opts){try{return mountPage(opts)}finally{READY()}}
  function mountPage(opts){
    appMeta();
    const role=String(opts.role||"").toLowerCase();
    // Gate tablet: a small bar (Home, name, Hand over, Lock) in place of the ERP menu, bells and search.
    if(tabOn()){const s=document.createElement("script");s.src="gate-tablet.js?v=20261229t";s.onload=()=>window.LWBTablet.mount(opts);document.head.appendChild(s);punchGuard(role);return {menu:[]}}
    if(role==="viha"){location.replace("viha.html");return {menu:[]}}   // Viha login: only its own page (the database refuses the rest)
    const page=(location.pathname.split("/").pop()||"dashboard.html").replace(/^$/,"dashboard.html");
    if(blocked(role,page,hiddenPages()))return {menu:[]};
    if(role&&payHidden()&&payPage(page)){payClosed();payHideCheck(role,null);return {menu:[]}}
    // Godown Manager: loading, stock, returns and purchase photos only (Mohit, 18 Nov 2026). Sales pages
    // (PO / Sales list, slips, sales return, tax invoice) and Masters do not open, unless Admin ticked the page.
    // Godown Manager works only on what is assigned: no brand (company) chips, no brand filter.
    if(role==="warehouse"){try{localStorage.removeItem("lwbBrand")}catch(e){}if(!document.getElementById("gmNoBrand")){const st=document.createElement("style");st.id="gmNoBrand";st.textContent=".lwb-brands{display:none!important}";document.head.appendChild(st)}}
    if(role==="warehouse"&&GM_OFF.includes(page)&&!extraPages().some(h=>h.split("#")[0]===page)){location.replace("dashboard.html");return {menu:[]}}
    if(role==="driver"&&DRV_OFF.includes(page)&&!extraPages().includes(page)){location.replace("driver-trip.html");return {menu:[]}}
    let groups=menuForMe(role);
    let current=null,currentGroup="";
    // Exact link (with #tab) first, so my-sales.html and my-sales.html#orders each light their own item.
    const here=page+(location.hash||"");
    MENU.forEach(g=>g.items.forEach(i=>{if(!current&&allowed(i,role)&&i.h===here){current=i;currentGroup=g.group}}));
    MENU.forEach(g=>g.items.forEach(i=>{if(!current&&allowed(i,role)&&i.h.split("#")[0]===page&&!i.h.includes("#")){current=i;currentGroup=g.group}}));
    MENU.forEach(g=>g.items.forEach(i=>{if(!current&&allowed(i,role)&&i.h.split("#")[0]===page){current=i;currentGroup=g.group}}));
    const title=opts.title||(current&&current.t)||document.title.split("|")[0].trim();
    const group=payGroup(opts.group!=null?opts.group:currentGroup);

    document.body.classList.add("erp", "erp-compact");
    document.body.dataset.erpPage = page.replace(/\.html$/, "");
    const top=document.createElement("div");
    top.className="erp-top";
    top.innerHTML=
      '<button class="erp-burger" type="button" aria-label="Menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>'+
      '<div class="erp-crumb" aria-label="Breadcrumb">'+(group?'<a class="mid" href="dashboard.html" style="text-decoration:none">'+esc(group)+'</a><span>/</span>':'')+'<b>'+esc(title)+'</b></div>'+
      '<div class="erp-search"><input type="search" placeholder="Module Search" aria-label="Module Search">'+
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><div class="erp-results"></div></div>'+
      '<div class="erp-user">'+(role==="admin"&&!vaOn()?'<button class="erp-va-btn" type="button" aria-label="View as user" title="View as user: see the site as any staff login (view only)">👁<span>View as</span></button>':'')+'<button class="erp-keys-btn" type="button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">'+svg("keyboard")+'</button><div class="who"><b>'+esc(opts.name||"User")+'</b><small>'+esc((payRoleName(role)||role).toUpperCase())+'</small></div>'+
      '<div class="erp-avatar">'+esc((opts.name||"U").trim().charAt(0).toUpperCase())+'</div>'+
      '<button class="erp-logout" type="button" title="Logout" aria-label="Logout"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Logout</span></button></div>';

    const side=document.createElement("aside");
    side.className="erp-side";
    const OPEN_KEY="erpSideGroup";
    const isActive=i=>!!current&&(i.h===current.h||String(current.par||"").split(" ").includes(i.h));
    function drawSide(){
      let html='<div class="erp-brand"><span class="erp-mark" aria-hidden="true">lwb</span><div><b>LUXURY WRIST BRAND</b><small>BUSINESS ERP</small></div></div>'+
        '<div class="erp-menu-find"><input type="search" aria-label="Find a page" placeholder="Find a page…"></div><p class="erp-menu-empty" hidden>No page found</p>';
      const link=(i,g)=>'<a class="erp-link'+(i.top?' erp-side-top':'')+(isActive(i)?' active':'')+'" href="'+esc(i.h)+'" data-k="'+esc((i.t+" "+g.group+" "+(i.pt||"")+" "+(i.k||"")+" "+(i.a||"")).toLowerCase())+'">'+svg(i.i)+'<span>'+esc(i.t)+'</span></a>';
      const secs=groups.filter(g=>!g.so&&g.group);
      // Which group is open: the open page's group, else the one opened last, else the first.
      let open=(secs.find(g=>g.items.some(isActive))||{}).group;
      if(!open){try{open=localStorage.getItem(OPEN_KEY)||""}catch(e){}}
      if(!secs.some(g=>g.group===open))open=secs.length===1?secs[0].group:"";
      groups.forEach(g=>{
        if(g.so)return;
        if(!g.group){html+=g.items.map(i=>link(i,g)).join("");return}
        const on=g.group===open,id="erp-sec-"+g.group.toLowerCase().replace(/[^a-z]+/g,"-");
        html+='<div class="erp-sec'+(on?' open':'')+'" data-g="'+esc(g.group)+'">'+
          '<button type="button" class="erp-group" aria-expanded="'+on+'" aria-controls="'+id+'">'+svg(GROUP_ICON[g.group]||"note")+
          '<span>'+esc(g.group)+'</span><svg class="erp-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>'+
          '<div class="erp-sec-body" id="'+id+'">'+g.items.map(i=>link(i,g)).join("")+'</div></div>';
      });
      // Phone: Logout sits at the end of the side menu, the top bar keeps only the daily icons (Mohit, 27 Nov 2026).
      html+='<button type="button" class="erp-side-logout"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Logout</span></button>';
      side.innerHTML=html;
    }
    drawSide();
    side.setAttribute("aria-label", "Main menu");
    // Approvals, Tasks, Complaint Box (Mohit, 16 Nov 2026): small icons in the top bar on a computer; on a phone
    // the top bar has no room, so they stay at the top of the side menu.
    function drawQuick(){
      const user=top.querySelector(".erp-user");let q=user.querySelector(".erp-quick");
      if(!q){q=document.createElement("div");q.className="erp-quick";user.prepend(q)}
      q.innerHTML=groups.filter(g=>!g.so).flatMap(g=>g.items).filter(i=>i.top).map(i=>
        '<a class="erp-quick-btn'+(isActive(i)?' active':'')+'" href="'+esc(i.h)+'" title="'+esc(i.t)+'" aria-label="'+esc(i.t)+'">'+svg(i.i)+'</a>').join("");
      // 📞 Dial Book button (Mohit, 27 Nov 2026): on every page, computer and phone.
      let db=user.querySelector(".erp-dial-btn");
      if(DIAL_ROLES.includes(role)){
        if(!db){db=document.createElement("a");db.className="erp-dial-btn";db.href="dial-book.html";db.title="Dial Book";db.setAttribute("aria-label","Dial Book");
          db.innerHTML=svg("phone")+"<span>Dial</span>";user.prepend(db)}
        db.classList.toggle("active",page==="dial-book.html");
      }else db?.remove();
      // WhatsApp share button (Mohit, 6 Dec 2026): any message / my location / this page link to anyone (wa-share.js).
      if(!user.querySelector(".erp-wa-btn")){
        const wb=document.createElement("button");wb.type="button";wb.className="erp-dial-btn erp-wa-btn";wb.title="Share on WhatsApp";wb.setAttribute("aria-label","Share on WhatsApp");
        wb.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 10c.5 2 2 3.5 4 4l1.2-1.2 2 .9c-.3 1.2-1.3 1.8-2.4 1.6A7 7 0 0 1 8.4 9.8c-.2-1.1.4-2.1 1.6-2.4l.9 2z"/></svg><span>Share</span>';
        wb.onclick=async()=>{
          try{if(!window.LWBShare)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="wa-share.js?v=20261207a";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});window.LWBShare.open({})}
          catch(e){location.href="https://wa.me/"}
        };
        if(db&&db.isConnected)db.after(wb);else user.prepend(wb);
      }
    }
    side.addEventListener("click", e => {
      const b=e.target.closest(".erp-group");if(!b)return;
      const sec=b.parentElement,on=!sec.classList.contains("open");
      side.querySelectorAll(".erp-sec.open").forEach(x=>{x.classList.remove("open");x.querySelector(".erp-group").setAttribute("aria-expanded","false")});
      sec.classList.toggle("open",on);b.setAttribute("aria-expanded",String(on));
      try{localStorage.setItem(OPEN_KEY,on?sec.dataset.g:"")}catch(err){}
      if(on)requestAnimationFrame(()=>sec.scrollIntoView({block:"nearest"}));
    });
    side.addEventListener("input", e => {
      if(!e.target.matches(".erp-menu-find input")) return;
      const q=e.target.value.trim().toLowerCase(),words=searchWords(q);
      const links=[...side.querySelectorAll(".erp-link")];
      links.forEach(a => {const k=a.dataset.k||a.textContent.toLowerCase();a.hidden=!!q&&!words.every(w=>k.includes(w));a.classList.remove("kb")});
      // While finding, every group with a match is shown open; clearing the box brings back the open / closed groups.
      side.classList.toggle("finding",!!q);
      side.querySelectorAll(".erp-sec").forEach(sec => {sec.hidden=!!q&&![...sec.querySelectorAll(".erp-link")].some(a=>!a.hidden)});
      // Like Module Search: the first match is picked, ↑ / ↓ move, Enter opens (Mohit, 7 Nov 2026).
      const best=q&&findModules(flat,q)[0],first=q&&(links.find(a=>!a.hidden&&best&&a.getAttribute("href")===best.h)||links.find(a=>!a.hidden));if(first)first.classList.add("kb");
      side.querySelector(".erp-menu-empty").hidden=links.some(a => !a.hidden);
    });
    side.addEventListener("keydown", e => {
      if(!e.target.matches(".erp-menu-find input")) return;
      const vis=[...side.querySelectorAll(".erp-link")].filter(a=>!a.hidden&&a.offsetParent);
      let i=vis.findIndex(a=>a.classList.contains("kb"));
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        if(!vis.length)return;e.preventDefault();
        i=i<0?(e.key==="ArrowDown"?0:vis.length-1):(i+(e.key==="ArrowDown"?1:vis.length-1))%vis.length;
        vis.forEach((a,n)=>a.classList.toggle("kb",n===i));vis[i].scrollIntoView({block:"nearest"});
      }else if(e.key==="Enter"&&e.target.value.trim()&&vis.length){e.preventDefault();location.href=(vis[i<0?0:i]).getAttribute("href")}
      else if(e.key==="Escape"&&e.target.value){e.preventDefault();e.stopPropagation();e.target.value="";e.target.dispatchEvent(new Event("input",{bubbles:true}))}
    });
    const shade=document.createElement("div");shade.className="erp-shade";
    document.body.prepend(top,side,shade);
    drawQuick();
    corp(top,side,groups,isActive,role,page,title,group,opts);

    const narrow=()=>window.matchMedia("(max-width:980px)").matches;
    let closed=false;
    try{closed=localStorage.getItem("erpSideClosed")==="1"}catch(e){}
    if(closed&&!narrow())document.body.classList.add("side-closed");
    top.querySelector(".erp-burger").onclick=()=>{
      if(narrow()&&TILE_ROLES.includes(role)&&!document.body.classList.contains("side-open")){gmTiles(role,page);return}
      if(narrow()){const on=document.body.classList.toggle("side-open");top.querySelector(".erp-burger").setAttribute("aria-expanded",String(on));document.querySelector(".erp-bnav a.menu")?.setAttribute("aria-expanded",String(on));if(on)side.querySelector("input").focus();return}
      const c=document.body.classList.toggle("side-closed");
      try{localStorage.setItem("erpSideClosed",c?"1":"0")}catch(e){}
    };
    function closeSide(){
      document.body.classList.remove("side-open");
      top.querySelector(".erp-burger").setAttribute("aria-expanded","false");
      document.querySelector(".erp-bnav a.menu")?.setAttribute("aria-expanded","false");
    }
    matchMedia("(max-width:980px)").addEventListener("change",closeSide);
    top.querySelector(".erp-burger").setAttribute("aria-expanded","false");
    shade.onclick=closeSide;
    document.addEventListener("keydown",e=>{if(e.key==="Escape" && document.body.classList.contains("side-open")){closeSide();top.querySelector(".erp-burger").focus()}});
    side.addEventListener("click",e=>{if(e.target.closest("a"))closeSide()});
    // Auto hide (Mohit, 16 Nov 2026): an open side menu hides by itself 12 seconds after it was opened,
    // counted again from when the mouse leaves it / you stop typing in it. ☰ opens it again.
    const AUTO_HIDE_MS=12000;let hideT=0;
    const sideOpen=()=>narrow()?document.body.classList.contains("side-open"):!document.body.classList.contains("side-closed");
    const inSide=()=>side.matches(":hover")||side.contains(document.activeElement);
    const armHide=()=>{clearTimeout(hideT);if(!sideOpen())return;hideT=setTimeout(()=>{
      if(!sideOpen())return;if(inSide()){armHide();return}
      if(narrow())closeSide();else{document.body.classList.add("side-closed");try{localStorage.setItem("erpSideClosed","1")}catch(e){}}
    },AUTO_HIDE_MS)};
    top.querySelector(".erp-burger").addEventListener("click",armHide);
    side.addEventListener("mouseleave",armHide);side.addEventListener("focusout",armHide);side.addEventListener("input",armHide);
    armHide();
    // 👁 View as (Mohit, 16 Dec 2026): one tap from any page's top bar for Admin (was only in Manage Users).
    const vaBtn=top.querySelector(".erp-va-btn");
    if(vaBtn){
      vaBtn.onclick=()=>openViewAs();
      // "⇄ Switch" on the purple strip comes back here with this flag: open the picker again.
      try{if(sessionStorage.getItem("lwbVaPick")){sessionStorage.removeItem("lwbVaPick");setTimeout(openViewAs,300)}}catch(e){}
    }
    top.querySelector(".erp-keys-btn").onclick=()=>{if(window.LWBKeys&&LWBKeys.help)LWBKeys.help();else location.href="keyboard-shortcuts.html"};
    top.querySelector(".erp-logout").onclick=opts.onLogout||(()=>{location.href="login.html"});
    side.addEventListener("click",e=>{if(e.target.closest(".erp-side-logout"))top.querySelector(".erp-logout").click()});
    mountedRole=role||"";
    // Login & Security is an item in the M menu now (slimTop), the avatar opens that menu.

    // Module search: type, then click or press Enter.
    const input=top.querySelector(".erp-search input"),box=top.querySelector(".erp-results");
    let flat=groups.flatMap(g=>g.items.map(i=>({...i,g:g.group})));
    let hits=[],pos=0;
    function show(){
      const q=input.value.toLowerCase().trim();
      hits=q?findModules(flat,q):[];
      pos=0;
      box.innerHTML=hits.map((i,n)=>'<a href="'+esc(i.h)+'"'+(n===0?' class="active"':'')+'>'+esc(i.t)+'<small>'+esc(i.g||"Home")+'</small></a>').join("")||(q?'<a>No module found</a>':"");
      box.classList.toggle("open",!!q);
    }
    input.addEventListener("input",show);
    input.addEventListener("keydown",e=>{
      if(e.key==="Enter"&&hits[pos]){location.href=hits[pos].h}
      // Cashbook code word (e.g. 401): no module has that name, so it opens the Cashbook with the code;
      // the database checks the code (lwb_cashbook_ok), a wrong one shows nothing.
      // Admin: the Payment hide code word is checked first (lwb_pay_hide_word_ok); it opens pay-hide.html.
      else if(e.key==="Enter"&&/^[A-Za-z0-9_-]{3,64}$/.test(input.value.trim())){
        const w=input.value.trim();e.preventDefault();
        payWordOpen(role,w).then(ok=>{if(!ok)location.href="cashbook.html#k="+w});
      }
      if(e.key==="Escape"){input.value="";show()}
      if((e.key==="ArrowDown"||e.key==="ArrowUp")&&hits.length){
        e.preventDefault();pos=(pos+(e.key==="ArrowDown"?1:hits.length-1))%hits.length;
        [...box.children].forEach((a,n)=>a.classList.toggle("active",n===pos));
      }
    });
    document.addEventListener("click",e=>{if(!e.target.closest(".erp-search"))box.classList.remove("open")});
    if(role!=="driver")bottomNav(page,role);
    pageTabs(page,role);
    // Driver keeps its own bottom menu. Keyboard handling applies to every role.
    watchKeyboard();
    // Inline success messages already confirm saves; avoid a second toast for the same event.
    compactTables();fitTop(top);
    if(role){if(!stayLoggedIn(role))idleLogout();otpGuard();punchGuard(role);payHideCheck(role,top);}
    bell(top,role);
    brandTop(top,role);
    dateTop(top,role);
    slimTop(top,role,page,opts);
    const access=()=>refreshAccess(role).then(changed=>{
      if(!changed)return;
      if(blocked(role,page,hiddenPages()))return;
      groups=menuForMe(role);flat=groups.flatMap(g=>g.items.map(i=>({...i,g:g.group})));drawSide();drawQuick();corp(top,side,groups,isActive,role,page,title,group,opts);
      if(role!=="driver")bottomNav(page,role);
      pageTabs(page,role);
      document.dispatchEvent(new CustomEvent("erp:access"));
    });
    access();document.addEventListener("erp:duty",access);   // assigned / changed as today's cashier while this page is open
    return {menu:groups};
  }

  // Page tabs (Mohit, 4 Nov 2026): pages merged into one menu item show a tab row on top,
  // only with the pages this login may open.
  const PAGE_TABS=[
    [["Driver Returns","driver-returns.html"],["Sales Return","sales-return.html"],["Credit Note","credit-note.html"]],
    [["Sales Tracking","sales-tracking.html"],["Party Buying","party-buying.html"]],
    [["Stock","inventory.html"],["Transit","stock-transit.html"],["Damage","damage-register.html"],["Transfer","stock-transfer.html"],["Audit","stock-audit.html"],["Opening","opening-stock.html"]]
  ];
  function pageTabs(page,role){
    document.querySelector(".erp-ptabs")?.remove();
    const set=PAGE_TABS.find(t=>t.some(x=>x[1]===page));if(!set)return;
    const permitted=new Set(menuFor(role,hiddenPages(),extraPages()).flatMap(g=>g.items.map(i=>i.h.split("#")[0])));
    const tabs=set.filter(x=>permitted.has(x[1])||x[1]===page);if(tabs.length<2)return;
    const root=document.querySelector(".erp-main");if(!root)return;
    const nav=document.createElement("nav");nav.className="erp-ptabs";nav.setAttribute("aria-label","Pages");
    nav.innerHTML=tabs.map(([t,h])=>'<a href="'+h+'"'+(h===page?' class="on" aria-current="page"':"")+">"+esc(t)+"</a>").join("");
    root.prepend(nav);
  }


  /* Corporate look (Mohit, 17 Dec 2026: "professional, corporate, like a big bank / MNC site, green + gold").
     Computer: thin strip on top (live, date, help, A- / A / A+, high contrast), logo + big search + New PO in
     the top bar, and one menu bar under it whose groups open a wide drop-down panel (the side menu is not
     used there). Breadcrumb at the top of every page. Phone: side menu with your name and A- / A / A+ on top,
     bottom bar with Home, two daily pages, New PO and Menu. Only the look changes: same pages, same rights. */
  const FS_KEY="lwbFs",HC_KEY="lwbHc",FS=[0.92,1,1.1];
  function fsSet(n){n=Math.max(0,Math.min(2,n|0));try{localStorage.setItem(FS_KEY,String(n))}catch(e){}
    document.documentElement.style.setProperty("--erp-zoom",FS[n]);if(window.LWBFit&&LWBFit.sync)LWBFit.sync();document.querySelectorAll("[data-fs]").forEach(b=>b.classList.toggle("on",Number(b.dataset.fs)===n))}
  function fsGet(){let n=1;try{n=Number(localStorage.getItem(FS_KEY)??1)}catch(e){}return Number.isFinite(n)?n:1}
  function hcSet(on){document.body.classList.toggle("erp-hc",!!on);try{localStorage.setItem(HC_KEY,on?"1":"0")}catch(e){}document.querySelectorAll(".erp-hc-btn").forEach(b=>b.setAttribute("aria-pressed",String(!!on)))}
  function corp(top,side,groups,isActive,role,page,title,group,opts){
    if(!document.getElementById("lwbCorpCss")){const l=document.createElement("link");l.id="lwbCorpCss";l.rel="stylesheet";l.href="lwb-corporate.css?v=20261230p";document.head.appendChild(l)}
    document.body.classList.add("erp-corp","lwph");
    // Phone app look (18 Dec 2026): the media attribute means a computer never applies this file.
    document.body.dataset.laRole=role||"";
    if(!document.getElementById("lwbAppCss")){const l=document.createElement("link");l.id="lwbAppCss";l.rel="stylesheet";l.media="(max-width:760px)";l.href="lwb-app.css?v=20261229kb";document.head.appendChild(l);
      const sc=document.createElement("script");sc.src="lwb-app.js?v=20261230p";sc.defer=true;document.head.appendChild(sc)}
    // Premium look (Mohit, 18 Dec 2026): emerald + gold header and the Dashboard premium home, computer only.
    if(!document.getElementById("lwbPremCss")){const l=document.createElement("link");l.id="lwbPremCss";l.rel="stylesheet";l.media="(min-width:761px)";l.href="lwb-premium.css?v=20261218lx";document.head.appendChild(l);
      // Live site serves the page as /dashboard (no .html), so match both.
      if(/^dashboard(\.html)?$/.test(String(page||""))||document.getElementById("dashboard")){const sc=document.createElement("script");sc.src="lwb-home.js?v=20261230r";sc.defer=true;document.head.appendChild(sc)}}
    // Figma premium theme (Mohit, 19 Dec 2026): one look on every page, computer + phone.
    if(!document.getElementById("lwbFigmaCss")){const l=document.createElement("link");l.id="lwbFigmaCss";l.rel="stylesheet";l.href="lwb-figma.css?v=20261222white";document.head.appendChild(l)}
    // One screen-only layer after the shell, app and desktop base styles.
    if(!document.getElementById("lwbNeonCss")){
      const theme=document.createElement("link");
      theme.id="lwbNeonCss";theme.rel="stylesheet";theme.media="screen";
      theme.href="lwb-neon.css?v=20261230t";document.head.appendChild(theme);
      // Button motion (Mohit, 23 Dec 2026): press, ripple, sliding tabs, busy light, tick when saved.
      const motion=document.createElement("link");motion.id="lwbMotionCss";motion.rel="stylesheet";motion.href="lwb-motion.css?v=20261223bm";document.head.appendChild(motion);
      const mjs=document.createElement("script");mjs.src="lwb-motion.js?v=20261229kb";mjs.defer=true;document.head.appendChild(mjs);
      // Spacing 8 / 16 / 24 and 48 px touch buttons (Mohit, 30 Dec 2026): after every look sheet.
      const space=document.createElement("link");space.id="lwbSpaceCss";space.rel="stylesheet";space.href="lwb-space.css?v=20261230a";document.head.appendChild(space);
      // One look for every table (Mohit, 30 Dec 2026): grey headings, thin row lines, numbers right, status dot, ⋯ menu.
      const tb=document.createElement("link");tb.id="lwbTablesCss";tb.rel="stylesheet";tb.href="lwb-tables.css?v=20261230w";document.head.appendChild(tb);
      const tj=document.createElement("script");tj.src="lwb-tables.js?v=20261230t";tj.defer=true;document.head.appendChild(tj);
      // Line icons in place of emoji, module by module (Mohit, 30 Dec 2026); the text of the page is not changed.
      const ij=document.createElement("script");ij.src="lwb-icons.js?v=20261230w";ij.defer=true;document.head.appendChild(ij);
      // Phone design (Mohit, 30 Dec 2026): stats card, filter button, tap / swipe rows, Select, New PO sheet. Rules: docs/page-design.md.
      const ph=document.createElement("link");ph.id="lwbPhoneCss";ph.rel="stylesheet";ph.media="(max-width:760px)";ph.href="lwb-phone.css?v=20261230w";document.head.appendChild(ph);
      const pj=document.createElement("script");pj.src="lwb-phone.js?v=20261230w";pj.defer=true;document.head.appendChild(pj);
    }
    const can=h=>groups.some(g=>g.items.some(i=>i.h.split("#")[0]===h));
    const fsBtns='<span class="erp-fs" role="group" aria-label="Text size">'+["A-","A","A+"].map((t,n)=>'<button type="button" data-fs="'+n+'" aria-label="Text size '+t+'">'+t+"</button>").join("")+"</span>";
    // 1. Strip on top (computer)
    let util=document.querySelector(".erp-util");
    if(!util){util=document.createElement("div");util.className="erp-util";document.body.prepend(util)}
    const now=new Date(),day=now.toLocaleDateString("en-IN",{weekday:"short",day:"2-digit",month:"short",year:"numeric",timeZone:"Asia/Kolkata"});
    util.innerHTML='<span class="erp-ulive"><i></i>System live</span><span class="sep"></span><span class="erp-util-day">'+esc(day)+'</span><span class="grow"></span>'+
      '<a href="keyboard-shortcuts.html">'+svg("keyboard")+'Shortcuts</a><span class="sep"></span>'+
      (can("whatsapp-reports.html")?'<a href="whatsapp-reports.html">'+svg("chat")+'WhatsApp Reports</a><span class="sep"></span>':"")+
      (can("complaint-box.html")?'<a href="complaint-box.html">'+svg("megaphone")+'Help &amp; Complaints</a><span class="sep"></span>':"")+
      fsBtns+'<button type="button" class="erp-hc-btn" aria-pressed="false" title="High contrast" aria-label="High contrast"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg></button>';
    // 2. Logo + New PO in the top bar
    if(!top.querySelector(".erp-tlogo")){
      const lg=document.createElement("a");lg.className="erp-tlogo";lg.href="dashboard.html";lg.setAttribute("aria-label","Dashboard");
      lg.innerHTML='<span class="erp-mark" aria-hidden="true">lwb</span><span><b>LUXURY WRIST BRAND</b><small>BUSINESS ERP</small></span>';
      top.querySelector(".erp-burger").after(lg);
    }
    const si=top.querySelector(".erp-search input");if(si){si.placeholder="Search any page or module…  (Ctrl K)";si.setAttribute("aria-label","Search any page or module")}
    // Ctrl K search (Mohit, 17 Dec 2026): party name -> New order / Receive payment / Ledger, recent orders, pages.
    // A tap / click on the top-bar search opens it too; a word that matches nothing goes on as before (Cashbook code).
    const ck=()=>{if(!window.LWBCmdK)return;LWBCmdK.mount({items:groups.flatMap(g=>g.items.map(i=>({...i,g:g.group}))),role,can,find:findModules,
      onWord:w=>payWordOpen(role,w).then(ok=>{if(!ok)location.href="cashbook.html#k="+w})})};
    if(window.LWBCmdK)ck();
    else if(!document.querySelector('script[src*="erp-cmdk.js"]')){const s=document.createElement("script");s.src="erp-cmdk.js?v=20261231dv";s.onload=ck;document.head.appendChild(s)}
    else document.querySelector('script[src*="erp-cmdk.js"]').addEventListener("load",ck);
    if(si&&!si.dataset.ck){si.dataset.ck="1";si.readOnly=false;
      const pop=e=>{if(!window.LWBCmdK)return;e.preventDefault();const v=si.value;si.value="";si.blur();top.querySelector(".erp-results")?.classList.remove("open");LWBCmdK.open(v)};
      si.addEventListener("mousedown",pop);si.addEventListener("focus",pop);
      if(role!=="driver")si.placeholder="Search party, order or page…  (Ctrl K)";}
    const user=top.querySelector(".erp-user");
    // Phone: one search button in the top bar (party, order, page), same search as Ctrl K.
    if(role!=="driver"&&!top.querySelector(".lp-find")){const fb=document.createElement("button");fb.type="button";fb.className="lp-find";fb.setAttribute("aria-label","Search party, order or page");
      fb.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';fb.onclick=()=>window.LWBCmdK&&LWBCmdK.open("");user.before(fb)}
    let np=top.querySelector(".erp-newpo");
    if(can("order-entry.html")&&role!=="driver"){
      if(!np){np=document.createElement("a");np.className="erp-newpo";np.href="order-entry.html";np.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg><span>New PO</span>';user.querySelector(".who")?.before(np)}
    }else np?.remove();
    // 3. Menu bar + wide drop-down (computer)
    let nav=document.querySelector(".erp-hnav");
    if(!nav){nav=document.createElement("nav");nav.className="erp-hnav";nav.setAttribute("aria-label","Main menu");top.after(nav)}
    const secs=groups.filter(g=>!g.so);
    const loose=secs.filter(g=>!g.group).flatMap(g=>g.items).filter(i=>!i.top||i.h==="dashboard.html");
    const tabs=[];
    loose.filter(i=>i.h==="dashboard.html").forEach(i=>tabs.push({t:"Dashboard",i:"home",h:i.h,on:isActive(i)}));
    secs.filter(g=>g.group&&g.group!=="View only").forEach(g=>tabs.push({t:g.group,i:GROUP_ICON[g.group]||"note",g,on:g.items.some(isActive)}));
    const vo=secs.find(g=>g.group==="View only");if(vo)tabs.push({t:"View only",i:"note",g:vo,on:vo.items.some(isActive)});
    loose.filter(i=>i.h!=="dashboard.html").forEach(i=>tabs.push({t:i.t,i:i.i,h:i.h,on:isActive(i)}));
    const quick=secs.flatMap(g=>g.items).filter(i=>i.top&&i.h!=="dashboard.html");
    nav.innerHTML='<div class="erp-hnav-w">'+tabs.map((t,n)=>t.g?
      '<button type="button" class="erp-hn'+(t.on?" on":"")+'" data-n="'+n+'" aria-expanded="false" aria-haspopup="true">'+svg(t.i)+"<span>"+esc(t.t)+'</span><svg class="cv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></button>':
      '<a class="erp-hn'+(t.on?" on":"")+'" href="'+esc(t.h)+'">'+svg(t.i)+"<span>"+esc(t.t)+"</span></a>").join("")+
      '<span class="grow"></span>'+quick.map(i=>'<a class="erp-hq'+(isActive(i)?" on":"")+'" href="'+esc(i.h)+'">'+svg(i.i)+"<span>"+esc(i.t)+"</span></a>").join("")+
      '</div><div class="erp-mega" hidden></div>';
    const mega=nav.querySelector(".erp-mega");
    const closeMega=()=>{mega.hidden=true;nav.querySelectorAll("button.erp-hn").forEach(b=>{b.classList.remove("open");b.setAttribute("aria-expanded","false")});document.body.classList.remove("erp-mega-open")};
    const openMega=b=>{
      const t=tabs[Number(b.dataset.n)];if(!t||!t.g)return;
      const items=t.g.items,cols=items.length>12?4:items.length>6?3:items.length>3?2:1;
      const per=Math.ceil(items.length/cols),parts=[];for(let c=0;c<cols;c++)parts.push(items.slice(c*per,c*per+per));
      mega.innerHTML='<div class="erp-mega-w" style="--cols:'+cols+'"><div class="erp-mega-h">'+svg(t.i)+"<b>"+esc(t.t)+"</b><small>"+items.length+" pages</small></div>"+
        parts.map(col=>'<div class="erp-mega-c">'+col.map(i=>'<a href="'+esc(i.h)+'" class="'+(isActive(i)?"on":"")+'"><span class="mi">'+svg(i.i)+"</span><span>"+esc(i.t)+"</span></a>").join("")+"</div>").join("")+"</div>";
      mega.hidden=false;nav.querySelectorAll("button.erp-hn").forEach(x=>{const on=x===b;x.classList.toggle("open",on);x.setAttribute("aria-expanded",String(on))});
      document.body.classList.add("erp-mega-open");
    };
    nav.onclick=e=>{const b=e.target.closest("button.erp-hn");if(!b)return;if(b.classList.contains("open"))closeMega();else openMega(b)};
    let hv=0;nav.onmouseover=e=>{const b=e.target.closest("button.erp-hn");if(!b||!matchMedia("(hover:hover)").matches)return;clearTimeout(hv);hv=setTimeout(()=>openMega(b),140)};
    nav.onmouseleave=()=>{clearTimeout(hv);hv=setTimeout(closeMega,220)};nav.onmouseenter=()=>clearTimeout(hv);
    if(!window.__lwbCorpKeys){window.__lwbCorpKeys=true;
      document.addEventListener("keydown",e=>{
        if(e.key==="Escape"&&document.body.classList.contains("erp-mega-open")){document.querySelector(".erp-hnav button.open")?.focus();document.querySelector(".erp-hnav")?.dispatchEvent(new Event("mouseleave"));document.querySelector(".erp-mega").hidden=true;document.body.classList.remove("erp-mega-open");document.querySelectorAll(".erp-hnav button.erp-hn").forEach(b=>{b.classList.remove("open");b.setAttribute("aria-expanded","false")})}
        // Ctrl K = the search box over the page (erp-cmdk.js, Mohit 17 Dec 2026); erp-cmdk.js handles the key itself.
      });
      document.addEventListener("click",e=>{if(!e.target.closest(".erp-hnav")&&document.body.classList.contains("erp-mega-open")){document.querySelector(".erp-mega").hidden=true;document.body.classList.remove("erp-mega-open");document.querySelectorAll(".erp-hnav button.erp-hn").forEach(b=>{b.classList.remove("open");b.setAttribute("aria-expanded","false")})}});
      document.addEventListener("click",e=>{const f=e.target.closest("[data-fs]");if(f){fsSet(Number(f.dataset.fs));return}if(e.target.closest(".erp-hc-btn"))hcSet(!document.body.classList.contains("erp-hc"))});
    }
    // 4. Breadcrumb at the top of the page
    const main=document.querySelector(".erp-main");
    if(main&&!/^dashboard(\.html)?$/.test(String(page||""))){let bc=main.querySelector(":scope>.erp-bc");if(!bc){bc=document.createElement("nav");bc.className="erp-bc";bc.setAttribute("aria-label","Breadcrumb");main.prepend(bc)}
      bc.innerHTML='<a href="dashboard.html">'+svg("home")+"Home</a>"+(group?'<span aria-hidden="true">›</span><span>'+esc(group)+"</span>":"")+(page!=="dashboard.html"?'<span aria-hidden="true">›</span><b>'+esc(title)+"</b>":'<span aria-hidden="true">›</span><b>Dashboard</b>');}
    // 5. Phone side menu: who + text size on top
    if(!side.querySelector(".erp-side-who")){
      const w=document.createElement("div");w.className="erp-side-who";
      w.innerHTML='<span class="erp-avatar">'+esc((opts.name||"U").trim().charAt(0).toUpperCase())+'</span><span class="t"><b>'+esc(opts.name||"User")+"</b><small>"+esc((payRoleName(role)||role).toUpperCase())+"</small></span>"+fsBtns;
      side.prepend(w);
    }
    fsSet(fsGet());let hc=false;try{hc=localStorage.getItem(HC_KEY)==="1"}catch(e){}hcSet(hc);
  }

  // Small role-specific shortcuts; actual permission checks remain on each page / RPC.
  function bottomNav(page,role){
    document.querySelector(".erp-bnav")?.remove();
    document.body.classList.remove("has-bnav");
    // Corporate look (17 Dec 2026): the bar shows on every page, Dashboard too: Home · 2 daily pages · New PO · Menu.
    const presets={
      sales:[["Home","dashboard.html","home"],["New Order","order-entry.html","cart"],["PO List","my-sales.html#orders","note"],["My Sales","my-sales.html","chart"]],
      admin:[["Home","dashboard.html","home"],["New Order","order-entry.html","cart"],["PO List","warehouse-orders.html","note"],["Approvals","approvals.html","shield"]],
      manager:[["Home","dashboard.html","home"],["New Order","order-entry.html","cart"],["PO List","warehouse-orders.html","note"],["Dispatch","loading-dispatch.html","truck"]],
      accounts:[["Home","dashboard.html","home"],["Finance","finance.html","chart"],["Accounts","party-billing.html","bill"],["Ledger","accounts-books.html","book"]],
      cashier:[["Home","dashboard.html","home"],["Finance","finance.html","chart"],["Accounts","accounts-dashboard.html#cash","cash"],["Bills","party-billing.html#cash","bill"]],
      warehouse:[["Today","dashboard.html","home"],["Sales","loading-dispatch.html","truck"],["Purchase","purchase-register.html","inbox"],["Stock","inventory.html","stock"]],
      transport:[["Home","dashboard.html","home"],["Assign","transport-allocation.html","truck"],["Vehicles","fleet-master.html#vehicles","box"],["Drivers","fleet-master.html#drivers","users"]]
    };
    const permitted=new Set(menuForMe(role).flatMap(g=>g.items.map(i=>i.h.split("#")[0])));permitted.add("dashboard.html");
    let list=presets[role]||[["Home","dashboard.html","home"]];
    if(role==="manager"&&onDuty())list=list.slice(0,3).concat([["Accounts","accounts-dashboard.html#cash","cash"]],list.slice(3));   // today's cashier
    let items=list.filter(i=>permitted.has(i[1].split("#")[0]));
    const newPo=items.find(i=>i[1]==="order-entry.html");
    items=items.filter(i=>i[1]!=="order-entry.html").slice(0,newPo?3:4);
    if(newPo)items.splice(Math.min(2,items.length),0,newPo);
    const active=h=>(page==="accounts-dashboard.html"&&h==="party-billing.html")||h===(page+(location.hash||"")) || (!h.includes("#") && h===page && !items.some(i=>i[1]===(page+(location.hash||""))));
    const nav=document.createElement("nav");nav.className="erp-bnav";nav.setAttribute("aria-label","Quick menu");
    nav.innerHTML=items.map(([t,h,i])=>'<a href="'+h+'" class="'+(h==="order-entry.html"?"new":"")+(active(h)?" active":"")+'"'+(active(h)?' aria-current="page"':'')+'>'+(h==="order-entry.html"?'<span class="c"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>':svg(i))+"<span>"+esc(h==="order-entry.html"?"New PO":t)+"</span></a>").join("")+
      '<a href="#menu" class="menu" role="button" aria-label="Open menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>'+(TILE_ROLES.includes(role)?"More":"Menu")+'</span></a>';
    nav.querySelector("a.menu").onclick=e=>{e.preventDefault();if(TILE_ROLES.includes(role)){gmTiles(role,page);return}document.querySelector(".erp-top .erp-burger")?.click()};
    document.body.appendChild(nav);document.body.classList.add("has-bnav");
    nav.dataset.page=page;
    if(!window.__lwbNavHash){window.__lwbNavHash=true;window.addEventListener("hashchange",()=>bottomNav(page,role))}
  }

  /* Godown Manager phone menu (Mohit, 18 Dec 2026: "screen 6"): ☰ / More opens big tiles in 4 groups
     (Daily work · Stock · People & vehicles · Me) instead of the long side list. Only pages this login may
     open are shown; any other page Admin ticked for him comes under "Other". "Full list" opens the old side menu. */
  const GM_TILES=[
    ["Daily work",[["🚛","Loading","loading-dispatch.html"],["📦","Purchase inward","purchase-register.html"],["🚧","Gate Pass","gate-pass.html"],
      ["↩️","Returns","driver-returns.html"],["➕","Add return","driver-returns.html?add=1"],["⚠️","Damage entry","damage-register.html?new=damage"]]],
    ["Stock",[["📊","Stock now","inventory.html"],["🔁","Stock transfer","stock-transfer.html"],["🌙","Night audit","stock-audit.html"],
      ["🧾","Damage register","damage-register.html"],["🪵","Sheet & pallet","sheet-pallet.html"],["🚚","Goods in transit","stock-transit.html"]]],
    ["People & vehicles",[["👷","Daily labour","labour.html"],["📍","Live trips","driver-trip.html"],["🛰️","GPS vehicles","vehicle-gps.html"],["📞","Dial book","dial-book.html"]]],
    ["Me",[["🏠","Today","dashboard.html"],["📝","My tasks","tasks.html"],["📋","Godown report","godown-report.html"],["📢","Complaint box","complaint-box.html"]]]
  ];
  /* Salesman phone menu (Mohit, 18 Dec 2026: same "screen 6" tiles as the Godown Manager): Daily work · My parties · Me.
     Same rules: only pages this login may open, the rest under "Other", "Full list" = old side menu. */
  const SM_TILES=[
    ["Daily work",[["🛒","New order","order-entry.html"],["📋","My orders","my-sales.html#orders"],["↩️","Sales return","sales-return.html"],
      ["🚚","Driver returns","driver-returns.html"],["🏪","Market stock","market-report.html"]]],
    ["My parties",[["👥","My parties","my-sales.html"],["📞","Call list","party-calls.html"],["📱","Mobile pending","party-mobile.html"],
      ["📍","Shop location","party-shops.html"],["🪪","Owner + PAN","party-owner.html"],["☎️","Dial book","dial-book.html"]]],
    ["Me",[["🏠","Today","dashboard.html"],["🎯","My target","sales-targets.html"],["📝","My tasks","tasks.html"],["📢","Complaint box","complaint-box.html"]]]
  ];
  const TILES={warehouse:GM_TILES,sales:SM_TILES},TILE_ROLES=Object.keys(TILES),TILE_NAME={warehouse:"Godown Manager",sales:"Salesman"};
  /* Tiles HTML (sheet and Godown Manager Dashboard). cnt = {page or page?x: {n, tone, s}} shows a number badge + small line;
     skip = pages to leave out (the Dashboard leaves out "Today"). */
  function gmTilesHtml(role,page,cnt,skip){
    cnt=cnt||{};skip=skip||[];
    const groups=menuForMe(role),ok=new Set(groups.flatMap(g=>g.items.map(i=>i.h.split("#")[0])));ok.add("dashboard.html");
    const T=TILES[role]||GM_TILES;
    const used=new Set(T.flatMap(g=>g[1].map(x=>x[2].split(/[?#]/)[0])));
    const other=[];groups.forEach(g=>g.items.forEach(i=>{const h=i.h.split("#")[0];if(!used.has(h)&&h!=="keyboard-shortcuts.html"&&!other.some(o=>o.h===i.h)){used.add(h);other.push(i)}}));
    const here=page+(location.search||"");
    const badge=h=>{const c=cnt[h];if(!c)return "";const n=+c.n||0;
      return (n?'<i class="gm-n '+esc(c.tone||"r")+'">'+esc(n>99?"99+":String(n))+"</i>":'<i class="gm-n ok">✓</i>')+(c.s?'<small class="'+(n?"on":"")+'">'+esc(c.s)+"</small>":"")};
    const tile=(e,t,h)=>'<a class="gm-tile'+(h===here||h===page?" on":"")+'" href="'+esc(h)+'"><span class="e">'+e+"</span><b>"+esc(t)+"</b>"+badge(h)+"</a>";
    const sec=(t,arr)=>arr.length?'<p class="gm-g">'+esc(t)+'</p><div class="gm-grid">'+arr.join("")+"</div>":"";
    return T.map(([g,arr])=>sec(g,arr.filter(x=>ok.has(x[2].split(/[?#]/)[0])&&!skip.includes(x[2])).map(x=>tile(...x)))).join("")+
      sec("Other",other.map(i=>'<a class="gm-tile'+(i.h===page?" on":"")+'" href="'+esc(i.h)+'"><span class="e">'+svg(i.i)+"</span><b>"+esc(i.t)+"</b>"+badge(i.h)+"</a>"));
  }
  function gmTiles(role,page){
    document.querySelector(".gm-sheet .gm-x")?.click();
    const trigger=document.activeElement;
    const buttons=document.querySelectorAll(".erp-top .erp-burger,.erp-bnav a.menu");
    const expanded=on=>buttons.forEach(b=>b.setAttribute("aria-expanded",String(on)));
    const who=document.querySelector(".erp-top .who b"),nm=who?who.textContent:"";
    const el=document.createElement("div");el.className="gm-sheet";el.setAttribute("role","dialog");el.setAttribute("aria-label","Menu");
    el.innerHTML='<div class="gm-panel"><div class="gm-head"><span class="erp-avatar">'+esc((nm||"U").trim().charAt(0).toUpperCase())+'</span><span class="t"><b>'+esc(nm||TILE_NAME[role]||"Menu")+'</b><small>'+esc(TILE_NAME[role]||"")+'</small></span><button type="button" class="gm-x" aria-label="Close">✕</button></div>'+
      '<div class="gm-body">'+gmTilesHtml(role,page,window.__lwbGmCnt)+
      '<div class="gm-foot"><button type="button" class="gm-full">☰ Full list</button><button type="button" class="gm-out">Logout</button></div></div></div>';
    const wide=matchMedia("(min-width:981px)");
    const escape=e=>{if(e.key==="Escape")close()};
    const resize=()=>{if(wide.matches)close()};
    function close(){
      document.removeEventListener("keydown",escape);
      wide.removeEventListener("change",resize);
      el.remove();document.body.classList.remove("gm-sheet-open");expanded(false);
      if(trigger&&trigger.isConnected)trigger.focus({preventScroll:true});
    }
    el.addEventListener("click",e=>{if(e.target===el||e.target.closest(".gm-x"))close();else if(e.target.closest(".gm-tile"))close()});
    el.querySelector(".gm-full").onclick=()=>{
      close();document.body.classList.add("side-open");expanded(true);
      document.querySelector(".erp-side input")?.focus();
    };
    el.querySelector(".gm-out").onclick=()=>{close();document.querySelector(".erp-top .erp-logout")?.click()};
    document.addEventListener("keydown",escape);
    wide.addEventListener("change",resize);
    expanded(true);
    document.body.appendChild(el);document.body.classList.add("gm-sheet-open");
    el.querySelector(".gm-x").focus({preventScroll:true});
  }
  window.ERPGmMenu=gmTiles;window.ERPGmTilesHtml=gmTilesHtml;

  // No left-right scroll at any width or browser zoom (Mohit, 17 Dec 2026, Flipkart Seller Hub style).
  // 1. Top bar: when its buttons do not fit, it steps down one level at a time (name, labels, quick
  //    icons, Logout to the side menu, smaller buttons) until they fit. Re-checked on every resize.
  // 2. Tables: a table wider than its box first goes "tight" (less padding, smaller selects, words
  //    wrap). If it still does not fit, each row becomes a card: header name above each value, cells
  //    wrap to the next line. The New PO item grid (#itemsTable) only goes tight; it has its own phone layout.
  //    Opt out on a table or its box: data-noreflow.
  const FIT_MAX=6;
  function fitTop(top){
    if(!top||top.__lwbFit)return;top.__lwbFit=true;
    let busy=false;
    const run=()=>{if(busy)return;busy=true;
      try{
        for(let n=0;n<=FIT_MAX;n++){
          top.dataset.fit=String(n);document.body.classList.toggle("erp-top-tight",n>=4);
          if(top.scrollWidth<=top.clientWidth+1)break;
        }
      }finally{busy=false}};
    let raf=0;const later=()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;run()})};
    run();
    if(window.ResizeObserver)new ResizeObserver(later).observe(top);else window.addEventListener("resize",later);
    new MutationObserver(later).observe(top,{childList:true,subtree:true,characterData:true});
    if(document.fonts&&document.fonts.ready)document.fonts.ready.then(later);
  }
  // Header row: the last row of <thead>, or a first body row made only of <th> (tables built without <thead>).
  function headRow(t){
    if(t.tHead&&t.tHead.rows.length)return t.tHead.rows[t.tHead.rows.length-1];
    const r=t.rows[0];if(r&&r.cells.length>1&&[...r.cells].every(c=>c.tagName==="TH")){r.classList.add("erp-thr");return r}
    return null;
  }
  function tableLabels(t){
    const head=headRow(t);if(!head)return;
    const names=[];for(const th of head.cells){const span=th.colSpan||1,txt=(th.textContent||"").replace(/[▲▼↑↓⇅]/g,"").replace(/\s+/g," ").trim();for(let k=0;k<span;k++)names.push(txt)}
    for(const body of [...t.tBodies,...(t.tFoot?[t.tFoot]:[])])for(const tr of body.rows){if(tr===head)continue;let c=0;
      for(const td of tr.cells){const l=names[c]||"";if(td.getAttribute("data-erp-l")!==l)td.setAttribute("data-erp-l",l);c+=td.colSpan||1}}
  }
  function cardOk(t){
    if(t.id==="itemsTable"||t.closest("[data-noreflow]"))return false;
    return !!headRow(t);
  }
  function fitTable(w){
    const t=w.querySelector(":scope>table")||w.querySelector("table");if(!t||w.closest("[data-noreflow]")&&!w.matches(".erp-tcards"))return;
    if(!w.clientWidth||!t.offsetParent)return; // hidden tab: check again when shown
    const was=w.classList.contains("erp-tcards")?2:w.classList.contains("erp-tfit")?1:0;
    w.classList.remove("erp-tfit","erp-tcards");
    let lv=0;
    if(t.scrollWidth>w.clientWidth+1){lv=1;w.classList.add("erp-tfit");
      if(t.scrollWidth>w.clientWidth+1&&cardOk(t)){lv=2;tableLabels(t);w.classList.add("erp-tcards")}}
    if(lv===2&&was!==2)tableLabels(t);
  }
  let fitWraps=new Set(),fitRaf=0,fitRO=null;
  function fitAllTables(){if(fitRaf)return;fitRaf=requestAnimationFrame(()=>{fitRaf=0;for(const w of fitWraps){if(!w.isConnected){fitWraps.delete(w);fitRO&&fitRO.unobserve(w);continue}fitTable(w)}})}
  function watchTable(w){if(fitWraps.has(w))return;fitWraps.add(w);if(window.ResizeObserver){fitRO=fitRO||new ResizeObserver(fitAllTables);fitRO.observe(w)}}
  window.ERPFit={tables:fitAllTables};

  // Keep large reports inside their panel, rather than widening the page (fitted by fitTable).
  function compactTables(){
    const root=document.querySelector(".erp-main");if(!root)return;
    const scan=()=>root.querySelectorAll("table").forEach(t=>{
      const own=t.closest(".erp-data-scroll");if(own&&root.contains(own)){watchTable(own);return}
      if(t.id==="itemsTable"){const p=t.parentElement;if(p&&/scroll|wrap|table/i.test(p.className))watchTable(p);return} // New PO grid: tight only, never cards
      if(t.closest(".modal, .overlay, dialog"))return;
      const p=t.parentElement;if(!p)return;
      if(/scroll|wrap|table/i.test(p.className)){p.classList.add("erp-data-scroll");watchTable(p);return}
      const wrap=document.createElement("div");wrap.className="erp-data-scroll";
      t.before(wrap);wrap.append(t);watchTable(wrap);
    });
    scan();fitAllTables();
    if(!window.ResizeObserver)window.addEventListener("resize",fitAllTables);
    let pending=false;
    new MutationObserver(()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;scan();fitAllTables()})}).observe(root,{childList:true,subtree:true});
  }

  // While typing, the phone keyboard pushes fixed bars up over the page; hide them until typing ends.
  let keyboardWatching=false;
  function watchKeyboard(){
    if(keyboardWatching)return;keyboardWatching=true;
    const typing=el=>el&&(el.tagName==="TEXTAREA"||el.tagName==="SELECT"||el.isContentEditable||(el.tagName==="INPUT"&&!/^(button|submit|reset|checkbox|radio|file|range|color|image|hidden)$/i.test(el.type)));
    // Keyboard open = a text box has focus AND the visible screen is clearly shorter than
    // the full screen. A box that keeps focus after the keyboard is closed (iPhone Chrome)
    // no longer hides the bars.
    let fullH=0,fullW=0;
    const keyboardUp=()=>{
      const vv=window.visualViewport;if(!vv)return true;
      if(window.innerWidth!==fullW){fullW=window.innerWidth;fullH=0}
      fullH=Math.max(fullH,window.innerHeight,vv.height*vv.scale);
      return vv.height*vv.scale<fullH-150;
    };
    const sync=()=>document.body.classList.toggle("kb-open",typing(document.activeElement)&&keyboardUp());
    document.addEventListener("focusin",()=>{sync();setTimeout(sync,400)});
    document.addEventListener("focusout",()=>setTimeout(sync,60));
    if(window.visualViewport){window.visualViewport.addEventListener("resize",sync);window.visualViewport.addEventListener("scroll",sync)}
    window.addEventListener("scroll",sync,{passive:true});
  }

  // An ERP page whose menu entries are all unticked for this user: go to the
  // first page still open to them.
  function blocked(role,page,hidden){
    const mine=MENU.flatMap(g=>g.items).filter(i=>allowed(i,role)&&i.h.split("#")[0]===page);
    if(!mine.length||!mine.every(i=>hidden.includes(i.h)))return false;
    const first=menuFor(role,hidden,extraPages()).flatMap(g=>g.items)[0];
    if(first){location.replace(first.h);return true}
    document.body.innerHTML='<div style="font:16px system-ui;padding:40px 16px;text-align:center"><b>No ERP page is open for your login.</b><br>Please ask Admin to tick your pages in Manage Users.<br><br><a href="login.html">Back to Login</a></div>';
    return true;
  }

  // Payment hide: a payment page while ON goes straight to the Dashboard, with no message (Mohit 7 Dec 2026:
  // nobody may see that anything is hidden).
  function payClosed(){document.body.innerHTML="";location.replace("dashboard.html")}
  // Reads ON / OFF from the database on every page; a change reloads the page so it shows / hides at once.
  // Admin before any code word is set: "payment hide" in Module Search opens the setup (search-only item).
  async function payHideCheck(role,top){
    try{
      if(!window.supabase)return;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const r=await c.rpc("lwb_pay_hide_state");if(r.error||!r.data)return;  // setup SQL not run yet: off
      const on=!!r.data.hidden;
      if(r.data.setup&&role==="admin"&&top){const inp=top.querySelector(".erp-search input");
        if(inp)inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&/^(payment|pay|पेमेंट)\s*(hide|हाइड)$/i.test(inp.value.trim())){e.stopImmediatePropagation();e.preventDefault();location.href="pay-hide.html"}},true)}
      if(!payTimer){payTimer=setInterval(()=>{if(!document.hidden)payHideCheck(role,null)},30000);
        document.addEventListener("visibilitychange",()=>{if(!document.hidden)payHideCheck(role,null)})}
      if(on===payHidden())return;
      try{localStorage.setItem(PAY_KEY,on?"1":"0")}catch(e){}
      location.reload();
    }catch(e){}
  }
  let payTimer=0;
  // Admin typed a word in Module Search: is it the Payment hide code word? Then open the switch page.
  async function payWordOpen(role,w){
    try{
      if(role!=="admin"||!window.supabase)return false;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const r=await c.rpc("lwb_pay_hide_word_ok",{p_word:w});
      if(r.error||r.data!==true)return false;
      try{sessionStorage.setItem("lwbPayWord",w)}catch(e){}
      location.href="pay-hide.html";return true;
    }catch(e){return false}
  }

  // Loads view-as.js when the page does not have it, then opens its picker (Admin only; the Edge Function checks again).
  function openViewAs(){
    const go=()=>{if(!window.LWBViewAs||!window.supabase)return;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));LWBViewAs.pick(c)};
    if(window.LWBViewAs){go();return}
    const cur=document.querySelector('script[src*="erp-shell.js"]'),base=cur&&cur.src?cur.src.replace(/[^/]*$/,""):"";
    const s=document.createElement("script");s.src=base+"view-as.js?v=20261218md";s.onload=go;document.head.appendChild(s);
  }
  async function refreshAccess(role){
    try{
      if(!window.supabase)return false;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const {data}=await c.auth.getSession();const user=data&&data.session&&data.session.user;if(!user)return false;
      let r=await c.from("lwb_user_page_access").select("hidden,extra").eq("user_id",user.id).maybeSingle();
      if(r.error)r=await c.from("lwb_user_page_access").select("hidden").eq("user_id",user.id).maybeSingle();
      if(r.error)return false; // setup SQL not run yet: role defaults only
      const before=JSON.stringify([hiddenPages(),extraPages()]),hidden=(r.data&&r.data.hidden)||[],extra=(r.data&&r.data.extra)||[];
      try{localStorage.setItem(ACCESS_KEY,JSON.stringify({uid:user.id,hidden,extra}))}catch(e){}
      // Sales Head: is he today's cashier (holds the cash box)? No SQL yet / error = no.
      if(String(role||mountedRole||"").toLowerCase()==="manager"){
        let d=null,rest=false;try{const x=await c.rpc("lwb_acc_on_duty");d=!x.error&&x.data&&x.data.on_duty?x.data:null;rest=!!(!x.error&&x.data&&x.data.rest)}catch(e){}
        try{localStorage.setItem(DUTY_KEY,JSON.stringify({uid:user.id,on:!!d,rest,since:d&&d.since,amount:d&&d.amount}))}catch(e){}
      }else{try{localStorage.removeItem(DUTY_KEY)}catch(e){}}
      return JSON.stringify([hiddenPages(),extraPages()])!==before;
    }catch(e){return false}
  }

  // Driver, Salesman and Godown Manager (Mohit, 18 Nov 2026): these roles see no profit or sales reports,
  // so they stay logged in until they tap Logout themselves. Every other role keeps the 15-minute rule.
  // login.html uses the same role list (NO_IDLE_ROLES there).
  const NO_IDLE_ROLES=["driver","sales","warehouse"];
  function stayLoggedIn(role){return NO_IDLE_ROLES.includes(String(role||"").trim().toLowerCase())}
  // Auto logout after 1 hour (Mohit, 27 Nov 2026; was 15 minutes) with no tap, key or scroll. The time is shared by every ERP tab of
  // this browser, and is checked again when a phone comes back to the app. login.html sets it on login.
  const IDLE_MS=60*60e3,IDLE_KEY="lwbLastActive";
  let idleOn=false;
  function idleLogout(){
    if(idleOn||vaOn())return;idleOn=true;
    const read=()=>{try{return Number(localStorage.getItem(IDLE_KEY))||0}catch(e){return 0}};
    let last=0,out=false;
    const mark=()=>{const now=Date.now();if(out||now-last<10e3)return;last=now;try{localStorage.setItem(IDLE_KEY,String(now))}catch(e){}};
    async function check(){
      const t=read();
      if(out||!t||Date.now()-t<IDLE_MS)return false;
      out=true;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      try{localStorage.removeItem(IDLE_KEY)}catch(e){}
      // Fingerprint or MPIN on for this login on this phone: lock (session kept) instead of logout.
      let uid="";try{const {data}=await c.auth.getSession();uid=(data&&data.session&&data.session.user&&data.session.user.id)||""}catch(e){}
      if(lockOn(uid)){lockNow(uid,"idle");return true}
      try{await c.auth.signOut({scope:"local"})}catch(e){}
      location.replace("login.html?idle=1");
      return true;
    }
    check().then(gone=>{if(!gone)mark()});
    // Only real input counts: the browser also fires mousemove / scroll when the page itself changes.
    const real=e=>{if(e.isTrusted&&(e.type!=="mousemove"||e.movementX||e.movementY))mark()};
    ["pointerdown","keydown","touchstart","mousemove","wheel"].forEach(ev=>document.addEventListener(ev,real,{passive:true,capture:true}));
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)check().then(gone=>{if(!gone)mark()})});
    setInterval(check,30e3);
  }

  // Profile > Login & Security (tap the round initial in the top bar, or Settings > Login & Security):
  // set / change / turn off the MPIN and turn fingerprint unlock on / off for this phone (quick-unlock.js,
  // lwb_mpin_setup.sql). Every role can open it.
  const mpinWho=u=>u&&u.email&&!/@staff\.lwb-erp\.in$/i.test(u.email)?u.email:"";
  function loadUnlock(){
    if(window.LWBUnlock)return Promise.resolve(window.LWBUnlock);
    return new Promise((ok,bad)=>{const s=document.createElement("script");s.src="quick-unlock.js?v=20261121b";s.onload=()=>ok(window.LWBUnlock);s.onerror=bad;document.head.appendChild(s)});
  }
  function unlockSetting(av,role){
    // Admin (27 Nov 2026): password only, no MPIN / fingerprint.
    if(!av||!appMode()||String(role||"").toLowerCase()==="admin")return;
    av.setAttribute("role","button");av.tabIndex=0;av.title="Login & Security (MPIN, fingerprint)";av.style.cursor="pointer";
    av.addEventListener("click",()=>openSecurity(role));
    av.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openSecurity(role)}});
  }
  let secOpen=false,mountedRole="";
  async function openSecurity(role){
    role=typeof role==="string"?role:mountedRole;
    if(secOpen||!window.supabase||!appMode()||String(role||"").toLowerCase()==="admin")return;secOpen=true;
    let U,user,c;
    try{
      U=await loadUnlock();
      c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const {data}=await c.auth.getSession();user=data&&data.session&&data.session.user;
    }catch(e){}
    if(!U||!user){secOpen=false;return}
    const back=document.createElement("div");back.className="erp-dlg-back";
    const box=document.createElement("div");box.className="erp-dlg erp-lsec";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");
    back.append(box);document.body.append(back);requestAnimationFrame(()=>back.classList.add("show"));
    const close=()=>{back.classList.remove("show");document.removeEventListener("keydown",esc_,true);setTimeout(()=>back.remove(),160);secOpen=false};
    const esc_=e=>{if(e.key==="Escape"){e.preventDefault();close()}};
    document.addEventListener("keydown",esc_,true);
    back.addEventListener("click",e=>{if(e.target===back)close()});
    const fpOk=await U.supported();
    let pinOn=null,busy=false;
    async function readPin(){
      try{const r=await c.rpc("lwb_mpin_status",{p_device:U.device()});
        if(r.error){pinOn=null;return}
        pinOn=r.data===true;
        try{if(!pinOn)localStorage.removeItem("lwbMpin");else{const o=JSON.parse(localStorage.getItem("lwbMpin")||"null");localStorage.setItem("lwbMpin",JSON.stringify({uid:user.id,at:Date.now(),who:o&&o.uid===user.id&&o.who||mpinWho(user)}))}}catch(e){}
      }catch(e){pinOn=null}
    }
    const badge=on=>'<span class="erp-sec-badge '+(on?"on":"off")+'">'+(on?"ON":"OFF")+'</span>';
    function main(){
      const fpOn=U.isOn(user.id);
      box.innerHTML='<h3>Login &amp; Security</h3><p class="erp-sec-sub">This phone · '+esc(user.email&&!/@staff\.lwb-erp\.in$/i.test(user.email)?user.email:"your login")+'</p>'+
        '<div class="erp-sec-row"><div><b>MPIN</b>'+(pinOn===null?'<small>Not set up yet. Ask Admin.</small>':badge(pinOn)+'<small>4 digits instead of password + OTP</small>')+'</div>'+
        '<div class="erp-sec-btns">'+(pinOn===null?"":pinOn?'<button type="button" data-a="pin" class="erp-sec-main">Change</button><button type="button" data-a="pinoff">Turn off</button>':'<button type="button" data-a="pin" class="erp-sec-main">Set MPIN</button>')+'</div></div>'+
        '<div class="erp-sec-row"><div><b>Fingerprint</b>'+(fpOk?badge(fpOn)+'<small>Fingerprint, face or phone lock</small>':'<small>Not available on this device</small>')+'</div>'+
        '<div class="erp-sec-btns">'+(fpOk?(fpOn?'<button type="button" data-a="fpoff">Turn off</button>':'<button type="button" data-a="fpon" class="erp-sec-main">Turn on</button>'):"")+'</div></div>'+
        (stayLoggedIn(role)?'<p class="erp-sec-note">You stay logged in until you tap Logout. With MPIN or fingerprint ON, Logout only <b>locks</b> the ERP. Open it again without password and OTP.</p>'
          :'<p class="erp-sec-note">With MPIN or fingerprint ON, Logout or 1 hour without work only <b>locks</b> the ERP. Open it again without password and OTP.</p>')+
        '<div class="erp-dlg-actions"><button type="button" class="erp-dlg-no" data-a="close">Close</button></div>';
      box.querySelectorAll("button[data-a]").forEach(b=>b.onclick=()=>act(b.dataset.a,b));
    }
    async function act(a,b){
      if(busy)return;
      if(a==="close")return close();
      if(a==="pin")return pinView();
      busy=true;b.disabled=true;
      try{
        if(a==="pinoff"){await U.mpinOff(c);pinOn=false;toast("MPIN turned off on this phone.")}
        if(a==="fpoff"){U.disable();toast("Fingerprint unlock turned off on this phone.")}
        if(a==="fpon"){try{await U.enable(user);if(pinOn)await U.mpinOff(c),pinOn=false;toast("Fingerprint unlock is on for this phone. MPIN is off.")}catch(e){if(e&&e.name!=="NotAllowedError")toast("Fingerprint could not be turned on: "+(e&&e.message||e),"error")}}
      }finally{busy=false;main()}
    }
    function pinView(){
      let first="";
      box.innerHTML='<h3 class="erp-sec-h"></h3><p class="erp-sec-sub erp-sec-msg"></p><div class="erp-sec-pin"></div>'+
        '<div class="erp-dlg-actions"><button type="button" class="erp-dlg-no" data-a="back">Back</button></div>';
      const h=box.querySelector(".erp-sec-h"),msg=box.querySelector(".erp-sec-msg");
      const say=(t,bad)=>{msg.textContent=t;msg.classList.toggle("bad",!!bad)};
      const step=n=>{h.textContent=n===1?(pinOn?"Enter new MPIN":"Set a 4-digit MPIN"):"Enter the same MPIN again";if(n===1)say("Avoid easy MPINs like 1111 or 1234.");else say("To confirm.")};
      const P=U.pad(box.querySelector(".erp-sec-pin"),{busy:()=>busy,onDone:async pin=>{
        if(!first){
          if(U.mpinWeak(pin)){P.clear(true);say("This MPIN is too easy (like 1111 or 1234). Choose another.",true);return}
          first=pin;P.clear();step(2);return;
        }
        if(pin!==first){first="";P.clear(true);step(1);say("Both MPINs did not match. Set it again.",true);return}
        busy=true;say("Saving...");
        try{await U.mpinSet(c,user.id,pin);pinOn=true;U.disable();busy=false;toast("MPIN is set for this phone. Fingerprint is off.");main()}
        catch(e){busy=false;first="";P.clear(true);step(1);say(e.message||String(e),true)}
      }});
      P.fingerprint(null);step(1);
      box.querySelector('[data-a="back"]').onclick=()=>{if(!busy)main()};
    }
    box.innerHTML='<h3>Login &amp; Security</h3><p class="erp-sec-sub">Loading...</p>';
    await readPin();main();
  }

  // A login that passed the password but no OTP (Authenticator aal2, or WhatsApp OTP saved
  // by lwb_whatsapp_otp_setup.sql) is sent back to Login.
  async function otpGuard(){
    try{
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const {data,error}=await c.auth.mfa.getAuthenticatorAssuranceLevel();
      if(error||!data||data.currentLevel==="aal2")return;
      const {data:s}=await c.auth.getSession();if(!s||!s.session)return;
      // Only a clear "no" opens Login. A call that did not get through is not a "no": the database itself refuses a login without the OTP.
      const ok=await c.rpc("lwb_login_otp_ok");if(ok.error||ok.data!==false)return;
      location.replace("login.html?otp=1");
    }catch(e){}
  }

  // Punch login (Mohit, 18 Dec 2026, lwb-punch.js): Sales Head / Accounts / Driver / Godown Manager use the ERP only
  // while punched in on PagarGuru. Checked on open, every 2 min, and at once when the database refuses a call
  // (HTTP 403, hint lwb_punch). Admin and Salesman are never checked.
  function punchGuard(role){
    if(["admin","sales",""].includes(String(role||"").toLowerCase())||window.__lwbPunchG)return;window.__lwbPunchG=1;
    const load=()=>window.LWBPunch?Promise.resolve():new Promise((ok,bad)=>{const s=document.createElement("script");s.src="lwb-punch.js?v=20261218pl";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
    const c=()=>window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
    const run=()=>load().then(()=>window.LWBPunch.guard(c(),()=>{})).catch(()=>{});
    window.__lwbPunchRun=run;  // the fetch hook at the top of this file calls it on a refused call
    run();setInterval(()=>{if(!document.hidden)run()},120000);
  }

  // 🔔 ERP notifications on every page, for every logged-in role (Driver too).
  async function bell(top,role){
    try{
      if(!window.supabase)return;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const {data}=await c.auth.getSession();const user=data&&data.session&&data.session.user;if(!user)return;
      // Login page "type your email, MPIN pad opens" needs the login name next to this phone's MPIN flag.
      try{const o=JSON.parse(localStorage.getItem("lwbMpin")||"null");if(o&&o.uid===user.id&&!o.who&&mpinWho(user)){o.who=mpinWho(user);localStorage.setItem("lwbMpin",JSON.stringify(o))}}catch(e){}
      if(!window.LWBOperationsNotifications)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="erp-operations-notifications.js?v=20261230v";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBOperationsNotifications.init({db:c,user,role,mount:top.querySelector(".erp-user"),pages:menuForMe(role).flatMap(g=>g.items.map(i=>i.h.split("#")[0]))});
    }catch(e){}
    profitSwitch(top,role);
    liveLocation();  // 📍 Mandatory again (owner, 16 Dec 2026): phones in work hours must share location, else the ERP is locked.
    if(!payHidden()){cashierChip(top,role);eveningReport(role)}
    tripRent(role);
    teamChat(role);
    taskSiren(role);
    whatsNew(top,role);
    rateRecheck(role);
    gateNag(role);
    partyLoc(role);
    lateDelivery(role);
  }

  // Gate Pass duty reminder (Mohit, 9 Dec 2026): nobody has today's gate duty -> Admin / Sales Head popup every 5 min till assigned.
  async function gateNag(role){
    try{
      if(!["admin","manager"].includes(role))return;
      const c=window.__lwbBellClient;if(!c)return;
      await new Promise(r=>setTimeout(r,4000));
      if(!window.LWBGateNag)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="gate-duty-nag.js?v=20261227ld";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBGateNag.init({db:c,role});
    }catch(e){}
  }

  // Late delivery (Mohit, 27 Dec 2026): a PO still open after the time limit -> its Sales Head says what happened;
  // Admin confirms "Delivered" (late-delivery.js). Last of the popups, so it waits for the others.
  async function lateDelivery(role){
    try{
      if(!["admin","manager"].includes(role))return;
      const c=window.__lwbBellClient;if(!c)return;
      await new Promise(r=>setTimeout(r,7000));
      if(!window.LWBLateDelivery)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="late-delivery.js?v=20261227a";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBLateDelivery.init({db:c,role});
    }catch(e){}
  }

  // Shop location to confirm (Mohit, 21 Dec 2026): a driver saved a party's location at 📍 Reached ->
  // popup for Admin / Sales Head with map, photos, landmark, Confirm / Reject (party-loc-confirm.js).
  async function partyLoc(role){
    try{
      if(!["admin","manager"].includes(role))return;
      const c=window.__lwbBellClient;if(!c)return;
      await new Promise(r=>setTimeout(r,5500));
      if(!window.LWBPartyLoc)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="party-loc-confirm.js?v=20261222five";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      await window.LWBPartyLoc.init({db:c,role});
    }catch(e){}
  }

  // Rates to check (Mohit, 4 Dec 2026): landing changed / lower rate asked -> popup for Admin / Sales Head (rate-recheck.js).
  async function rateRecheck(role){
    try{
      if(!["admin","manager"].includes(role))return;
      const c=window.__lwbBellClient;if(!c)return;
      await new Promise(r=>setTimeout(r,2500));
      if(!window.LWBRateRecheck)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="rate-recheck.js?v=20261229c";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      await window.LWBRateRecheck.init({db:c,role});
    }catch(e){}
  }

  // ✨ What's new (Mohit, 2 Dec 2026): after every update a side panel lists the changes for this role
  // in English / Hindi; "OK, seen" keeps it closed until the next update (whats-new.js + whats-new.json).
  // Admin only (Mohit, 16 Dec 2026): other roles never get the button, popup or list.
  async function whatsNew(top,role){
    try{
      const c=window.__lwbBellClient;if(!c||role!=="admin")return;
      const {data}=await c.auth.getSession();const user=data&&data.session&&data.session.user;if(!user)return;
      if(!window.LWBWhatsNew)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="whats-new.js?v=20261216";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      await window.LWBWhatsNew.init({db:c,user,role,mount:top.querySelector(".erp-user")});
    }catch(e){}
  }

  // 💼 Today's cashier (Mohit, 26 Nov 2026): small chip in the top bar, only for Admin / Accounts / Sales Head
  // (and the Cashier role): "💼 Vishal" = who holds the cash box now (lwb_acc_shift_list holders).
  const CHIP_ROLES=["admin","accounts","manager","cashier"];
  async function cashierChip(top,role){
    try{
      if(!CHIP_ROLES.includes(role))return;
      const c=window.__lwbBellClient;if(!c)return;
      let dutyMe=null;
      const draw=async()=>{
        // Cashier = latest receiver who is not Admin (Admin only keeps the cash at night, lwb_acc_cashier_admin_safe_setup.sql).
        let S=null,CS=[],HS=[];
        const r=await c.rpc("lwb_acc_today_cashier");
        if(!r.error&&r.data){S=r.data;CS=S.cashiers||[];HS=S.holders||[]}
        else{const o=await c.rpc("lwb_acc_shift_list",{p_from:null,p_to:null});S=!o.error&&o.data;HS=S&&S.holders&&S.holders.length?S.holders:S&&S.holder?[S.holder]:[];CS=HS;
          if(S&&S.pending)S.pending=S.pending.to_name;
          // both failed: show the reason in the chip instead of hiding it (Mohit 26 Nov 2026, Vishal saw nothing)
          if(!S){const e=(r.error&&r.error.message)||(o.error&&o.error.message)||"no data";let x=top.querySelector(".erp-cashier");
            if(!x){x=document.createElement("a");x.className="erp-cashier";const u=top.querySelector(".erp-user");if(!u)return;u.prepend(x)}
            x.textContent="💼 ⚠ "+String(e).slice(0,70);x.title="Cashier info did not load: "+e;x.removeAttribute("href");return}}
        let el=top.querySelector(".erp-cashier");
        if(!CS.length&&!HS.length){if(el)el.remove();return}
        if(!el){el=document.createElement("a");el.className="erp-cashier";const u=top.querySelector(".erp-user");if(!u)return;u.prepend(el)}
        const first=a=>a.map(h=>String(h.name||"").split(/\s+/)[0]).join(" + "),ids=a=>a.map(h=>h.id).sort().join();
        const me=CS.some(h=>h.id===S.me);
        if(role==="manager"&&me!==dutyMe){dutyMe=me;if(me!==onDuty())document.dispatchEvent(new CustomEvent("erp:duty"))}
        const t=v=>v?new Date(v).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"}):"";
        const apart=HS.length&&ids(HS)!==ids(CS);   // cash kept by someone else (Admin at night)
        el.classList.toggle("me",me);
        el.replaceChildren(document.createTextNode("💼 "));const lb=document.createElement("small");lb.textContent="Cashier:";const nm=document.createElement("b");
        nm.textContent=CS.length?(me?"You":first(CS)):"—";el.append(lb,nm);
        if(apart){const w=document.createElement("small");w.className="cw";w.textContent=" · cash with "+(HS.some(h=>h.id===S.me)?"you":first(HS));el.appendChild(w)}
        el.title="Today's cashier: "+(CS.length?CS.map(h=>h.name).join(" + ")+" · since "+t(CS[0].since):"not set")+
          (apart?"\nCash box with "+HS.map(h=>h.name).join(" + ")+" since "+t(HS[0].since):"")+(S.pending?"\nHanding to "+S.pending+" · waiting":"");
        el.setAttribute("aria-label",el.title);
        if(me||["admin","accounts","cashier"].includes(role))el.href="accounts-dashboard.html#cash";else el.removeAttribute("href");
        // Admin / Sales Head: tap = see or change today's cashier (gate-duty-nag.js)
        if((role==="admin"||role==="manager"&&!me)&&!vaOn()){const ask=e=>{if(!window.LWBGateNag||!LWBGateNag.cashier)return;e.preventDefault();LWBGateNag.cashier()};el.setAttribute("role","button");el.tabIndex=0;el.style.cursor="pointer";
          el.onclick=ask;el.onkeydown=e=>{if(e.key==="Enter"||e.key===" ")ask(e)};el.title+="\nTap to assign / change"}
        else{el.removeAttribute("role");el.removeAttribute("tabindex");el.style.cursor="";el.onclick=el.onkeydown=null}
        if(S.pending)cashAsk(c,role,draw);
      };
      await draw().catch(e=>{const x=document.createElement("a");x.className="erp-cashier";x.textContent="💼 ⚠ "+String(e&&e.message||e).slice(0,70);const u=top.querySelector(".erp-user");if(u)u.prepend(x)});setInterval(()=>{if(!document.hidden)draw().catch(()=>{})},60000);
      document.addEventListener("visibilitychange",()=>{if(!document.hidden)draw().catch(()=>{})});
      // live (Mohit 28 Nov 2026): a cash handover saved on another phone shows here at once (popup for the taker)
      document.addEventListener("erp:cashier",()=>draw().catch(()=>{}));
      let lt=0;addEventListener("erp-live",e=>{const n=(e.detail&&e.detail.t)||[];if(n.some(x=>/shift|cduty/.test(x))){clearTimeout(lt);lt=setTimeout(()=>{if(!document.hidden)draw().catch(()=>{})},400)}});
    }catch(e){}
  }

  // 💼 Cash handed to me (Mohit, 26 Nov 2026): Vishal on the PO page got no sign, the Received ✓ bar was only on the
  // Dashboard. Now a popup comes on any page: Received ✓ or Later (asks again after 10 minutes).
  let cashAsking=false;
  async function cashAsk(c,role,redraw){
    if(cashAsking)return;cashAsking=true;
    try{
      const o=await c.rpc("lwb_acc_shift_list",{p_from:null,p_to:null});if(o.error||!o.data)return;
      const S=o.data,P=S.pending,mine=P&&(P.parts||[]).find(x=>x.to===S.me&&x.status==="PENDING");if(!mine)return;
      const k="lwbCashLater:"+mine.id;let t=0;try{t=Number(sessionStorage.getItem(k))||0}catch(e){}
      if(Date.now()-t<600000)return;
      // Mohit 28 Nov 2026: the person who takes the cash counts the notes himself (giver's count next to each note) and signs.
      try{if(!window.LWBSlip||!window.LWBSlip.receive)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="handover-slip.js?v=20261128s";s.onload=ok;s.onerror=bad;document.head.appendChild(s)})}catch(e){}
      if(window.LWBSlip&&window.LWBSlip.receive){
        const got=await window.LWBSlip.receive({db:c,part:mine,pending:P,me:S.me,onLater:()=>{try{sessionStorage.setItem(k,String(Date.now()))}catch(e){}}});
        if(!got)return;
        toast("Cash received ₹"+Math.round(got).toLocaleString("en-IN"));
        if(typeof window.ERPLiveRefresh==="function")try{window.ERPLiveRefresh()}catch(e){}
        if(role==="manager"){setTimeout(()=>location.reload(),700);return}
        redraw().catch(()=>{});return;
      }
      const rs=v=>"₹"+Math.round(Number(v)||0).toLocaleString("en-IN");
      const split=(P.parts||[]).length>1?"\nCash split: "+P.parts.map(x=>String(x.to_name||"").split(/\s+/)[0]+" "+rs(x.amount)).join(" · "):"";
      const ok=await erpConfirm((P.by_name||"Someone")+" is handing you "+rs(mine.amount)+" cash."+"\n\nCount the cash first, then press Received ✓. If it is different, ask Accounts / Admin."+split,
        {title:"💼 Cash for you",ok:"Received ✓",cancel:"Later"});
      if(!ok){try{sessionStorage.setItem(k,String(Date.now()))}catch(e){}return}
      const x=await c.rpc("lwb_acc_shift_receive",{p_id:Number(mine.id),p_amount:null,p_note:null});
      if(x.error){await erpAlert(x.error.message);return}
      toast("Cash received "+rs(mine.amount));
      if(role==="manager"){setTimeout(()=>location.reload(),700);return}   // today's cashier: Cashier page comes into the menu
      redraw().catch(()=>{});
    }catch(e){}finally{cashAsking=false}
  }

  // 🚨 Urgent task siren: full-screen alarm + siren sound on any page when an urgent task rings
  // (task-siren.js, lwb_task_siren_setup.sql). Until the SQL is run nothing shows.
  async function taskSiren(role){
    try{
      if(vaOn())return;
      if(["admin","driver"].includes(String(role||"").toLowerCase()))return; // 🔕 Admin: no siren of any kind (Mohit 9 Dec 2026); driver: no Tasks (23 Dec 2026)
      const c=window.__lwbBellClient;if(!c||!role)return;
      const {data}=await c.auth.getSession();const user=data&&data.session&&data.session.user;if(!user)return;
      if(!window.LWBSiren)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="task-siren.js?v=20261229";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBSiren.init({db:c,user,role});
    }catch(e){}
  }

  // 🏷 ONE brand picker for the whole site, next to the page name (Mohit, 19 Nov 2026):
  // All brands / Coca-Cola / Rajnigandha / any company added later in Companies (lwb_companies).
  // The choice is kept on this device and every page (dashboard, Accounts, stock, PO list ...) shows
  // only that brand; All = every brand together. A Sales Head / Salesman tied to brands in Companies >
  // Team brands gets only those (the database already returns only his SKUs / POs), so one brand = a
  // fixed label, nothing to change. Godown Manager and Driver work on what is assigned: no picker.
  // Page brand chips / drop-downs are hidden and follow this one (brand-filter.js LWBBrand.pick).
  async function brandTop(top,role){
    try{
      if(!window.supabase||!role||role==="warehouse"||role==="driver"||top.querySelector(".erp-brandpick"))return;
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient(URL_,KEY_));
      const {data}=await c.auth.getSession();if(!data||!data.session)return;
      if(!window.LWBBrand)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="brand-filter.js";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      const info=await window.LWBBrand.load(c);
      const list=(info.companies||[]).filter(x=>!info.mine||info.mine.includes(x.id));
      // One brand (Admin gave this login only Coca-Cola, say): no picker and no label at all (Mohit, 6 Dec 2026).
      // Every page already shows only that brand; the saved choice is set to it so pages that read it agree.
      if(list.length===1){if(window.LWBBrand.get(list)!==list[0].id)window.LWBBrand.set(list[0].id);return}
      if(!list.length)return;
      const box=document.createElement("div");box.className="erp-brandpick";box.setAttribute("data-nosearch","");
      const crumb=top.querySelector(".erp-crumb");crumb.after(box);top.classList.add("has-brand");
      // Phone: the top bar has no room for a full name, so a short word shows (All / COCA / RAJNI);
      // tapping opens the normal list with the full names.
      const short=n=>String(n||"").trim().split(/[\s\-_/.]+/)[0].slice(0,5)||String(n||"").slice(0,5);
      const paint=id=>{const b=list.find(x=>x.id===id);box.style.setProperty("--bc",b?b.color||"#ff6a13":"#ff6a13");box.classList.toggle("on",!!b);
        const l=box.querySelector(".bp-l");if(l)l.textContent=b?short(b.name):"All"};
      const v=window.LWBBrand.get(list);
      const sel=document.createElement("select");sel.setAttribute("aria-label","Brand (whole site)");sel.title="Brand for every page";
      sel.innerHTML='<option value="">All brands</option>'+list.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("");
      sel.value=v;box.innerHTML='<i></i><span class="bp-l"></span>';box.appendChild(sel);paint(v);
      sel.onchange=()=>{paint(sel.value);window.LWBBrand.pick(sel.value)};
      document.addEventListener("lwb:brand",e=>{const id=e.detail.id;if(sel.value!==id&&[...sel.options].some(o=>o.value===id)){sel.value=id;paint(id)}});
    }catch(e){}
  }

  // 📅 ONE date filter for the whole site, next to the brand picker (Mohit, 20 Nov 2026): Today / Yesterday /
  // 7 Days / 30 Days / This Month / Custom. Pages with dates load erp-period.js and follow it; their own date
  // filters are gone. Pages without dates (no erp-period.js) show no picker.
  function dateTop(top,role){try{if(window.LWBPeriod)window.LWBPeriod.mountTop(top,role)}catch(e){}}

  /* Clean top bar (Mohit, 18 Dec 2026): "after the header, nothing but notifications, Call, my name (M) and Logout".
     Every page, computer and phone. All other top-bar buttons (search, New PO, WhatsApp share, team chat, What's new,
     View as, Live, Cashier, Profit ON/OFF, shortcuts) are not removed: they move into a menu that opens on M, with a
     label each. Brand + date pickers leave the top bar for the page itself: the Dashboard's top row, else the
     breadcrumb row (right side). Buttons added later by other files are moved the same way (MutationObserver). */
  const MM_KEEP=".lwb-op-wrap,.erp-dial-btn:not(.erp-wa-btn),.erp-avatar,.erp-logout,.erp-mm,.who,.erp-quick";
  const MM_LABEL=[[".erp-newpo","New PO"],[".lwb-pf-btn","Profit show / hide"],[".erp-cashier","Today's cashier"],[".erp-live","Live update"],
    [".lwb-wn-btn","What's new"],[".erp-wa-btn","Share on WhatsApp"],[".lc-fab","Team chat"],[".erp-va-btn","View as user"],[".erp-keys-btn","Keyboard shortcuts"]];
  function slimTop(top,role,page,opts){
    if(!top||top.__lwbSlim)return;top.__lwbSlim=true;
    const user=top.querySelector(".erp-user"),av=user&&user.querySelector(".erp-avatar");if(!user||!av)return;
    document.body.classList.add("erp-slim");
    if(!document.getElementById("erpSlimCss")){const st=document.createElement("style");st.id="erpSlimCss";st.textContent=
      "body.erp-slim .erp-top .erp-search,body.erp-slim .erp-top>.erp-brandpick,body.erp-slim .erp-top>.erp-datepick,body.erp-slim .erp-top .erp-user>.who,body.erp-slim .erp-top .erp-quick{display:none!important}"+
      "body.erp-slim .erp-top .erp-user{margin-left:auto;gap:8px;position:relative}"+
      "body.erp-slim .erp-top .erp-avatar{display:grid!important;place-items:center;cursor:pointer;flex:none;position:relative}"+
      "body.erp-slim .erp-top .erp-avatar[aria-expanded=true]{box-shadow:0 0 0 3px rgba(255,179,133,.6)}"+
      ".erp-mm{position:absolute;top:calc(100% + 8px);right:0;z-index:4600;width:290px;max-width:calc(100vw - 16px);border-radius:12px;box-shadow:0 14px 36px rgba(0,0,0,.3);border:1px solid rgba(255,106,19,.45);padding:8px;display:grid;gap:2px;text-align:left;cursor:default}"+
      ".erp-mm[hidden]{display:none}"+
      ".erp-mm-h{display:flex;align-items:center;gap:10px;padding:6px 8px 10px;border-bottom:1px solid rgba(255,106,19,.35);margin-bottom:4px}"+
      ".erp-mm-h b{display:block;font-size:14px;line-height:1.2}.erp-mm-h small{display:block;font-size:11px;letter-spacing:.06em;font-weight:700;opacity:.75}"+
      ".erp-mm-row{display:flex;align-items:center;gap:10px;min-height:40px;padding:3px 8px;border-radius:8px;cursor:pointer;font-size:13.5px;font-weight:600}"+
      ".erp-mm-row:hover,.erp-mm-row:focus-within{background:rgba(255,255,255,.1)}"+
      ".erp-mm-row .ic{flex:none;min-width:40px;display:flex;justify-content:flex-start}.erp-mm-row .t{flex:1;min-width:0}"+
      ".erp-mm-row .ic>*{position:static!important;margin:0!important}.erp-mm-row .ic .erp-newpo span,.erp-mm-row .ic .erp-dial-btn span,.erp-mm-row .ic .erp-va-btn span{display:none}"+
      ".erp-mm-row .ic .erp-keys-btn{display:inline-flex!important}.erp-mm-row .ic .erp-cashier{max-width:150px}"+
      ".erp-mm-s{display:flex;align-items:center;gap:10px;min-height:40px;padding:3px 8px;border-radius:8px;border:0;background:none;color:inherit;font:600 13.5px var(--erp-font,inherit);cursor:pointer;width:100%;text-align:left}"+
      ".erp-mm-s:hover{background:rgba(255,255,255,.1)}.erp-mm-s svg{width:18px;height:18px;flex:none;margin:0 11px}"+
      ".erp-filters{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto}"+
      ".erp-filters :is(.erp-brandpick,.erp-datepick){margin:0;background:#fff!important;border:1px solid #b8c2cf!important;color:#1f2a33!important;height:34px}"+
      ".erp-filters :is(.erp-brandpick,.erp-datepick) select{color:#1f2a33!important;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23b84300' stroke-width='3'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\")!important}"+
      ".erp-filters select{height:30px!important;min-height:30px!important;padding:0 20px 0 0!important;font-size:13px!important;line-height:30px!important;border:0!important;box-shadow:none!important}"+
      ".erp-filters .erp-datepick>svg{stroke:#b84300!important}.erp-filters .erp-datepick .dp-c{color:#b84300!important;border-left-color:#ffb385!important}"+
      ".erp-filters :is(.erp-brandpick .bp-l,.erp-datepick .dp-l){color:#1f2a33!important}"+
      ".erp-filters .erp-datepick .dp-rg{font-size:12px;font-weight:700;color:#163356;padding:0 6px 0 2px;white-space:nowrap}"+
      "body:has([data-lwb-period-chips]) #dashboard .erp-filters .erp-datepick{display:none!important}"+   // Dashboard home has its own Today / 7 / 30 chips on the same LWBPeriod
      ".erp-bc.erp-bc-f{display:flex;align-items:center;flex-wrap:wrap;gap:6px}"+
      ".erp-mm .erp-mm-out{display:none;border-top:1px solid rgba(255,106,19,.35);border-radius:0 0 8px 8px;margin-top:4px}"+
      "@media(max-width:760px){.erp-mm .erp-mm-out{display:flex}.erp-mm{position:fixed;top:56px;right:8px}.erp-filters{gap:6px}.erp-filters .erp-datepick{max-width:none}"+
      " body.erp-slim.erp-compact .erp-top .erp-avatar{width:34px;height:34px;font-size:14px}}";
      document.head.appendChild(st)}
    // the menu
    const mm=document.createElement("div");mm.className="erp-mm";mm.hidden=true;mm.setAttribute("role","menu");mm.setAttribute("aria-label","My menu");
    const nm=String(opts.name||"User"),rl=(payRoleName(role)||role||"").toUpperCase();
    mm.innerHTML='<div class="erp-mm-h"><span class="t"><b>'+esc(nm)+"</b><small>"+esc(rl)+'</small></span></div>'+
      '<button type="button" class="erp-mm-s" data-mm="find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>Search party, order or page <small style="margin-left:auto;opacity:.65">Ctrl K</small></button>'+
      '<div class="erp-mm-list"></div>';
    if(appMode()&&String(role||"").toLowerCase()!=="admin")mm.insertAdjacentHTML("beforeend",'<button type="button" class="erp-mm-s" data-mm="sec"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>Login &amp; Security</button>');
    mm.insertAdjacentHTML("beforeend",'<button type="button" class="erp-mm-s erp-mm-out" data-mm="out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>Logout</button>');
    const list=mm.querySelector(".erp-mm-list");
    av.setAttribute("role","button");av.tabIndex=0;av.title="My menu";av.setAttribute("aria-haspopup","menu");av.setAttribute("aria-expanded","false");
    user.appendChild(mm);
    const paintBg=()=>{const cs=getComputedStyle(top);mm.style.background=cs.backgroundImage&&cs.backgroundImage!=="none"?cs.backgroundImage+","+cs.backgroundColor:cs.backgroundColor;
      if(!cs.backgroundColor||/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)&&cs.backgroundImage==="none")mm.style.background="#0f4d3c";mm.style.color=cs.color};
    const open=on=>{mm.hidden=!on;av.setAttribute("aria-expanded",String(on));if(on)paintBg()};
    av.addEventListener("click",e=>{e.stopPropagation();open(mm.hidden)});
    av.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open(mm.hidden)}});
    document.addEventListener("click",e=>{if(!mm.hidden&&!mm.contains(e.target)&&!av.contains(e.target))open(false)});
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!mm.hidden)open(false)});
    mm.addEventListener("click",e=>{
      const s=e.target.closest("[data-mm]");
      if(s){open(false);if(s.dataset.mm==="sec")openSecurity(role);else if(s.dataset.mm==="out")top.querySelector(".erp-logout")?.click();else if(window.LWBCmdK&&LWBCmdK.open)LWBCmdK.open("");else{const i=top.querySelector(".erp-search input");if(i){top.classList.add("mm-find");i.focus()}}return}
      const row=e.target.closest(".erp-mm-row");if(!row)return;
      const el=row.querySelector(".ic>*");if(!el||el.contains(e.target))return;
      const t=el.matches("a,button")?el:el.querySelector("a,button,select,[role=button]")||el;t.click();
    });
    // move every other top-bar button into the menu, with its label
    const move=()=>{
      // other files sometimes add a button next to one already moved: pull those out too
      const loose=[...list.children].filter(c=>!c.classList.contains("erp-mm-row")).concat([...list.querySelectorAll(".erp-mm-row>.ic")].flatMap(ic=>[...ic.children].slice(1)));
      [...user.children].concat(loose).forEach(c=>{
        if(c.parentElement===user&&c.matches(MM_KEEP))return;
        const lab=(MM_LABEL.find(x=>c.matches(x[0]))||[0,""])[1];
        const row=document.createElement("div");row.className="erp-mm-row";row.setAttribute("role","menuitem");
        const ic=document.createElement("span");ic.className="ic";ic.appendChild(c);
        const t=document.createElement("span");t.className="t";t.textContent=lab||c.getAttribute("title")||c.getAttribute("aria-label")||"More";
        row.append(ic,t);
        // keep the old order: New PO first, then the rest as they came
        if(c.matches(".erp-newpo"))list.prepend(row);else list.appendChild(row);
      });
      // keep Dial / bell / M / Logout in this order
      const want=[user.querySelector(":scope>.lwb-op-wrap"),user.querySelector(":scope>.erp-dial-btn:not(.erp-wa-btn)"),av,user.querySelector(":scope>.erp-logout"),mm].filter(Boolean);
      const cur=[...user.children].filter(x=>!x.matches(".who,.erp-quick"));if(want.some((x,i)=>cur[i]!==x))want.forEach(x=>user.appendChild(x));   // only when out of order (no observer loop)
      places();
    };
    // brand + date: out of the top bar, into the page
    const places=()=>{
      const pk=[...top.querySelectorAll(":scope>.erp-brandpick,:scope>.erp-datepick")];if(!pk.length)return;
      const main=document.querySelector(".erp-main");if(!main)return;
      let host=main.querySelector(".erp-filters");
      if(!host){host=document.createElement("div");host.className="erp-filters";host.setAttribute("aria-label","Brand and dates");
        const ph=/^dashboard(\.html)?$/.test(page)&&main.querySelector("#dashboard .erp-pagehead"),bc=main.querySelector(":scope>.erp-bc");
        if(ph){const g=ph.querySelector(".grow");if(g)g.after(host);else ph.appendChild(host)}
        else if(bc){bc.classList.add("erp-bc-f");bc.appendChild(host)}
        else{const row=document.createElement("nav");row.className="erp-bc erp-bc-f";row.appendChild(host);main.prepend(row)}}
      pk.sort((a,b)=>a.classList.contains("erp-brandpick")?-1:1).forEach(p=>host.appendChild(p));
      // The Dashboard's own Today / 7 / 30 chips (lwb-home.js) drive the same LWBPeriod: no second date picker there.
      const chips=document.querySelector("[data-lwb-period-chips]");const dp=host.querySelector(".erp-datepick");if(dp)dp.hidden=!!chips;
      // range written once, next to the picker (e.g. 19/11 – 18/12)
      if(dp&&window.LWBPeriod&&!dp.querySelector(".dp-rg")){const rg=document.createElement("span");rg.className="dp-rg";dp.querySelector(".dp-c").before(rg);
        const paint=r=>{rg.textContent=r.key==="custom"?"":r.from===r.to?r.from.slice(8,10)+"/"+r.from.slice(5,7):r.text.replace("–"," – ")};paint(LWBPeriod.get());LWBPeriod.on(paint)}
    };
    move();
    new MutationObserver(move).observe(user,{childList:true});new MutationObserver(move).observe(list,{childList:true,subtree:true});
    new MutationObserver(places).observe(top,{childList:true});
    window.ERPTopMenu={open:()=>open(true),close:()=>open(false)};
  }

  // 💬 Team Chat: round chat button in the corner of every page, popups for new messages (team-chat.js,
  // lwb_team_chat_setup.sql). Until the SQL is run the button does not show.
  async function teamChat(role){
    try{
      const c=window.__lwbBellClient;if(!c||!role)return;
      const {data}=await c.auth.getSession();const user=data&&data.session&&data.session.user;if(!user)return;
      if(!window.LWBChat)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="team-chat.js";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      await window.LWBChat.init({db:c,user,role});
    }catch(e){}
  }

  // ⏳ Porter rent left empty at transport assignment: popup after 2 hours / at day close (trip-rent.js).
  async function tripRent(role){
    try{
      const c=window.__lwbBellClient;if(!c||!["admin","manager","transport"].includes(String(role||"").toLowerCase()))return;
      if(!window.LWBTrip)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="trip-rent.js";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBTrip.remind(c);
    }catch(e){}
  }

  // 🌙 Evening report: after today's cash handover, Admin gets "Download evening report" (PDF) on any page,
  // again every 5 minutes until it is downloaded (evening-report.js, lwb_evening_report_setup.sql).
  async function eveningReport(role){
    try{
      const c=window.__lwbBellClient;if(!c||String(role||"").toLowerCase()!=="admin")return;
      if(!window.LWBEvening)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="evening-report.js?v=20261126";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBEvening.init({db:c,role});
    }catch(e){}
  }

  // 💜 "Profit ON/OFF" in the top bar: Admin always, others only when Admin allowed them (profit-view.js).
  async function profitSwitch(top,role){
    try{
      const c=window.__lwbBellClient;if(!c||role==="driver")return;
      if(!window.LWBProfit)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="profit-view.js?v=20261231f";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      await window.LWBProfit.init({client:c,mount:top.querySelector(".erp-user")});
    }catch(e){}
  }

  // 📍 Live Tracking: the phone shares its location while the ERP is open
  // (only roles + hours set on the Live Tracking page; see live-location.js).
  async function liveLocation(){
    try{
      const c=window.__lwbBellClient;if(!c)return;
      if(!window.LWBLocation)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="live-location.js?v=20261216sz";s.onload=ok;s.onerror=bad;document.head.appendChild(s)});
      window.LWBLocation.start(c);
    }catch(e){}
  }

  // Older pages: <script src="erp-shell.js" data-auto defer>. Hides the page's
  // own header, wraps the page in the shell and reads the logged-in profile.
  const URL_="https://qstgwhbgbznxemajtave.supabase.co",KEY_="sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
  async function auto(){
    const old=document.querySelector("body > header, body > .header");
    if(old)old.classList.add("erp-old-header");
    const wrap=document.createElement("div");wrap.className="erp-main";
    [...document.body.childNodes].forEach(n=>{if(!(n.nodeType===1&&n.tagName==="SCRIPT"))wrap.appendChild(n)});
    document.body.prepend(wrap);
    let role="",name="",client=null;
    try{
      client=window.supabase.createClient(URL_,KEY_);
      const {data}=await client.auth.getSession();
      const user=data&&data.session&&data.session.user;
      // Not logged in on this site (e.g. a new preview link): go to Login instead of showing page errors.
      if(!user){location.replace("login.html");return}
      if(user){
        const p=await client.from("user_profiles").select("role,full_name").eq("id",user.id).single();
        role=String((p.data&&p.data.role)||"").toLowerCase().trim();
        name=(p.data&&p.data.full_name)||user.email||"";
      }
    }catch(e){}
    mount({role,name,onLogout:async()=>{try{await client.auth.signOut()}catch(e){}location.replace("login.html")}});
  }
  // Esc closes the popup on top, on every ERP page (esc-close.js).
  if(!window.LWBEsc&&!document.querySelector('script[src*="esc-close.js"]')){const s=document.createElement("script");s.src="esc-close.js";document.head.appendChild(s)}
  // Every list row opens its detail (PO → items, party → bills): erp-list.js has the popup + LWBDrill.
  if(!window.ERPList&&!document.querySelector('script[src*="erp-list.js"]')){const s=document.createElement("script");s.src="erp-list.js";document.head.appendChild(s)}
  // Keyboard first: Enter = next field, arrows in lists, shortcuts (erp-keys.js).
  if(!window.LWBKeys&&!document.querySelector('script[src*="erp-keys.js"]')){const s=document.createElement("script");s.src="erp-keys.js";document.head.appendChild(s)}
  // Every drop-down searches like the SKU box in New PO (erp-select.js).
  if(!window.LWBSelect&&!document.querySelector('script[src*="erp-select.js"]')){const s=document.createElement("script");s.src="erp-select.js";document.head.appendChild(s)}
  // Names on icon buttons: mouse over on a computer, press and hold on a phone (erp-tip.js, 25 Dec 2026).
  if(!window.LWBTip&&!document.querySelector('script[src*="erp-tip.js"]')){const s=document.createElement("script");s.src="erp-tip.js?v=20261225a";document.head.appendChild(s)}
  // Suggestions under every search box: names on the page + Party / SKU master (erp-suggest.js, Mohit 16 Dec 2026).
  if(!window.LWBSearchSuggest&&!document.querySelector('script[src*="erp-suggest.js"]')){const s=document.createElement("script");s.src="erp-suggest.js?v=20261216sy";document.head.appendChild(s)}
  window.ERPShell={mount,findModules,payHidden,payRoleName,payPage:h=>payHidden()&&payPage(h),onDuty,dutyInfo,security:openSecurity,isApp:appMode,apkBuild,menuFor,viewOnly,menuForMe,hiddenPages,extraPages,pageRole,pageRoleFresh,allPages,icon:svg,alert:erpAlert,confirm:erpConfirm,prompt:erpPrompt,toast,done:erpDone};
  const me=document.currentScript;
  if(me&&me.hasAttribute("data-auto")){
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",auto);else auto();
  }
})();

/* Auto refresh on every ERP page (Mohit, 17 Nov 2026): after anything is saved / approved, the open page
   shows the new data by itself, without the browser Refresh, keeping filters, tab, scroll and popups.
   - This tab: a save that the page did not follow with its own reload -> the page's Refresh runs ~1 s later.
   - Other tabs, phones and users: the save sends a small "changed" note (Supabase Realtime broadcast, plus
     BroadcastChannel for tabs of this browser); every open ERP page gets it and refreshes within ~2-5 s.
   - Tab in the background: refreshes when it comes back. Waits while you type, scroll, select text or
     have a popup open, and runs at most once in 6 s (own save) / once in 20 s (other users' saves, so a
     busy office does not keep every open page reloading its whole list: speed fix, 17 Nov 2026).
   - Speed (17 Dec 2026): another user's save refreshes this page within seconds only when it touched the
     same kind of data this page shows (orders, party, payment, stock...: matched by the table / function
     names the page has read). Other saves wait and are refreshed together at most once a minute, so 30-40
     people saving at once no longer make every open page reload its whole list again and again.
   - Calm pages (Dashboard, Mohit 18 Dec 2026): like Gmail / bank apps, other people's saves never reload the
     page under your eyes. The "Live" chip turns into "New · Update" (tap = update now), and the numbers update
     by themselves quietly at most once in 5 minutes, only when you are not using the page. Your own save still
     shows at once. The update swaps only the numbers (no blank page, no "Loading…").
   The page's own Refresh is used: window.ERPLiveRefresh(), [data-live-refresh], #refresh, #reload or
   #refreshBtn. A page without any of these is left as it is. ERPLive.quiet is true during an auto refresh
   so a page can skip its "Loading..." placeholder. Only the table / function name is sent, no data. */
(function(){
  if(window.ERPLive||!window.fetch)return;
  const PAGE=(location.pathname.split("/").pop()||"index.html");
  // Pages with a form being filled, or no list to refresh.
  const OFF=/^(login|index|order-entry|po-maker|sales-invoice-test|keyboard-shortcuts|offline|privacy|terms|share|404)(\.html)?$/;
  // Writes that are not business data (bells read, chat, GPS, phone alerts, PO drafts while typing, page access).
  const QUIET=/^(erp_notifications|lwb_po_drafts|lwb_sales_invoice_test_drafts|lwb_user_page_access)$|(^|_)(chat|track|tracking_ping|push|login|otp|location|ping|password|draft|drafts|recent)(_|$)/;
  const WRITE_RPC=/(^|_)(save\d*|set|add|approve|request|decide|delete|remove|cancel|create|mark|submit|send|post|receive|review|update|merge|run|start|step|resolve|assign|dispatch|printed|verify|fill|link|import|fix|unadjust|revoke|reply|close|sync|entry\d*|pay|arrived|upsert|edit|reset|returned|deposit|undeposit|reopen|unverify|undo|restore|modify|book)(_|$)/;
  const READ_END=/_(preview|list|queue|get|status|options|info)$/;
  const tabId=Math.random().toString(36).slice(2);
  const CALM=/^dashboard(\.html)?$/.test(PAGE)||!!window.ERPLiveCalm;
  const live={quiet:false,on:!OFF.test(PAGE),last:CALM?Date.now():0,refreshing:false};
  const SELF_GAP=6000,OTHER_GAP=20000,FAR_GAP=60000,CALM_GAP=300000;
  let gesture=0,touch=0,inflight=0,lastRead=0,pending=false,pendingSelf=false,pendingNear=false,timer=0,seenIds=new Set();
  const gap=()=>pendingSelf?SELF_GAP:CALM?CALM_GAP:pendingNear?OTHER_GAP:FAR_GAP;
  // Words of the table / function names this page reads, e.g. "lwb_party_ledger_bal" -> party, ledger, bal.
  const SKIP_WORD=/^(lwb|erp|rpc|the|and|for|by|of|all|my|new|old|get|list|info|status|options|preview|queue|rows|row|data|now|day|today|admin|internal|check|count|log|logs|one|two|apply|after|before|center|main|home|page|auto|v)$/;
  const readWords=new Set();
  function words(name){
    const out=[];
    String(name||"").toLowerCase().split(/[^a-z]+/).forEach(w=>{
      if(w.length<3||SKIP_WORD.test(w)||WRITE_RPC.test(w))return;
      w=w.replace(/ies$/,"y").replace(/(x|ch|sh|ss)es$/,"$1").replace(/([^s])s$/,"$1");
      if(w.length>=3)out.push(w);
    });
    return out;
  }
  function related(tables){
    if(!tables||!tables.length||!readWords.size)return true;
    for(const t of tables){if(t==="manual")return true;const ws=words(t);if(!ws.length)return true;if(ws.some(w=>readWords.has(w)))return true}
    return false;
  }

  // A write counts only right after a real tap / key (so an automatic reload never starts a refresh chain).
  ["pointerdown","keydown","touchstart"].forEach(ev=>document.addEventListener(ev,e=>{if(e.isTrusted){gesture=touch=Date.now()}},{capture:true,passive:true}));
  ["wheel","touchmove","scroll"].forEach(ev=>document.addEventListener(ev,()=>{touch=Date.now()},{capture:true,passive:true}));

  function classify(url,method){
    const m=/\/rest\/v1\/(rpc\/)?([a-z0-9_]+)/i.exec(url);if(!m)return null;
    const name=m[2].toLowerCase(),rpc=!!m[1];
    if(rpc?(method==="GET"||!WRITE_RPC.test(name.replace(/^lwb_/,""))||READ_END.test(name)):(method==="GET"||method==="HEAD"))return {read:true,name};
    return {write:true,name,quiet:QUIET.test(name)};
  }
  const nativeFetch=window.fetch.bind(window);
  window.fetch=function(input,init){
    let info=null;
    try{
      const url=typeof input==="string"?input:(input&&input.url)||"";
      const method=String((init&&init.method)||(input&&input.method)||"GET").toUpperCase();
      if(url.indexOf("/rest/v1/")>0)info=classify(url,method);
    }catch(e){}
    if(!info)return nativeFetch(input,init);
    inflight++;
    if(info.read){lastRead=Date.now();if(readWords.size<400)words(info.name).forEach(w=>readWords.add(w))}
    const userWrite=info.write&&!live.refreshing&&Date.now()-gesture<60e3;
    return nativeFetch(input,init).then(res=>{
      inflight--;
      if(userWrite&&res&&res.ok)wrote(info);
      return res;
    },err=>{inflight--;throw err});
  };

  // ---- after a save ----
  let sendTimer=0,sendNames=new Set();
  function wrote(info){
    const at=Date.now();
    // This tab: if the page itself reads again within 1.2 s it has reloaded; otherwise run its Refresh.
    setTimeout(()=>{if(lastRead<at)want("self")},1200);
    if(info.quiet)return;
    sendNames.add(info.name);
    clearTimeout(sendTimer);sendTimer=setTimeout(()=>{const t=[...sendNames];sendNames.clear();announce(t)},400);
  }
  const vaOn=()=>{try{return !!localStorage.getItem("lwbViewAs")}catch(e){return false}};   // the one on top is not visible in this block
  let bc=null;try{bc=new BroadcastChannel("lwb-live")}catch(e){}
  let chan=null,chanReady=false;
  function announce(tables){
    if(vaOn())return; // View as / 📱 Mobile Demo: nothing was really saved, so other people's pages need no refresh
    const msg={id:tabId+"-"+Date.now(),from:tabId,page:PAGE,t:tables.slice(0,8),at:Date.now()};
    try{bc&&bc.postMessage(msg)}catch(e){}
    try{if(chan&&chanReady)chan.send({type:"broadcast",event:"changed",payload:msg})}catch(e){}
  }
  function heard(msg){
    if(!msg||msg.from===tabId||!msg.id||seenIds.has(msg.id))return;
    seenIds.add(msg.id);if(seenIds.size>200)seenIds=new Set([...seenIds].slice(-100));
    want(related(msg.t)?"other":"far");
    try{dispatchEvent(new CustomEvent("erp-live",{detail:msg}))}catch(e){}
  }
  if(bc)bc.onmessage=e=>heard(e.data);
  function connect(){
    if(chan||!live.on||!window.supabase)return;
    try{
      const c=window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o"));
      chan=c.channel("lwb-live",{config:{broadcast:{self:false}}});
      chan.on("broadcast",{event:"changed"},p=>heard(p&&p.payload));
      chan.subscribe(s=>{chanReady=s==="SUBSCRIBED";dot()});
    }catch(e){chan=null}
  }

  // ---- refresh the page when it is free ----
  function refresher(){
    if(typeof window.ERPLiveRefresh==="function")return window.ERPLiveRefresh;
    const b=document.querySelector("[data-live-refresh],#refresh,#reload,#refreshBtn");
    if(!b||b.disabled||b.offsetParent===null)return null;
    return ()=>b.click();
  }
  function popupOpen(){
    if(document.querySelector(".erp-dlg-back,.cv-back,.erp-ls-back,dialog[open],body.cv-open"))return true;
    // Any other popup: whatever is in the middle of the screen sits in a fixed layer (not the top bar).
    const x=innerWidth/2,y=innerHeight/2;let n=document.elementFromPoint(x,y);
    for(;n&&n!==document.body;n=n.parentElement){
      const cs=getComputedStyle(n);
      if(cs.position==="fixed"&&!n.classList.contains("erp-top"))return n.offsetWidth>innerWidth*.5||n.offsetHeight>innerHeight*.5;
    }
    return false;
  }
  function busyNow(){
    if(document.hidden)return "hidden";
    const a=document.activeElement;
    if(a&&(a.isContentEditable||a.tagName==="TEXTAREA"||(a.tagName==="INPUT"&&!/^(button|submit|checkbox|radio|range|color|file|reset)$/i.test(a.type))))return "typing";
    if(Date.now()-touch<(CALM?15000:4000))return "using";
    try{if(String(getSelection()||"").trim())return "selecting"}catch(e){}
    if(popupOpen())return "popup";
    if(inflight>0)return "loading";
    if(Date.now()-live.last<gap())return "soon";
    return "";
  }
  function want(why){
    if(!live.on)return;
    pending=true;
    if(CALM&&why!=="self"&&why!=="api"){
      // Calm page: show "New · Update" and wait for the quiet 5-minute update (or a tap on the chip).
      dot("new");if(!timer)timer=setTimeout(tryRun,800+Math.random()*4000);
      return;
    }
    if(why==="far"){
      // Not this page's data: wait for the once-a-minute shared refresh (an earlier timer keeps its turn).
      if(!timer)timer=setTimeout(tryRun,800+Math.random()*4000);
      return;
    }
    if(why==="other")pendingNear=true;else pendingSelf=true;
    // Many pages hear one save at the same moment: spread their reloads over a few seconds.
    clearTimeout(timer);timer=setTimeout(tryRun,why==="self"?0:800+Math.random()*2700);
  }
  function tryRun(){
    clearTimeout(timer);timer=0;
    if(!pending)return;
    const b=busyNow();
    if(b==="hidden")return; // visibilitychange runs it
    if(b){timer=setTimeout(tryRun,b==="soon"?gap()-(Date.now()-live.last)+50:1500);return}
    const fn=refresher();if(!fn){pending=pendingSelf=pendingNear=false;return}
    pending=pendingSelf=pendingNear=false;run(fn);
  }
  async function run(fn){
    const keep=[[window,scrollX,scrollY]];
    document.querySelectorAll("[id]").forEach(el=>{if(el.scrollTop>0||el.scrollLeft>0)keep.push([el.id,el.scrollLeft,el.scrollTop])});
    live.refreshing=live.quiet=true;live.last=Date.now();dot("busy");
    try{const r=fn();if(r&&typeof r.then==="function")await r}catch(e){}
    // Wait until the page's reads are done (max 15 s), then put the scroll back.
    const t0=Date.now();while(inflight>0&&Date.now()-t0<15e3)await new Promise(ok=>setTimeout(ok,120));
    await new Promise(ok=>requestAnimationFrame(()=>setTimeout(ok,30)));
    keep.forEach(([el,x,y])=>{
      if(el===window){if(Math.abs(scrollY-y)>2&&Date.now()-touch>1500)scrollTo(x,y);return}
      const n=document.getElementById(el);if(n&&Math.abs(n.scrollTop-y)>2){n.scrollLeft=x;n.scrollTop=y}
    });
    live.refreshing=live.quiet=false;live.last=Date.now();dot("done");
  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&pending)timer=setTimeout(tryRun,600)});
  // Page's own ↻ tapped: that is the update, so the "New · Update" chip goes back to "Live".
  document.addEventListener("click",e=>{if(!CALM||!e.isTrusted||!e.target.closest||!e.target.closest("[data-live-refresh],#refresh,#reload,#refreshBtn"))return;
    pending=pendingNear=false;live.last=Date.now();if(dotEl&&dotEl.classList.contains("new")){dotEl.classList.remove("new");dotEl.lastChild.textContent="Live"}},true);

  // ---- small "Live" dot in the top bar ----
  let dotEl=null,dotT=0;
  function dot(state){
    if(!live.on)return;
    if(!dotEl){
      const u=document.querySelector(".erp-top .erp-user");if(!u)return;
      dotEl=document.createElement("span");dotEl.className="erp-live";dotEl.setAttribute("role","status");
      dotEl.innerHTML='<i aria-hidden="true"></i><span>Live</span>';u.prepend(dotEl);
      dotEl.addEventListener("click",()=>{if(!dotEl.classList.contains("new"))return;const fn=refresher();if(!fn)return;clearTimeout(timer);timer=0;pending=pendingSelf=pendingNear=false;run(fn)});
    }
    const at=live.last?new Date(live.last).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Kolkata"}):"";
    dotEl.classList.toggle("off",!chanReady&&!bc);
    if(state==="new"&&!dotEl.classList.contains("busy")){dotEl.classList.add("new");dotEl.lastChild.textContent="New · Update";dotEl.title="New changes saved by the team. Tap to update now (updates by itself within 5 min)."}
    if(state==="busy"||state==="done")dotEl.classList.remove("new");
    if(!dotEl.classList.contains("new"))dotEl.title=(CALM?"Live: numbers update quietly every few minutes. Tap ↻ to update now.":"Auto refresh is on: changes saved by anyone show here by themselves.")+(at?"\nLast auto update: "+at:"");
    if(state==="busy"){dotEl.classList.add("busy");dotEl.lastChild.textContent="Updating"}
    if(state==="done"){clearTimeout(dotT);dotEl.classList.remove("busy");dotEl.classList.add("done");dotEl.lastChild.textContent="Updated";
      dotT=setTimeout(()=>{dotEl.classList.remove("done");dotEl.lastChild.textContent="Live"},2500)}
  }
  function boot(){connect();dot();if(!dotEl){let n=0;const iv=setInterval(()=>{dot();if(dotEl||++n>20)clearInterval(iv)},500)}}
  if(live.on){if(document.readyState==="complete")setTimeout(boot,800);else addEventListener("load",()=>setTimeout(boot,800))}

  window.ERPLive={get quiet(){return live.quiet},get on(){return live.on},set on(v){live.on=!!v;if(!v&&dotEl)dotEl.remove()},
    refresh:()=>want("api"),changed:t=>announce([].concat(t||"manual")),_classify:classify};
})();

/* Old page guard (23 Dec 2026): a phone opened a Gate Pass page kept from before an update and its button failed. The page on
   screen is compared with the page on the server (its scripts). Older: it opens again by itself when nobody has touched it yet,
   else a small bar asks to refresh, so nothing typed is lost. One automatic refresh per change, so it can never loop. */
(function(){
  "use strict";
  if(!/^https?:$/.test(location.protocol)||window.top!==window||!window.DOMParser)return;
  let touched=false,last=0,busy=false,mine=null; // mine: scripts of this page when it opened
  ["pointerdown","keydown","input","change"].forEach(t=>document.addEventListener(t,e=>{if(e.isTrusted)touched=true},true));
  const own=d=>[...d.querySelectorAll("script")].map(s=>s.getAttribute("src")||s.textContent).filter(t=>t.trim()&&!/cdn-cgi|__CF|cloudflareinsights/.test(t));
  const sig=l=>{let h=0;for(const c of l.join("\n"))h=(h*31+c.charCodeAt(0))|0;return String(h)};
  function bar(){
    if(document.getElementById("lwbOld"))return;
    const b=document.createElement("div");b.id="lwbOld";b.setAttribute("role","alert");
    b.style.cssText="position:fixed;left:10px;right:10px;top:calc(66px + env(safe-area-inset-top));margin:0 auto;max-width:440px;z-index:2147483000;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:#0f2742;color:#fff;font:600 14px/1.35 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)";
    b.innerHTML='<span style="flex:1">This page is an old copy. Refresh it before you work.</span><button type="button" style="border:0;border-radius:9px;background:#ff6a13;color:#0f2742;font:700 14px system-ui,sans-serif;padding:0 14px;min-height:40px;cursor:pointer">Refresh</button>';
    b.querySelector("button").onclick=()=>location.reload();
    (document.querySelector("dialog[open]")||document.body).appendChild(b);
  }
  async function check(){
    if(!mine||busy||document.hidden||Date.now()-last<60000)return;
    busy=true;last=Date.now();
    try{
      const r=await fetch(location.pathname+location.search,{cache:"no-cache",headers:{accept:"text/html"}});
      if(!r.ok||!/text\/html/.test(r.headers.get("content-type")||""))return;
      const have=mine,miss=own(new DOMParser().parseFromString(await r.text(),"text/html")).filter(t=>!have.has(t));
      if(!miss.length)return;
      const k="lwb_old:"+location.pathname,s=sig(miss);let done=true;
      try{done=sessionStorage.getItem(k)===s;if(!done&&!touched)sessionStorage.setItem(k,s)}catch(e){}
      if(!touched&&!done)location.reload();else if(!done)bar();
    }catch(e){}finally{busy=false}
  }
  const start=()=>{mine=new Set(own(document));setTimeout(check,400)};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
  window.addEventListener("pageshow",e=>{if(e.persisted){last=0;check()}});
  setInterval(check,600000);
})();
