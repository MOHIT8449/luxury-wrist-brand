/* Cash handover slip, A5 print (Mohit, 28 Nov 2026) — lwb_acc_handover_slip_setup.sql
   LWBSlip.html(S)  -> full A5 HTML page of one handover (S = lwb_acc_shift_slip result)
   LWBSlip.print(S) -> prints it from a hidden frame (browser print dialog, A5 portrait)
   LWBSlip.pad(el)  -> a small signature pad: {empty(), png(), clear()}
   LWBSlip.receive({db,part,pending,me,onDone,onLater}) -> the Received popup on any ERP page: the person who takes the
     cash counts the notes himself, the giver's count shows next to each note, then signs (Mohit, 28 Nov 2026) */
(function(){
  "use strict";
  const NOTES=["500","200","100","50","20","10"];
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const r2=n=>Math.round((Number(n)||0)*100)/100;
  const rs=v=>(r2(v)<0?"−":"")+"₹"+Math.abs(r2(v)).toLocaleString("en-IN",{maximumFractionDigits:2});
  const dmy=d=>d?String(d).slice(8,10)+"/"+String(d).slice(5,7)+"/"+String(d).slice(0,4):"";
  const hm=t=>t?new Date(t).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"}):"";
  const day=t=>t?new Date(new Date(t).getTime()+330*60e3).toISOString().slice(0,10):"";
  const ROLE={admin:"Admin",accounts:"Accounts",cashier:"Cashier",sales:"Sales",salesman:"Sales",sales_head:"Sales Head",manager:"Sales Head"};
  const role=r=>ROLE[String(r||"").toLowerCase().trim()]||"";
  const cnt=(N,k)=>{const v=N&&N[k];return v==null||v===""?0:Number(v)||0};

  function html(S){
    const N=S.notes||{},L=S.last&&S.last.notes||null,P=S.parts||[];
    // the taker's own count (one taker only): printed next to the giver's count, a different note is marked
    const R=P.length===1&&P[0].recv_notes||null,rn=k=>Math.floor(cnt(R,k)),tk=R?esc(String(P[0].to_name||"").split(/\s+/)[0]):"";
    const rows=NOTES.map(k=>{const n=Math.floor(cnt(N,k)),l=L?Math.floor(cnt(L,k)):null,d=l==null?null:n-l;
      return '<tr><td><b>₹'+k+'</b></td><td class="n mut">'+(l==null?"—":l)+'</td><td class="n"><b>'+(n||"—")+'</b></td>'+(R?'<td class="n'+(rn(k)!==n?' bad':'')+'"><b>'+(rn(k)||"—")+'</b></td>':'')+
        '<td class="n">'+(d==null||!d?'<span class="mut">'+(d==null?"":"0")+'</span>':(d>0?"+":"−")+Math.abs(d))+'</td><td class="n"><b>'+(n?rs(n*Number(k)):"—")+'</b></td></tr>'}).join("");
    const coins=r2(cnt(N,"coins")),lc=L?r2(cnt(L,"coins")):null;
    const total=NOTES.reduce((a,k)=>a+Math.floor(cnt(N,k))*Number(k),0)+coins;
    const pcs=NOTES.reduce((a,k)=>a+Math.floor(cnt(N,k)),0);
    const ex=S.extra||[],D=S.diff,em=r2(ex.filter(x=>x.kind==="OFFICE").reduce((a,x)=>a+Number(x.amount),0)),oth=ex.filter(x=>x.kind!=="OFFICE");
    const sign=(img,name,sub,at)=>'<div class="sg"><div class="sgbox">'+(img?'<img src="'+esc(img)+'" alt="">':"")+'</div>'+
      '<div class="sgl"><b>'+esc(name)+'</b>'+(sub?' · '+esc(sub):"")+'</div><div class="sgt">'+(at?"Signed "+dmy(day(at))+" "+hm(at):"Sign here")+'</div></div>';
    return '<!doctype html><html><head><meta charset="utf-8"><title>Cash handover slip #'+esc(S.slip_no)+'</title><style>'+
      '@page{size:A5 portrait;margin:8mm}*{box-sizing:border-box}html,body{margin:0;background:#fff}'+
      'body{font:11px/1.35 Arial,Helvetica,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
      '.pg{width:132mm;margin:0 auto}'+
      '.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #002f37;padding-bottom:5px}'+
      '.hd h1{margin:0;font-size:15px;color:#002f37;letter-spacing:.2px}.hd h2{margin:1px 0 0;font-size:12px;font-weight:700}.hd .no{text-align:right;font-size:11px}.hd .no b{font-size:14px}'+
      '.meta{display:grid;grid-template-columns:1fr 1fr;gap:3px 10px;margin:7px 0;padding:6px 8px;border:1px solid #cfd6de;border-radius:5px}'+
      '.meta div{display:flex;gap:5px}.meta span{color:#555;min-width:58px}'+
      'table{width:100%;border-collapse:collapse;margin-top:4px}th,td{border:1px solid #cfd6de;padding:3px 6px}th{background:#eef2f5;font-size:10px;text-align:left}'+
      'td.bad{background:#fdecee;color:#c8102e}.n{text-align:right}.mut{color:#777}tfoot td{font-weight:800;background:#f6f8fa}.big{font-size:14px}'+
      '.sum{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:7px 0}.sum div{border:1px solid #cfd6de;border-radius:5px;padding:4px 7px}.sum span{display:block;color:#555;font-size:10px}.sum b{font-size:13px}'+
      '.sum .ok{border-color:#13824a;background:#eaf7ef}.sum .bad{border-color:#c8102e;background:#fdecee}.sum .bad b{color:#c8102e}'+
      '.em{display:flex;justify-content:space-between;align-items:center;margin:5px 0;padding:5px 8px;border:1.5px solid #1d5fbf;border-radius:5px;background:#eaf1fc;font-size:12px}.em>b{font-size:14px;color:#1d5fbf}'+
      '.h3{margin:8px 0 2px;font-size:11px;font-weight:800;color:#002f37;text-transform:uppercase;letter-spacing:.3px}'+
      '.nt{margin:5px 0;padding:4px 7px;border-left:3px solid #e0a800;background:#fff8e1}'+
      '.sgs{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}.sg{border:1px solid #9aa6b2;border-radius:5px;padding:5px 7px}'+
      '.sg .cap{font-size:10px;color:#555;font-weight:700;text-transform:uppercase}.sgbox{height:16mm;border-bottom:1px dashed #9aa6b2;display:flex;align-items:center;justify-content:center}'+
      '.sgs.many{grid-template-columns:repeat(3,1fr);gap:6px}.sgs.many .sgbox{height:12mm}.sgs.many .sgl{font-size:10px}'+
      '.sgbox img{max-height:15mm;max-width:100%}.sgl{margin-top:3px}.sgt{font-size:9.5px;color:#666}'+
      '.ft{margin-top:8px;display:flex;justify-content:space-between;font-size:9.5px;color:#666;border-top:1px solid #cfd6de;padding-top:4px}'+
      '.st{display:inline-block;padding:0 5px;border-radius:3px;font-size:10px;font-weight:700}.st.g{background:#e3f5ea;color:#0b6b3a}.st.a{background:#fff3cd;color:#8a5a00}'+
      '</style></head><body><div class="pg">'+
      '<div class="hd"><div><h1>LUXURY WRIST BRAND</h1><h2>Cash Handover Slip</h2></div><div class="no">Slip no. <b>#'+esc(S.slip_no)+'</b><br>'+dmy(S.day)+' · '+hm(S.at)+'</div></div>'+
      '<div class="meta"><div><span>Date</span><b>'+dmy(S.day)+'</b></div><div><span>Time</span><b>'+hm(S.at)+'</b></div>'+
      '<div><span>Given by</span><b>'+esc(S.by_name)+'</b>'+(role(S.by_role)?' <i class="mut">'+role(S.by_role)+'</i>':"")+'</div>'+
      '<div><span>Bag / seal</span><b>'+(S.bag_no?esc(S.bag_no):"________")+'</b></div>'+
      '<div style="grid-column:1/-1"><span>Given to</span><b>'+P.map(p=>(String(p.to_role||"").toLowerCase()==="admin"?"🔒 Tijori · ":"")+esc(p.to_name)+(P.length>1?" ("+rs(p.amount)+")":"")).join(" + ")+'</b></div></div>'+
      '<div class="h3">Notes count</div>'+
      '<table><thead><tr><th>Note</th><th class="n">Last closing<br><span style="font-weight:400">'+(S.last?dmy(S.last.day).slice(0,5)+" "+hm(S.last.at):"—")+'</span></th><th class="n">Now (pcs)</th>'+(R?'<th class="n">'+tk+' counted</th>':'')+'<th class="n">Change</th><th class="n">Amount</th></tr></thead><tbody>'+rows+
      '<tr><td><b>Coins</b></td><td class="n mut">'+(lc==null?"—":rs(lc))+'</td><td class="n">—</td>'+(R?'<td class="n'+(r2(cnt(R,"coins"))!==coins?' bad':'')+'">'+(cnt(R,"coins")?rs(cnt(R,"coins")):"—")+'</td>':'')+'<td></td><td class="n"><b>'+(coins?rs(coins):"—")+'</b></td></tr></tbody>'+
      '<tfoot><tr><td>Total</td><td class="n">'+(S.last?rs(S.last.counted):"—")+'</td><td class="n">'+pcs+' pcs</td>'+(R?'<td class="n">'+NOTES.reduce((a,k)=>a+rn(k),0)+' pcs</td>':'')+'<td></td><td class="n big">'+rs(total)+'</td></tr></tfoot></table>'+
      '<div class="sum"><div><span>Cash should be (book)</span><b>'+rs(S.book)+'</b></div><div><span>Handed in the bag'+(em?' + emergency':'')+'</span><b>'+rs(S.total!=null?S.total:total)+'</b>'+(em?'<span>+ '+rs(em)+' = '+rs(r2((S.total!=null?S.total:total)+em))+'</span>':'')+'</div>'+
      (D?'<div class="bad"><span>Difference</span><b>'+(D.kind==="SHORT"?"Short ":"Extra ")+rs(D.amount)+'</b></div>':'<div class="ok"><span>Difference</span><b>✓ None</b></div>')+'</div>'+
      (em?'<div class="em"><span>🛟 <b>Emergency fund kept at godown</b> (not in the bag)</span><b>'+rs(em)+'</b></div>':"")+
      (oth.length?'<div class="nt"><b>Given to someone (not in the bag):</b> '+oth.map(x=>esc(x.name)+" "+rs(x.amount)).join(" · ")+'</div>':"")+
      (S.note?'<div class="nt"><b>Note:</b> '+esc(S.note)+'</div>':"")+
      (P.length>1?'<div class="h3">Split</div><table><thead><tr><th>Taken by</th><th class="n">Amount</th><th>Received</th></tr></thead><tbody>'+P.map(p=>'<tr><td><b>'+esc(p.to_name)+'</b></td><td class="n"><b>'+rs(p.amount)+'</b></td><td>'+
        (p.status==="RECEIVED"?'<span class="st g">✓ '+rs(p.received)+'</span> '+hm(p.received_at):'<span class="st a">Waiting</span>')+'</td></tr>').join("")+'</tbody></table>':"")+
      '<div class="sgs'+(P.length>1?' many':'')+'">'+
        '<div><div class="cap" style="font-size:10px;font-weight:700;color:#555">GIVEN BY (CASHIER)</div>'+sign(S.give_sign,S.by_name,role(S.by_role),S.give_signed_at)+'</div>'+
        P.map(p=>'<div><div class="cap" style="font-size:10px;font-weight:700;color:#555">RECEIVED BY'+(P.length>1?" · "+rs(p.amount):"")+'</div>'+
          sign(p.recv_sign,p.to_name,p.status==="RECEIVED"?"got "+rs(p.received):"",p.recv_signed_at||(p.recv_sign?p.received_at:null))+'</div>').join("")+
      '</div>'+
      '<div class="ft"><span>Counted in front of both. Bag sealed and handed over.</span><span>Printed '+dmy(day(S.printed_at))+' '+hm(S.printed_at)+(S.printed_by?" · "+esc(S.printed_by):"")+'</span></div>'+
      '</div></body></html>';
  }

  function print(S){
    const f=document.createElement("iframe");
    f.setAttribute("aria-hidden","true");f.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(f);
    const d=f.contentDocument;d.open();d.write(html(S));d.close();
    const go=()=>{try{f.contentWindow.focus();f.contentWindow.print()}catch(e){}setTimeout(()=>f.remove(),60000)};
    const imgs=[...d.images];if(!imgs.length)setTimeout(go,150);
    else Promise.all(imgs.map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r}))).then(()=>setTimeout(go,100));
  }

  // signature pad on a <canvas>; finger / mouse / pen
  function pad(cv){
    const ctx=cv.getContext("2d");let draw=false,has=false,last=null;
    function size(){const r=cv.getBoundingClientRect(),k=window.devicePixelRatio||1;if(!r.width)return;
      cv.width=Math.round(r.width*k);cv.height=Math.round(r.height*k);ctx.setTransform(k,0,0,k,0,0);
      ctx.lineWidth=2.2;ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#0a2a6b";has=false}
    const pt=e=>{const r=cv.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
    cv.style.touchAction="none";
    cv.addEventListener("pointerdown",e=>{if(!cv.width)size();draw=true;last=pt(e);try{cv.setPointerCapture(e.pointerId)}catch(_){}
      ctx.beginPath();ctx.arc(last.x,last.y,1.1,0,7);ctx.fillStyle=ctx.strokeStyle;ctx.fill();has=true;e.preventDefault()});
    cv.addEventListener("pointermove",e=>{if(!draw)return;const p=pt(e);ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(p.x,p.y);ctx.stroke();last=p;has=true;e.preventDefault()});
    const up=()=>{draw=false};cv.addEventListener("pointerup",up);cv.addEventListener("pointercancel",up);cv.addEventListener("pointerleave",up);
    requestAnimationFrame(size);
    return {empty:()=>!has,clear:()=>{ctx.clearRect(0,0,cv.width,cv.height);has=false},
      // small png: white background, max 480 px wide
      png:()=>{const w=Math.min(480,cv.width),h=Math.round(cv.height*w/cv.width),o=document.createElement("canvas");o.width=w;o.height=h;
        const c=o.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,w,h);c.drawImage(cv,0,0,w,h);return o.toDataURL("image/png")}};
  }


  // ---- Received popup: count the notes yourself (any page; erp-shell.js opens it, the Cashier page too) ----
  const CSS='.lcr-back{position:fixed;inset:0;z-index:2147483000;background:rgba(10,20,30,.45);display:flex;align-items:flex-end;justify-content:center}'+
    '@media(min-width:700px){.lcr-back{align-items:center}}'+
    '.lcr{background:#fff;color:#111;width:min(560px,100%);max-height:96vh;display:flex;flex-direction:column;border-radius:16px 16px 0 0;font:14px/1.35 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.3)}'+
    '@media(min-width:700px){.lcr{border-radius:14px}}'+
    '.lcr header{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid #e5e9ee}.lcr header h3{margin:0;font-size:17px;color:#002f37}'+
    '.lcr header button{border:0;background:#f1f3f6;border-radius:9px;width:36px;height:36px;font-size:16px;cursor:pointer}'+
    '.lcr .bd{overflow:auto;padding:10px 14px;display:grid;gap:9px}.lcr footer{display:flex;gap:8px;justify-content:flex-end;padding:10px 14px;border-top:1px solid #e5e9ee}'+
    '.lcr footer button{font:inherit;font-weight:700;border-radius:10px;padding:10px 18px;cursor:pointer;border:1px solid #d5dce5;background:#fff}.lcr footer .go{background:#13824a;border-color:#13824a;color:#fff}'+
    '.lcr .top{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;background:#f6f7f9;border-radius:10px;padding:8px 12px}.lcr .top b{font-size:16px}'+
    '.lcr label{font-weight:700;font-size:13px;color:#333}.lcr small{font-weight:400;color:#6b7785}'+
    '.lcr .nts{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px}@media(max-width:480px){.lcr .nts{grid-template-columns:1fr}}'+
    '.lcr .nt{display:grid;grid-template-columns:64px 34px 1fr 34px;align-items:center;gap:4px;border:1px solid #d5dce5;border-radius:9px;padding:4px}'+
    '.lcr .nt.c{grid-template-columns:64px 1fr}.lcr .nt b{font-size:15px;line-height:1.1}.lcr .nt b i{display:block;font-size:10.5px;font-weight:600;line-height:1.15;font-style:normal;color:#6b7785;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:capitalize}'+
    '.lcr .nt button{height:34px;border:1px solid #d5dce5;background:#f6f7f9;border-radius:7px;font-size:18px;cursor:pointer;padding:0}'+
    '.lcr .nt input,.lcr .in{width:100%;box-sizing:border-box;height:36px;border:1px solid #d5dce5;border-radius:7px;font:inherit;font-size:16px;text-align:center;padding:0 6px;min-width:0}'+
    '.lcr .in{text-align:left}.lcr .nt.ok{border-color:#13824a;background:#eaf7ef}.lcr .nt.bad{border-color:#c8102e;background:#fdecee}.lcr .nt.bad b i{color:#c8102e}'+
    '.lcr .df{border-radius:9px;padding:8px 12px;font-weight:700;background:#f6f7f9}.lcr .df.ok{background:#e3f5ec;color:#13824a}.lcr .df.bad{background:#fdecef;color:#b3122b}'+
    '.lcr .sl{display:flex;justify-content:space-between;align-items:center}.lcr .sl button{border:1px solid #d5dce5;background:#fff;border-radius:7px;padding:3px 10px;font:inherit;font-size:13px;cursor:pointer}'+
    '.lcr canvas{display:block;width:100%;height:100px;border:1.5px dashed #9aa6b2;border-radius:9px;background:#fff;margin-top:4px}';
  const say=async t=>{try{if(window.ERPShell&&ERPShell.alert)return await ERPShell.alert(t)}catch(_){}alert(t)};
  const first=n=>esc(String(n||"").split(/\s+/)[0]);
  let open=false;
  async function receive(o){
    const db=o.db,x=o.part,P=o.pending||{};if(!db||!x||open)return false;open=true;
    if(!document.getElementById("lcr-css")){const st=document.createElement("style");st.id="lcr-css";st.textContent=CSS;document.head.appendChild(st)}
    let S=null;try{const r=await db.rpc("lwb_acc_shift_slip",{p_id:Number(x.id)});S=r.error?null:r.data}catch(_){}
    const parts=P.parts||[x],others=parts.filter(p=>String(p.id)!==String(x.id)),G=!others.length&&S&&S.notes||null;
    const gN=k=>k==="coins"?r2(Number(G&&G.coins)||0):Math.floor(Number(G&&G[k])||0),giver=first(P.by_name),want=r2(x.amount),you=!o.me||x.to===o.me;
    const back=document.createElement("div");back.className="lcr-back";
    back.innerHTML='<div class="lcr" role="dialog" aria-modal="true" aria-label="Receive the cash"><header><h3>💼 Receive the cash</h3><button type="button" data-x aria-label="Close">✕</button></header><div class="bd">'+
      '<div class="top"><span>'+esc(P.by_name||"")+' → '+(you?"you":esc(x.to_name))+(P.at?' · '+hm(P.at):'')+'</span><span>Handed <b>'+rs(want)+'</b></span></div>'+
      (others.length?'<small>Total '+rs(P.counted)+' · '+others.map(p=>esc(p.to_name)+' '+rs(p.amount)).join(' · ')+'</small>':'')+(P.note?'<small>'+esc(P.note)+'</small>':'')+
      '<div><label>Count the notes yourself'+(G?' <small>· '+giver+' = his count</small>':'')+'</label><div class="nts">'+
      NOTES.map(k=>'<div class="nt" data-w="'+k+'"><b>₹'+k+(G?'<i>'+giver.toLowerCase()+' '+(gN(k)||"—")+'</i>':'')+'</b><button type="button" data-d="'+k+'" data-s="-1" aria-label="less">−</button><input type="text" inputmode="numeric" data-n="'+k+'" placeholder="0" aria-label="'+k+' notes"><button type="button" data-d="'+k+'" data-s="1" aria-label="more">+</button></div>').join("")+
      '<div class="nt c" data-w="coins"><b>Coins'+(G&&gN("coins")?'<i>'+giver.toLowerCase()+' '+rs(gN("coins"))+'</i>':'')+'</b><input type="text" inputmode="decimal" data-n="coins" placeholder="₹ 0" aria-label="coins amount"></div></div></div>'+
      '<div class="df" data-df></div>'+
      '<div><label for="lcrNote">Note</label><input id="lcrNote" class="in" type="text" maxlength="300" placeholder="Required if your count is different"></div>'+
      '<div><div class="sl"><label>Sign of '+(you?"the person taking the cash":esc(x.to_name))+'</label><button type="button" data-clr>Clear</button></div><canvas data-sign aria-label="Sign"></canvas></div>'+
      '</div><footer><button type="button" data-x>Later</button><button type="button" class="go" data-ok>Received ✓</button></footer></div>';
    document.body.appendChild(back);
    const q=s=>back.querySelector(s),sp=pad(q("[data-sign]"));q("[data-clr]").onclick=()=>sp.clear();
    const val=i=>{const v=Number(String(i.value||"").replace(/[₹,\s]/g,""));return isFinite(v)&&v>0?(i.dataset.n==="coins"?r2(v):Math.floor(v)):0};
    function calc(){let t=0;back.querySelectorAll("[data-n]").forEach(i=>{const k=i.dataset.n,n=val(i);t+=k==="coins"?n:Number(k)*n;
        if(G){const w=q('[data-w="'+k+'"]'),typed=i.value.trim()!=="";w.classList.toggle("ok",typed&&n===gN(k));w.classList.toggle("bad",typed&&n!==gN(k))}});
      t=r2(t);const d=r2(t-want),c=q("[data-df]");c.className="df"+(!t?"":Math.abs(d)<1?" ok":" bad");
      c.textContent=!t?"Count the notes · should be "+rs(want):"Your count "+rs(t)+(Math.abs(d)<1?" ✓ matches "+rs(want):" · "+(d<0?"short ":"extra ")+rs(Math.abs(d))+" (handed "+rs(want)+")");
      return t}
    back.querySelectorAll("[data-n]").forEach(i=>i.oninput=calc);
    back.querySelectorAll("[data-d]").forEach(b=>b.onclick=()=>{const i=q('[data-n="'+b.dataset.d+'"]');i.value=Math.max(0,val(i)+Number(b.dataset.s))||"";calc()});
    calc();
    return new Promise(done=>{
      const close=v=>{back.remove();open=false;done(v)};
      back.querySelectorAll("[data-x]").forEach(b=>b.onclick=()=>{if(o.onLater)o.onLater();close(false)});
      const ok=q("[data-ok]");
      ok.onclick=async()=>{ok.disabled=true;try{
        const notes={};back.querySelectorAll("[data-n]").forEach(i=>{const v=val(i);if(v>0)notes[i.dataset.n]=v});
        const c=calc(),note=q("#lcrNote").value.trim();
        if(!(c>0)){await say("Count the notes first.");return}
        if(Math.abs(c-want)>=1&&!note){await say("Your count "+rs(c)+" is "+rs(Math.abs(c-want))+(c<want?" less":" more")+" than "+rs(want)+". Write a note why.");q("#lcrNote").focus();return}
        if(sp.empty()){await say("Sign in the box first.");return}
        const r=await db.rpc("lwb_acc_shift_receive_count",{p_id:Number(x.id),p_notes:notes,p_note:note||null});
        if(r.error){await say(String(r.error.message||r.error).replace(/^.*?ERROR:\s*/,""));return}
        try{await db.rpc("lwb_acc_shift_sign",{p_id:Number(x.id),p_side:"RECV",p_sign:sp.png(),p_bag:null})}catch(_){}
        try{window.ERPLive&&ERPLive.changed("lwb_acc_shift_receive")}catch(_){}
        close(c);if(o.onDone)o.onDone(c);
      }finally{ok.disabled=false}};
    });
  }

  window.LWBSlip={html,print,pad,receive};
})();
