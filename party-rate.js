/* LUXURY WRIST BRAND ERP: Party rate, opened from All Listings (Mohit, 31 Dec 2026). It does what the old Party Rate Offer page did.
   Pick a party, type a rate or a margin on its packs, save it as the party's rate (Party Rate Offer: new order lines and the Rate card use
   it), then two images: "For the party" with rates only and "For you" with landing and margin.
   LWBPartyRate.open({db, groups, grades, canRoi, calc, day})
     Landing is the All Listings landing; under each pack its parts are listed (GR, MEPD, OMS or free bottles, QPS, WPL). A pack with its own
     ROI has it counted, with a button to take it off for this party (Admin). Margin = rate - landing, as on the Rate card.
     groups = LWBLandingList.build(...) rows (each with its pack), grades = [{code, name, kind}], calc = calcLanding of the page. */
(function(){
  if(window.LWBPartyRate)return;
  const n=v=>(v===""||v==null||isNaN(+v))?0:+v;
  const key=v=>String(v||"").trim().toUpperCase();
  const r2=v=>Math.round(+(v*100).toFixed(6))/100;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const rs=v=>Number(v).toLocaleString("en-IN",{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2});
  const f2=v=>Number(v).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const sign=v=>(v>0?"+":v<0?"−":"")+f2(Math.abs(v));
  const dd=v=>v?String(v).slice(0,10).split("-").reverse().join("/"):"";
  const up5=v=>Math.ceil(v/5-1e-9)*5;   // a rate made from a margin goes up to the next ₹5, as on the old page
  const TYPES={CONTINUOUS:"Until changed",DATED:"Till a date",ONE_TIME:"One order only"};
  const CHANS={ANY:"Any order",GODOWN:"Godown orders only",DIRECT:"Direct dispatch only"};
  const STATES={RUNNING:"Running",UPCOMING:"Upcoming",EXPIRED:"Ended",USED:"Used",CANCELLED:"Cancelled"};
  const errText=e=>String(e&&e.message||e||"Please try again.");

  function css(){
    if(document.getElementById("ptyCss"))return;
    const s=document.createElement("style");s.id="ptyCss";
    s.textContent=`
.pty{position:fixed;inset:0;z-index:3600;background:#0b132066;display:grid;place-items:center;padding:16px}
.pty *{box-sizing:border-box}
.pty-box{background:#fff;color:#212121;border-radius:12px;box-shadow:0 10px 40px #0004;width:min(760px,100%);height:min(840px,calc(100dvh - 32px));display:flex;flex-direction:column;overflow:hidden;font-size:14px}
.pty-hd{display:flex;gap:8px;align-items:center;padding:8px 8px 8px 16px;border-bottom:1px solid #e7eaf0}
.pty-hd b{font-size:17px;font-weight:600;color:#102947;flex:1;min-width:0}
.pty button,.pty select,.pty input{font:inherit}
.pty .pty-x{width:40px;height:40px;border:0;background:none;color:#334;cursor:pointer;font-size:20px;border-radius:8px}
.pty-top{padding:16px 16px 8px;display:grid;grid-template-columns:minmax(0,1fr) 200px auto;gap:8px;position:relative}
.pty-top input,.pty-top select,.pty-dates input,.pty-dates select{width:100%;min-width:0;height:40px;border:1px solid #cfd9e7;border-radius:8px;padding:0 12px;background:#fff;color:#142b49}
.pty-top input:focus,.pty-top select:focus,.pty-dates :is(input,select):focus,.pty-t input:focus{outline:2px solid #ff6a13;outline-offset:0}
.pty-btn{height:40px;border:1px solid #b9c3d0;border-radius:8px;background:#fff;color:#102947;font-weight:600;padding:0 16px;cursor:pointer;white-space:nowrap}
.pty .pty-btn.main{background:#ff6a13;border-color:#ff6a13;color:#fff}.pty .pty-btn.navy{background:#102947;border-color:#102947;color:#fff}
.pty-btn:disabled{opacity:.5;cursor:default}
.pty-sug{position:absolute;left:16px;right:16px;top:58px;z-index:3;background:#fff;border:1px solid #cfd9e7;border-radius:8px;box-shadow:0 8px 24px #0002;max-height:320px;overflow:auto;padding:4px}
.pty-sug button{display:flex;width:100%;gap:8px;align-items:center;min-height:40px;padding:4px 12px;border:0;border-radius:6px;background:none;text-align:left;cursor:pointer;color:#212121}
.pty-sug button.on,.pty-sug button:hover{background:#eef4f9}.pty-sug span{flex:1;min-width:0}.pty-sug em,.pty-chip{font-style:normal;font-size:12px;font-weight:600;color:#1a4170;background:#e8eff7;border-radius:4px;padding:2px 8px;white-space:nowrap}
.pty-info{padding:0 16px 8px;color:#64748b;font-size:13px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}.pty-info:empty{display:none}
.pty-list{flex:1;overflow:auto;min-height:120px;border-top:1px solid #e7eaf0}
.pty-t{width:100%;border-collapse:collapse;table-layout:fixed}
.pty-t col.t{width:48px}.pty-t col.l{width:104px}.pty-t col.m{width:112px}.pty-t col.r{width:128px}
.pty .pty-t th{position:sticky;top:0;z-index:1;background:#102947!important;color:#fff!important;font-size:13px;font-weight:600;padding:8px;text-align:right}
.pty .pty-t th:nth-child(2){text-align:left}.pty .pty-t th.t,.pty-t td.t{text-align:center;padding:0}
.pty-t td{padding:4px 8px;border-bottom:1px solid #eef1f5;text-align:right;font-variant-numeric:tabular-nums;vertical-align:middle}
.pty-t td:nth-child(2){text-align:left;overflow-wrap:anywhere}.pty-t td b{font-weight:600}
.pty-t tr.c td{background:#f5f7fa!important;color:#1a4170;font-weight:600;font-size:12.5px;text-align:left;padding:8px 16px}
.pty-t tr.on td{background:#fff8f3}
.pty-t tr:has(+.d) td{border-bottom:0}.pty-t .d td{padding:0 8px 8px 56px;text-align:left}.pty-t .d .pty-roi{margin:4px 0 0}
.pty .pty-dt{display:none}
.pty-t small{display:block;font-size:12px;color:#64748b;line-height:1.35}.pty-t small.no{color:#c62828;font-weight:600}.pty-t small.ld{display:none}
.pty-t label{display:grid;place-items:center;width:48px;min-height:40px;cursor:pointer}.pty-t input[type=checkbox]{width:18px;height:18px;margin:0;accent-color:#ff6a13;cursor:pointer}
.pty-t input[type=text]{width:100%;min-width:0;height:36px;border:1px solid #cfd9e7;border-radius:6px;text-align:right;padding:0 8px;background:#fff;color:#142b49;font-weight:700}
.pty-t input[data-m]{color:#13824a;font-weight:600}.pty-t input[data-m].neg{color:#c62828}.pty-t input:disabled{background:#f1f4f8}
.pty .pty-roi{min-height:28px;border:1px solid #cfd9e7;border-radius:6px;background:#fff;color:#59697b;font-size:12px;font-weight:600;padding:0 8px;margin:4px 0;cursor:pointer}.pty .pty-roi[data-roi][aria-pressed=true]{border-color:#13824a;color:#13824a;background:#e6f4ec}
.pty-none{padding:32px 16px;text-align:center;color:#64748b}
.pty-ft{border-top:1px solid #e7eaf0;padding:8px 16px 12px}
.pty-dates{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:8px}.pty-dates label{font-size:12px;color:#64748b;min-width:0}
.pty-go{display:flex;gap:8px;align-items:center}.pty-go span{flex:1;min-width:0;font-size:13px;color:#64748b}.pty-go span.bad{color:#c62828;font-weight:600}.pty-go span.ok{color:#13824a;font-weight:600}
.pty-im{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;padding:16px;align-items:start}
.pty-im section{border:1px solid #d9e0ea;border-radius:12px;padding:16px;min-width:0}.pty-im section.own{border-color:#ffb98f;background:#fff8f3}
.pty-im h4{margin:0;font-size:15px;font-weight:600;color:#102947}.pty-im p{margin:0 0 8px;color:#64748b;font-size:13px}.pty-im section.own p{color:#c62828;font-weight:600}
.pty-im img{display:block;width:100%;border:1px solid #e7eaf0;border-radius:8px}
.pty-ib{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.pty-ib .pty-btn{flex:1 1 80px;padding:0 8px}
.pty-of{padding:16px;display:grid;gap:8px}.pty-of article{border:1px solid #d9e0ea;border-radius:12px;padding:12px 16px}
.pty-of h4{margin:0 0 4px;font-size:15px;font-weight:600;color:#102947;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.pty-of p{margin:0 0 4px;color:#64748b;font-size:13px}
.pty-chip.RUNNING{color:#13824a;background:#e6f4ec}.pty-chip.CANCELLED{color:#c62828;background:#fdecec}
@media(max-width:760px),(pointer:coarse){.pty-btn,.pty .pty-x{height:48px}.pty .pty-x{width:48px}.pty-top input,.pty-top select,.pty-dates input,.pty-dates select{height:48px;font-size:16px}.pty-sug button{min-height:48px}.pty-t label{min-height:48px}.pty-t input[type=text]{height:44px;font-size:16px}.pty-sug{top:66px}}
@media(max-width:760px){.pty{padding:0;place-items:end center}.pty-box{border-radius:12px 12px 0 0;height:96dvh;width:100%}
.pty-top{grid-template-columns:minmax(0,1fr) auto}.pty-top>:first-child{grid-column:1/-1}
.pty-t col.l{width:0}.pty-t .l{display:none}.pty-t small.ld{display:block}.pty-t col.t{width:44px}.pty-t label{width:44px}.pty-t col.m{width:92px}.pty-t col.r{width:100px}.pty-t td{padding:4px}.pty .pty-t th{padding:8px 4px}.pty-t td:last-child,.pty .pty-t th:last-child{padding-right:12px}
.pty-info .tip{display:none}.pty-info{justify-content:space-between}.pty-t .d td{padding:0 12px 8px 48px}
.pty .pty-dt{display:block;width:100%;text-align:left;border:0;background:none;color:#1a4170;font-weight:600;font-size:13px;min-height:40px;padding:0;cursor:pointer}.pty-dates:not(.open){display:none}
.pty-dates{grid-template-columns:repeat(2,minmax(0,1fr))}.pty-ft{padding-bottom:calc(12px + env(safe-area-inset-bottom))}
.pty-go{flex-wrap:wrap}.pty-go span{flex:1 0 100%}.pty-go span:empty{display:none}.pty-go .pty-btn{flex:1}.pty-im{grid-template-columns:minmax(0,1fr)}}`;
    document.head.appendChild(s);
  }

  // What makes the landing: [[text, amount taken off GR, how]], the first line is GR itself.
  function parts(k,c){
    const f=n(k.free_bottle),per=n(k.case_config),P=[["GR",n(k.gr)]];
    if(c.E)P.push(["MEPD",c.E,r2(c.mp)+"%"]);
    if(c.G)P.push(f>0&&per?["Free bottles",c.G,rs(f)+" on "+rs(per)]:["OMS",c.G]);
    if(n(k.qps))P.push(["QPS",n(k.qps)]);if(n(k.wpl))P.push(["WPL",n(k.wpl)]);
    return P;
  }

  function open(o){
    css();
    const db=o.db,day=o.day,grades=o.grades,gName=c=>(grades.find(g=>g.code===c)||{}).name||"";
    // One line per pack, under its first category.
    const seen=new Set(),packs=[];
    o.groups.forEach(g=>g.rows.forEach(r=>{if(seen.has(r.pack.id))return;seen.add(r.pack.id);
      packs.push({id:r.pack.id,name:r.name,cat:g.cat==="No category"?"":g.cat,skus:r.pack.skuKeys||[],own:r.pack.own||{},land:r.why?null:r.base,why:r.why,parts:r.why?[]:parts(r.pack,o.calc(r.pack)),roi:o.canRoi&&!r.why?n(r.roi):0})}));
    const byId=new Map(packs.map(p=>[p.id,p]));
    let custs=null,party=null,sugAt=-1,view="rates",offers=null,busy=false,savedAs="",savedNo="",ask=0,imgs=null;
    const rate=new Map(),tick=new Set(),hand=new Set(),noRoi=new Set();let detail=true;
    const back=document.activeElement,w=document.createElement("div");w.className="pty";w.id="pty";
    w.innerHTML='<div class="pty-box" role="dialog" aria-modal="true" aria-labelledby="ptyT"><div class="pty-hd"><b id="ptyT">Party rate</b><button type="button" class="pty-x" data-x aria-label="Close">✕</button></div>'+
      '<div class="pty-top" id="ptyTop"><input id="ptyP" type="search" autocomplete="off" placeholder="Type party name" aria-label="Party" role="combobox" aria-expanded="false" aria-controls="ptySug">'+
        '<select id="ptyG" aria-label="Fill rates from" disabled><option value="">Party\'s current rate</option>'+grades.map(g=>'<option value="'+esc(g.code)+'">'+esc((g.kind==="grade"?"Grade ":"")+g.name)+' rate</option>').join("")+'</select>'+
        '<button type="button" class="pty-btn" id="ptyOld" disabled>Given rates</button><div class="pty-sug" id="ptySug" role="listbox" hidden></div></div>'+
      '<div class="pty-info" id="ptyInfo"></div><div class="pty-list" id="ptyList"></div>'+
      '<div class="pty-ft"><button type="button" class="pty-dt" id="ptyDt" aria-expanded="false" hidden></button><div class="pty-dates" id="ptyDates" hidden><label>Rate runs<select id="ptyTy">'+Object.entries(TYPES).map(([k,v])=>'<option value="'+k+'">'+v+"</option>").join("")+'</select></label>'+
        '<label>From<input id="ptyF" type="date" value="'+day+'"></label><label id="ptyTl" hidden>Till<input id="ptyTo" type="date"></label>'+
        '<label>Used on<select id="ptyCh">'+Object.entries(CHANS).map(([k,v])=>'<option value="'+k+'">'+v+"</option>").join("")+'</select></label></div>'+
        '<div class="pty-go"><span id="ptyMsg" role="status"></span><button type="button" class="pty-btn" id="ptyBack" hidden>Back</button><button type="button" class="pty-btn navy" id="ptyImg" disabled>Images</button><button type="button" class="pty-btn main" id="ptySave" disabled>Save rate</button></div></div></div>';
    document.body.appendChild(w);
    const $=id=>w.querySelector("#"+id);
    const say=(t,c)=>{$("ptyMsg").textContent=t||"";$("ptyMsg").className=c||""};

    // ---------- rates ----------
    const base=p=>{const f=party.focus&&grades.find(g=>g.kind==="focus"),v=f?p.own[f.code]:null;if(v!=null&&v!=="")return {rate:+v,txt:"Focus party rate"};
      const g=party.grade?p.own[party.grade]:null;return g!=null&&g!==""?{rate:+g,txt:"Grade "+gName(party.grade)}:null};
    // What an order of this party uses today: its own rate, or the grade rate when that is lower (same rule as New PO).
    function now(p){
      const k=p.skus.find(x=>party.rates.has(x)),of=k?party.rates.get(k):null,b=base(p);
      if(of&&!(b&&b.rate<+of.rate))return {rate:+of.rate,txt:"Party rate "+(of.offer_no||"")+(of.offer_type==="DATED"&&of.valid_to?" till "+dd(of.valid_to):of.offer_type==="ONE_TIME"?" one order":"")};
      return b;
    }
    const roiOf=p=>noRoi.has(p.id)?0:p.roi;
    const landOf=(p,roi)=>p.land==null?null:r2(p.land-roi);
    const mgOf=(p,v,roi)=>p.land==null?null:r2(v-landOf(p,roi));
    const margin=p=>{const v=rate.get(p.id);return v!==""&&v!=null&&!isNaN(+v)?mgOf(p,+v,roiOf(p)):null};
    // "GR 496 − MEPD 4.96 (1%) − ... = 442.26", with ROI only where it is counted.
    const sum=(p,roi)=>p.land==null?p.why:p.parts.map(([t,v,x],i)=>(i?"− ":"")+t+" "+rs(r2(v))+(x?" ("+x+")":"")).join(" ")+" = "+f2(p.land)+(roi>0?" − ROI "+rs(roi)+" = "+f2(p.land-roi):"");
    function fill(){   // rates not typed by hand follow the picked source
      const g=$("ptyG").value;
      packs.forEach(p=>{if(hand.has(p.id))return;const v=g?p.own[g]:(now(p)||{}).rate;rate.set(p.id,v==null||v===""?"":String(+v))});
    }
    function note(p){
      const x=now(p),b=base(p),v=rate.get(p.id),out=[];
      out.push("<small>"+(x?"Now ₹"+rs(x.rate)+" · "+esc(x.txt):"No rate yet")+"</small>");
      if(b&&v!==""&&+v>b.rate)out.push('<small class="no">'+esc(b.txt)+" ₹"+rs(b.rate)+" is lower: orders use it</small>");
      return out.join("");
    }
    function row(p){
      const v=rate.get(p.id)??"",m=margin(p);
      return '<tr data-id="'+esc(p.id)+'"'+(tick.has(p.id)?' class="on"':"")+'><td class="t"><label><input type="checkbox" data-t aria-label="'+esc(p.name)+'"'+(tick.has(p.id)?" checked":"")+'></label></td>'+
        "<td><b>"+esc(p.name)+'</b><small class="ld">'+(p.land==null?esc(p.why):"Landing ₹"+f2(landOf(p,roiOf(p))))+"</small>"+'<div data-n>'+note(p)+"</div></td>"+
        '<td class="l">'+(p.land==null?'<small class="no">'+esc(p.why)+"</small>":f2(landOf(p,roiOf(p))))+"</td>"+
        '<td><input type="text" inputmode="decimal" data-m aria-label="Margin of '+esc(p.name)+'"'+(p.land!=null?"":" disabled")+' class="'+(m<0?"neg":"")+'" value="'+(m==null?"":m)+'"></td>'+
        '<td><input type="text" inputmode="decimal" data-r aria-label="Rate of '+esc(p.name)+'" value="'+esc(v)+'"></td></tr>'+
        (detail&&p.land!=null||p.roi>0?'<tr class="d'+(tick.has(p.id)?" on":"")+'" data-d="'+esc(p.id)+'"><td colspan="4">'+(detail?"<small>"+esc(sum(p,roiOf(p)))+"</small>":"")+(p.roi>0?'<button type="button" class="pty-roi" data-roi="'+esc(p.id)+'" aria-pressed="'+(roiOf(p)>0)+'">'+(roiOf(p)>0?"ROI ₹"+rs(p.roi)+" counted · Remove":"ROI not counted · Add ₹"+rs(p.roi))+"</button>":"")+'</td><td class="l"></td></tr>':"");
    }
    function paint(){
      const rates=view==="rates";
      $("ptyT").textContent=rates||!party?"Party rate":(view==="images"?"Images · ":"Given rates · ")+party.name;
      $("ptyTop").hidden=!rates;$("ptyTop").style.display=rates?"":"none";$("ptyInfo").style.display=rates?"":"none";
      $("ptyDates").hidden=!rates||!party||!party.ready;
      $("ptyDt").hidden=$("ptyDates").hidden;$("ptyBack").hidden=rates;$("ptyImg").hidden=!rates;$("ptySave").hidden=view==="offers"||(view==="images"&&imgs&&!imgs.unsaved);
      if(!rates)return;
      const box=$("ptyList");
      if(!party){box.innerHTML='<div class="pty-none">Pick a party to see its rates.</div>';$("ptyInfo").innerHTML="";foot();return}
      $("ptyInfo").innerHTML='<span class="pty-chip">'+(party.grade&&gName(party.grade)?"Grade "+esc(gName(party.grade)):"No grade")+"</span>"+(party.focus?'<span class="pty-chip">Focus party</span>':"")+"<span class=\"tip\">Type a margin or a rate. A margin goes up to the next ₹5 rate.</span>"+'<button type="button" class="pty-roi" data-det aria-pressed="'+detail+'">'+(detail?"Hide":"Show")+" landing details</button>";
      if(!party.ready){box.innerHTML='<div class="pty-none">'+(party.err?esc(party.err):"Loading rates...")+"</div>";foot();return}
      let cat=null,h="";
      packs.forEach(p=>{if(p.cat!==cat){cat=p.cat;h+='<tr class="c"><td colspan="4">'+esc(cat||"No category")+'</td><td class="l"></td></tr>'}h+=row(p)});
      box.innerHTML='<table class="pty-t" data-cf-off data-lt-off><colgroup><col class="t"><col><col class="l"><col class="m"><col class="r"></colgroup><thead><tr><th class="t"><label><input type="checkbox" data-all aria-label="All packs"'+(tick.size===packs.length?" checked":"")+'></label></th><th>Pack</th><th class="l">Landing</th><th>Margin</th><th>Rate</th></tr></thead><tbody>'+h+"</tbody></table>";
      foot();
    }
    const repaint=()=>{const y=$("ptyList").scrollTop;paint();$("ptyList").scrollTop=y};
    function touch(tr,p,from){   // one line changed: only its own numbers, so typing keeps its place
      const m=margin(p),mi=tr.querySelector("[data-m]"),ri=tr.querySelector("[data-r]");
      if(from!=="m")mi.value=m==null?"":m;if(from!=="r")ri.value=rate.get(p.id);
      mi.className=m<0?"neg":"";const x=tr.nextElementSibling;for(const e of [tr,x&&x.dataset.d===p.id?x:null])if(e)e.classList.toggle("on",tick.has(p.id));tr.querySelector("[data-t]").checked=tick.has(p.id);tr.querySelector("[data-n]").innerHTML=note(p);
      const a=w.querySelector("[data-all]");if(a)a.checked=tick.size===packs.length;
      foot();
    }
    const picked=()=>packs.filter(p=>tick.has(p.id));
    const stamp=()=>JSON.stringify([picked().map(p=>[p.id,+rate.get(p.id),roiOf(p)]),$("ptyTy").value,$("ptyF").value,$("ptyTo").value,$("ptyCh").value]);
    const unsaved=()=>hand.size>0&&stamp()!==savedAs;
    function foot(){
      const k=tick.size;$("ptyImg").disabled=$("ptySave").disabled=busy||!k;
      $("ptySave").textContent=busy?"Saving...":"Save rate";
      $("ptyDt").textContent=[TYPES[$("ptyTy").value],"from "+dd($("ptyF").value),$("ptyTy").value==="DATED"&&$("ptyTo").value?"till "+dd($("ptyTo").value):"",CHANS[$("ptyCh").value]].filter(Boolean).join(" · ")+($("ptyDates").classList.contains("open")?" · Hide":" · Change");
      if(party&&party.ready&&!busy)say(k?k+" pack"+(k===1?"":"s")+" picked":"Type a rate or tick packs");
    }

    // ---------- party ----------
    async function loadCusts(){
      const {data,error}=await db.from("lwb_customer_master").select("customer_name,customer_code,rate_slab_code,is_active").order("customer_name");
      if(error){say("Parties not loaded: "+errText(error),"bad");return}
      custs=(data||[]).filter(c=>c.is_active!==false&&c.customer_name);suggest();
    }
    function suggest(){
      if(document.activeElement!==$("ptyP"))return;
      const q=key($("ptyP").value),box=$("ptySug");
      if(!custs){box.hidden=true;return}
      const words=q.split(/\s+/).filter(Boolean),hit=custs.filter(c=>{const k=key(c.customer_name);return words.every(x=>k.includes(x))}).slice(0,30);
      sugAt=q&&hit.length?0:-1;
      box.innerHTML=hit.map((c,i)=>'<button type="button" role="option" data-c="'+custs.indexOf(c)+'"'+(i===sugAt?' class="on"':"")+"><span>"+esc(c.customer_name)+"</span>"+(gName(c.rate_slab_code)?"<em>"+esc(gName(c.rate_slab_code))+"</em>":"")+"</button>").join("")||'<div class="pty-none">No party with this name</div>';
      box.hidden=false;$("ptyP").setAttribute("aria-expanded","true");
    }
    const hideSug=()=>{$("ptySug").hidden=true;$("ptyP").setAttribute("aria-expanded","false")};
    async function loadParty(){
      const t=++ask,P=party;P.ready=false;P.err="";offers=null;
      const [of,fo]=await Promise.all([db.rpc("lwb_party_offer_rates",{p_customer:P.name,p_order:null,p_channel:null}),db.rpc("lwb_party_focus_today",{p_party:P.name})].map(x=>Promise.resolve(x).then(r=>r,e=>({error:e}))));
      if(t!==ask||party!==P)return false;
      if(of.error){P.err="Rates of this party not loaded: "+errText(of.error);return true}
      P.rates=new Map(((of.data&&of.data.rates)||[]).map(x=>[key(x.sku_key),x]));P.focus=!fo.error&&fo.data===true;P.ready=true;return true;
    }
    async function pick(c){
      hideSug();
      if(party&&unsaved()&&!await ERPShell.confirm("Leave "+party.name+" without saving?\n\nThe rates you typed will be lost.",{ok:"Leave",cancel:"Stay here"})){$("ptyP").value=party.name;return}
      party={name:String(c.customer_name).trim(),code:c.customer_code||null,grade:c.rate_slab_code||"",focus:false,rates:new Map(),ready:false};
      rate.clear();tick.clear();hand.clear();noRoi.clear();savedAs="";savedNo="";$("ptyP").value=party.name;$("ptyP").blur();$("ptyG").value="";
      $("ptyTy").value="CONTINUOUS";$("ptyF").value=day;$("ptyTo").value="";$("ptyTl").hidden=true;$("ptyCh").value="ANY";
      paint();if(!await loadParty())return;
      $("ptyG").disabled=$("ptyOld").disabled=!party.ready;if(party.ready)fill();paint();
    }

    // ---------- save ----------
    function lines(){
      const L=picked();if(!L.length)throw Error("Pick at least one pack.");
      const bad=L.find(p=>!(+rate.get(p.id)>0));
      if(bad){const i=w.querySelector('tr[data-id="'+CSS.escape(bad.id)+'"] [data-r]');if(i)i.focus();throw Error("Enter the rate of "+bad.name+".")}
      return L.map(p=>({p,rate:r2(+rate.get(p.id))}));
    }
    function dates(){
      const ty=$("ptyTy").value,from=$("ptyF").value||day,to=ty==="DATED"?$("ptyTo").value:"";
      if(from<day)throw Error("From date cannot be before today.");
      if(ty==="DATED"&&!to)throw Error("Pick the till date.");
      if(to&&to<from)throw Error("Till date is before the from date.");
      return {ty,from,to};
    }
    async function save(){
      if(busy)return;let L,d;try{L=lines();d=dates()}catch(e){if(view!=="rates"){view="rates";paint()}if(/date/.test(e.message))showDates(true);say(e.message,"bad");return}
      const g=$("ptyG").value||party.grade,ch=$("ptyCh").value,mark=stamp();
      busy=true;foot();say("Saving...");
      try{
        const {data,error}=await db.rpc("lwb_party_rate_offer_save",{p:{party_name:party.name,party_code:party.code,offer_date:d.from,valid_from:d.from,valid_to:d.to||null,offer_type:d.ty,note:"",
          lines:L.map(({p,rate})=>{const gr=g&&p.own[g]!=null&&p.own[g]!==""?+p.own[g]:null;return {item:p.name,rate,landing:p.land,roi:roiOf(p),grade:gr==null?null:g,diff:gr==null?null:r2(rate-gr)}})}});
        if(error)throw error;
        savedNo=data&&data.offer_no||"";savedAs=mark;let warn="";
        if(ch!=="ANY"){const c=await db.rpc("lwb_party_rate_offer_channel_set",{p_offer:data.id,p_channel:ch});if(c.error)warn=" It is saved for any order: "+CHANS[ch]+" not set ("+errText(c.error)+")."}
        await loadParty();busy=false;foot();
        await images();say("Saved "+savedNo+"."+(warn||" New orders of this party use these rates."),warn?"bad":"ok");
      }catch(e){busy=false;foot();say("Not saved: "+errText(e),"bad")}
    }

    // ---------- the two images ----------
    const valid=(ty,from,to)=>ty==="ONE_TIME"?"For one order":to?"From "+dd(from)+" till "+dd(to):"From "+dd(from);
    async function images(from){   // from = a saved offer, else the ticked packs
      let L,v,uns=false;const img=(p,rate,roi)=>({pack:p.name,category:p.cat,rate,land:landOf(p,roi),margin:mgOf(p,rate,roi),note:sum(p,roi)});
      try{
        if(from){L=from.lines.map(l=>{const p=packs.find(x=>key(x.name)===key(l.item));return img(p||{name:l.item,cat:"",land:null,why:""},+l.rate,o.canRoi?n(l.roi):0)});v=valid(from.offer_type,from.valid_from||from.offer_date,from.valid_to)}
        else{const d=dates();L=lines().map(({p,rate})=>img(p,rate,roiOf(p)));v=valid(d.ty,d.from,d.to);uns=stamp()!==savedAs}
      }catch(e){if(/date/.test(e.message))showDates(true);say(e.message,"bad");return}
      L.sort((a,b)=>packs.findIndex(p=>p.cat===a.category)-packs.findIndex(p=>p.cat===b.category));
      const D={party:key(party.name),brand:"",date:dd(day),valid:v,lines:L};
      const make=async own=>{const cv=LWBRateImage.draw({...D,own}),blob=await new Promise(ok=>cv.toBlob(ok,"image/png"));
        const name=((own?"Margin ":"Rate ")+party.name+" "+day).replace(/[^\w .-]+/g,"").trim()+".png";return {url:cv.toDataURL("image/png"),blob,file:new File([blob],name,{type:"image/png"})}};
      const [pt,own]=await Promise.all([make(false),make(true)]);
      imgs={D:{...D,lines:L.map(({pack,category,rate})=>({pack,category,rate}))},pt,own,unsaved:uns,sent:false,back:from?"offers":"rates"};view="images";paint();
      const can=!!(navigator.canShare&&navigator.canShare({files:[pt.file]})),b=(k,a,t,c)=>'<button type="button" class="pty-btn'+(c||"")+'" data-im="'+k+'" data-a="'+a+'">'+t+"</button>";
      $("ptyList").innerHTML='<div class="pty-im"><section><h4>For the party</h4><p>Pack and rate only</p><img alt="Rate image for the party" src="'+pt.url+'"><div class="pty-ib">'+(can?b("pt","share","Share"," navy"):"")+b("pt","wa","WhatsApp",can?"":" navy")+b("pt","copy","Copy image")+b("pt","dl","Download")+"</div></section>"+
        '<section class="own"><h4>For you</h4><p>Has our margin. Do not send it to the party.</p><img alt="Margin image for you" src="'+own.url+'"><div class="pty-ib">'+b("own","copy","Copy image")+b("own","dl","Download")+"</div></section></div>";
      $("ptyList").scrollTop=0;say(uns?"Not saved yet. Orders use the old rate until you save.":"",uns?"bad":"");$("ptySave").disabled=false;
    }
    async function record(via){   // the party's list is kept in "Sent" of the Rate card, once per view
      if(!imgs||imgs.sent)return;const I=imgs;I.sent=true;
      const r=await db.rpc("lwb_rate_quote_save",{p:{party_name:party.name,party_code:party.code,brand:null,via,lines:I.D.lines.map(l=>({...l,category:l.category||null}))}}).then(x=>x,e=>({error:e}));
      if(r.error)I.sent=false;
    }
    function shareJs(){return window.LWBShare?Promise.resolve(LWBShare):new Promise(ok=>{const s=document.createElement("script");s.src="wa-share.js?v=20261207a";s.onload=()=>ok(window.LWBShare||null);s.onerror=()=>ok(null);document.head.appendChild(s)})}
    async function act(k,a){
      const x=imgs[k],mine=k==="own";
      if(a==="share"){try{await navigator.share({files:[x.file],title:"Rate card"});record("IMAGE")}catch(e){if(e.name!=="AbortError")say("Could not share. Use Download.","bad")}}
      else if(a==="copy"){try{await navigator.clipboard.write([new ClipboardItem({"image/png":x.blob})]);say(mine?"Margin image copied. Keep it for yourself.":"Copied. Paste it in WhatsApp.","ok");if(!mine)record("COPY")}catch(e){say("This browser cannot copy images. Use Download.","bad")}}
      else if(a==="dl"){const u=URL.createObjectURL(x.blob),l=document.createElement("a");l.href=u;l.download=x.file.name;document.body.appendChild(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);say("Downloaded.","ok");if(!mine)record("DOWNLOAD")}
      else if(a==="wa"){const t=LWBRateImage.text(imgs.D),S=await shareJs();if(S)S.open({to:party.name,text:t,title:"Rate list to the party",client:db});else window.open("https://wa.me/?text="+encodeURIComponent(t),"_blank","noopener");record("WHATSAPP")}
    }

    // ---------- rates given before ----------
    async function given(){
      view="offers";paint();say("");$("ptyList").innerHTML='<div class="pty-none">Loading...</div>';
      if(!offers){const P=party,{data,error}=await db.rpc("lwb_party_rate_offer_list",{p_days:365,p_party:P.name});if(party!==P||view!=="offers")return;
        if(error){$("ptyList").innerHTML='<div class="pty-none">'+esc("Not loaded: "+errText(error))+"</div>";return}offers=data||[]}
      $("ptyList").innerHTML=offers.length?'<div class="pty-of">'+offers.map((x,i)=>{const live=x.state==="RUNNING"||x.state==="UPCOMING";
        return "<article><h4>"+esc(x.offer_no)+'<span class="pty-chip '+esc(x.state)+'">'+esc(STATES[x.state]||x.state)+"</span></h4><p>"+esc([valid(x.offer_type,x.valid_from||x.offer_date,x.valid_to),x.by?"by "+x.by:"",x.cancel_note?"Reason: "+x.cancel_note:""].filter(Boolean).join(" · "))+"</p><div>"+
          x.lines.map(l=>esc(l.item)+" <b>₹"+rs(+l.rate)+"</b>").join(", ")+'</div><div class="pty-ib">'+'<button type="button" class="pty-btn" data-of="'+i+'" data-a="img">Images</button><button type="button" class="pty-btn" data-of="'+i+'" data-a="use">Use again</button>'+
          (live&&(o.canCancel||x.mine)?'<button type="button" class="pty-btn" data-of="'+i+'" data-a="cx">Cancel rate</button>':"")+"</div></article>"}).join("")+"</div>":'<div class="pty-none">No rate given to this party in the last year.</div>';
    }
    async function offerAct(x,a){
      if(a==="img"){await images(x);return}
      if(a==="use"){x.lines.forEach(l=>{const p=packs.find(q=>key(q.name)===key(l.item));if(p){rate.set(p.id,String(+l.rate));tick.add(p.id);hand.add(p.id);if(p.roi>0&&!(l.roi>0))noRoi.add(p.id);else noRoi.delete(p.id)}});view="rates";paint();return}
      const why=await ERPShell.prompt("Why cancel "+x.offer_no+"?\n\nOrders of this party go back to the earlier or grade rate.",{ok:"Cancel rate",cancel:"Keep it"});if(!why||!why.trim())return;
      const {error}=await db.rpc("lwb_party_rate_offer_cancel",{p_id:x.id,p_note:why.trim()});
      if(error){say("Not cancelled: "+errText(error),"bad");return}
      await loadParty();if(party.ready)fill();savedAs="";await given();say(x.offer_no+" cancelled.","ok");
    }

    // ---------- events ----------
    async function close(){
      if(party&&unsaved()&&!await ERPShell.confirm("Close without saving?\n\nThe rates you typed for "+party.name+" will be lost.",{ok:"Close",cancel:"Stay here"}))return;
      ask++;document.removeEventListener("keydown",onKey,true);w.remove();if(back&&back.focus)back.focus();
    }
    const onKey=e=>{if(e.key!=="Escape"||document.querySelector(".erp-dlg-back,.lwb-ws-back"))return;e.stopPropagation();if(!$("ptySug").hidden){hideSug();return}if(view!=="rates"){goBack();return}close()};
    function goBack(){if(view==="images"&&imgs&&imgs.back==="offers"){given();return}view="rates";paint()}
    document.addEventListener("keydown",onKey,true);
    w.addEventListener("click",e=>{const t=e.target,c=t.closest("[data-c]"),im=t.closest("[data-im]"),of=t.closest("[data-of]");
      if(t.closest("[data-x]")){close();return}
      if(c){pick(custs[+c.dataset.c]);return}
      const ro=t.closest("[data-roi]");if(ro){const id=ro.dataset.roi;noRoi.has(id)?noRoi.delete(id):noRoi.add(id);hand.add(id);repaint();return}
      if(t.closest("[data-det]")){detail=!detail;repaint();return}
      if(im){act(im.dataset.im,im.dataset.a);return}
      if(of){offerAct(offers[+of.dataset.of],of.dataset.a);return}
      if(!t.closest("#ptySug,#ptyP"))hideSug()});
    $("ptyP").addEventListener("input",()=>{if(!party||key($("ptyP").value)!==key(party.name))suggest()});   // the app also sends "input" when the picked name is put in
    $("ptyP").addEventListener("focus",()=>{$("ptyP").select();if(!party)suggest()});
    $("ptyP").addEventListener("keydown",e=>{const L=[...$("ptySug").querySelectorAll("[data-c]")];
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();if(!L.length)return;sugAt=(sugAt+(e.key==="ArrowDown"?1:-1)+L.length)%L.length;L.forEach((b,i)=>b.classList.toggle("on",i===sugAt));L[sugAt].scrollIntoView({block:"nearest"})}
      else if(e.key==="Enter"&&!$("ptySug").hidden&&L[sugAt]){e.preventDefault();L[sugAt].click()}});
    $("ptyG").onchange=()=>{hand.clear();fill();paint()};
    $("ptyOld").onclick=given;$("ptyBack").onclick=goBack;$("ptyImg").onclick=()=>images();$("ptySave").onclick=save;
    $("ptyDates").addEventListener("change",()=>{const dated=$("ptyTy").value==="DATED";$("ptyTl").hidden=!dated;if(dated)$("ptyTo").min=$("ptyF").value||day;foot()});
    const showDates=on=>{$("ptyDates").classList.toggle("open",on);$("ptyDt").setAttribute("aria-expanded",String(on));foot()};
    $("ptyDt").onclick=()=>showDates(!$("ptyDates").classList.contains("open"));
    $("ptyF").min=day;
    const num=v=>v.replace(/[,₹\s]/g,"").replace("−","-");
    $("ptyList").addEventListener("input",e=>{const t=e.target,tr=t.closest("tr[data-id]");if(!tr||t.type!=="text")return;const p=byId.get(tr.dataset.id),v=num(t.value);
      if(t.dataset.m!=null)rate.set(p.id,v===""||isNaN(+v)?"":String(up5(landOf(p,roiOf(p))+ +v)));else rate.set(p.id,isNaN(+v)?"":v);
      hand.add(p.id);if(rate.get(p.id)!=="")tick.add(p.id);touch(tr,p,t.dataset.m!=null?"m":"r")});
    $("ptyList").addEventListener("change",e=>{const t=e.target,tr=t.closest("tr[data-id]");
      if(t.dataset.all!=null){tick.clear();if(t.checked)packs.forEach(p=>{if(+rate.get(p.id)>0)tick.add(p.id)});paint();return}
      if(!tr)return;const p=byId.get(tr.dataset.id);
      if(t.dataset.t!=null){t.checked?tick.add(p.id):tick.delete(p.id);touch(tr,p)}else touch(tr,p)});
    $("ptyList").addEventListener("keydown",e=>{if(e.key!=="Enter"||e.target.type!=="text")return;e.preventDefault();const k=e.target.dataset.m!=null?"[data-m]":"[data-r]",L=[...$("ptyList").querySelectorAll(k)].filter(x=>!x.disabled);(L[L.indexOf(e.target)+1]||e.target).focus()});
    $("ptyList").addEventListener("focusin",e=>{if(e.target.type==="text")e.target.select()});
    paint();loadCusts();$("ptyP").focus({preventScroll:true});
  }
  window.LWBPartyRate={open};
})();
