/* LWB phone design (Mohit, 30 Dec 2026; approved preview "six fixes of the reel"). PHONE ONLY (760 px and less).
 * Shared parts, so every page looks and works the same (rules: docs/page-design.md):
 *   1 one stats card, swipe (.lp-deck)            4 swipe a row left for Edit / Print / Reject
 *   2 one filter button with a menu (.lp-fb)      5 check boxes only after Select
 *   3 one-line rows, details on tap (.lp-sum)     6 New PO as a sheet from the + button
 * Nothing is saved, approved or read with a new right here: every button presses the page's own button or function, and
 * the only read (SKU lines of an opened PO) uses the page's own login. On a computer this file does nothing. */
(function(){
  "use strict";
  if(window.LWBPhone)return;
  const D=document,B=D.body,MQ=matchMedia("(max-width:760px)"),still=()=>matchMedia("(prefers-reduced-motion:reduce)").matches;
  const $=(s,r)=>(r||D).querySelector(s),$$=(s,r)=>[...(r||D).querySelectorAll(s)];
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const txt=e=>e?e.textContent.replace(/\s+/g," ").trim():"";
  const P={filter:"M4 6h16M7 12h10M10 18h4",check:"M5 12l5 5 9-11",edit:"M4 20h4L19 9l-4-4L4 16zM13 7l4 4",print:"M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z",x:"M6 6l12 12M18 6L6 18",eye:"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",open:"M5 12h14M13 6l6 6-6 6",truck:"M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",cash:"M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",clock:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2"};
  const ic=(n,w)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(w||2)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+P[n]+'"/></svg>';
  const initials=n=>{const w=String(n||"").replace(/[^A-Za-z0-9 ]/g," ").trim().split(/\s+/).filter(Boolean);return((w[0]||"?")[0]+(w[1]?w[1][0]:"")).toUpperCase()};
  const toast=t=>window.ERPShell&&ERPShell.toast&&ERPShell.toast(t);

  /* ---------- 2. Filter button + menu ---------- */
  // get() -> [{head, items:[{t, n, on, run}]}]; the pill shows the picked item of the first group.
  let menu=null;
  function shut(back){if(!menu)return;const b=menu.btn;menu.el.remove();menu=null;b.setAttribute("aria-expanded","false");if(back&&b.isConnected)b.focus({preventScroll:true})}
  function openMenu(btn,get){
    if(menu){shut();return}
    const gs=get(),el=D.createElement("div");el.className="lp-menu";el.setAttribute("role","menu");
    el.innerHTML=gs.map((g,i)=>"<b>"+esc(g.head)+"</b>"+g.items.map((x,k)=>'<button type="button" role="menuitemradio" aria-checked="'+!!x.on+'" data-m="'+i+":"+k+'"><i>'+(x.on?ic("check",2.6):"")+"</i><span>"+esc(x.t)+"</span>"+(x.n==null||x.n===""?"":"<em>"+esc(x.n)+"</em>")+"</button>").join("")).join("");
    B.append(el);btn.setAttribute("aria-expanded","true");
    const r=btn.getBoundingClientRect(),nav=$(".erp-bnav"),end=nav&&nav.offsetHeight?nav.getBoundingClientRect().top:innerHeight;
    el.style.top=Math.round(r.bottom+8)+"px";el.style.maxHeight=Math.max(200,end-r.bottom-20)+"px";
    menu={btn,el};
    el.onclick=e=>{const b=e.target.closest("[data-m]");if(!b)return;const [i,k]=b.dataset.m.split(":");shut(true);gs[i].items[k].run()};
    ($("[aria-checked=true]",el)||$("button",el)).focus({preventScroll:true});
  }
  D.addEventListener("pointerdown",e=>{if(menu&&!e.target.closest(".lp-menu")&&!menu.btn.contains(e.target))shut()},true);
  D.addEventListener("keydown",e=>{if(!menu)return;
    if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();shut(true)}
    else if(/^Arrow(Up|Down)$/.test(e.key)){e.preventDefault();const b=$$("button",menu.el),i=b.indexOf(D.activeElement);b[(i+(e.key==="ArrowDown"?1:b.length-1))%b.length].focus()}},true);
  function pill(host,get,label){
    let b=$(".lp-fb",host);
    if(!b){b=D.createElement("button");b.type="button";b.className="lp-fb";b.setAttribute("aria-haspopup","menu");b.setAttribute("aria-expanded","false");host.append(b);b.onclick=()=>openMenu(b,b._get)}
    b._get=get;const g=get()[0],on=g&&g.items.find(x=>x.on),t=on?on.s||on.t:label;
    b.innerHTML=ic("filter")+"<span>"+esc(t)+"</span>";b.setAttribute("aria-label",label+": "+t);return b;
  }

  /* ---------- 3, 4, 5. Rows ---------- */
  // o: {name, flags:[[text,class]], sub, amt, when, swipe:[{t,ic,cls,run}]}
  function sumHtml(o){
    return '<div class="lp-swb" inert>'+o.swipe.map((s,i)=>'<button type="button" data-sw="'+i+'" class="'+(s.cls||"")+'"><i>'+ic(s.ic)+"</i>"+esc(s.t)+"</button>").join("")+"</div>"+
      '<div class="lp-fr" role="button" tabindex="0" aria-expanded="false"><span class="lp-tick" aria-hidden="true">'+ic("check",3)+'</span><span class="lp-av" aria-hidden="true">'+esc(initials(o.name))+'</span><span class="lp-nm"><b>'+esc(o.name)+"</b><small>"+
      o.flags.map(f=>'<em class="'+f[1]+'">'+esc(f[0])+"</em>").join(" · ")+(o.flags.length&&o.sub?" · ":"")+esc(o.sub)+'</small></span><span class="lp-rr"><b>'+esc(o.amt)+"</b><small>"+esc(o.when)+"</small></span></div>";
  }
  const rowOf=e=>e.closest("[data-lp]"),fr=r=>$(".lp-fr",r);
  function swipeOff(x){$$(".lp-sw").forEach(r=>{if(r===x)return;r.classList.remove("lp-sw");fr(r).style.transform="";$(".lp-swb",r).inert=true})}
  function toggle(r,on){
    if(on==null)on=!r.classList.contains("lp-open");
    $$(".lp-open").forEach(x=>{if(x!==r){x.classList.remove("lp-open");fr(x)&&fr(x).setAttribute("aria-expanded","false")}});
    r.classList.toggle("lp-open",on);fr(r).setAttribute("aria-expanded",String(on));PG.open=on?r.dataset.lp:null;
    if(on&&PG.opened)PG.opened(r);
  }
  function pick(r){const c=PG.box(r);if(c&&!c.disabled)c.click()}
  function selMode(on){PG.sel=on;B.classList.toggle("lp-sel",on);swipeOff();if(on)$$(".lp-open").forEach(r=>toggle(r,false));else PG.clear();PG.head()}
  // One page's list. box(row) = its own check box; clear() = untick all; head() = redraw the line above the list.
  let PG={sel:false,open:null,box:()=>null,clear(){},head(){}};
  function dress(rows,data){
    rows.forEach(r=>{
      if($(".lp-sum",r))return;
      const o=data(r);if(!o)return;
      const s=D.createElement(r.tagName==="TR"?"td":"div");s.className="lp-sum";s.innerHTML=sumHtml(o);s._sw=o.swipe;
      r.dataset.lp=o.id;r.prepend(s);
      if(PG.open===o.id)toggle(r,true);
    });
    nudge();
  }
  // A tap on the line opens / closes it (or ticks it while selecting). Caught first, so the page's own row click stays for the details.
  let noClick=false;
  D.addEventListener("click",e=>{
    if(!MQ.matches||!e.target.closest)return;
    if(noClick){noClick=false;if(e.target.closest(".lp-sum,.lp-deck")){e.stopPropagation();e.preventDefault();return}}
    const s=e.target.closest(".lp-sum");if(!s)return;
    e.stopPropagation();const r=rowOf(s),b=e.target.closest("[data-sw]");
    if(b){swipeOff();s._sw[b.dataset.sw].run(r);return}
    if(r.classList.contains("lp-sw")){swipeOff();return}
    if(PG.sel)pick(r);else toggle(r);
  },true);
  D.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.classList&&e.target.classList.contains("lp-fr")){e.preventDefault();e.target.click()}});
  let dr=null;
  D.addEventListener("pointerdown",e=>{
    noClick=false;dr=null;if(!MQ.matches||e.button||!e.target.closest)return;
    const f=e.target.closest(".lp-fr"),k=e.target.closest(".lp-dk[data-d='0']");
    if(!e.target.closest(".lp-swb"))swipeOff(f&&rowOf(f));
    if(k)dr={k,x:e.clientX,y:e.clientY,d:0};
    else if(f&&!PG.sel&&$(".lp-swb",rowOf(f)).children.length)dr={f,w:$(".lp-swb",rowOf(f)).offsetWidth,o:rowOf(f).classList.contains("lp-sw"),x:e.clientX,y:e.clientY,d:0};
  });
  D.addEventListener("pointermove",e=>{
    if(!dr)return;const x=e.clientX-dr.x,y=e.clientY-dr.y;
    if(!dr.on){if(Math.abs(y)>10&&Math.abs(y)>Math.abs(x)){dr=null;return}if(Math.abs(x)<8)return;dr.on=true;(dr.k||dr.f).classList.add("drag")}
    if(dr.k){dr.d=x;dr.k.style.transform="translateX("+x+"px) rotate("+x/28+"deg)"}
    else{dr.d=Math.min(0,Math.max(-dr.w-16,x-(dr.o?dr.w:0)));dr.f.style.transform="translateX("+dr.d+"px)"}
  });
  const drop=()=>{const g=dr;dr=null;if(!g||!g.on)return;noClick=true;setTimeout(()=>noClick=false,60);const e=g.k||g.f;e.classList.remove("drag");
    if(g.k){e.style.transform="";if(Math.abs(g.d)>55)deckGo(e.parentNode,g.d<0?1:-1);return}
    const r=rowOf(e),on=g.d<-g.w/2.4;r.classList.toggle("lp-sw",on);e.style.transform=on?"translateX(-"+g.w+"px)":"";$(".lp-swb",r).inert=!on};
  D.addEventListener("pointerup",drop);D.addEventListener("pointercancel",drop);
  // The first row moves a little, once on each phone, to show that rows can be swiped.
  function nudge(){let seen=1;try{seen=localStorage.lwbSwipeHint}catch(e){}
    const f=$(".lp-fr");if(seen||!f||still()||!f.previousSibling.children.length)return;try{localStorage.lwbSwipeHint=1}catch(e){}
    setTimeout(()=>f.isConnected&&f.animate([{transform:"none"},{transform:"translateX(-76px)",offset:.35},{transform:"translateX(-76px)",offset:.6},{transform:"none"}],{duration:1100,easing:"ease-in-out"}),700)}
  // The line above a list: "5 orders · ₹3.9 L        Select"
  function lineHead(left,canSel){return '<span>'+left+"</span>"+(canSel?'<button type="button" class="lp-link" data-lpsel>'+(PG.sel?"Done":"Select")+"</button>":"")}
  D.addEventListener("click",e=>{if(e.target.closest&&e.target.closest("[data-lpsel]"))selMode(!PG.sel)});
  const ago=t=>{const s=(Date.now()-new Date(t))/6e4;return !(s>=0)?"":s<60?Math.max(1,Math.round(s))+" min":s<1440?Math.floor(s/60)+" h":Math.floor(s/1440)+" d"};
  const short=n=>{n=Number(n)||0;return n>=1e7?"₹"+(n/1e7).toFixed(2)+" Cr":n>=1e5?"₹"+(n/1e5).toFixed(2)+" L":"₹"+Math.round(n).toLocaleString("en-IN")};
  const nf=n=>Math.round(Number(n)||0).toLocaleString("en-IN");

  /* ---------- 1. Stats card ---------- */
  // cards: [{k, t, big, sub, cls, art, go, x}] ; same element is kept, so numbers can refresh while the person looks.
  function deck(box,cards){
    let i=Math.min(Number(box.dataset.i)||0,cards.length-1);box.dataset.i=i;box.classList.add("lp-deck");
    box.innerHTML=cards.map(c=>'<button type="button" class="lp-dk '+c.cls+'" data-k="'+c.k+'"><small>'+esc(c.t)+'</small><b class="big">'+esc(c.big)+'</b><span class="sb">'+esc(c.sub||"")+"</span>"+(c.x||"")+'<span class="art" aria-hidden="true">'+(c.art||"")+"</span></button>").join("")+
      '<div class="lp-dots" role="group" aria-label="Cards">'+cards.map((c,n)=>'<button type="button" data-dot="'+n+'" aria-label="'+esc(c.t)+'"></button>').join("")+"</div>";
    $$(".lp-dk",box).forEach((e,n)=>e.onclick=()=>cards[n].go&&cards[n].go());
    $$("[data-dot]",box).forEach(e=>e.onclick=()=>{box.dataset.i=e.dataset.dot;deckSet(box)});
    deckSet(box);
  }
  function deckSet(box){const c=$$(".lp-dk",box),n=c.length,i=Number(box.dataset.i)||0;
    c.forEach((e,k)=>{const d=(k-i+n)%n;e.dataset.d=Math.min(d,3);e.tabIndex=d?-1:0;e.setAttribute("aria-hidden",String(!!d))});
    $$("[data-dot]",box).forEach((e,k)=>{e.classList.toggle("on",k===i);e.setAttribute("aria-current",String(k===i))})}
  function deckGo(box,s){const n=$$(".lp-dk",box).length;box.dataset.i=((Number(box.dataset.i)||0)+s+n)%n;deckSet(box)}

  /* ---------- PO / Sales ---------- */
  function poPage(){
    const area=$("#ordersArea"),tabs=$("#poTabs"),bar=$(".erp-bc.po-top");if(!area||!tabs||!bar||area._lp)return!!(area&&area._lp);
    area._lp=1;
    const get=id=>{try{return orders.find(o=>o.id===id)}catch(e){return null}},ro=()=>{try{return !!VIEW_ONLY}catch(e){return true}},head=()=>{try{return !!CAN_HEAD}catch(e){return false}},pend=o=>{try{return isPending(o)}catch(e){return false}};
    const HEAD=()=>PO_CF_HEAD,lines=new Map();
    const SORT=[["Newest first",null,0],["Highest amount","Amount",-1],["Heaviest first","Weight",-1],["Party name A to Z","Customer",1]];
    const groups=()=>{const s=PO_CF.sorted("po");return [{head:"Stage",items:$$(".po-tab",tabs).map(b=>({t:txt($(".pt-l",b)).replace(/^[^A-Za-z]+/,""),s:[...$(".pt-l",b).childNodes].filter(x=>x.nodeType===3).map(x=>x.nodeValue).join(" ").replace(/^[^A-Za-z]+/,"").trim(),n:txt($("b",b)),on:b.classList.contains("on"),run:()=>b.click()}))},
      {head:"Sort by",items:SORT.map(x=>({t:x[0],on:x[1]?!!s&&s.col===x[1]&&s.dir===x[2]:!s,run:()=>PO_CF.sort("po",x[1],x[2])}))},
      {head:"More",items:[{t:"Filter by date, party, salesman",n:PO_CF.count("po")-(s?1:0)||"",on:B.classList.contains("lp-cf"),run:()=>{B.classList.toggle("lp-cf");const d=$(".lwb-cf-grid",area);if(d)d.open=B.classList.contains("lp-cf")}}]}]};
    const btn=r=>$$(".c-act .act-row button",r),printBtn=r=>btn(r).find(b=>/^Print PO/.test(b.title));
    PG={sel:false,open:null,box:r=>$(".c-no .po-sel",r),clear(){try{if(pickedIds.size)clearSelection()}catch(e){}},
      head(){let h=$("#lpHead");if(!h){h=D.createElement("div");h.id="lpHead";h.className="lp-lh";area.before(h)}
        let l=[];try{l=lastFiltered||[]}catch(e){}
        const n=$$("tr.po-row",area).length;h.hidden=!n;if(!n)return;
        const sum=k=>l.reduce((a,o)=>a+(Number(o[k])||0),0);
        h.innerHTML=lineHead("<b>"+l.length+"</b> order"+(l.length===1?"":"s")+" · <b>"+short(sum("total_amount"))+"</b> · <b>"+nf(sum("total_weight"))+" kg</b>",true)},
      async opened(r){
        const id=r.dataset.lp,box=$(".lp-sk",r);if(!box||box.dataset.done)return;box.dataset.done=1;
        try{if(!lines.has(id)){const q=await db.from("order_items").select("sku_name,ordered_qty,approved_qty").eq("order_id",id).limit(200);if(q.error)throw q.error;lines.set(id,q.data||[])}
          box.innerHTML=lines.get(id).map(x=>"<li><span>"+esc(x.sku_name||"-")+"</span><b>"+nf(x.approved_qty!=null&&x.approved_qty!==""?x.approved_qty:x.ordered_qty)+"</b></li>").join("")}
        catch(e){box.innerHTML="";delete box.dataset.done}}};
    const edit=r=>reviewOrder(r.dataset.lp),next=(r)=>openRow({target:r},r.dataset.lp);
    const run=()=>{
      if(!MQ.matches)return;
      const rows=$$("tr.po-row",area);
      dress(rows,r=>{const c=PG.box(r),id=c&&c.dataset.id,o=get(id);if(!o)return null;
        const late=r.classList.contains("row-late"),pr=txt($(".prio",r)),low=txt($("[data-low]",r));
        const sw=[{t:ro()?"View":"Edit",ic:ro()?"eye":"edit",run:edit}];if(printBtn(r))sw.push({t:"Print",ic:"print",run:x=>printBtn(x).click()});
        return {id,name:o.customer_name||"-",flags:[pr&&[pr.replace(/[^\w ]/g,"").trim(),"bad"],late&&["Late","bad"],low&&["Low rate","warn"]].filter(Boolean),
          sub:(nf(o.total_qty)+" cases · "+nf(o.total_weight)+" kg"),amt:"₹"+(Number(o.total_amount)||0).toLocaleString("en-IN",{maximumFractionDigits:2}),when:ago(o.created_at||o.order_date),swipe:sw}});
      rows.forEach(r=>{const a=$(".c-act .act-row",r),o=get(r.dataset.lp);if(!a||!o||$(".lp-main",a))return;
        const ap=pend(o)&&head()&&!ro(),b=D.createElement("button");b.type="button";b.className="btn lp-main";b.innerHTML=ap?"Check and approve":ro()?"View PO":"Open PO";b.title=b.textContent;b.onclick=e=>{e.stopPropagation();ap?next(r):edit(r)};a.append(b);
        const ul=D.createElement("ul");ul.className="lp-sk";$(".c-act",r).prepend(ul);if(r.classList.contains("lp-open"))PG.opened(r)});
      // The low rate mark is read a moment after the list: add it to the line when it comes.
      rows.forEach(r=>{const l=$("[data-low]",r);if(!l||l._lp)return;l._lp=1;new MutationObserver(()=>{const m=$(".lp-nm small",r);if(m&&txt(l)&&!$(".warn",m))m.insertAdjacentHTML("afterbegin",'<em class="warn">Low rate</em> · ')}).observe(l,{childList:true,subtree:true})});
      if(PG.sel&&!rows.length)selMode(false);
      PG.head();pill(bar,groups,"Stage");
    };
    new MutationObserver(run).observe(area,{childList:true});new MutationObserver(()=>MQ.matches&&pill(bar,groups,"Stage")).observe(tabs,{childList:true});
    PG.run=run;run();return true;
  }

  /* ---------- Approvals ---------- */
  function apPage(){
    const panel=$("#panel"),cards=$("#cards"),bar=$("#page .erp-pagehead");if(!panel||!cards||!bar||!$(".ap-card",cards))return false;if(panel._lp)return true;
    panel._lp=1;
    const groups=()=>[{head:"Waiting for you",items:$$(".ap-card",cards).map(b=>({t:txt($(".t",b)),n:b.classList.contains("zero")?0:txt($(".n",b)),on:b.classList.contains("on"),run:()=>{if(PG.sel)selMode(false);PG.open=null;b.click()}})).sort((a,b)=>(Number(b.n)>0)-(Number(a.n)>0))}];
    PG={sel:false,open:null,box:r=>$("[data-sel]",r),clear(){const a=$("#selAll");if(!a)return;if(a.checked||a.indeterminate){a.checked=true;a.click()}},
      head(){const h=$(".ap-ph",panel);if(!h)return;let b=$("[data-lpsel]",h);const can=!!$("[data-sel]",panel);if(!can){b&&b.remove();return}
        if(!b){b=D.createElement("button");b.type="button";b.className="lp-link";b.dataset.lpsel="1";h.append(b)}b.textContent=PG.sel?"Done":"Select"}};
    const run=()=>{
      if(!MQ.matches)return;
      dress($$(".ap-row",panel),r=>{
        const ref=txt($(".ap-ref",r)),party=txt($(".ap-party",r)),li=$$(".ap-rl>li",r),ln=txt($(".ap-lines li",r)),meta=txt($(".ap-meta",r)),tag=$(".ap-tag",r);
        const act=c=>$(".ap-acts "+c,r),no=act("button.no"),go=act("a.sl-btn"),sw=[];
        if(go)sw.push({t:"Open",ic:"open",run:x=>$(".ap-acts a.sl-btn",x).click()});
        if(no)sw.push({t:"Reject",ic:"x",cls:"r",run:x=>$(".ap-acts button.no",x).click()});
        return {id:r.dataset.id,name:party||ref,flags:[tag&&[txt(tag),tag.classList.contains("bad")?"bad":"ok"],$(".ap-rl .loss",r)&&["Low rate","warn"]].filter(Boolean),
          sub:[party?ref:"",li.length?txt($(".sku",li[0]))+(li.length>1?" +"+(li.length-1)+" more":""):ln||meta].filter(Boolean).join(" · "),amt:txt($(".ap-amt",r)),when:txt($(".ap-when",r)),swipe:sw}});
      if(PG.sel&&!$("[data-sel]",panel))selMode(false);
      PG.head();pill(bar,groups,"Kind");badge();
    };
    new MutationObserver(run).observe(panel,{childList:true});new MutationObserver(()=>MQ.matches&&pill(bar,groups,"Kind")).observe(cards,{childList:true});
    PG.run=run;run();return true;
  }

  /* ---------- 6. New PO as a sheet ---------- */
  function sheet(){
    if(!$("#oeMain"))return false;if($("#lpSheet"))return true;if(!$(".erp-top"))return false;
    const h=D.createElement("div"),dim=D.createElement("div");h.id="lpSheet";dim.id="lpDim";
    h.innerHTML='<i class="grab" aria-hidden="true"></i><button type="button" class="lp-x" aria-label="Close">'+ic("x")+'</button><b class="lp-t"></b><span class="lp-end"></span>';
    B.append(dim,h);
    const t=$("#pageHeading"),set=()=>{$(".lp-t",h).textContent=txt(t).replace("New Sales Order","New PO")};set();new MutationObserver(set).observe(t,{childList:true,characterData:true,subtree:true});
    const dl=$("#draftsLink"),home=dl&&dl.nextSibling,host=dl&&dl.parentNode;
    const place=()=>{if(!dl)return;MQ.matches?$(".lp-end",h).append(dl):host.insertBefore(dl,home)};place();
    (MQ.addEventListener?MQ.addEventListener.bind(MQ,"change"):MQ.addListener.bind(MQ))(place);
    const leave=()=>{let same=false;try{same=D.referrer&&new URL(D.referrer).origin===location.origin&&!/order-entry/.test(D.referrer)}catch(e){}
      B.classList.add("lp-out");setTimeout(()=>{if(same&&history.length>1)history.back();else location.href="dashboard.html"},still()?0:180)};
    let busy=false;
    // What was typed is never lost: closing keeps it as a draft (same as Esc / Draft), and only then leaves.
    const close=async()=>{
      if(busy)return;busy=true;
      try{
        const saved=!$("#savedPoActions").hidden,d=draftState(),any=d.customer||d.items.length;
        if(editOrder){if(!await ERPShell.confirm("Close without saving the changes?",{title:"Edit PO",ok:"Close"}))return;leave();return}
        if(!any||saved||$("#saveBtn").disabled){leave();return}
        const before=currentDraft&&currentDraft.updated_at,id=currentDraft&&currentDraft.id;await saveDraft(true);
        if(currentDraft&&(currentDraft.id!==id||currentDraft.updated_at!==before)){toast("Saved in Drafts");leave()}
      }finally{busy=false}
    };
    $(".lp-x",h).onclick=close;dim.onclick=close;return true;
  }

  // Approvals waiting, as a small number on the bottom bar (counted by the Dashboard / Approvals page, kept for this tab).
  function badge(){const a=$('.erp-bnav a[href="approvals.html"]');if(!a)return;let n="";
    if(window.__lwbApSecs)n=String(__lwbApSecs.reduce((t,s)=>t+(Number(s&&s.count)||0),0));else if($("#page #total b"))n=txt($("#page #total b"));
    try{if(n)sessionStorage.lwbApN=n;else n=sessionStorage.lwbApN||""}catch(e){}
    let em=$("em",a);if(!Number(n)){em&&em.remove();return}if(!em){em=D.createElement("em");a.append(em)}em.textContent=Number(n)>99?"99+":n}
  D.addEventListener("lwb:approvals",badge);setTimeout(badge,600);setTimeout(badge,2500);addEventListener("hashchange",()=>setTimeout(badge,50));

  // Tab and chip rows of a page as one filter button: each menu line presses the page's own tab.
  // get() -> [host, [[head, buttons]]]; an empty row is left out.
  const FILTERS={
    "live-tracking":()=>[$(".lt-tools"),[["View",$$("#tabs button")],["Show",$("#filt").hidden?[]:$$("#filt button")],["Show",$("#rec").hidden?[]:$$("#recFilt button")],["Days",$("#rec").hidden?[]:$$("#recRange button")]]],
    "vehicle-report":()=>[$(".vr-bar"),[["Delivery",$$(".vr-bar>.vr-tab")],["Group by",$$("#subView .vr-tab")]]],
    "inventory":()=>[row("tabs"),[["Stock",$$("#tabs .hc-tab[data-tab]")],["Show",$("#chips").hidden?[]:$$("#chips .hc-chip")]]],
    "stock-transfer":()=>[row("tabs"),[["View",$$("#tabs .erp-pill")]]],
    "purchase-claims":()=>[row("tabs"),[["Claims",$$("#tabs .erp-pill")]]],
    "purchase-register":()=>[row("tabs"),[["Bills",$$("#tabs .pr-tab")]]]
  };
  // A line of our own just above the page's tabs: these pages draw their tab row again and again.
  function row(id){const t=$("#"+id);let r=$(".lp-row");if(t&&!r){r=D.createElement("div");r.className="lp-row";t.before(r)}return r}
  const PAGE=location.pathname.split("/").pop().replace(/\.html$/,"");
  function rowsPage(){
    const get=FILTERS[PAGE],main=$(".erp-main");if(!get||!main||main.hidden||!get()[0]||!get()[1][0][1].length)return false;
    const word=b=>{const c=b.cloneNode(true),n=$("b,.n",c),v=n?txt(n):"";$$("i,b,.n",c).forEach(x=>x.remove());return(txt(c)+(n?" "+v:"")).trim().replace(/^[^\p{L}\p{N}]+/u,"")},on=b=>/(^| )(on|active)( |$)/.test(b.className);
    const groups=()=>get()[1].filter(g=>g[1].length).map(([head,l])=>({head,items:l.map(b=>{const w=word(b),m=/^Last/.test(w)?null:w.match(/^(.+?)\s*\(?(\d+)\)?$/);return{t:m?m[1]:w,n:m?m[2]:"",s:m&&$(".lp-row")?m[1]+" · "+m[2]:"",on:on(b),run:()=>b.click()}})}));
    let was="";const run=()=>{if(!MQ.matches)return;const g=groups(),k=JSON.stringify(g);if(k===was)return;was=k;pill(get()[0],groups,"View")};
    B.classList.add("lp-rows");run();new MutationObserver(run).observe(main,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["class","hidden"]});PG.run=run;return true;
  }

  function start(){let n=0;const page=$("#ordersArea")?poPage:$("#cards")&&$("#panel")?apPage:$("#oeMain")?sheet:FILTERS[PAGE]?rowsPage:null;if(!page)return;
    const t=setInterval(()=>{if(page()||++n>150)clearInterval(t)},100);if(page())clearInterval(t);
    const sync=()=>{shut();if(PG.run){if(MQ.matches)PG.run();else if(PG.sel)selMode(false)}};
    (MQ.addEventListener?MQ.addEventListener.bind(MQ,"change"):MQ.addListener.bind(MQ))(sync)}
  window.LWBPhone={deck,pill,dress,ic,initials,ago,menu:openMenu,close:shut};
  start();
})();
