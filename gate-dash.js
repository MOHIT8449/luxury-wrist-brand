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
  let sub="",C=null,host=null,range="TODAY",D={},at={},seq=0,dlg=null,scr="",tab="",edit=null,dirty=false,msg="",busy=false;

  const css=`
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
.gd-f{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:10px 0}
.gd-f.n3{grid-template-columns:repeat(3,minmax(0,1fr))}
.gd-f label{font-size:12.5px;font-weight:700;color:#42556c;min-width:0}
.gd-f input{display:block;width:100%;box-sizing:border-box;height:42px;margin-top:3px;padding:0 10px;border:1.5px solid #c6d0db;border-radius:9px;background:#fff;color:#102947;font-family:inherit;font-size:16px;font-weight:700}
.gd-f input:focus{border-color:#1a4170;outline:0}
.gd-f button,.gd-pf button{min-height:42px;border:0;border-radius:9px;background:#ff6a13;color:#102947;font-family:inherit;font-size:14.5px;font-weight:800;cursor:pointer;padding:0 14px}
.gd-f button{grid-column:1/-1}.gd-f button:disabled,.gd-pf button:disabled{opacity:.5}
.gd-pf{display:flex;gap:6px;align-items:end;padding:0 0 9px}.gd-pf label{flex:1;min-width:0;font-size:12px;font-weight:700;color:#42556c}.gd-pf input{display:block;width:100%;box-sizing:border-box;height:42px;margin-top:2px;padding:0 9px;border:1.5px solid #c6d0db;border-radius:9px;font-family:inherit;font-size:16px;font-weight:700;color:#102947}
.gd-x{border:1px solid #c6d0db;border-radius:8px;background:#fff;color:#102947;font-family:inherit;font-size:12.5px;font-weight:700;min-height:34px;padding:0 10px;cursor:pointer}
.gd-m{padding:9px 12px;border-radius:9px;background:#fff0e6;border:1px solid #ff6a13;color:#8a3500;font-weight:700;margin-bottom:8px}
.gd-w{display:flex;align-items:center;gap:10px;padding:9px 12px;margin:0 0 4px;border:1px solid var(--erp-line,#dbe2ea);border-radius:11px;background:#fff;color:#102947}.gd-w div{flex:1;min-width:0}.gd-w small{display:block;color:#54677e;font-weight:600;font-size:12px}.gd-w b{font-size:15px;font-weight:800}
.gd-w a,.gd-w button{flex:none;min-height:40px;display:inline-flex;align-items:center;padding:0 14px;border:0;border-radius:9px;background:#ff6a13;color:#102947!important;font-family:inherit;font-size:14px;font-weight:800;text-decoration:none!important;cursor:pointer}
.gd-sh{margin:10px 0 5px;font-size:13.5px;font-weight:800}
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

  // Purchase vehicle register: all = vehicles of the days, need = still without details, exp = said in the morning.
  function reg(d){
    const g=d.reg;if(!g)return null;const V=g.vehicles,pl=(g.plan||[]).find(x=>x.day===d.day)||{},exp=pl.expected;
    const need=V.filter(v=>!v.full).length+Math.max(0,num(exp)-V.length),npal=V.filter(v=>v.p==null).length;
    return {V,pl,exp,need,npal,total:Math.max(num(exp),V.length),pal:V.reduce((a,v)=>a+num(v.p),0),sh:V.reduce((a,v)=>a+num(v.s),0)};
  }
  // First open work of the day, in the order of his work.
  function next(d){
    const g=reg(d),G=d.sales.filter(o=>o.state==="GATE"),bills=G.length;
    if(g&&g.exp==null)return ["Enter how many purchase vehicles come today","Morning work","purchase","Enter"];
    if(bills)return ["Out for delivery: "+s1(nv(G),"vehicle")+" at the gate",s1(bills,"PO")+" to send out","gate-pass.html?tab=out","Enter bills"];
    if(g&&g.need)return [s1(g.need,"purchase vehicle")+" without details","Invoice, vehicle, driver name and mobile","purchase","Fill"];
    if(d.purchase.some(p=>!p.checked_at))return ["Check the purchase goods",s1(d.purchase.filter(p=>!p.checked_at).length,"bill")+" to check","gate-pass.html?tab=pur","Check"];
    if(g&&g.npal)return ["Count pallets and sheets",s1(g.npal,"purchase vehicle")+" left","pallet","Count"];
    if(d.returns.todo)return ["Count the returns",d.returns.todo+" to count","gate-pass.html?tab=ret","Count"];
    if(g&&g.pl.labour==null)return ["Enter vehicles, drivers and labour of today","Once a day","people","Enter"];
    return null;
  }
  function boxes(d){
    const g=reg(d),mp=g&&range==="TODAY"&&g.pl.labour!=null?g.pl:null;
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
      g?T?b("purchase","Today purchase",(g.total-g.need)+"/"+g.total,g.exp==null?"enter how many":g.need?g.need+" need details":"all entered",g.need||g.exp==null)
        :b("purchase","Purchase",fmt(g.V.length),g.V.length===1?"vehicle":"vehicles"):b("purchase",T?"Today purchase":"Purchase",fmt(pv),s1(d.purchase.length,"bill")),
      T?b("gate-pass.html?tab=pur","Purchase check",fmt(chk),"to check",hot(chk)):b("purchase","Purchase check",fmt(d.purchase.length-chk),chk?chk+" not checked":"checked",false),
      g?b("pallet","Pallets and sheets",T&&g.npal?fmt(g.npal):fmt(g.pal),T&&g.npal?"to count":"pallets in",hot(g.npal)):b("gate-pass.html?tab=pal","Pallets and sheets",fmt(d.pallet.out_p),"out · "+fmt(d.pallet.back_p)+" back"),
      b("stock","Coca-Cola stock",fmt(st),"cases now"),
      b("stock-audit.html","Night audit",T?(num(A.done)?"✓":"–"):fmt(A.done)+"/"+A.nights,T?(num(A.done)?"done":num(A.draft)?"counting":"not started"):"nights done"),
      b("tasks.html","Pending tasks",fmt(d.task.open),num(d.task.late)?d.task.late+" late":num(d.task.urgent)?d.task.urgent+" urgent":"for you",hot(d.task.late))]],
    ["People",[
      b("people","Vehicles and labour",fmt(mp?mp.vehicles:veh),s1(mp?mp.drivers:drv,"driver")+" · "+fmt(mp?mp.labour:d.labour)+" labour"),
      b("dial-book.html","Dial book","📞","call a number"),
      b("gate-pass.html?tab=gst","Guest entry",fmt(T?d.guest.inside:d.guest.n),T?"inside now":"visitors")]]];
  }
  function work(d){
    const n=range==="TODAY"&&d.holder?next(d):null;if(!n)return "";
    return '<div class="gd-w"><div><small>Your next work · '+esc(n[1])+"</small><b>"+esc(n[0])+"</b></div>"+(/\.html/.test(n[2])?'<a href="'+n[2]+'">'+n[3]+"</a>":'<button type="button" data-gdo="'+n[2]+'">'+n[3]+"</button>")+"</div>";
  }
  function paint(){
    if(!host)return;
    const d=D[range];
    host.innerHTML='<div class="gd-top" role="group" aria-label="Days">'+R.map(r=>'<button type="button" data-gdr="'+r[0]+'" class="'+(r[0]===range?"on":"")+'" aria-pressed="'+(r[0]===range)+'">'+r[1]+"</button>").join("")+"</div>"+
      (!d?'<div class="gd-n">Loading…</div>':d.error?'<div class="gd-er">Could not load the day view. '+esc(d.error)+"</div>":
      work(d)+boxes(d).map(([t,l])=>'<div class="gd-h">'+t+'</div><div class="gd-g">'+l.map(b=>{const in_='<span>'+esc(b.label)+"</span><div><b>"+esc(b.big)+"</b><small>"+esc(b.sub)+"</small></div>",c='class="gd-b'+(b.warn?" hot":"")+'"';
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
  const fourGoods=d=>{const k=tab,s=sub;tab=s;const h=fourTabs(d.purchase,"purchase").replace(/data-gdt=/g,"data-gds=");tab=k;return (range==="TODAY"&&d.purchase.some(p=>!p.checked_at)?link("gate-pass.html?tab=pur","Check purchase"):"")+h};
  const vehRows=(rows,f)=>by(rows,o=>o.veh||"").map(([v,l])=>f(v,l,l.find(o=>o.driver)||{}));
  function screen(){
    const d=D[range],T=range==="TODAY",S=s=>d.sales.filter(o=>o.state===s);
    if(scr==="sales")return [T?"Today sales":"Sales",stats([[d.sales.length,"orders"],[S("DELIVERED").length,"delivered"],[S("ROAD").length,"on the road"],[S("PENDING").length+S("LOADING").length+S("GATE").length,"pending"]])+fourTabs(d.sales,"sales")];
    const g=reg(d),can=T&&d.reg&&d.reg.can_count,F=(k,h,x)=>'<form class="'+(x||"gd-f")+'" data-gf="'+k+'" novalidate>'+h+"</form>";
    const I=(n,l,v,ph,mode)=>"<label>"+l+'<input name="'+n+'" value="'+esc(v==null?"":v)+'" placeholder="'+esc(ph||"")+'" autocomplete="off"'+(mode?' inputmode="numeric"':"")+"></label>";
    if(scr==="purchase"&&g){
      const write=T,e=edit&&g.V.find(v=>v.veh+"|"+v.inv===edit),q=[...g.V].sort((a,b)=>a.full-b.full),t=tab||"veh";
      const head=stats([[T?(g.total-g.need)+"/"+g.total:g.V.length,"vehicles"],[g.need&&T?g.need:0,"need details"],[d.purchase.length,"bills"],[d.purchase.filter(p=>!p.checked_at).length,"to check"]]);
      const form=(v,title)=>'<div class="gd-c">'+'<div class="gd-r"><div><b>'+title+"</b><small>All four are needed</small></div></div>"+F("VEHICLE",(v&&v.id?'<input type="hidden" name="id" value="'+esc(v.id)+'">':"")+I("invoice_no","Invoice number",v&&v.inv,"26-4418")+I("vehicle_no","Vehicle number",v&&v.veh,"GJ06AB1234")+I("driver_name","Driver name",v&&v.driver,"Name")+I("driver_mobile","Driver mobile",v&&v.mobile,"10 digits",1)+'<button type="submit">Save vehicle</button>')+"</div>";
      const list=card(q.map(v=>row(esc(v.veh||"No vehicle no."),"Invoice "+esc(v.inv||"-")+(v.driver?" · "+esc(v.driver)+tel(v.mobile):"")+(range==="WEEK"?" · "+esc(dm(v.day)):"")+" · by "+(v.head?"Sales Head":esc(v.by||"gate")),"",
        '<span class="gd-p '+(v.full?"g":"o")+'">'+(v.full?"Entered":"Details needed")+"</span>"+(write&&(!v.full||!v.head)?' <button type="button" class="gd-x" data-gde="'+esc(v.veh+"|"+v.inv)+'">'+(v.full?"Edit":"Fill")+"</button>":""))),"No purchase vehicle.");
      const body=t==="goods"?fourGoods(d):(T&&write?'<div class="gd-c">'+F("EXPECT",I("n","Purchase vehicles coming today",g.exp,"e.g. 7",1)+'<button type="submit">'+(g.exp==null?"Save":"Change")+"</button>","gd-pf")+"</div>":"")+
        (write&&e?form(e,"Details of "+(e.veh||"invoice "+e.inv)):write&&(g.exp==null?false:g.V.length<g.exp||edit==="+")?form(null,"Vehicle "+(g.V.length+1)+(g.V.length<g.exp?" of "+g.exp:"")):write&&g.exp!=null?'<button type="button" class="gd-x" style="width:100%;margin-bottom:8px;min-height:42px" data-gde="+">＋ One more vehicle</button>':"")+list;
      return [T?"Today purchase":"Purchase",head+tabs([["veh","Vehicles"],["goods","Goods and bills"]],t)+body];
    }
    if(scr==="pallet"&&g){
      const todo=can?g.V.filter(v=>v.veh&&(v.p==null||edit===v.veh+"|"+v.inv)):[],done=g.V.filter(v=>!todo.includes(v));
      return ["Pallets and sheets",stats([[fmt(g.pal),"pallets in"],[fmt(g.sh),"sheets in"],[g.npal,"vehicles left"],[fmt(d.pallet.out_p),"pallets out"],[fmt(d.pallet.back_p),"back"]])+
        (todo.length?'<div class="gd-sh">Count for each purchase vehicle</div>'+todo.map(v=>'<div class="gd-c">'+row(esc(v.veh),"Invoice "+esc(v.inv||"-")+(v.driver?" · "+esc(v.driver):""))+F("PALLET",'<input type="hidden" name="vehicle_no" value="'+esc(v.veh)+'">'+I("pallets","Pallets",v.p,"0",1)+I("sheets","Sheets",v.s,"0",1)+'<button type="submit">Save</button>',"gd-pf")+"</div>").join(""):"")+
        '<div class="gd-sh">Purchase vehicles</div>'+card(done.map(v=>row(esc(v.veh||"No vehicle no."),"Invoice "+esc(v.inv||"-")+(range==="WEEK"?" · "+esc(dm(v.day)):""),v.p==null?"":fmt(v.p)+" + "+fmt(v.s),v.p==null?'<span class="gd-p a">Not counted</span>':can?'<button type="button" class="gd-x" data-gde="'+esc(v.veh+"|"+v.inv)+'">Edit</button>':'<small>pallets + sheets</small>')),"None counted yet.")+
        link("gate-pass.html?tab=pal","Pallets back from parties")];
    }
    if(scr==="purchase"){const c=d.purchase.filter(p=>p.checked_at).length;return [T?"Today purchase":"Purchase",stats([[d.purchase.length,"bills"],[c,"checked"],[d.purchase.length-c,"to check"]])+(T&&c<d.purchase.length?link("gate-pass.html?tab=pur","Check purchase"):"")+fourTabs(d.purchase,"purchase")]}
    if(scr==="stock"){const c=d.stock.reduce((a,x)=>a+num(x.c),0);return ["Coca-Cola stock",stats([[fmt(c),"cases now"],[d.stock.length,"items"]])+card(d.stock.map(x=>row(esc(x.s),"",fmt(x.c)+" cs"+(num(x.p)?" "+fmt(x.p)+" pcs":""))),"No stock.")]}
    if(scr==="people")return ["Vehicles and labour",stats([[nv(d.sales),"sales vehicles"],[uniq(d.sales.map(o=>o.driver)).length,"drivers"],[fmt(d.labour),"labour names"]])+
      (can?'<div class="gd-c"><div class="gd-r"><div><b>Working today</b><small>'+(g.pl.labour==null?"Not entered yet":"Entered by "+esc(g.pl.by||"")+" "+tm(g.pl.at))+"</small></div></div>"+
        F("MAN",I("vehicles","Vehicles",g.pl.labour==null?nv(d.sales):g.pl.vehicles,"0",1)+I("drivers","Drivers",g.pl.labour==null?uniq(d.sales.map(o=>o.driver)).length:g.pl.drivers,"0",1)+I("labour","Labour",g.pl.labour==null?d.labour||"":g.pl.labour,"0",1)+'<button type="submit">Save</button>',"gd-f n3")+"</div>"
        :g&&g.V&&(d.reg.plan||[]).some(x=>x.labour!=null)?card(d.reg.plan.filter(x=>x.labour!=null).map(x=>row(esc(dm(x.day)),"By "+esc(x.by||""),fmt(x.vehicles)+" vehicles",fmt(x.drivers)+" drivers · "+fmt(x.labour)+" labour"))):"")+
      link("labour.html","Market labour: names and numbers")+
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
    return ["Out for delivery",stats([[nv(G),"at the gate"],[nv(S("ROAD")),"on the road"],[S("DELIVERED").length,"PO delivered"]])+(T&&G.length?link("gate-pass.html?tab=out","Enter bills and send out"):"")+
      card(vehRows(O,(v,l,x)=>{const n=l.filter(o=>o.state==="DELIVERED").length;return row(esc(plate(v)),esc(x.driver||"")+tel(x.mobile)+(x.out_at?" · out "+(range==="WEEK"?dm(x.out_at)+" ":"")+tm(x.out_at):"")+"<br>"+l.map(o=>esc(o.party)).join(", "),
        n+"/"+l.length,'<span class="gd-p '+(n===l.length?"g":"b")+'">'+(n===l.length?"Delivered":l.some(o=>o.state==="NOT_DELIVERED")?"Some not delivered":"On the road")+"</span>")}),"No vehicle went out.")];
  }
  function show(){
    const d=D[range];if(!d||d.error||!dlg)return;
    const [t,h]=screen(),top=dlg.querySelector(".gd-db");
    dlg.innerHTML='<div class="gd-dh"><div><h2>'+esc(t)+"</h2><small>"+esc(R.find(r=>r[0]===range)[1])+(d.from===d.to?" · "+dm(d.from):" · "+dm(d.from)+" to "+dm(d.to))+' · quantities only</small></div><button type="button" data-gdx aria-label="Close">✕</button></div><div class="gd-db">'+(msg?'<div class="gd-m" role="alert">'+esc(msg)+"</div>":"")+h+"</div>";dirty=false;
    if(top)dlg.querySelector(".gd-db").scrollTop=top.scrollTop;
  }
  function open(id){
    scr=id;tab="";sub="";edit=null;msg="";
    if(!dlg){dlg=document.createElement("dialog");dlg.className="gd-d";document.body.append(dlg);
      dlg.addEventListener("input",()=>{dirty=true});
      dlg.addEventListener("submit",e=>{e.preventDefault();save(e.target)});
      dlg.addEventListener("click",e=>{const x=e.target.closest("[data-gde]"),y=e.target.closest("[data-gds]");
        if(x){edit=x.dataset.gde;msg="";show();dlg.querySelector(".gd-db").scrollTop=0;const i=[...dlg.querySelectorAll("form[data-gf=VEHICLE] input:not([type=hidden])")].find(i=>!i.value);if(i)i.focus();return}
        if(y){sub=y.dataset.gds;return show()}
        const t=e.target.closest("[data-gdt]");if(t){tab=t.dataset.gdt;msg="";edit=null;dlg.querySelector(".gd-db").scrollTop=0;show()}else if(e.target===dlg||e.target.closest("[data-gdx]"))dlg.close()})}
    dlg.innerHTML="";show();if(!dlg.open)dlg.showModal();
  }
  async function save(f){
    if(busy)return;const p={kind:f.dataset.gf};new FormData(f).forEach((v,k)=>{p[k]=String(v).trim()});
    const b=f.querySelector("[type=submit]");busy=true;b.disabled=true;let x;
    try{x=await C.rpc("lwb_gate_reg_save",{p})}catch(e){x={error:e}}
    busy=false;b.disabled=false;
    const old=dlg.querySelector(".gd-m");if(old)old.remove();
    if(x.error){const m=document.createElement("div");m.className="gd-m";m.setAttribute("role","alert");m.textContent=x.error.message;f.before(m);m.scrollIntoView({block:"nearest"});return} // what he typed stays
    if(D.TODAY&&x.data)D.TODAY.reg=x.data;
    delete D.WEEK;edit=null;msg="";paint();show();if(window.ERPShell&&ERPShell.toast)ERPShell.toast("Saved");
  }
  async function load(){
    const r=range,n=++seq;if(D[r]&&!D[r].error&&Date.now()-at[r]<20000)return paint();
    paint();
    let d;try{const [x,y]=await Promise.all([C.rpc("lwb_gate_dash",{p_range:r}),C.rpc("lwb_gate_reg",{p_range:r})]);d=x.error?{error:x.error.message}:x.data||{error:"No answer."};if(y&&!y.error&&y.data)d.reg=y.data;else if(D[r]&&D[r].reg)d.reg=D[r].reg}catch(e){d={error:e.message}}
    if(d.error&&D[r]&&!D[r].error)return; // a failed refresh keeps the last numbers
    D[r]=d;at[r]=Date.now();if(n===seq){paint();if(dlg&&dlg.open&&!dirty&&!busy&&!edit&&!dlg.contains(document.activeElement?.closest("input")))show()}
  }
  function mount(node,client){
    if(!node)return;C=client;host=node;
    if(!document.getElementById("gdCss")){const s=document.createElement("style");s.id="gdCss";s.textContent=css;document.head.append(s)}
    node.onclick=e=>{const r=e.target.closest("[data-gdr]"),o=e.target.closest("[data-gdo]");if(r){range=r.dataset.gdr;load()}else if(o)open(o.dataset.gdo)};
    load();
  }
  // The Dashboard keeps its cards when nothing changed there, so the boxes refresh on their own.
  setInterval(()=>{if(host&&host.isConnected&&!document.hidden)load()},60000);
  window.LWBGateDash={mount};
})();
