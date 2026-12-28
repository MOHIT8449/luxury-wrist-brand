/* LUXURY WRIST BRAND ERP — Viha billing on the Luxury side (Mohit, 24 Dec 2026; lwb_viha_billing_setup.sql).
   Viha's own bills, ledger and print are only in the Viha login (viha.html). Here:
   LWBViha.strip(box, {client, info, onSaved})  "VIHA ENTERPRISE ₹x" line on Outstanding pages, tap = party-wise / margin ledger
   LWBViha.show({client, tab, onSaved})         popup: party-wise outstanding, Viha Margin Ledger
   LWBViha.pay({client, info, for, onSaved})    party payment received by Luxury on behalf of Viha
   LWBViha.which(party, due, split)             party with old Luxury bills too: where does the money go -> "viha" | "luxury" | ""
   LWBViha.parties(client)                      PO form: {live, party, parties}; LWBViha.askParty / askRoute = its popups
   LWBViha.choose({client, all})                Party Master: tick the parties billed by Viha (Admin)
   Outstanding = what the parties owe = Luxury bills due + Viha margin on them. Margin received = claim of Viha, own ledger. */
(function(){
  if(window.LWBViha)return;
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const r2=n=>Math.round((Number(n)||0)*100)/100;
  const nf=v=>Math.abs(r2(v)).toLocaleString("en-IN",{maximumFractionDigits:2});
  const rs=v=>(r2(v)<0?"−":"")+"₹"+nf(v);
  const num=v=>{const n=Number(String(v==null?"":v).replace(/[,₹\s]/g,""));return Number.isFinite(n)?n:0};
  const ist=t=>new Date(Date.parse(t)+330*60e3).toISOString().slice(0,10);
  const today=()=>ist(new Date().toISOString());
  const dmy=d=>d?String(d).slice(8,10)+"/"+String(d).slice(5,7)+"/"+String(d).slice(2,4):"";
  const errText=e=>String((e&&e.message)||e||"Error").replace(/^.*?ERROR:\s*/,"");
  const MODE={CASH:"Cash",UPI:"UPI",BANK:"Bank",CHEQUE:"Cheque",DRIVER:"Driver","CREDIT NOTE":"Credit note","DEBIT NOTE":"Debit note"};
  const mode=m=>String(m||"").split(" + ").map(x=>MODE[x]||x).join(" + ");

  function css(){
    if(document.getElementById("vh-css"))return;
    const s=document.createElement("style");s.id="vh-css";s.textContent=`
.vh-back{position:fixed;inset:0;background:rgba(16,41,71,.5);z-index:9000;display:flex;align-items:center;justify-content:center;padding:12px}
.vh{background:#fff;border-radius:14px;width:min(var(--w,820px),100%);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25);font-size:14px;color:#1b2f4b}
.vh *{box-sizing:border-box}.vh header{background:#fff;color:#1b2f4b;display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #e3e7ed;border-top:4px solid #5b2aa0;border-radius:14px 14px 0 0}
.vh header h3{margin:0;font-size:17px;flex:1;line-height:1.3}.vh header button{border:0;padding:0;color:#1b2f4b;background:#f1f3f6;border-radius:8px;width:36px;height:36px;font-size:18px;cursor:pointer}
.vh .bd{padding:12px 16px;overflow:auto;display:grid;gap:10px}.vh footer{display:flex;gap:8px;justify-content:flex-end;padding:12px 16px;border-top:1px solid #e3e7ed}
.vh .b{height:40px;border-radius:8px;padding:0 14px;font:inherit;font-weight:700;cursor:pointer;border:1px solid #d5dbe3;background:#fff;color:#1b2f4b;white-space:nowrap}
.vh .b.pri{background:#13824a;border-color:#13824a;color:#fff}.vh .b:disabled{opacity:.55;cursor:default}
.vh .seg{display:flex;border:1.5px solid #d5dbe3;border-radius:9px;overflow:hidden}.vh .seg button{flex:1;border:0;background:#fff;padding:9px 6px;font:inherit;font-weight:600;cursor:pointer;color:#33404d}.vh .seg button[aria-pressed=true]{background:#5b2aa0;color:#fff}
.vh table{width:100%;border-collapse:collapse;font-size:13px}.vh th,.vh td{padding:8px 6px;border-bottom:1px solid #eef0f3;text-align:left;vertical-align:top}.vh th{font-size:12px;color:#4b5763;background:#f6f8fa}
.vh .n{text-align:right;white-space:nowrap}.vh td small{display:block;color:#66788e}.vh tfoot td{background:#f6f8fa;font-weight:700}.vh tr[data-p]{cursor:pointer}.vh tr[data-p]:hover{background:#f7f2fe}
.vh .red{color:#b3122b;font-weight:800}.vh .grn{color:#13824a;font-weight:700}.vh .pur{color:#5b2aa0;font-weight:700}.vh .amb{color:#a35b00;font-weight:700}
.vh .eq{background:#f7f2fe;border-radius:8px;padding:9px 11px}.vh .err{background:#ffebeb;color:#9b2020;border-radius:8px;padding:9px 11px}.vh .hint{margin:0;color:#66788e;font-size:13px}
.vh .k{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.vh .k div{border:1px solid #e3e7ed;border-left:4px solid var(--c);border-radius:9px;padding:7px 10px;font-size:12px}.vh .k b{display:block;font-size:17px;color:var(--c)}
.vh label{display:block;font-size:13px;font-weight:700;color:#4b5763}.vh input,.vh select{display:block;height:40px;border:1.5px solid #d5dbe3;border-radius:8px;padding:0 10px;font:inherit;font-size:16px;width:100%;margin-top:4px;background:#fff}
.vh .f2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.vh .pk{display:block;width:100%;text-align:left;border:1.5px solid #d5dbe3;border-radius:10px;background:#fff;padding:10px 12px;font:inherit;font-weight:700;cursor:pointer;color:#1b2f4b}.vh .pk:hover,.vh .pk:focus{border-color:#5b2aa0;background:#f7f2fe}.vh .pk small{display:block;font-weight:400;color:#66788e}
.vh .ck{display:flex;gap:8px;align-items:center;font-weight:400;color:#1b2f4b;cursor:pointer}.vh .ck input{width:18px;height:18px;margin:0;flex:none}
.vh-strip{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1px solid #d9c8f3;border-left:5px solid #5b2aa0;background:#faf7ff;border-radius:10px;padding:8px 12px;margin:0 0 10px;font-size:13px;color:#1b2f4b}
.vh-strip>b{color:#5b2aa0}.vh-strip .red{color:#b3122b;font-weight:800;font-size:16px}.vh-strip small{color:#5b6b80}.vh-strip span.sp{flex:1}.vh-strip .bt{display:flex;gap:6px}.vh-strip button{height:32px;border:1px solid #5b2aa0;border-radius:8px;background:#fff;color:#5b2aa0;font:inherit;font-weight:700;padding:0 11px;cursor:pointer;white-space:nowrap}
@media(max-width:600px){.vh-back{padding:0;align-items:flex-end}.vh{border-radius:14px 14px 0 0;max-height:96dvh}.vh .bd{padding:10px}.vh .k{grid-template-columns:1fr 1fr}.vh th,.vh td{padding:7px 4px}.vh footer .b{flex:1}.vh-strip .bt{width:100%}.vh-strip .bt button{flex:1}}`;
    document.head.appendChild(s);
  }
  // one popup: html(q, close) draws; resolves on close
  function dlg(title,w){
    css();const back=document.createElement("div");back.className="vh-back";
    back.innerHTML=`<div class="vh" data-cf-off role="dialog" aria-modal="true" style="--w:${w||820}px"><header><h3>${esc(title)}</h3><button type="button" data-x aria-label="Close">✕</button></header><div class="bd"></div><footer hidden></footer></div>`;
    document.body.appendChild(back);let done;const wait=new Promise(r=>done=r),q=s=>back.querySelector(s),qa=s=>[...back.querySelectorAll(s)];
    const close=v=>{back.remove();done(v)};q("[data-x]").onclick=()=>close();back.addEventListener("keydown",e=>{if(e.key==="Escape"){e.stopPropagation();close()}});
    return {q,qa,close,wait,body:h=>{q(".bd").innerHTML=h},foot:h=>{q("footer").hidden=!h;q("footer").innerHTML=h||""},fail:t=>{let e=q(".err");if(!e){e=document.createElement("div");e.className="err";q(".bd").append(e)}e.textContent=t;e.scrollIntoView({block:"nearest"})}};
  }
  async function split(client){const r=await client.rpc("lwb_viha_split");if(r.error)throw Error(errText(r.error));return r.data}
  const eq=(t,b,m)=>`<div class="eq"><b class="red">${nf(t)}</b> = Luxury bill <b class="amb">${nf(b)}</b> + Viha margin <b class="pur">${nf(m)}</b></div>`;

  /* ---------- popup: party-wise + margin ledger ---------- */
  function partyHtml(p){
    const rows=[];for(const b of p.rows){rows.push({d:b.date,t:b.order_no,s:p.own?"Bill "+b.invoice_no:"Bill "+b.invoice_no+" of "+nf(b.bill)+" + margin "+nf(b.margin),dr:b.amount});
      for(const x of b.paid)rows.push({d:x.date,t:x.amount<0?mode(x.mode):/NOTE/.test(x.mode)?mode(x.mode):"Received, "+mode(x.mode),s:"for "+b.order_no,dr:x.amount<0?-x.amount:0,cr:x.amount<0?0:x.amount})}
    rows.sort((a,b)=>String(a.d).localeCompare(String(b.d))||(b.dr||0)-(a.dr||0));let bal=0;
    return `<table><thead><tr><th>Date</th><th>Details</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Due</th></tr></thead><tbody>${rows.map(r=>{bal=r2(bal+(r.dr||0)-(r.cr||0));
      return `<tr><td>${dmy(r.d)}</td><td>${esc(r.t)}<small>${esc(r.s)}</small></td><td class="n">${r.dr?nf(r.dr):""}</td><td class="n">${r.cr?nf(r.cr):""}</td><td class="n">${r2(bal)<0?"−":""}${nf(bal)}</td></tr>`}).join("")}</tbody><tfoot><tr><td colspan="4">Due</td><td class="n red">${rs(p.due)}</td></tr></tfoot></table>${eq(p.due,p.bill_due,p.margin_due)}`;
  }
  async function show(o){
    const D=dlg("Viha Enterprise",860);let S,tab=o.tab||"out",open="";D.body('<p class="hint">Loading...</p>');
    try{S=await split(o.client)}catch(e){D.body("");D.fail(errText(e));return D.wait}
    const paySaved=async r=>{S=await split(o.client);draw();if(o.onSaved)o.onSaved(r)};
    function draw(){
      const seg=`<div class="seg"><button type="button" data-t="out" aria-pressed="${tab==="out"}">Outstanding ${rs(S.due)}</button><button type="button" data-t="mar" aria-pressed="${tab==="mar"}">Margin Ledger ${rs(S.claim)}</button></div>`;
      const P=S.parties.find(p=>p.party===open);
      if(tab==="out"&&P)D.body(seg+`<div style="display:flex;gap:8px;align-items:center"><button type="button" class="b" data-back>← All parties</button><b>${esc(P.party)}</b></div>`+partyHtml(P));
      else if(tab==="out")D.body(seg+`<table><thead><tr><th>Party</th><th class="n">Open bills</th><th class="n">Due</th></tr></thead><tbody>${S.parties.map(p=>`<tr data-p="${esc(p.party)}"><td><b>${esc(p.party)}</b>${p.own?"<small>Viha's own / older bills</small>":""}</td><td class="n">${p.open}</td><td class="n red">${rs(p.due)}</td></tr>`).join("")||'<tr><td colspan="3">No bill yet.</td></tr>'}</tbody><tfoot><tr><td>Total outstanding</td><td class="n">${S.parties.reduce((a,p)=>a+p.open,0)}</td><td class="n red">${rs(S.due)}</td></tr></tfoot></table>`+eq(S.due,S.bill_due,S.margin_due)
        +(S.to_bill.length?`<div><b class="amb">Luxury bill to make: ${S.to_bill.length}</b><table><tbody>${S.to_bill.map(x=>`<tr><td><b>${esc(x.order_no)}</b><small>for ${esc(x.party)}</small></td><td class="n amb">${rs(x.amount)}</td></tr>`).join("")}</tbody></table></div>`:"")
        +(S.advance.length||+S.opening?`<div><b>Money not on a bill yet</b><table><tbody>${S.advance.map(a=>`<tr><td>Advance${a.for?" of "+esc(a.for):" of Viha"}</td><td class="n grn">${rs(a.amount)}</td></tr>`).join("")}${+S.opening?`<tr><td>Opening balance</td><td class="n red">${rs(S.opening)}</td></tr>`:""}</tbody></table></div>`:"")
        +(S.unnamed.length&&!o.view?`<div><b class="amb">Whose money is this?</b><table><tbody>${S.unnamed.map(u=>`<tr><td>${dmy(u.date)} · ${mode(u.mode)}<small>entered on Viha</small></td><td class="n"><b>${rs(u.amount)}</b></td><td class="n"><select data-un="${esc(u.receipt_id)}" aria-label="Party" style="height:34px;font-size:13px;margin:0"><option value="">Viha's own payment</option>${S.names.map(n=>`<option>${esc(n)}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div>`:""));
      else{
        const L=[];for(const g of S.ledger){const l=L[L.length-1],d=ist(g.at);if(l&&l.d===d&&l.kind===g.kind&&l.order_no===g.order_no)l.amount=r2(l.amount+Number(g.amount));else L.push({...g,d,amount:Number(g.amount)})}
        const sum=f=>S.ledger.filter(f).reduce((a,g)=>a+Number(g.amount),0);let bal=0;
        D.body(seg+`<div class="k"><div style="--c:#13824a">Claim to pay<b>${rs(S.claim)}</b></div><div style="--c:#a35b00">Not due yet<b>${rs(S.margin_due)}</b></div><div style="--c:#5b2aa0">Earned<b>${rs(sum(g=>g.kind!=="PAID"))}</b></div><div style="--c:#102947">Paid<b>${rs(-sum(g=>g.kind==="PAID"))}</b></div></div>
          <table><thead><tr><th>Date</th><th>Details</th><th class="n">Claim</th><th class="n">Paid</th><th class="n">Balance</th></tr></thead><tbody>${L.map(g=>{bal=r2(bal+g.amount);const t=g.kind==="PAID"?"Paid to Viha":g.kind==="RETURN"?"Goods returned / corrected":"Party paid";
            return `<tr><td>${dmy(g.d)}</td><td>${t}<small>${esc([g.order_no,g.party].filter(Boolean).join(" · "))}</small></td><td class="n${g.amount<0?" red":""}">${g.kind!=="PAID"?(g.amount<0?"−":"")+nf(g.amount):""}</td><td class="n">${g.kind==="PAID"?nf(g.amount):""}</td><td class="n">${bal<0?"−":""}${nf(bal)}</td></tr>`}).join("")||'<tr><td colspan="5">No claim yet. It starts when a party pays.</td></tr>'}</tbody><tfoot><tr><td colspan="4">Luxury has to pay Viha</td><td class="n pur">${rs(S.claim)}</td></tr></tfoot></table>`);
      }
      D.foot(o.view?"":tab==="out"?'<button type="button" class="b pri" data-vhpay>Receive payment</button>':`<button type="button" class="b pri" data-mp${S.claim>0?"":" disabled"}>Pay to Viha</button>`);
      D.qa("[data-t]").forEach(b=>b.onclick=()=>{tab=b.dataset.t;open="";draw()});D.qa("[data-p]").forEach(b=>b.onclick=()=>{open=b.dataset.p;draw()});
      const on=(s,f)=>{const b=D.q(s);if(b)b.onclick=f};
      on("[data-back]",()=>{open="";draw()});on("[data-vhpay]",()=>pay({client:o.client,for:P&&!P.own?P.party:"",split:S,onSaved:paySaved}));on("[data-mp]",()=>payMargin({client:o.client,split:S,onSaved:paySaved}));
      D.qa("[data-un]").forEach(s=>s.onchange=async()=>{if(!s.value)return;s.disabled=true;const r=await o.client.rpc("lwb_viha_receipt_for",{p_receipt:s.dataset.un,p_for:s.value});if(r.error){s.disabled=false;s.value="";return D.fail(errText(r.error))}paySaved()});
    }
    draw();return D.wait;
  }

  /* ---------- party payment: received by Luxury on behalf of Viha ---------- */
  async function pay(o){
    const D=dlg("Party payment · Viha Enterprise",560);let S=o.split,f=o.for||"",busy=false;D.body('<p class="hint">Loading...</p>');
    try{S=S||await split(o.client)}catch(e){D.body("");D.fail(errText(e));return D.wait}
    const brands=(o.info&&o.info.companies)||await o.client.from("lwb_companies").select("id,name").eq("active",true).order("sort_no").then(r=>r.data||[],()=>[]);
    let saved="";try{saved=localStorage.getItem("lwbBrand")||""}catch(e){}
    D.body(`<label>Money came from<select data-f><option value="">Choose the party</option>${S.names.map(n=>`<option${n===f?" selected":""}>${esc(n)}</option>`).join("")}<option value="*">Viha Enterprise itself</option></select></label><div class="lod" data-out hidden></div><div data-due></div>
      <div class="f2"><label>Date received<input type="date" data-d max="${today()}" value="${o.date||today()}"></label><label>Brand<select data-b>${brands.map(b=>`<option value="${esc(b.id)}"${b.id===(o.brand||saved)?" selected":""}>${esc(b.name)}</option>`).join("")}</select></label></div>
      <div class="f2"><label>Mode<select data-m>${["CASH","UPI","BANK","CHEQUE"].map(m=>`<option value="${m}"${m===o.mode?" selected":""}>${MODE[m]}</option>`).join("")}</select></label><label>Amount<input data-a inputmode="decimal" autocomplete="off" placeholder="₹ 0" value="${o.amount?r2(o.amount):""}"></label></div>
      <div class="f2"><label>UTR / cheque no.<input data-r autocomplete="off" maxlength="100"></label><label>Remark<input data-k autocomplete="off" maxlength="300" value="${esc(o.remark||"")}"></label></div>
      <p class="hint pur">Received by Luxury on behalf of Viha Enterprise. The full amount goes to Luxury's cash / bank and off this party's outstanding.</p>`);
    D.foot('<button type="button" class="b" data-c>Cancel</button><button type="button" class="b pri" data-ok>Save payment</button>');
    const F=D.q("[data-f]"),due=()=>{f=F.value;const p=S.parties.find(x=>x.party===f),op=p?p.rows.filter(r=>r.due>0.5).reverse():[];
      D.q("[data-due]").innerHTML=!f||f==="*"?"":p?eq(p.due,p.bill_due,p.margin_due)+(op.length>1?`<p class="hint" style="margin:8px 0 4px">Oldest bill is cleared first. Tick a bill to clear it before the others.</p>${op.map(r=>`<label class="ck"><input type="checkbox" value="${esc(r.order_id)}">${esc(r.order_no)} · bill ${esc(r.invoice_no)} · <b class="red">${rs(r.due)}</b></label>`).join("")}`:""):'<p class="hint">No bill due. The money stays as this party\'s advance.</p>'};
    // Payment = Delivered (party-pay.js outBox): the POs of this party that are out for delivery
    const PP=window.LWBPartyPay,K=PP&&PP.key,OB=PP&&PP.outBox?PP.outBox({client:o.client,box:D.q("[data-out]"),
      rows:r=>!!f&&f!=="*"&&K(r.party)===K(f)&&(!r.company_id||r.company_id===D.q("[data-b]").value),onChange:()=>lab(),
      now:()=>{const a=num(D.q("[data-a]").value),h=new Set(D.qa(".ck input:checked").map(x=>x.value)),p=S.parties.find(x=>x.party===f);let left=a;
        const op=p?p.rows.filter(r=>r.due>0.5).reverse():[];for(const r of [...op.filter(x=>h.has(x.order_id)),...op.filter(x=>!h.has(x.order_id))]){if(left<0.01)break;h.add(r.order_id);left-=r.due}
        return {date:D.q("[data-d]").value,money:a,cash:D.q("[data-m]").value==="CASH"?a:0,hits:h}}}):null;
    const lab=()=>{if(!OB)return;OB.sync();const n=OB.ids().length,m=num(D.q("[data-a]").value)>0;D.q("[data-ok]").textContent=!n?"Save payment":m?"Save payment + Delivered":OB.plain()?"Mark Delivered":"Save payment"};
    const outs=()=>{if(OB){OB.draw();lab()}};
    if(PP&&PP.css)PP.css();if(OB)OB.ready.then(()=>{if(o.po&&OB.row(o.po)){const r=OB.row(o.po);if(r.company_id)D.q("[data-b]").value=r.company_id;OB.tick(o.po,true);const c=D.qa(".ck input").find(x=>x.value===o.po);if(c)c.checked=true}outs()});
    D.q(".bd").addEventListener("input",e=>{if(!e.target.closest("[data-out]"))lab()});D.q("[data-b]").onchange=outs;
    F.onchange=()=>{if(OB)OB.clear();due();outs()};due();{const c=o.first&&D.qa(".ck input").find(x=>x.value===o.first);if(c)c.checked=true}D.q("[data-c]").onclick=()=>D.close();
    D.q("[data-ok]").onclick=async()=>{
      if(busy)return;const a=r2(num(D.q("[data-a]").value)),m=D.q("[data-m]").value,ref=D.q("[data-r]").value.trim(),d=D.q("[data-d]").value;
      if(!f)return D.fail("Choose who paid.");
      if(!a&&OB&&OB.plain()&&OB.ids().length){busy=true;D.close();await OB.saved(null);if(o.onDelivered)o.onDelivered();return}
      if(!(a>0))return D.fail("Enter the amount.");if(!d||d>today())return D.fail("Enter a valid date.");
      if(m!=="CASH"&&!ref)return D.fail("Enter the UTR / cheque number.");
      busy=true;D.q("[data-ok]").disabled=true;
      const line=[{mode:m,amount:a,ref:ref||null}],p={p_pay_date:d,p_lines:line,p_remark:D.q("[data-k]").value.trim()||null,p_company_id:D.q("[data-b]").value||null};
      const r=f==="*"?await o.client.rpc("lwb_party_receive",{...p,p_party:S.party,p_allocs:null}):await o.client.rpc("lwb_viha_receive",{...p,p_for:f,p_first:D.qa(".ck input:checked").map(x=>x.value)});
      if(r.error){busy=false;D.q("[data-ok]").disabled=false;return D.fail(errText(r.error))}
      D.close();const x=r.data||{};if(OB)await OB.saved(x.receipt_id);if(o.onSaved)o.onSaved({...x,amount:a,party:f==="*"?S.party:f+" (Viha)",split:r2(num(x.split)+num(x.margin)),advance:r2(num(x.advance)-num(x.margin))});
    };
    return D.wait;
  }
  async function payMargin(o){
    const D=dlg("Pay margin to Viha",460),S=o.split,B=S.brands.filter(b=>b.claim>0);let busy=false;
    D.body(`<div class="eq">Claim to pay: <b class="pur">${rs(S.claim)}</b></div>${B.length>1?`<label>Brand<select data-b>${B.map(b=>`<option value="${esc(b.company_id)}">${esc(b.name)} · ${rs(b.claim)}</option>`).join("")}</select></label>`:""}
      <div class="f2"><label>Date<input type="date" data-d max="${today()}" value="${today()}"></label><label>Amount<input data-a inputmode="decimal" value="${B[0]?r2(B[0].claim):""}"></label></div>
      <div class="f2"><label>Paid from<select data-k>${S.banks.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}<option value="">Cash</option></select></label><label>UTR / ref<input data-r autocomplete="off" maxlength="100"></label></div>
      <p class="hint">Saved as one Cash Out entry (head Party refund). Cancel that entry to open the claim again.</p>`);
    D.foot('<button type="button" class="b" data-c>Cancel</button><button type="button" class="b pri" data-ok>Save</button>');
    const bs=D.q("[data-b]");if(bs)bs.onchange=()=>{D.q("[data-a]").value=r2(B.find(b=>b.company_id===bs.value).claim)};D.q("[data-c]").onclick=()=>D.close();
    D.q("[data-ok]").onclick=async()=>{if(busy)return;const k=D.q("[data-k]").value,a=r2(num(D.q("[data-a]").value)),d=D.q("[data-d]").value;if(!(a>0))return D.fail("Enter the amount.");if(!d||d>today())return D.fail("Enter a valid date.");
      busy=true;D.q("[data-ok]").disabled=true;const r=await o.client.rpc("lwb_viha_margin_pay",{p:{amount:a,date:d,mode:k?"BANK":"CASH",bank_id:k||null,ref:D.q("[data-r]").value.trim()||null,company_id:bs?bs.value:B[0].company_id}});
      if(r.error){busy=false;D.q("[data-ok]").disabled=false;return D.fail(errText(r.error))}D.close();if(o.onSaved)o.onSaved({margin_paid:a})};
    return D.wait;
  }
  const pick=(title,list,note)=>{const D=dlg(title,480);D.body((note?`<p class="hint">${note}</p>`:"")+list.map((x,i)=>`<button type="button" class="pk" data-i="${i}">${esc(x.t)}${x.s?`<small>${esc(x.s)}</small>`:""}</button>`).join(""));
    D.qa("[data-i]").forEach(b=>b.onclick=()=>D.close(list[b.dataset.i].v));const f=D.q("[data-i]");if(f)f.focus();return D.wait};
  const which=(party,due,S)=>{const p=S.parties.find(x=>x.party===party);return pick("Payment of "+party,[{v:"viha",t:"For Viha bills",s:"Due "+rs(p?p.due:0)},{v:"luxury",t:"For old Luxury bills",s:"Due "+rs(due)}],"This party has bills in both.")};

  /* ---------- PO form ---------- */
  let P=null;
  const parties=c=>P||(P=c.rpc("lwb_viha_parties").then(r=>r.error?{live:false,parties:[]}:r.data,()=>({live:false,parties:[]})));
  const askParty=V=>pick("Which Viha party is this PO for?",V.parties.map(p=>({v:p,t:p.name,s:p.city||""})).concat({v:"self",t:"Viha Enterprise itself",s:"Goods for Viha's own use, Luxury bill"}),"The bill goes to this party from Viha Enterprise.");
  const askRoute=n=>pick(n,[{v:"viha",t:"Yes, through Viha",s:"Viha bills the party, Luxury bills Viha"},{v:"luxury",t:"No, Luxury bill",s:"Luxury bills this party directly"}],"This party is billed by Viha Enterprise. Make this PO through Viha?");

  /* ---------- Party Master (Admin): tick every party billed by Viha, one save ---------- */
  // o = {client, all:[{id, customer_name, city, customer_code, is_active, is_cash_sale}]}; resolves to the number of parties, or undefined on close
  async function choose(o){
    const D=dlg("Parties billed by Viha Enterprise",560);D.body('<p class="hint">Loading…</p>');
    const r=await o.client.rpc("lwb_viha_parties");if(r.error){D.fail(errText(r.error));return D.wait}
    const on=new Set(r.data.parties.map(p=>p.id)),was=new Set(on),own=String(r.data.party||"").toUpperCase();
    const list=o.all.filter(c=>on.has(c.id)||c.is_active&&!c.is_cash_sale&&String(c.customer_name||"").toUpperCase()!==own).sort((a,b)=>on.has(b.id)-on.has(a.id)||String(a.customer_name).localeCompare(b.customer_name));
    D.body('<p class="hint">Tick every party whose bill comes from Viha Enterprise. For new POs only.</p><input type="search" data-q placeholder="Search party or city" aria-label="Search party"><div data-l style="display:grid"></div>');
    D.foot('<b class="pur" data-c style="margin-right:auto;align-self:center"></b><button type="button" class="b" data-n>Cancel</button><button type="button" class="b pri" data-ok>Save</button>');
    const sum=()=>{D.q("[data-c]").textContent=on.size+(on.size===1?" party":" parties");D.q("[data-ok]").disabled=on.size===was.size&&[...on].every(x=>was.has(x))};
    const draw=()=>{const t=D.q("[data-q]").value.trim().toUpperCase().split(/\s+/),f=list.filter(c=>{const s=[c.customer_name,c.city,c.customer_code].join(" ").toUpperCase();return t.every(w=>s.includes(w))});
      D.q("[data-l]").innerHTML=f.slice(0,60).map(c=>`<label class="ck" style="padding:9px 2px;border-bottom:1px solid #eef0f3"><input type="checkbox" value="${esc(c.id)}"${on.has(c.id)?" checked":""}><span style="flex:1"><b>${esc(c.customer_name)}</b></span><small style="color:#66788e">${esc(c.city||"")}</small></label>`).join("")+(f.length>60?`<p class="hint" style="padding:8px 0">${f.length-60} more. Type a name to find it.</p>`:f.length?"":'<p class="hint">No party found.</p>')};
    D.q("[data-q]").oninput=draw;D.q("[data-l]").onchange=e=>{e.target.checked?on.add(e.target.value):on.delete(e.target.value);sum()};
    D.q("[data-n]").onclick=()=>D.close();
    D.q("[data-ok]").onclick=async e=>{e.target.disabled=true;const x=await o.client.rpc("lwb_viha_parties_save",{p_ids:[...on]});if(x.error){e.target.disabled=false;return D.fail(errText(x.error))}P=null;D.close(on.size)};
    draw();sum();return D.wait;
  }

  function strip(box,o){
    if(!box)return;css();const v=o.info&&o.info.viha;let s=box.querySelector(":scope > .vh-strip");if(!v){if(s)s.remove();return}
    if(!s){s=document.createElement("div");s.className="vh-strip";box.append(s)}
    s.innerHTML=`<b>VIHA ENTERPRISE</b><span class="red">${rs(v.due)}</span><small>Luxury bills ${nf(v.bill_due)} + margin ${nf(v.margin_due)}${v.to_bill.length?" · "+v.to_bill.length+" bill to make":""}</small><span class="sp"></span><span class="bt"><button type="button" data-t="out">Party-wise</button><button type="button" data-t="mar">Margin Ledger ${rs(v.claim)}</button></span>`;
    s.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>show({client:o.client,tab:b.dataset.t,view:o.view,onSaved:o.onSaved}));
  }
  const label=o=>o&&o.billed_by==="VIHA"?"VIHA ENTERPRISE, for "+(o.customer_name||""):o&&o.customer_name||"";
  window.LWBViha={strip,show,pay,which,parties,askParty,askRoute,choose,label};
})();
