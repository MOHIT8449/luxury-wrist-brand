/* Gate Pass day view (Mohit, 23 Dec 2026, voice + sketch "Your role today: Gate pass").
   Boxes only on the main view; a tap opens the details, or the page where that work is done.
   Today / Yesterday / Last 7 days, nothing older. Counts and quantities only, never a rate or an amount (lwb_gate_dash).
   Used by the Dashboard of today's Gate Pass holder (role-dashboard.js) and gate-pass.html > Day view (also Sales Head, Admin). */
(function(){
  "use strict";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num=v=>Number(v)||0,fmt=n=>(Math.round(num(n)*10)/10).toLocaleString("en-IN"),s1=(n,w)=>fmt(n)+" "+w+(num(n)===1?"":"s");
  const tm=v=>v?new Date(v).toLocaleTimeString("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"}):"";
  const dm=v=>v?new Date(v).toLocaleDateString("en-GB",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short"}):"";
  const plate=v=>v||"No vehicle no.",uniq=a=>[...new Set(a.filter(Boolean))];
  const R=[["TODAY","Today"],["YDAY","Yesterday"],["WEEK","Last 7 days"]];
  const ST={PENDING:["Vehicle given","a"],LOADING:["Loading","a"],GATE:["At the gate","o"],ROAD:["On the road","b"],DELIVERED:["Delivered","g"],NOT_DELIVERED:["Not delivered","o"]};
  let C=null,host=null,range="TODAY",D={},at={},seq=0,dlg=null,scr="",tab="";

  const css=`body.gd-on .la-grid,body.gd-on .lh-tiles,body.gd-on .lh-chips,body.gd-on #dashboard .erp-pagehead{display:none!important}

.gd-top{display:flex;align-items:center;gap:6px;margin:0 0 8px;flex-wrap:wrap}
.gd-top button{flex:1;max-width:150px;min-height:40px;padding:0 10px;border:1px solid var(--erp-line,#dbe2ea);border-radius:9px;background:#fff;color:#102947;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap}
.gd-top button.on{background:#102947;border-color:#102947;color:#fff}
.gd-h{margin:10px 0 5px;font-size:13px;font-weight:700;color:#102947}
.gd-g{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:7px}
.gd-b{min-width:0;min-height:88px;display:flex;flex-direction:column;justify-content:space-between;gap:2px;padding:9px 10px;border:1px solid var(--erp-line,#dbe2ea);border-radius:11px;background:#fff;color:#102947;font-family:inherit;text-align:left;text-decoration:none;cursor:pointer}
.gd-b span{font-size:12.5px;font-weight:600;line-height:1.2}.gd-b b{display:block;font-size:23px;font-weight:800;line-height:1.15}.gd-b small{font-size:12px;color:#54677e;font-weight:600}
.gd-b.hot{border:1.5px solid #ff6a13;background:#fff5ee}.gd-b.hot small{color:#8a3500}
.gd-b:hover{border-color:#1a4170}
.gd-er{padding:12px;border:1px solid #ff6a13;border-radius:11px;background:#fff5ee;color:#8a3500;font-weight:600}
.gd-d{width:min(720px,100vw);max-width:100vw;height:100dvh;max-height:100dvh;margin:0 0 0 auto;padding:0;border:0;background:#f3f5f8;color:#102947;font-family:inherit}
.gd-d::backdrop{background:rgba(16,41,71,.45)}
.gd-d[open]{display:flex;flex-direction:column}
.gd-dh{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#102947;color:#fff;border-bottom:3px solid #ff6a13}
.gd-dh h2{margin:0;font-size:17px;font-weight:800;color:#fff!important}.gd-dh small{display:block;color:#c9d5e3;font-size:12.5px}
.gd-dh button{margin-left:auto;min-width:44px;min-height:40px;border:1px solid #5b7391;border-radius:9px;background:transparent;color:#fff;font-size:17px;cursor:pointer}
.gd-db{flex:1;overflow:auto;padding:10px 12px 24px}
.gd-s{display:flex;background:#fff;border:1px solid #dbe2ea;border-radius:11px;padding:8px 2px;margin-bottom:8px}.gd-s div{flex:1;min-width:0;text-align:center;font-size:12px;color:#54677e;font-weight:600}.gd-s b{display:block;font-size:19px;font-weight:800;color:#102947;line-height:1.2}
.gd-t{display:flex;gap:5px;margin-bottom:8px}.gd-t button{flex:1;min-height:40px;border:1px solid #c6d0db;border-radius:9px;background:#fff;color:#102947;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}.gd-t button.on{background:#102947;color:#fff;border-color:#102947}
.gd-c{background:#fff;border:1px solid #dbe2ea;border-radius:11px;padding:0 12px;margin-bottom:8px}
.gd-r{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid #eef0f2}.gd-r:first-child{border-top:0}
.gd-r>div{flex:1;min-width:0}.gd-r b{font-weight:700}.gd-r small{display:block;color:#54677e;font-size:12.5px;overflow-wrap:anywhere}
.gd-r .v{flex:none;text-align:right;font-weight:800;font-size:15px;white-space:nowrap}
.gd-p{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11.5px;font-weight:700;background:#e8eef5;color:#102947;white-space:nowrap}.gd-p.g{background:#d3f0df;color:#0b5a31}.gd-p.a{background:#ffe9da;color:#8a3500}.gd-p.o{background:#ff6a13;color:#102947}
.gd-a{display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:10px;background:#ff6a13;color:#102947!important;font-weight:800;text-decoration:none!important;margin-bottom:8px}
.gd-n{color:#54677e;font-size:13px;padding:12px 0;text-align:center}
.gd-sh{margin:10px 0 5px;font-size:13.5px;font-weight:800}
.gd-out{display:flex;align-items:center;gap:12px;min-height:76px;box-sizing:border-box;padding:12px 14px;margin:0 0 8px;border-radius:14px;background:#ff6a13;color:#102947!important;text-decoration:none!important}
.gd-out .e{font-size:30px;line-height:1}.gd-out .t{flex:1;min-width:0;font-size:19px;font-weight:800;line-height:1.2}.gd-out .t small{display:block;font-size:13px;font-weight:600;margin-top:2px}
.gd-out .c{flex:none;min-width:52px;padding:0 8px;box-sizing:border-box;border-radius:12px;background:#102947;color:#fff;font-size:28px;font-weight:800;line-height:52px;text-align:center}
.gd-k{min-height:58px;color:#102947!important;text-decoration:none!important}.gd-k .e{flex:none;width:34px;font-size:24px;text-align:center}.gd-k b{font-size:16px}
.gd-out.pur,.gd-out.unl,.gd-out.ret{background:#fff;border:2px solid #102947;width:100%;font-family:inherit;text-align:left;cursor:pointer}
.gd-f{background:#fff;border:1px solid #dbe2ea;border-radius:11px;padding:12px;margin-bottom:8px;display:grid;grid-template-columns:1fr 1fr;gap:10px}
.gd-f label{display:grid;gap:4px;min-width:0;font-size:12.5px;font-weight:700;color:#3b4c61}.gd-f input{font:inherit;font-size:16px;font-weight:700;color:#102947;height:46px;padding:0 11px;border:1.5px solid #c6d0db;border-radius:9px;box-sizing:border-box;width:100%;min-width:0;background:#fff}
.gd-f input:focus{border-color:#1a4170;outline:0}.gd-f .up{text-transform:uppercase}.gd-f .w{grid-column:1/-1}
.gd-f .er{color:#b3261e;font-size:13px;font-weight:700}.gd-f .er:empty{display:none}
.gd-f button{min-height:50px;border:0;border-radius:11px;background:#ff6a13;color:#102947;font:inherit;font-size:17px;font-weight:800;cursor:pointer}.gd-f button:disabled{opacity:.5}
.gd-x{border:1px solid #c6d0db;border-radius:8px;background:#fff;color:#54677e;min-width:40px;min-height:36px;font-size:14px;cursor:pointer}
.gd-x.u{color:#102947;font-weight:800;border-color:#ff6a13;padding:0 8px;font-family:inherit}
.gd-two{display:grid;gap:8px;margin:0 0 8px}.gd-two .gd-out{margin:0}
@media(min-width:761px){.gd-two{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(min-width:1280px){.gd-two{grid-template-columns:repeat(4,minmax(0,1fr))}.gd-two .gd-out .t{font-size:17px}}
.gd-tab .gd-two{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:22px}.gd-tab .gd-out{max-width:none;min-height:132px;padding:0 26px;border-radius:18px}.gd-tab .gd-out .t{font-size:25px}.gd-tab .gd-out .t small{font-size:16px;margin-top:6px}.gd-tab .gd-out .c{min-width:80px;font-size:40px;line-height:80px;border-radius:16px}
.gd-tab .gd-h{font-size:19px;margin-bottom:12px}.gd-tab .gd-g{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.gd-tab .gd-b{min-height:124px;padding:16px 20px;border-radius:16px}.gd-tab .gd-b span{font-size:17px;font-weight:700}.gd-tab .gd-b b{font-size:33px}.gd-tab .gd-b small{font-size:15px}
@media(max-width:700px){.gd-tab .gd-two{grid-template-columns:1fr;gap:10px}.gd-tab .gd-out{min-height:92px;padding:10px 16px}.gd-tab .gd-out .t{font-size:18px}.gd-tab .gd-out .t small{font-size:14px;margin-top:3px}.gd-tab .gd-out .c{min-width:60px;font-size:30px;line-height:60px}.gd-tab .gd-g{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.gd-tab .gd-b{min-height:104px;padding:12px 14px}}
@media(max-width:1000px){.gd-g{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:480px){.gd-g{gap:6px}.gd-b{padding:8px;min-height:84px}.gd-b b{font-size:21px}.gd-b span{font-size:12px}.gd-b small{font-size:11.5px}.gd-top button{max-width:none}}`;

  // Cases and boxes are never added together.
  const qty=items=>{let c=0,b=0;for(const i of items)if(i.u==="BOX")b+=num(i.q);else c+=num(i.q);return [c,b]};
  const qs=([c,b])=>c&&b?fmt(c)+" cs + "+fmt(b)+" IC":b?fmt(b)+" IC":fmt(c)+" cs";
  const all=rows=>rows.flatMap(x=>x.items||[]);
  const by=(rows,f)=>{const m=new Map();for(const r of rows){const k=f(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return [...m]};
  const nv=l=>uniq(l.map(o=>o.veh)).length||(l.length?1:0); // vehicles of these POs
  const pill=s=>'<span class="gd-p '+ST[s][1]+'">'+ST[s][0]+"</span>";
  const row=(a,b,v,tag)=>'<div class="gd-r"><div><b>'+a+"</b>"+(b?"<small>"+b+"</small>":"")+"</div>"+(v||tag?'<span class="v">'+(v||"")+(tag?(v?"<br>":"")+tag:"")+"</span>":"")+"</div>";
  const card=(rows,none)=>'<div class="gd-c">'+(rows.length?rows.join(""):'<div class="gd-n">'+esc(none||"Nothing here.")+"</div>")+"</div>";
  const stats=a=>'<div class="gd-s">'+a.map(x=>"<div><b>"+x[0]+"</b>"+x[1]+"</div>").join("")+"</div>";
  const tabs=(list,cur)=>'<div class="gd-t">'+list.map(t=>'<button type="button" data-gdt="'+t[0]+'" class="'+(t[0]===cur?"on":"")+'">'+t[1]+"</button>").join("")+"</div>";
  const link=(h,t)=>'<a class="gd-a" href="'+h+'">'+t+"</a>";
  const tel=m=>m?' <a href="tel:'+esc(m)+'" aria-label="Call">📞</a>':"";
  const itemsTxt=x=>esc((x.items||[]).map(i=>i.s+" "+fmt(i.q)).join(", "));

  function boxes(d){
    const T=range==="TODAY",n=s=>d.sales.filter(o=>o.state===s),vs=nv,hot=x=>T&&x>0;
    const L=n("LOADING"),G=n("GATE"),P=n("PENDING"),road=n("ROAD"),done=n("DELIVERED"),out=d.sales.filter(o=>["ROAD","DELIVERED","NOT_DELIVERED"].includes(o.state));
    const chk=d.purchase.filter(p=>!p.checked_at).length,pv=uniq(d.purchase.map(p=>p.veh)).length||d.purchase.length;
    const veh=uniq(d.sales.map(o=>o.veh)).length,drv=uniq(d.sales.map(o=>o.driver)).length,st=d.stock.reduce((a,x)=>a+num(x.c),0),A=d.audit;
    const b=(id,label,big,sub,warn)=>({id,label,big,sub,warn});
    return [["Sales and loading",[
      b("sales",T?"Today sales":"Sales",fmt(d.sales.length),done.length+" delivered"+(P.length+L.length+G.length?" · "+(P.length+L.length+G.length)+" pending":"")),
      T?b("loading","Loading now",fmt(vs(L)),s1(vs(P),"vehicle")+" to start"):b("loading","Loaded",fmt(vs(out)),"vehicles"),
      b("out","Out for delivery",fmt(vs(out)),T?vs(G)+" at the gate":s1(out.length,"PO"),hot(vs(G))),
      T?b("gate-pass.html?tab=ret","Return check",fmt(d.returns.todo),d.returns.done+" counted today",hot(d.returns.todo)):b("gate-pass.html?tab=ret","Returns",fmt(d.returns.done),"counted"),
      T?b("gate-pass.html?tab=cash","Cash sale",fmt(num(d.cash.wait)+num(d.cash.ok)+num(d.cash.done)),d.cash.ok?d.cash.ok+" to give":d.cash.wait?d.cash.wait+" with Sales Head":"done today",hot(d.cash.ok)):b("gate-pass.html?tab=cash","Cash sale",fmt(d.cash.done),"done"),
      b("vehicle-gps.html","Vehicle tracking",fmt(vs(road)),"on the road")]],
    ["Purchase and stock",[
      b("purchase",T?"Today purchase":"Purchase",fmt(pv),s1(d.purchase.length,"bill")),
      T?b("gate-pass.html?tab=pur","Purchase check",fmt(chk),"to check",hot(chk)):b("purchase","Purchase check",fmt(d.purchase.length-chk),chk?chk+" not checked":"checked",false),
      b("gate-pass.html?tab=pal","Pallets and sheets",fmt(d.pallet.out_p),"out · "+fmt(d.pallet.back_p)+" back"),
      b("stock","Coca-Cola stock",fmt(st),"cases now"),
      b("stock-audit.html","Night audit",T?(num(A.done)?"✓":"–"):fmt(A.done)+"/"+A.nights,T?(num(A.done)?"done":num(A.draft)?"counting":"not started"):"nights done"),
      b("tasks.html","Pending tasks",fmt(d.task.open),num(d.task.late)?d.task.late+" late":num(d.task.urgent)?d.task.urgent+" urgent":"for you",hot(d.task.late))]],
    ["People",[
      b("people","Vehicles and labour",fmt(veh),s1(drv,"driver")+" · "+fmt(d.labour)+" labour"),
      b("dial-book.html","Dial book","📞","call a number"),
      b("gate-pass.html?tab=gst","Guest entry",fmt(T?d.guest.inside:d.guest.n),T?"inside now":"visitors")]]];
  }
  // The work done most often all day comes first (Mohit, 28 Dec 2026): one press opens every vehicle waiting to go out.
  const outBtn=d=>{const g=d.sales.filter(o=>o.state==="GATE"),v=nv(g);
    return '<a class="gd-out" href="gate-pass.html?tab=out"><span class="e">🚚</span><span class="t">Pending out for delivery<small>'+(g.length?s1(v,"vehicle")+" · "+fmt(g.length)+" PO at the gate":"No vehicle is waiting")+'</small></span><span class="c">'+fmt(v)+"</span></a>"};
  // Second job of the gate (Mohit, 28 Dec 2026): every purchase vehicle that comes in is added at once (lwb_gate_purchase_in_setup.sql).
  let PI=null;
  const purBtn=()=>{if(!PI)return "";const n=PI.rows.length,w=PI.rows.filter(x=>!x.bill).length;
    return '<button type="button" class="gd-out pur" data-gdo="purin"><span class="e">🚛</span><span class="t">+ Add purchase<small>'+(n?s1(n,"vehicle")+" came today"+(w?" · "+fmt(w)+" bill pending":""):"No vehicle added today")+'</small></span><span class="c">'+fmt(n)+"</span></button>"};
  async function loadPI(){try{const x=await C.rpc("lwb_gate_purchase_in_list",{p_range:"TODAY"});if(!x.error&&x.data)PI=x.data}catch(e){}}
  const piList=()=>'<div class="gd-sh">Came today · '+PI.rows.length+"</div>"+card(PI.rows.map(p=>'<div class="gd-r"><div><b>'+esc(p.veh)+"</b> · "+esc(p.inv)+"<small>"+tm(p.at)+(p.driver?" · "+esc(p.driver):"")+tel(p.mobile)+"</small></div>"+
    '<span class="gd-p '+(p.bill?"g":"a")+'">'+(p.bill?"✓ Bill made":"Bill pending")+'</span><button type="button" class="gd-x u" data-gdul="'+esc(p.veh)+'" title="Start unloading, damage">Unload</button><button type="button" class="gd-x" data-gdrm="'+esc(p.id)+'" aria-label="Remove '+esc(p.veh)+'" title="Wrong entry">✕</button></div>'),"No vehicle added yet.");
  const piForm=()=>'<form class="gd-f" id="gdPi" autocomplete="off"><label>Invoice number *<input name="inv" class="up" maxlength="60" required></label><label>Vehicle number *<input name="veh" class="up" maxlength="15" required placeholder="GJ05AB1234"></label>'+
    '<label>Driver name<input name="drv" maxlength="80"></label><label>Driver mobile<input name="mob" type="tel" inputmode="numeric" maxlength="14"></label><div class="er w" role="alert"></div><button class="w">+ Add purchase</button></form>';
  // Third job (Mohit, 29 Dec 2026): Start unloading, damage yes / no, sticker of each damaged plate (unload.js).
  const unBtn=()=>PI?'<button type="button" class="gd-out unl" data-gdul=""><span class="e">📦</span><span class="t">Start unloading<small>Damage or no damage, scan sticker</small></span><span class="c">›</span></button>':"";
  // Fourth job (Mohit, 29 Dec 2026): what a party gives back, goods or sheets / pallets. Entry only: Sales verifies, then stock / balance changes.
  const retBtn=()=>PI?'<button type="button" class="gd-out ret" data-gdo="ret"><span class="e">↩</span><span class="t">+ Add return<small>Goods, sheets or pallets</small></span><span class="c">›</span></button>':"";
  const pick=(u,e,t,s,n)=>'<a class="gd-r gd-k" href="'+u+'"><span class="e">'+e+"</span><div><b>"+t+"</b><small>"+s+"</small></div>"+(num(n)?'<span class="gd-p o">'+fmt(n)+"</span>":"")+'<span class="v">›</span></a>';
  const retPick=()=>{const d=D.TODAY||{};return '<div class="gd-sh">A party gives something back</div>'+card([
      pick("driver-returns.html?add=1","📦","Goods return","Damage, leakage, gasless, expiry or good stock"),
      pick("gate-pass.html?tab=pal&sub=party&add=1","▦","Sheets / pallets return","Count, photo, send to the Sales Head")])+
    '<div class="gd-n" style="padding:0 0 8px">You only make the entry. Stock and the party balance change after Sales verifies it.</div><div class="gd-sh">Our delivery vehicle came back</div>'+card([
      pick("gate-pass.html?tab=ret","🚚","Count returned goods","Return entered by the driver",d.returns&&d.returns.todo),
      pick("gate-pass.html?tab=pal&sub=count","▦","Count pallets of the vehicle","Pallets and sheets that came back")])};
  async function unload(v){
    try{if(!window.LWBUnload)await new Promise((ok,bad)=>{const s=document.createElement("script");s.src="unload.js?v=20261229v";s.onload=ok;s.onerror=()=>bad(Error("Could not load. Check the internet and try again."));document.head.append(s)});
      const u=await C.auth.getUser(),r=await C.from("user_profiles").select("role").eq("id",u.data.user.id).single();
      if(dlg&&dlg.open)dlg.close();LWBUnload.open({client:C,role:String(r.data&&r.data.role||"").toLowerCase().trim(),vehicle:v||null,onDone:()=>{at={};load()}})}
    catch(e){toast(e.message,"error")}
  }
  const toast=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k):0;
  async function piSend(f){
    const v=k=>f.elements[k].value.trim(),er=f.querySelector(".er"),b=f.querySelector("button"),mob=v("mob").replace(/\D/g,"");er.textContent="";
    if(!v("inv")||v("veh").replace(/[^a-z0-9]/gi,"").length<4)return er.textContent="Enter the invoice number and the full vehicle number.";
    if(mob&&mob.slice(-10).length!==10)return er.textContent="Driver mobile must be 10 digits.";
    b.disabled=true;
    try{const x=await C.rpc("lwb_gate_purchase_in_add",{p_invoice:v("inv"),p_vehicle:v("veh"),p_driver:v("drv")||null,p_mobile:mob||null});if(x.error)throw Error(x.error.message);
      toast("Purchase vehicle added");f.reset();await loadPI();dlg.querySelector("#gdPl").innerHTML=piList();paint();f.elements.inv.focus()}
    catch(e){er.textContent=e.message}finally{b.disabled=false}
  }
  async function piDrop(b){
    if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Remove?";setTimeout(()=>{if(b.isConnected){b.dataset.sure="";b.textContent="✕"}},4000);return}
    b.disabled=true;const x=await C.rpc("lwb_gate_purchase_in_remove",{p_id:Number(b.dataset.gdrm)});if(x.error){toast(x.error.message,"error");b.disabled=false;return}
    await loadPI();dlg.querySelector("#gdPl").innerHTML=piList();paint();
  }
  // The same vehicle again: its last driver is filled in (can be changed).
  function piKnown(f){const v=f.elements.veh.value.replace(/[^a-z0-9]/gi,"").toUpperCase(),k=(PI.known||[]).find(x=>x.v===v);if(!k||f.elements.drv.value||f.elements.mob.value)return;f.elements.drv.value=k.d||"";f.elements.mob.value=k.m||""}
  // Shared gate tablet (Mohit, 28 Dec 2026, gate-tablet.html): the same two big buttons and only the gate's own work.
  let TB=false;
  const tabTiles=d=>[["ret","Return check",d.returns.todo,"to count",1],["pur","Purchase check",d.purchase.filter(p=>!p.checked_at).length,"to check",1],["pal","Pallets and sheets",d.pallet.out_p,"out today"],
    ["cash","Cash sale",d.cash.ok,"to give",1],["gst","Guest entry",d.guest.inside,"inside now"],["log","Gate register","›","all entries today"]];
  const tabHome=d=>!d?'<div class="gd-n">Loading…</div>':d.error?'<div class="gd-er">Could not load the numbers. '+esc(d.error)+"</div>":
    '<div class="gd-two">'+outBtn(d)+purBtn()+unBtn()+retBtn()+'</div><div class="gd-h">Other gate work</div><div class="gd-g">'+tabTiles(d).map(t=>'<a class="gd-b'+(t[4]&&num(t[2])>0?" hot":"")+'" href="gate-pass.html?tab='+t[0]+'"><span>'+t[1]+"</span><div><b>"+(t[2]==="›"?"›":fmt(t[2]))+"</b><small>"+t[3]+"</small></div></a>").join("")+"</div>";
  function paint(){
    if(!host)return;
    if(TB){host.innerHTML=tabHome(D.TODAY);return}
    const d=D[range];
    host.innerHTML='<div class="gd-two">'+(D.TODAY&&!D.TODAY.error?outBtn(D.TODAY):"")+purBtn()+unBtn()+retBtn()+"</div>"+'<div class="gd-top" role="group" aria-label="Days">'+R.map(r=>'<button type="button" data-gdr="'+r[0]+'" class="'+(r[0]===range?"on":"")+'" aria-pressed="'+(r[0]===range)+'">'+r[1]+"</button>").join("")+"</div>"+
      (!d?'<div class="gd-n">Loading…</div>':d.error?'<div class="gd-er">Could not load the day view. '+esc(d.error)+"</div>":
      boxes(d).map(([t,l])=>'<div class="gd-h">'+t+'</div><div class="gd-g">'+l.map(b=>{const in_='<span>'+esc(b.label)+"</span><div><b>"+esc(b.big)+"</b><small>"+esc(b.sub)+"</small></div>",c='class="gd-b'+(b.warn?" hot":"")+'"';
        return /\.html/.test(b.id)?"<a "+c+' href="'+b.id+'">'+in_+"</a>":'<button type="button" '+c+' data-gdo="'+b.id+'">'+in_+"</button>"}).join("")+"</div>").join(""));
  }

  // Order / item / party / summary of sales or purchase
  function fourTabs(rows,kind){
    const S=kind==="sales",t=tab||"order",q=qty(all(rows)),item=by(all(rows),i=>i.s).map(([k,l])=>[k,qty(l),l.length]).sort((a,b)=>(b[1][0]+b[1][1])-(a[1][0]+a[1][1]));
    const who=by(rows,r=>(S?r.party:r.sup)||"-").map(([k,l])=>[k,qty(all(l)),l.length]).sort((a,b)=>(b[1][0]+b[1][1])-(a[1][0]+a[1][1])),word=S?"order":"bill";
    return tabs([["order",S?"Order":"Bill"],["item","Item"],["party",S?"Party":"Company"],["sum","Summary"]],t)+
      (t==="item"?card(item.map(x=>row(esc(x[0]),s1(x[2],word),qs(x[1]))))
      :t==="party"?card(who.map(x=>row(esc(x[0]),s1(x[2],word),qs(x[1]))))
      :t==="sum"?card([["Quantity",qs(q)],[S?"Orders":"Bills",fmt(rows.length)],[S?"Parties":"Companies",fmt(who.length)],["Items",fmt(item.length)],["Vehicles",fmt(uniq(rows.map(r=>r.veh)).length)]].map(x=>row(x[0],"",x[1])))
      :card(rows.map(r=>S?row(esc(r.party),esc(r.no)+" · "+esc(plate(r.veh))+"<br>"+itemsTxt(r),qs(qty(r.items)),pill(r.state))
        :row(esc(plate(r.veh)),"Bill "+esc(r.inv||"-")+" · "+esc(r.sup||"")+(r.driver?" · "+esc(r.driver)+tel(r.mobile):"")+(range==="WEEK"?" · "+esc(dm(r.day)):"")+"<br>"+itemsTxt(r),qs(qty(r.items)),'<span class="gd-p '+(r.checked_at?"g":"a")+'">'+(r.checked_at?(r.damage?"Checked, damage":"Checked"):r.in_at?"To check":"Not in yet")+"</span>"))));
  }
  const vehRows=(rows,f)=>by(rows,o=>o.veh||"").map(([v,l])=>f(v,l,l.find(o=>o.driver)||{}));
  function screen(){
    const d=D[range],T=range==="TODAY",S=s=>d.sales.filter(o=>o.state===s);
    if(scr==="purin")return ["Add purchase",piForm()+'<div id="gdPl">'+piList()+"</div>"];
    if(scr==="ret")return ["Add return",retPick()];
    if(scr==="sales")return [T?"Today sales":"Sales",stats([[d.sales.length,"orders"],[S("DELIVERED").length,"delivered"],[S("ROAD").length,"on the road"],[S("PENDING").length+S("LOADING").length+S("GATE").length,"pending"]])+fourTabs(d.sales,"sales")];
    if(scr==="purchase"){const c=d.purchase.filter(p=>p.checked_at).length;return [T?"Today purchase":"Purchase",stats([[d.purchase.length,"bills"],[c,"checked"],[d.purchase.length-c,"to check"]])+(T&&c<d.purchase.length?link("gate-pass.html?tab=pur","Check purchase"):"")+fourTabs(d.purchase,"purchase")]}
    if(scr==="stock"){const c=d.stock.reduce((a,x)=>a+num(x.c),0);return ["Coca-Cola stock",stats([[fmt(c),"cases now"],[d.stock.length,"items"]])+card(d.stock.map(x=>row(esc(x.s),"",fmt(x.c)+" cs"+(num(x.p)?" "+fmt(x.p)+" pcs":""))),"No stock.")]}
    if(scr==="people")return ["Vehicles and labour",stats([[nv(d.sales),"vehicles"],[uniq(d.sales.map(o=>o.driver)).length,"drivers"],[fmt(d.labour),"labour"]])+link("labour.html","Labour names and numbers")+
      card(vehRows(d.sales,(v,l,x)=>row(esc(plate(v)),esc(x.driver||"No driver")+tel(x.mobile),s1(l.length,"PO"))),"No vehicle.")];
    if(scr==="loading"){
      const L=S("LOADING"),P=S("PENDING"),G=S("GATE"),O=d.sales.filter(o=>["ROAD","DELIVERED","NOT_DELIVERED"].includes(o.state));
      const line=(x,l)=>l.map(o=>esc(o.party)).join(", ");
      if(!T)return ["Loaded",stats([[nv(O),"vehicles"],[O.length,"orders"],[qs(qty(all(O))),"loaded"]])+card(vehRows(O,(v,l,x)=>row(esc(plate(v)),esc(x.driver||"")+"<br>"+line(x,l),qs(qty(all(l))))))];
      return ["Loading now",stats([[nv(L),"loading"],[nv(G),"loaded"],[nv(O),"went out"],[nv(P),"to start"]])+link("loading-dispatch.html","Open Loading")+
        '<div class="gd-sh">By shutter</div>'+card(by(L,o=>(o.bay||"No shutter")+"|"+(o.veh||"")).sort((a,b)=>a[0].localeCompare(b[0])).map(([k,l])=>row(esc(k.split("|")[0])+" · "+esc(plate(l[0].veh)),esc(l[0].driver||"")+(l[0].load_at?" · since "+tm(l[0].load_at):"")+"<br>"+line(0,l),qs(qty(all(l))))),"No vehicle is loading.")+
        '<div class="gd-sh">Loaded, waiting at the gate</div>'+card(vehRows(G,(v,l,x)=>row(esc(plate(v)),esc(x.driver||"")+(x.loaded_at?" · loaded "+tm(x.loaded_at):""),qs(qty(all(l))))),"No vehicle is waiting.")+
        '<div class="gd-sh">Vehicle given, not started</div>'+card(vehRows(P,(v,l,x)=>row(esc(plate(v)),esc(x.driver||"No driver")+"<br>"+line(x,l),qs(qty(all(l))))),"None.")];
    }
    const G=S("GATE"),O=d.sales.filter(o=>["ROAD","DELIVERED","NOT_DELIVERED"].includes(o.state));
    return ["Out for delivery",stats([[nv(G),"at the gate"],[nv(S("ROAD")),"on the road"],[S("DELIVERED").length,"PO delivered"]])+(T&&G.length?link("gate-pass.html?tab=out","Send out"):"")+
      card(vehRows(O,(v,l,x)=>{const n=l.filter(o=>o.state==="DELIVERED").length;return row(esc(plate(v)),esc(x.driver||"")+tel(x.mobile)+(x.out_at?" · out "+(range==="WEEK"?dm(x.out_at)+" ":"")+tm(x.out_at):"")+"<br>"+l.map(o=>esc(o.party)).join(", "),
        n+"/"+l.length,'<span class="gd-p '+(n===l.length?"g":"b")+'">'+(n===l.length?"Delivered":l.some(o=>o.state==="NOT_DELIVERED")?"Some not delivered":"On the road")+"</span>")}),"No vehicle went out.")];
  }
  function show(){
    const d=D[range];if(!d||d.error||!dlg)return;
    const [t,h]=screen(),top=dlg.querySelector(".gd-db");
    dlg.innerHTML='<div class="gd-dh"><div><h2>'+esc(t)+"</h2><small>"+(scr==="ret"?"What came back?":scr==="purin"?"Every purchase vehicle that comes in today":esc(R.find(r=>r[0]===range)[1])+(d.from===d.to?" · "+dm(d.from):" · "+dm(d.from)+" to "+dm(d.to))+" · quantities only")+'</small></div><button type="button" data-gdx aria-label="Close">✕</button></div><div class="gd-db">'+h+"</div>";
    if(top)dlg.querySelector(".gd-db").scrollTop=top.scrollTop;
  }
  function open(id){
    scr=id;tab="";
    if(!dlg){dlg=document.createElement("dialog");dlg.className="gd-d";document.body.append(dlg);
      dlg.addEventListener("click",e=>{const t=e.target.closest("[data-gdt]");if(t){tab=t.dataset.gdt;dlg.querySelector(".gd-db").scrollTop=0;show()}else if(e.target.closest("[data-gdul]"))unload(e.target.closest("[data-gdul]").dataset.gdul);else if(e.target.closest("[data-gdrm]"))piDrop(e.target.closest("[data-gdrm]"));else if(e.target===dlg||e.target.closest("[data-gdx]"))dlg.close()});
      dlg.addEventListener("submit",e=>{if(e.target.id==="gdPi"){e.preventDefault();piSend(e.target)}});dlg.addEventListener("change",e=>{if(e.target.name==="veh"&&e.target.form&&e.target.form.id==="gdPi")piKnown(e.target.form)})}
    dlg.innerHTML="";show();if(!dlg.open)dlg.showModal();
  }
  async function load(){
    const r=range,n=++seq;if(D[r]&&!D[r].error&&Date.now()-at[r]<20000)return paint();
    paint();
    let d;try{const x=await C.rpc("lwb_gate_dash",{p_range:r});d=x.error?{error:x.error.message}:x.data||{error:"No answer."}}catch(e){d={error:e.message}}
    if(d.error&&D[r]&&!D[r].error)return; // a failed refresh keeps the last numbers
    D[r]=d;at[r]=Date.now();if(r==="TODAY")await loadPI();if(n===seq){paint();if(dlg&&dlg.open){if(scr!=="purin")show();else if(PI&&dlg.querySelector("#gdPl"))dlg.querySelector("#gdPl").innerHTML=piList()}}
  }
  function mount(node,client,opt){
    if(!node)return;C=client;host=node;TB=!!(opt&&opt.tablet);node.classList.toggle("gd-tab",TB);
    if(TB){range="TODAY";D={};PI=null}
    if(!document.getElementById("gdCss")){const s=document.createElement("style");s.id="gdCss";s.textContent=css;document.head.append(s)}
    node.onclick=e=>{const r=e.target.closest("[data-gdr]"),o=e.target.closest("[data-gdo]"),u=e.target.closest("[data-gdul]");if(u)unload(u.dataset.gdul);else if(r){range=r.dataset.gdr;load()}else if(o)open(o.dataset.gdo)};
    load();
  }
  // The Dashboard keeps its cards when nothing changed there, so the boxes refresh on their own.
  setInterval(()=>{if(host&&host.isConnected&&!document.hidden)load()},60000);
  window.LWBGateDash={mount};
})();
