/* LUXURY WRIST BRAND ERP — STTS Ledger > Monthly account (Mohit, 31 Dec 2026). Pure sums, no database; data from lwb_stts_account().
   Two books: godown (ERP, what we loaded) and company system (DMS Sales Register, what is billed). The company pays only for the second.
     margin        = bill rate − landing of that day (Rate & Scheme)
     company to pay = billed cases × ₹ off, or × free bottles × (GR per bottle − ₹1); our margin is not taken off
     left          = to pay − accepted in STTS          not billed = sold from the godown − billed in the company system */
(function(root){
  "use strict";
  const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0},r2=v=>Math.round((v+Number.EPSILON)*100)/100;
  const up=v=>String(v||"").replace(/\s+/g," ").trim().toUpperCase();
  // Free cases come on top in the company system (Mohit): 100 cases at 3.2 free bottles on 28 = 100 + 11.43 = 111.43 cases out of the
  // company stock. So the godown sale is matched with the paid cases, and `stockOut` is what the company stock goes down by.

  /* Company item ("250MLPLBTN1X30 MM PULPY ORG (NC) MAHA 25") or our SKU name -> what it is. */
  const ml=s=>{const m=up(s).match(/(\d+(?:\.\d+)?)\s*(ML|L)(?![A-KN-Z])/)||up(s).match(/(\d+(?:\.\d+)?)\s*(ML|L)/);return m?Math.round(num(m[1])*(m[2]==="L"?1000:1)):0};
  const BRANDS=[["PULPY",/PULPY/],["MAAZA",/MAAZA/],["RIMZIM",/RIM\s*ZIM/],["LEMONSODA",/SALTY|LEMON SODA/],["SODA",/SODA/],["KINLEY",/KINLEY|WATER(?!.*TONIC)/],["GINTONIC",/GIN/],["TONIC",/TONIC/],
    ["ULTRA",/MONSTER.*ULTRA|ULTRA.*MONSTER/],["MONSTER",/MONSTER/],["PREDATOR",/PREDATOR/],["THUMSUP",/THUMS?\s*UP|TUP/],["SPRITE",/SPRITE/],["FANTA",/FANTA/],["LIMCA",/LIMCA/],["COKE",/COKE|COCA/]];
  const brandOf=s=>{const u=up(s);if(/TONIC/.test(u))return /GIN/.test(u)?"GINTONIC":"TONIC";const b=BRANDS.find(([,x])=>x.test(u));return b?b[0]:""};
  const what=s=>{const u=up(s);return {ml:ml(u),brand:brandOf(u),can:/\bCAN\b|ML[A-Z]*CAN/.test(u),zero:/ZERO|\bZ[SR]\b/.test(u),diet:/DIET/.test(u)}};
  const mrpOf=s=>{const m=up(s).match(/MRP\s*:?\s*\.?(\d+)/)||up(s).match(/\s(\d+)(?:\.\d*)?$/);return m?num(m[1]):0};
  function matcher(packs,links){
    const list=[];for(const p of packs)for(const s of p.skus||[])list.push({...what(s.sku),sku:s.sku,mrp:mrpOf(s.sku),pack:p});
    const memo=new Map();
    return (item,brand)=>{const k=item+"|"+(brand||"");if(memo.has(k))return memo.get(k);
      const w=what(item),b=w.brand||brandOf(brand);
      let L=list.filter(x=>x.ml===w.ml&&x.brand===b&&x.can===w.can&&x.zero===w.zero&&x.diet===w.diet);
      if(L.length>1){const m=mrpOf(item),same=L.filter(x=>x.mrp===m);if(same.length)L=same}
      let hit=L.length===1?{sku:L[0].sku,pack:L[0].pack}:null;
      if(!hit){const n=(links||{})[up(item).split(" ")[0]],p=n&&packs.find(x=>up(x.name)===up(n));if(p)hit={sku:"",pack:p}}
      memo.set(k,hit);return hit}}

  /* Terms of a pack on a day: the latest entered one that covers the day, else the last one before it, else today's value. */
  function termsOn(p,day,data){
    const pick=f=>{let c=null,l=null;for(const t of p.terms||[]){if(t.f!==f||t.from>day)continue;l=t;if(!t.to||t.to>=day)c=t}return c||((f==="qps"||f==="wpl")&&l?{v:0}:l)};
    const v={...p.now};for(const f of ["gr","mepd","qps","wpl"]){const t=pick(f);if(t)v[f]=num(t.v)}
    const o=pick("oms");if(o){v.oms=num(o.v);v.mode=o.mode||"cash"}
    let s=null;for(const m of data.mepd||[])if(m.valid_from<=day&&day<=m.valid_to&&(m.categories||[]).some(c=>(p.skus||[]).some(k=>up(k.cat)===up(c)))&&(!s||String(m.created_at)>String(s.created_at)))s=m;
    if(s)v.mepd=num(s.mepd_pct);if(v.mepd==null)v.mepd=num(data.mepd_pct);
    let P=num(p.rate);const h=(p.rates||[]).filter(x=>x.from<=day);if(h.length)P=num(h[h.length-1].v);
    const C=num(p.case_config),D=num(v.gr),base=D-D*num(v.mepd)/100-num(v.qps)-num(v.wpl),bottles=v.mode==="bottles"&&num(v.oms)>0&&C>0;
    // claim = ₹ per paid case to take from the company
    const claim=bottles?r2(r2(D/C-1)*num(v.oms)):num(v.oms);
    let land=base-num(v.oms);
    if(bottles){const F=num(v.oms),b=base-(D/C-1)*F;land=P>0?P-r2((P-b)/(1+F/C)):b}
    return {land:r2(land),claim,bottles,fb:bottles?num(v.oms):0,ratio:bottles?num(v.oms)/C:0,txt:bottles?num(v.oms)+" free bottles":num(v.oms)>0?"₹"+num(v.oms):"No OMS"};
  }

  /* One month ("2027-01"). Rows per Rate & Scheme pack; bf = brought forward from the start day to the month before. */
  function build(data,month){
    const from=month+"-01",next=month.slice(5)==="12"?(+month.slice(0,4)+1)+"-01-01":month.slice(0,5)+String(+month.slice(5)+1).padStart(2,"0")+"-01";
    const find=matcher(data.packs||[],data.links),rows=new Map(),un=new Map(),T=new Map(),sttsTo=data.stts_to||"";
    const on=(p,d)=>{const k=p.id+d;if(!T.has(k))T.set(k,termsOn(p,d,data));return T.get(k)};
    const row=p=>{if(!rows.has(p.id))rows.set(p.id,{id:p.id,pack:p.name,p,sold:0,amt:0,cost:0,roi:0,paid:0,free:0,due:0,dueCmp:0,paidCmp:0,got:0,bfCases:0,bfMoney:0,periods:new Map()});return rows.get(p.id)};
    const per=(r,t)=>{if(!r.periods.has(t.txt))r.periods.set(t.txt,{txt:t.txt,claim:t.claim,sold:0,paid:0,from:"",to:""});return r.periods.get(t.txt)};
    const span=(x,d)=>{if(!x.from||d<x.from)x.from=d;if(!x.to||d>x.to)x.to=d};
    const packBySku=new Map();for(const p of data.packs||[])for(const s of p.skus||[])packBySku.set(up(s.sku),p);
    for(const s of data.sold||[]){const p=packBySku.get(up(s.sku));if(!p||s.day>=next)continue;const r=row(p),t=on(p,s.day),q=num(s.q);
      if(s.day<from){r.bfCases+=q;continue}
      r.sold+=q;r.amt+=num(s.amt);r.roi+=num(s.roi);r.cost+=q*t.land;const x=per(r,t);x.sold+=q;span(x,s.day)}
    for(const s of data.punched||[]){if(s.day>=next)continue;const h=find(s.item,s.brand);
      if(!h){if(s.day>=from){const u=un.get(s.item)||{item:s.item,cases:0,amt:0};u.cases+=num(s.paid)+num(s.free);un.set(s.item,u)}continue}
      const r=row(h.pack),t=on(h.pack,s.day),paid=num(s.paid),due=paid*t.claim;
      if(s.day<from){r.bfCases-=paid;r.bfMoney+=due;continue}
      r.paid+=paid;r.free+=num(s.free);r.due+=due;if(s.day<=sttsTo){r.dueCmp+=due;r.paidCmp+=paid}
      const x=per(r,t);x.paid+=paid;span(x,s.day)}
    for(const s of data.stts||[]){if(s.day>=next)continue;const h=find(s.item,"");
      if(!h){if(s.day>=from){const u=un.get(s.item)||{item:s.item,cases:0,amt:0};u.amt+=num(s.amt);un.set(s.item,u)}continue}
      const r=row(h.pack);if(s.day<from)r.bfMoney-=num(s.amt);else r.got+=num(s.amt)}
    const last=[...["sold","punched","stts"].flatMap(k=>(data[k]||[]).map(x=>x.day)).filter(d=>d<next&&d>=from),from].sort().pop();
    const L=[...rows.values()].map(r=>{
      const t=on(r.p,last),open=r.bfCases+r.sold-r.paid;
      const held=Math.max(0,open)*t.claim;
      const rate=r.sold?r.amt/r.sold:null,land=r.sold?r.cost/r.sold:null,margin=r.sold?r2((r.amt+r.roi-r.cost)/r.sold):null;
      const gave=r.paidCmp?r2(r.dueCmp/r.paidCmp):null,got=r.paidCmp?r2(r.got/r.paidCmp):null,diff=gave==null?null:r2(got-gave);
      return {id:r.id,pack:r.pack,sold:r.sold,rate:rate==null?null:r2(rate),land:land==null?null:r2(land),margin,profit:r2(r.amt+r.roi-r.cost),
        punched:r2(r.paid),free:r2(r.free),stockOut:r2(r.paid+r.free),openFree:r2(Math.max(0,open)*t.ratio),bfCases:r2(r.bfCases),open:r2(open),held:r2(held),
        due:r2(r.due),got:r2(r.got),left:r2(r.due-r.got),bfMoney:r2(r.bfMoney),wait:r2(r.due-r.dueCmp),gave,gotPer:got,diff,
        real:margin==null||diff==null?null:r2(margin+diff),periods:[...r.periods.values()].sort((a,b)=>a.from<b.from?-1:1)}})
      .filter(r=>r.sold||r.punched||r.got||Math.abs(r.open)>0.01||Math.abs(r.bfMoney)>0.5);
    const order=new Map((data.packs||[]).map((p,i)=>[p.id,i]));L.sort((a,b)=>order.get(a.id)-order.get(b.id));
    const S=k=>r2(L.reduce((a,r)=>a+(r[k]||0),0));
    return {rows:L,unmatched:[...un.values()],total:{sold:S("sold"),punched:S("punched"),free:S("free"),stockOut:S("stockOut"),open:S("open"),held:S("held"),due:S("due"),got:S("got"),left:S("left"),bfMoney:S("bfMoney"),profit:S("profit"),wait:S("wait")}};
  }
  root.LWBSttsAcc={build,termsOn,matcher,what,mrpOf};
})(typeof window!=="undefined"?window:globalThis);
