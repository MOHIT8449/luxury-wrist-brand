/* Vehicles out for delivery: payment on the spot, and the day report that must come to 0 (Mohit, 28 Dec 2026, voice).
   A big button on the Dashboard with the number still to update. The list has two tabs, like Bills to make / Bills made:
     To update  a vehicle that is not back yet, or goods delivered / taken but not paid
     Updated    paid, on credit, or the reason why it is not back (asked again the next day)
   Each PO has two buttons: Payment (part or full) or Credit (nothing received). Both mark it Delivered. A vehicle that is
   still out has a small Not back, which takes the reason.
   Payment opens the Party payment popup right here (party-pay.js). Self Pickup, Cash Sale, Direct vehicle: same two buttons,
   never marked Delivered here. On the Dashboard of the Cashier, today's cashier, Accounts and Admin,
   and as a button next to Party payment on both Accounts pages (Mohit, 28 Dec 2026).
   nightOk(): the Cashier hands over the night cash / closes the day only at 0 (accounts-dashboard.html).
   lwb_out_day / lwb_out_answer (lwb_payment_delivered_setup.sql) decide; refused or not installed = no button. */
(function(){
  "use strict";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num=v=>Number(v)||0,rs=n=>"₹"+Math.round(num(n)).toLocaleString("en-IN"),s1=(n,w)=>n+" "+w+(n===1?"":"s");
  const when=v=>v?new Date(v).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"numeric",minute:"2-digit"}):"";
  const hour=()=>new Date(Date.now()+330*60e3).getUTCHours();   // IST
  const due=r=>r.bill_amount==null?null:Math.max(0,num(r.bill_amount)-num(r.paid)),paid=r=>due(r)!=null&&due(r)<=0.5;
  const PAGE="accounts-dashboard.html#cash",NIGHT=18,REMIND=19;   // from 6 PM the cash handover waits for 0; from 7 PM the list opens by itself
  const WHY={MARKET:"Still in the market",BREAKDOWN:"Vehicle breakdown",SHOP_CLOSED:"Shop closed",COMING_BACK:"Goods coming back"};
  const KIND={SELF:"Self pickup",CASH:"Cash sale",DIRECT:"Direct vehicle",NOVEH:"No vehicle"};
  let C=null,host=null,ROLE="",D=null,panel=null,tab="todo",find="",info=null,busy=false,timer=0,after=null,opt={};

  const css=`#cashOut[hidden]{display:none!important}
.co-b{display:flex;align-items:center;gap:12px;width:100%;max-width:520px;min-height:76px;box-sizing:border-box;padding:12px 14px;margin:0 0 10px;border:0;border-radius:14px;background:#ff6a13;color:#102947;font-family:inherit;text-align:left;cursor:pointer}
.co-b .e{font-size:30px;line-height:1}.co-b .t{flex:1;min-width:0;font-size:19px;font-weight:800;line-height:1.2}.co-b .t small{display:block;font-size:13px;font-weight:600;margin-top:2px}
.co-b .c{flex:none;min-width:52px;padding:0 8px;box-sizing:border-box;border-radius:12px;background:#102947;color:#fff;font-size:28px;font-weight:800;line-height:52px;text-align:center}
.co-b.late{background:#b3122b;color:#fff}.co-b.ok{background:#e6f6ec;color:#0b5a31}.co-b.ok .c{background:#13824a}
@media(max-width:760px){.co-b{max-width:none}}
.hub-acts button.co-i{background:#ff6a13;color:#102947}.hub-acts button.co-i.late{background:#8f0f22;color:#fff}.hub-acts button.co-i.ok{background:#e6f6ec;color:#0b5a31;border:1px solid #9fd4b4}
.co-i b{flex:none;min-width:20px;padding:0 6px;box-sizing:border-box;border-radius:99px;background:#102947;color:#fff;font-size:12.5px;line-height:20px;text-align:center}.co-i.ok b{background:#13824a}
@media(max-width:600px){.hub-acts.co7{grid-template-columns:repeat(4,minmax(0,1fr))}.hub-acts .co-i{position:relative}.co-i b{position:absolute;top:3px;right:4px;min-width:18px;padding:0 5px;font-size:11px;line-height:17px}}
.co-p{position:fixed;inset:0;z-index:1000;background:rgba(16,41,71,.45);display:flex;justify-content:flex-end}
.co-d{position:relative;width:min(620px,100vw);height:100dvh;display:flex;flex-direction:column;background:#f3f5f8;color:#102947}
.co-h{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#102947;border-bottom:3px solid #ff6a13}
.co-h h2{margin:0;font-size:17px;font-weight:800;color:#fff!important}.co-h small{display:block;color:#c9d5e3;font-size:12.5px}
.co-h button{margin-left:auto;min-width:44px;min-height:40px;border:1px solid #5b7391;border-radius:9px;background:transparent;color:#fff;font-size:17px;cursor:pointer}
.co-l{flex:1;overflow:auto;padding:10px 12px 24px}
.co-f{padding:10px 12px 0}.co-f input{width:100%;box-sizing:border-box;min-height:42px;border:1px solid #c6d0db;border-radius:9px;padding:0 12px;font:inherit;font-size:16px;background:#fff;color:#102947}
.co-v{background:#fff;border:1px solid #dbe2ea;border-radius:11px;margin-bottom:9px;overflow:hidden}
.co-vh{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#e8eef5}.co-vh div{flex:1;min-width:0}.co-vh b{font-size:15.5px;font-weight:800}.co-vh small{display:block;font-size:12.5px;color:#54677e}
.co-vh a{text-decoration:none;font-size:18px;padding:6px}
.co-vh button{flex:none;min-height:36px;padding:0 11px;border:1px solid #b9c5d2;border-radius:9px;background:#fff;color:#54677e;font-family:inherit;font-weight:700;font-size:12.5px;cursor:pointer}
.co-r{display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid #eef0f2;font-size:14px}.co-r:first-child{border-top:0}
.co-r .m{flex:1;min-width:0}.co-r .m b{font-weight:700;overflow-wrap:anywhere}.co-r .m small{display:block;color:#54677e;font-size:12.5px}.co-r .m em{font-style:normal;font-weight:700;color:#1d4b85}
.co-r .m .d{white-space:nowrap;color:#b3122b;font-weight:800;font-size:13.5px}.co-r .m em.g{color:#13824a}.co-r .m .bn{color:#102947;font-weight:700;white-space:nowrap}.co-r .m .g{color:#13824a;font-weight:700}
.co-r button{flex:none;min-height:40px;padding:0 12px;border-radius:9px;border:1.5px solid #13824a;background:#13824a;color:#fff;font-family:inherit;font-weight:700;font-size:13px;cursor:pointer}.co-r button.w{background:#fff;border-color:#9a6b00;color:#7a5300}.co-r button.s{background:#fff;color:#0b5a31}
@media(max-width:600px){.co-r{gap:6px;padding:8px 10px}.co-r button{padding:0 9px;font-size:12.5px}.co-r .m small{font-size:12px}.co-r .m .d{font-size:13px}}
.co-t{display:flex;gap:6px;padding:10px 12px 0}.co-t button{flex:1;min-height:42px;border:1px solid #c6d0db;border-radius:9px;background:#fff;color:#102947;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer}.co-t button.on{background:#102947;border-color:#102947;color:#fff}.co-t button b{color:#b3122b}.co-t button.on b{color:#ffb27f}
.co-sh{margin:12px 0 6px;font-size:13.5px;font-weight:800}.co-sh small{font-weight:600;color:#54677e}
.co-pl{display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:700;background:#dbe9fb;color:#173f72}.co-pl.g{background:#d3f0df;color:#0b5a31}.co-pl.a{background:#fff0c9;color:#6b4a00}
.co-a{position:absolute;inset:0;z-index:2;background:rgba(16,41,71,.5);display:flex;align-items:flex-end}.co-a>div{width:100%;max-height:90%;overflow:auto;box-sizing:border-box;background:#fff;border-radius:14px 14px 0 0;padding:14px 14px 18px}
.co-a h3{margin:0 0 8px;font-size:16px}.co-a .o{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.co-a .o button{min-height:48px;border:1.5px solid #c6d0db;border-radius:10px;background:#fff;color:#102947;font:inherit;font-weight:700;font-size:14px;cursor:pointer}.co-a .o button.on{background:#102947;border-color:#102947;color:#fff}
.co-a label{display:flex;align-items:center;gap:9px;padding:6px 0;font-size:14px}.co-a label input{width:20px;height:20px;margin:0;flex:none;accent-color:#102947}.co-a .nt{width:100%;box-sizing:border-box;min-height:42px;border:1px solid #c6d0db;border-radius:9px;padding:0 12px;font:inherit;font-size:16px}
.co-a .f{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}.co-a .f button{min-height:44px;padding:0 18px;border:1px solid #c6d0db;border-radius:9px;background:#fff;color:#102947;font:inherit;font-weight:700;cursor:pointer}.co-a .f .p{background:#13824a;border-color:#13824a;color:#fff}.co-a .f .p:disabled{opacity:.5}
.co-n{padding:18px 0;text-align:center;color:#54677e}`;

  const rows=()=>D?D.rows:[],can=()=>!!D&&D.role!=="accounts";
  // one card per vehicle, the one that went out first on top; the rest is taken by the party itself
  function split(list){
    const by=new Map(),own=[];
    for(const r of list){if(r.kind!=="VEH"){own.push(r);continue}const k=r.vehicle_no+"|"+(r.driver_mobile||r.driver_name||"");if(!by.has(k))by.set(k,[]);by.get(k).push(r)}
    return {veh:[...by.values()],own};
  }
  const todo=()=>rows().filter(r=>r.todo),count=()=>{const s=split(todo());return {v:s.veh.length,o:s.own.length,n:s.veh.length+s.own.length}};
  function button(){
    if(opt.slim)return icon();
    if(!host)return;host.hidden=!D;if(!D)return;
    const c=count(),t=split(rows().filter(r=>r.out_day===D.day));
    const sub=c.n?[c.v?s1(c.v,"vehicle")+" to update":"",c.o?c.o+" to collect":""].filter(Boolean).join(" · "):"✓ All updated";
    host.innerHTML='<button type="button" class="co-b'+(!c.n?" ok":hour()>=REMIND?" late":"")+'" data-co><span class="e">🚚</span><span class="t">Out for delivery<small>'+sub+" · "+t.veh.length+' out today</small></span><span class="c">'+c.n+"</span></button>";
  }
  // Accounts pages: one more button in the row Party payment, Cash In ... (acc-hub.js draws the row again and calls this)
  function icon(){
    if(!host||!opt.slim)return;let b=host.querySelector(".co-i");
    host.classList.toggle("co7",!!D&&host.querySelectorAll("button:not(.co-i)").length>5);
    if(!D){if(b)b.remove();return}
    if(!b){b=document.createElement("button");b.type="button";b.dataset.co="";const f=host.firstElementChild;if(f)f.after(b);else host.append(b)}
    const n=count().n;b.className="co-i"+(!n?" ok":hour()>=REMIND?" late":"");b.title=n?n+" to update":"All updated";
    b.innerHTML='<em>🚚</em><span class="l">Out for delivery</span><span class="s">Delivery</span><b>'+(n||"✓")+"</b>";
    const k=host.children.length-(host.classList.contains("many")?1:0);host.style.setProperty("--n",String(k));   // phone: columns in the row (Return is hidden there)
  }
  function line(r){
    const d=due(r),b=[],id=esc(r.order_id);
    if(r.open&&paid(r)&&can())b.push('<button type="button" data-codl="'+id+'">Delivered</button>');
    else if(r.open||!paid(r)){b.push('<button type="button" data-copay="'+id+'"'+(r.todo?"":' class="s"')+">Payment</button>");if(r.todo&&can())b.push('<button type="button" class="w" data-cocr="'+id+'">Credit</button>')}
    const money=d==null?"bill not made":d>0.5?'<span class="d">due '+rs(d)+"</span>":'<span class="g">paid</span>';
    const tag=r.kind!=="VEH"?KIND[r.kind]:r.not_delivered?"driver: not delivered":!r.open&&r.todo?"✓ Delivered":"";
    const done=r.todo?"":r.open?'<span class="co-pl">'+esc(WHY[r.answer]||"")+"</span>":r.not_delivered?'<span class="co-pl">Not delivered</span>':paid(r)?'<span class="co-pl g">Paid '+rs(r.paid)+"</span>":num(r.paid)>0&&d!=null?'<span class="co-pl a">Paid '+rs(r.paid)+", "+rs(d)+" due</span>":'<span class="co-pl a">Outstanding '+(d==null?"":rs(d))+"</span>";
    const who=!r.todo&&r.answer&&r.by?" "+esc(String(r.by).split(/\s+/)[0])+", "+esc(when(r.at)):"";
    return '<div class="co-r"><span class="m"><b>'+esc(r.kind==="CASH"?r.pay_party:r.party)+"</b><small>"+esc(r.order_no)+(r.bill_no?' · <span class="bn">Bill '+esc(r.bill_no)+"</span>":"")+(r.todo?" · "+money:"")+(tag?" · <em"+(tag==="✓ Delivered"?' class="g"':"")+">"+tag+"</em>":"")+(r.returned?" · <em>return at gate</em>":"")+
      (r.todo&&r.last&&WHY[r.last]?"<br>Last update: "+WHY[r.last]+", "+esc(when(r.at)):"")+"</small>"+(done?"<small>"+done+who+(r.note&&r.open?"<br>"+esc(r.note):"")+"</small>":"")+"</span>"+b.join("")+"</div>";
  }
  function list(){
    if(!panel||!D)return;
    const c=count(),T=rows().filter(r=>r.out_day===D.day),q=find.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const hit=r=>{const t=[r.vehicle_no,r.driver_name,r.order_no,r.party,r.pay_party,r.bill_no].join(" ").toUpperCase();return q.every(w=>t.includes(w)||t.replace(/[^A-Z0-9]/g,"").includes(w))};
    const base=rows().filter(r=>tab==="todo"?r.todo:!r.todo),S=split(base.filter(hit)),upd=split(rows().filter(r=>!r.todo));
    panel.querySelector(".co-h small").textContent=s1(split(T).veh.length,"vehicle")+", "+s1(T.length,"PO")+" went out today";
    panel.querySelector(".co-t").innerHTML=[["todo","To update",c.n],["done","Updated",upd.veh.length+upd.own.length]].map(t=>'<button type="button" data-cot="'+t[0]+'" class="'+(tab===t[0]?"on":"")+'" aria-pressed="'+(tab===t[0])+'">'+t[1]+" <b>"+t[2]+"</b></button>").join("");
    panel.querySelector(".co-l").innerHTML=S.veh.map(g=>{const v=g[0],tel=String(v.driver_mobile||"").replace(/[^\d+]/g,"");
      return '<section class="co-v"><div class="co-vh"><div><b>'+esc(v.vehicle_no)+"</b><small>"+esc(v.driver_name||"Driver")+(v.out_at?" · out "+esc(when(v.out_at)):"")+"</small></div>"+(tab==="todo"&&can()&&g.some(r=>r.open)?'<button type="button" data-conb="'+esc(g.filter(r=>r.open).map(r=>r.order_id).join(","))+'">Not back</button>':"")+(tel?'<a href="tel:'+esc(tel)+'" aria-label="Call the driver">📞</a>':"")+
        "</div>"+g.map(line).join("")+"</section>"}).join("")+
      (S.own.length?'<div class="co-sh">Taken by the party <small>· payment or credit</small></div><section class="co-v">'+S.own.map(line).join("")+"</section>":"")||
      '<div class="co-n">'+(q.length?"No vehicle, party, PO or bill with this name.":tab==="todo"?"✓ 0 left. Every vehicle is updated.":"Nothing updated yet.")+"</div>";
  }
  function close(){if(panel){panel.remove();panel=null;document.body.style.overflow="";document.removeEventListener("keydown",onEsc,true);after=null}}
  // Esc closes the payment popup first, then this list (capture: seen before the popup removes itself)
  const onEsc=e=>{if(e.key!=="Escape"||document.querySelector(".lpp-back,.vh-back,.erp-dlg-back"))return;const a=panel&&panel.querySelector(".co-a");if(a)a.remove();else close()};
  function show(){
    if(panel)return;
    find="";tab="todo";panel=document.createElement("div");panel.className="co-p";
    panel.innerHTML='<div class="co-d" role="dialog" aria-modal="true" aria-label="Out for delivery"><div class="co-h"><div><h2>🚚 Out for delivery</h2><small></small></div><button type="button" data-cox aria-label="Close">✕</button></div><div class="co-t"></div>'+
      '<div class="co-f" data-nosuggest><input type="search" placeholder="🔍 Vehicle, party, PO or bill no." aria-label="Find a vehicle, party, PO or bill number" autocomplete="off"></div><div class="co-l"></div></div>';
    document.body.append(panel);document.body.style.overflow="hidden";document.addEventListener("keydown",onEsc,true);
    panel.querySelector("input").oninput=e=>{find=e.target.value;list()};
    panel.onclick=e=>{const b=e.target.closest("button");
      if(e.target===panel||b&&b.hasAttribute("data-cox"))return close();if(!b)return;const x=b.dataset;
      if(x.cot){tab=x.cot;list();panel.querySelector(".co-l").scrollTop=0}else if(x.copay)pay(x.copay);else if(x.cocr)credit(x.cocr);else if(x.codl)deliver("lwb_out_back",{p_ids:[x.codl]},"Marked Delivered");else if(x.conb)notBack(x.conb.split(","))};
    list();load();party().catch(()=>{});   // party balances load while the person looks for the vehicle
  }
  const say=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k||"success"):null,bad=e=>window.ERPShell&&ERPShell.alert?ERPShell.alert(LWBPartyPay.errText(e)):null;
  async function save(ids,answer,note){
    if(busy)return false;busy=true;
    try{const r=await C.rpc("lwb_out_answer",{p_ids:ids,p_answer:answer,p_note:note||null});if(r.error)throw r.error;
      say(answer==="CREDIT"?"Saved: on credit":"Saved: "+WHY[answer]);await load();return true}
    catch(e){await bad(e);load();return false}finally{busy=false}
  }
  // Nothing received: goods delivered, the whole bill on credit. An open PO asks once, since it also marks Delivered.
  async function credit(id){
    const r=rows().find(x=>x.order_id===id);if(!r||busy)return;
    if(!r.open)return save([id],"CREDIT");
    const d=due(r);if(!await ERPShell.confirm(r.party+" · "+r.order_no+": goods delivered, no payment received"+(d==null?"":". "+rs(d)+" goes to Outstanding")+".",{ok:"Yes, credit"}))return;
    await deliver("lwb_pay_delivered",{p_ids:[id],p_receipt:null},r.order_no+": Delivered, on credit");
  }
  async function deliver(fn,args,ok){
    if(busy)return;busy=true;
    try{const r=await C.rpc(fn,args);if(r.error)throw r.error;info=null;say(ok);await load();party().catch(()=>{})}
    catch(e){await bad(e);load()}finally{busy=false}
  }
  // The vehicle (or some of its POs) is not back: one reason, a note if wanted
  function notBack(ids){
    const R=ids.map(i=>rows().find(r=>r.order_id===i)).filter(Boolean);if(!R.length)return;
    let why="";const a=document.createElement("div");a.className="co-a";
    a.innerHTML='<div role="dialog" aria-label="Not back"><h3>'+esc(R[0].vehicle_no)+" · not back</h3>"+(R.length>1?R.map(r=>'<label><input type="checkbox" checked value="'+esc(r.order_id)+'"><span><b>'+esc(r.party)+"</b> "+esc(r.order_no)+"</span></label>").join(""):"<b>"+esc(R[0].party)+"</b> "+esc(R[0].order_no))+
      '<div class="o">'+Object.keys(WHY).map(k=>'<button type="button" data-why="'+k+'">'+WHY[k]+'</button>').join("")+'</div><input class="nt" maxlength="200" placeholder="Note (optional)" aria-label="Note"><div class="f"><button type="button" data-no>Cancel</button><button type="button" class="p" data-yes disabled>Save</button></div></div>';
    panel.querySelector(".co-d").append(a);
    const ids_=()=>R.length>1?[...a.querySelectorAll("input:checked")].map(i=>i.value):ids,yes=a.querySelector("[data-yes]"),st=()=>{yes.disabled=!why||!ids_().length};
    a.onchange=st;
    a.onclick=async e=>{e.stopPropagation();const b=e.target.closest("button");
      if(e.target===a||b&&b.hasAttribute("data-no"))return a.remove();if(!b)return;
      if(b.dataset.why){why=b.dataset.why;a.querySelectorAll("[data-why]").forEach(x=>x.classList.toggle("on",x===b));return st()}
      if(b===yes&&await save(ids_(),why,a.querySelector(".nt").value.trim()))a.remove()};
  }
  const party=()=>info||(info=LWBPartyPay.load(C).catch(e=>{info=null;throw e}));
  async function pay(id){
    if(busy)return;busy=true;
    try{
      const r=rows().find(x=>x.order_id===id),I=await party(),K=LWBPartyPay.key,cb=after;if(!r)return;
      const again=()=>{info=null;load();if(panel)party().catch(()=>{});if(window.LWBRoleDash)LWBRoleDash.refresh();if(cb)cb();else if(opt.onChange)opt.onChange()};
      const viha=I.viha&&K(I.parentOf(r.pay_party))===K(I.viha.party);
      LWBPartyPay.open({client:C,info:I,...(r.open?{po:id}:{party:viha?r.party:r.pay_party,first:id,brand:r.company_id||undefined}),onDelivered:again,onSaved:x=>{
        say(x.kasarOnly?"Kasar "+rs(x.kasar)+" saved · "+x.party:rs(x.amount)+" received from "+x.party+(num(x.advance)>0.5?" · advance "+rs(x.advance):""));again()}});
    }catch(e){bad(e)}finally{busy=false}
  }
  async function read(day){const r=await C.rpc("lwb_out_day",{p_day:day||null});if(r.error)throw r.error;return {role:"",day:"",...r.data,rows:(r.data&&r.data.rows)||[]}}
  async function load(){
    if(host){
      const may=["admin","accounts","cashier"].includes(ROLE)||(window.ERPShell&&ERPShell.extraPages().includes(PAGE));
      if(!may||(window.ERPShell&&ERPShell.payHidden&&ERPShell.payHidden())){D=null;close();return button()}
    }
    try{D=await read()}catch(e){return button()}   // a failed refresh keeps the last list
    button();list();remind();
  }
  // From 7 PM the list opens by itself for the Cashier, again every 30 minutes, until it is 0
  function remind(){
    if(!host||opt.slim||panel||!D||D.role!=="cashier"||hour()<REMIND||!todo().length||(window.LWBViewAs&&LWBViewAs.on&&LWBViewAs.on())||document.querySelector(".lpp-back,.vh-back,.erp-dlg-back,.gdn"))return;
    let t=0;try{t=Number(localStorage.getItem("lwbOutAsk"))||0}catch(e){}
    if(Date.now()-t<30*60e3)return;try{localStorage.setItem("lwbOutAsk",String(Date.now()))}catch(e){}
    show();
  }
  function style(){if(!document.getElementById("coCss")){const s=document.createElement("style");s.id="coCss";s.textContent=css;document.head.append(s)}}
  // o.slim = a button in the row of node (Accounts pages, never opens by itself); o.onChange = read that page again after a payment
  function mount(node,client,role,o){
    if(!node||!window.LWBPartyPay)return;
    C=client;host=node;ROLE=role;opt=o||{};style();
    node.onclick=e=>{if(e.target.closest("[data-co]"))show()};
    document.addEventListener("erp:access",load);document.addEventListener("erp:duty",load);
    clearInterval(timer);timer=setInterval(()=>{if(!document.hidden)load()},90000);
    load();
  }
  // Cash handover from 6 PM (no day) / Close day (day): true = go on. The Cashier must bring the list to 0; Admin is never stopped.
  async function nightOk(client,day,onPaid){
    if(!day&&hour()<NIGHT)return true;
    C=client;style();let d;try{d=await read(day)}catch(e){return true}   // the list cannot load: cash work is not stopped
    const n=d.rows.filter(r=>r.todo);if(d.role!=="cashier"||!n.length)return true;
    D=d;const c=count();
    await ERPShell.alert("Update these first: "+[c.v?s1(c.v,"vehicle"):"",c.o?s1(c.o,"collect-only PO"):""].filter(Boolean).join(" and ")+" of Out for delivery. For each PO choose Payment or Credit, or Not back if the vehicle is still out. Then "+(day?"close the day":"hand over the cash")+".");
    show();after=onPaid||null;return false;
  }
  window.LWBCashOut={mount,nightOk,icon};
})();
