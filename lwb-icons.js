/* LUXURY WRIST BRAND ERP — one line-icon family in place of emoji (Mohit, 30 Dec 2026). Rules: docs/page-design.md.
   The page keeps writing its emoji; here each one is wrapped in a small box that shows our icon instead. The text itself is
   not changed, so buttons, messages, WhatsApp, print and Excel read the same words as before.
   Runs only on the pages in PAGES (one module at a time). Maps and the Transport Board are left alone. */
(function(){
  if(window.LWBIcons)return;
  const D=document,PAGES="transport-allocation vehicle-report direct-vehicle live-tracking driver-trip driver-delivery driver-collections driver-returns vehicle-return loading-dispatch fleet-master goods-inward inventory sales-return stock-transfer stock-transit opening-stock stock-audit godown-report purchase-claims purchase-register damage-register".split(" ");
  const page=location.pathname.split("/").pop().replace(/\.html$/,"");
  const P={
    truck:"M2 6h11v10H2zM13 9h4l4 4v3h-8M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM19 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    pin:"M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12zM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    list:"M9 4H6v17h12V4h-3M9 3h6v3H9zM9 11h6M9 15h6",
    users:"M12 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM3 20c0-4 2.5-6 6-6s6 2 6 6M16 5.5a3 3 0 0 1 0 5.5M18 14.5c2 .8 3 2.7 3 5.5",
    user:"M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21c0-4.5 3-7 8-7s8 2.5 8 7",
    gear:"M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1",
    call:"M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z",
    mobile:"M7 2h10v20H7zM11 18.5h2",
    cash:"M2 6h20v12H2zM14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM5.5 12h.01M18.5 12h.01",
    camera:"M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
    image:"M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M16.5 9h.01",
    trash:"M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6",
    shop:"M4 10v11h16V10M3 10l2-6h14l2 6c0 3-4.5 3-4.5 0 0 3-4.5 3-4.5 0 0 3-4.5 3-4.5 0 0 3-4.5 3-4.5 0zM10 21v-6h4v6",
    godown:"M3 21V9l9-6 9 6v12M7 21v-8h10v8M7 17h10",
    bank:"M3 9l9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18",
    bill:"M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4",
    box:"M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10",
    key:"M12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM11 11l9 9M16 16l2-2M18.5 18.5l2-2",
    clock:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2",
    warn:"M12 3l10 18H2zM12 10v5M12 18h.01",
    ban:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM5.7 5.7l12.6 12.6",
    refresh:"M20 11a8 8 0 0 0-14-4.5L3 9M3 4v5h5M4 13a8 8 0 0 0 14 4.5L21 15M21 20v-5h-5",
    play:"M7 4l13 8-13 8z",
    bell:"M6 17V10a6 6 0 0 1 12 0v7l2 2H4zM10 21h4",
    sound:"M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11",
    mute:"M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5",
    map:"M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
    gps:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 1v5M12 18v5M1 12h5M18 12h5M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    bulb:"M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 11v2h7v-2A6 6 0 0 0 12 3z",
    join:"M4 5h6v6H4zM14 13h6v6h-6zM10 8h7v5M14 16H7v-5",
    ok:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM8 12.5l3 3 5.5-6",
    no:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM9 9l6 6M15 9l-6 6",
    flag:"M5 22V3h13l-3 4.5L18 12H5",
    lock:"M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
    back:"M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
    fire:"M12 22a6.5 6.5 0 0 0 6.5-6.5c0-4-3-5.5-3.5-9.5-2 1-3 3-3 5-1.5-.5-2-2-2-3.5C7.5 9.5 5.5 12 5.5 15.5A6.5 6.5 0 0 0 12 22z",
    moon:"M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z",
    door:"M5 21V3h11v18M3 21h18M12.5 12h.01",
    history:"M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 8v4l3 2",
    drop:"M12 3c4 5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2-6 6-11z",
    absent:"M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM2 21c0-4.5 2.5-7 7-7 1.5 0 2.800.3 3.800.8M16 16l5 5M21 16l-5 5",
    note:"M5 3h10l4 4v14H5zM9 12h6M9 16h6M14 3v5h5",
    file:"M6 2h8l5 5v15H6zM14 2v5h5",
    files:"M8 2h7l4 4v12H8zM15 2v4h4M5 6v16h11",
    video:"M3 6h12v12H3zM15 10l6-3v10l-6-3z",
    clip:"M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.5 17a1.7 1.7 0 0 1-2.4-2.4L14.5 7.5",
    down:"M12 3v12M7 10l5 5 5-5M4 20h16",
    up:"M12 16V4M7 9l5-5 5 5M4 20h16",
    edit:"M4 20l1-5L16 4l4 4L9 19zM14 6l4 4",
    print:"M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z",
    find:"M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM15.5 15.5L21 21",
    mail:"M3 5h18v14H3zM3 7l9 6 9-6",
    plus:"M12 5v14M5 12h14"};
  const E={"🚚":"truck","🚛":"truck","📍":"pin","📌":"pin","📋":"list","👥":"users","👤":"user","⚙":"gear","📞":"call","📱":"mobile","📲":"mobile","💵":"cash","💰":"cash","📷":"camera","📸":"camera","🖼":"image","🗑":"trash",
    "🏪":"shop","🏬":"shop","🏭":"godown","🏦":"bank","🧾":"bill","📦":"box","🔑":"key","⏳":"clock","⚠":"warn","⛔":"ban","↻":"refresh","⟳":"refresh","🔁":"refresh","▶":"play","🔔":"bell","🔊":"sound","🔇":"mute","🗺":"map",
    "🛰":"gps","💡":"bulb","🧩":"join","✅":"ok","❌":"no","🏁":"flag","🔒":"lock","↩":"back",
    "🔥":"fire","🌙":"moon","🚪":"door","📜":"history","🕘":"history","💧":"drop","🙋":"absent","📝":"note","📄":"file","📑":"files","🎥":"video","📎":"clip","⬇":"down","📥":"down","⬆":"up","📤":"up",
    "✏":"edit","🖨":"print","🔍":"find","✉":"mail","➕":"plus"};
  const DOT={"🟢":"#0f7a43","🔴":"#c0262d","⚪":"#98a2b3","🟡":"#d08700"},TONE={ok:"#0f7a43",no:"#c0262d"};
  const RX=new RegExp("("+Object.keys(E).concat(Object.keys(DOT)).join("|")+")\\uFE0F?","gu");
  const SKIP="script,style,textarea,select,option,title,svg,.lx,[contenteditable],[data-lx-off],.leaflet-container,.lt-map,#map,.da-map,#fleetBoard,.fleet-live,.pb";
  const url=n=>"url(\"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+P[n]+'"/></svg>')+"\")";
  function css(){
    const s=D.createElement("style");s.id="lwbIconsCss";
    s.textContent="@media screen{.lx{display:inline-block!important;width:var(--lx,16px)!important;height:var(--lx,16px);margin:0!important;padding:0!important;font-size:0!important;line-height:0;overflow:hidden;vertical-align:calc(var(--lx,16px)*-.2)}.lx::before{content:\"\";display:block;width:100%;height:100%;background:var(--lc,currentColor);-webkit-mask:var(--li) center/contain no-repeat;mask:var(--li) center/contain no-repeat}"+
      ".lx.dot{width:8px!important;height:8px;margin-right:2px!important;border-radius:50%;vertical-align:1px}.lx.dot::before{-webkit-mask:none;mask:none}:is(h1,h2) .lx{--lx:22px}.lx+.lx{margin-left:4px!important}"+Object.keys(P).map(n=>".lx-"+n+"{--li:"+url(n)+"}").join("")+"}";
    D.head.append(s);
  }
  function wrap(t){
    const s=t.data;RX.lastIndex=0;if(!RX.test(s))return;
    const p=t.parentElement;if(!p||p.closest(SKIP))return;
    const f=D.createDocumentFragment();let at=0;RX.lastIndex=0;
    for(let m;(m=RX.exec(s));){
      if(m.index>at)f.append(s.slice(at,m.index));
      const x=D.createElement("span"),n=E[m[1]];x.className=n?"lx lx-"+n:"lx dot";x.setAttribute("aria-hidden","true");x.textContent=m[0];
      if(DOT[m[1]])x.style.setProperty("--lc",DOT[m[1]]);else if(TONE[n])x.style.setProperty("--lc",TONE[n]);
      f.append(x);at=m.index+m[0].length}
    if(at<s.length)f.append(s.slice(at));
    t.replaceWith(f);
  }
  function scan(root){
    if(root.nodeType===3){wrap(root);return}
    if(root.nodeType!==1||root.closest(SKIP))return;
    const w=D.createTreeWalker(root,NodeFilter.SHOW_TEXT),l=[];while(w.nextNode())l.push(w.currentNode);l.forEach(wrap);
  }
  function start(){
    css();scan(D.body);
    new MutationObserver(ms=>{const l=new Set();for(const m of ms){if(m.type==="characterData")l.add(m.target);else for(const n of m.addedNodes)l.add(n)}
      l.forEach(n=>{if(n.isConnected)scan(n)})}).observe(D.body,{childList:true,subtree:true,characterData:true});
  }
  window.LWBIcons={scan};
  if(!PAGES.includes(page))return;
  D.body?start():D.addEventListener("DOMContentLoaded",start);
})();
