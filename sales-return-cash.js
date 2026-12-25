/* LUXURY WRIST BRAND ERP — Sales Return of the Cashier (lwb_cashier_sales_return_setup.sql, Mohit 25 Dec 2026).
   sales-return.html calls LWBSalesReturn.start(db) first. The database says who he is:
     cashier          = "+ New sales return" (against a bill, or without a bill) -> sent to Accounts; he may cancel it until verified
     accounts / admin = Verify (the return is saved in Accounts > Returns, credit note on a bill) or Send back
   Returns false for everyone else: the page stays as before. */
(function(){
  "use strict";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const rs=n=>"₹"+(Number(n)||0).toLocaleString("en-IN",{maximumFractionDigits:2});
  const dmy=v=>String(v||"").slice(0,10).split("-").reverse().join("/");
  const when=v=>v?new Date(v).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"numeric",minute:"2-digit"}):"";
  const qty=l=>[Number(l.cases)?Number(l.cases)+" CS":"",Number(l.pcs)?Number(l.pcs)+" PCS":""].filter(Boolean).join(" + ");
  const key=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
  const ST={WAITING:["amb","Waiting for Accounts"],VERIFIED:["grn","Verified"],REJECTED:["red","Sent back"],CANCELLED:["gry","Cancelled"]};
  const css=`*{box-sizing:border-box}#sr{max-width:1100px;margin:0 auto}#sr .top{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px}#sr h1{font-size:19px;margin:0;flex:1 1 auto}
  #sr button{height:38px;border-radius:8px;border:1px solid #c5d1e0;background:#fff;color:#102947;font:inherit;font-weight:700;font-size:14px;padding:0 14px;cursor:pointer;white-space:nowrap}
  #sr .pri{background:#13824a;border-color:#13824a;color:#fff}#sr .bad{color:#b3122b;border-color:#f0b9b9}#sr button:disabled{opacity:.55}
  #sr .nt{font-size:12.5px;color:#4d5f74;margin:0 0 10px}#sr .er{background:#fdecef;color:#b3122b;border-radius:8px;padding:9px 12px;font-size:13.5px}
  #sr h2{font-size:14px;margin:14px 0 6px}#sr .cd{background:#fff;border:1px solid #dde5f0;border-left:4px solid #c5d1e0;border-radius:10px;padding:9px 12px;margin:0 0 8px}
  #sr .cd.amb{border-left-color:#e0a100}#sr .cd.grn{border-left-color:#13824a}#sr .cd.red{border-left-color:#b3122b}#sr .cd.gry{opacity:.65}
  #sr .hd{display:flex;gap:4px 10px;align-items:baseline;flex-wrap:wrap}#sr .hd .p{flex:1 1 180px;min-width:0;font-weight:700;overflow-wrap:anywhere}#sr .hd .a{font-size:17px;font-weight:800;color:#b3122b;white-space:nowrap}
  #sr .mu{font-size:12.5px;color:#4d5f74;margin-top:2px}#sr .ln{display:flex;gap:8px;font-size:13.5px;border-top:1px solid #edf0f3;padding:4px 0}#sr .ln:first-child{margin-top:5px}#sr .ln span{flex:1;min-width:0;overflow-wrap:anywhere}#sr .ln b{white-space:nowrap}#sr .ln i{font-style:normal;color:#4d5f74;min-width:74px;text-align:right}
  #sr .tg{display:inline-block;border-radius:99px;padding:1px 8px;font-size:11.5px;font-weight:700;white-space:nowrap}#sr .tg.amb{background:#fdf0dc;color:#9a5b00}#sr .tg.grn{background:#e3f5ec;color:#13824a}#sr .tg.red{background:#fdecef;color:#b3122b}#sr .tg.gry{background:#eceff3;color:#4d5f74}
  #sr .ac{display:flex;gap:8px;margin-top:7px;justify-content:flex-end}#sr .em{background:#fff;border:1px dashed #bbcbdd;border-radius:10px;padding:20px;text-align:center;color:#4d5f74;font-size:14px}
  @media(max-width:600px){#sr .top h1{flex:1 1 100%}#sr .top button{flex:1}#sr .ac button{flex:1}}`;
  const err=e=>String(e&&e.message||e||"Error");
  let db,role="",list=[],busy=false,root;

  async function start(client){
    db=client;
    const r=await db.rpc("lwb_acc_ret_role");
    if(r.error||!r.data)return false;   // SQL not live yet, or another role: the page as before
    role=r.data;
    document.getElementById("srOld")?.remove();   // the old form's button colours would hide the text of the return popup
    const s=document.createElement("style");s.textContent=css;document.head.append(s);
    root=document.createElement("div");root.id="sr";
    const cash=role==="cashier";
    root.innerHTML=`<div class="top"><h1>↩ Sales Return</h1>${cash?'<button type="button" class="pri" data-new>＋ New sales return</button>':""}<button type="button" data-rf>Refresh</button></div>
      <p class="nt">${cash?"Enter what the party gave back. Accounts verify it; only then the amount comes off the party's balance. Stock is counted by the Godown in Returns.":"Sales returns sent by the Cashier. Verify saves the return in Accounts › Returns; on a bill a credit note is made at once. Stock does not change here."}</p><div data-ls></div>`;
    const m=document.querySelector("main");m.replaceChildren(root);
    root.querySelector("[data-rf]").onclick=load;
    if(cash)root.querySelector("[data-new]").onclick=add;
    await load();
    if(cash&&new URLSearchParams(location.search).get("new")){history.replaceState(null,"",location.pathname);add()}
    return true;
  }
  async function load(){
    const box=root.querySelector("[data-ls]"),{data,error}=await db.rpc("lwb_acc_ret_list");
    if(error){box.innerHTML='<div class="er">Could not load: '+esc(err(error))+"</div>";return}
    list=data||[];
    const w=list.filter(x=>x.status==="WAITING"),d=list.filter(x=>x.status!=="WAITING");
    box.innerHTML=(w.length?`<h2>${role==="cashier"?"Waiting for Accounts":"To verify"} · ${w.length} · ${rs(w.reduce((a,x)=>a+Number(x.amount),0))}</h2>`+w.map(card).join("")
      :`<div class="em">${role==="cashier"?"No sales return is waiting. Press ＋ New sales return.":"No sales return to verify."}</div>`)+(d.length?"<h2>Last 30 days</h2>"+d.map(card).join(""):"");
    box.querySelectorAll("[data-act]").forEach(b=>b.onclick=()=>act(list.find(x=>x.id===b.dataset.id),b.dataset.act));
  }
  function card(x){
    const [c,t]=ST[x.status]||["gry",x.status];
    return `<div class="cd ${c}"><div class="hd"><span class="p">${esc(x.party)}</span><span class="tg ${c}">${t}</span><span class="a">− ${rs(x.amount)}</span></div>
      <div class="mu"><b>${esc(x.req_no)}</b> · ${x.order_no?esc(x.order_no)+(x.invoice_no?" · bill "+esc(x.invoice_no):""):"No bill"} · returned ${dmy(x.return_date)} · by ${esc(x.by||"")}, ${when(x.at)}</div>
      <div>${(x.lines||[]).map(l=>`<div class="ln"><span>${esc(l.sku)}</span><b>${esc(qty(l))}</b><i>${rs(l.amount)}</i></div>`).join("")}</div>
      ${x.note?`<div class="mu">Note: ${esc(x.note)}</div>`:""}
      ${x.status==="WAITING"?LWBBillChange.othBox(x.others):""}
      ${x.decided_at?`<div class="mu">${t} by ${esc(x.decided_by||"")}, ${when(x.decided_at)}${x.return_no?" · "+esc(x.return_no):""}${x.credit_note?" · credit note "+esc(x.credit_note):""}${x.decide_note?" · "+esc(x.decide_note):""}</div>`:""}
      ${x.can_verify||x.can_cancel?`<div class="ac">${x.can_cancel?`<button type="button" class="bad" data-act="CANCEL" data-id="${esc(x.id)}">Cancel</button>`:""}${x.can_verify?`<button type="button" class="bad" data-act="REJECT" data-id="${esc(x.id)}">Send back</button><button type="button" class="pri" data-act="VERIFY" data-id="${esc(x.id)}">✓ Verify ${rs(x.amount)}</button>`:""}</div>`:""}</div>`;
  }
  async function act(x,a){
    if(busy||!x)return;
    let note=null;
    if(a==="VERIFY"){await load();x=list.find(y=>y.id===x.id);if(!x||x.status!=="WAITING")return ERPShell.alert("This return is no longer waiting. The list is refreshed.")}   // Accounts may have entered the same goods meanwhile
    if(a==="REJECT"){note=await ERPShell.prompt("Why is "+x.req_no+" of "+x.party+" sent back?");if(note===null)return;if(note.trim().length<3)return ERPShell.alert("Write why it is sent back.")}
    else if(!await ERPShell.confirm(a==="CANCEL"?"Cancel "+x.req_no+" of "+x.party+" ("+rs(x.amount)+")?":"Verify "+x.req_no+" of "+x.party+"?\n\n"+rs(x.amount)+" comes off the party's balance."+(x.order_no?" A credit note is saved on the bill of "+x.order_no+".":"")+LWBBillChange.othAsk(x.others)))return;
    busy=true;
    try{
      const {data,error}=await db.rpc("lwb_acc_ret_decide",{p_id:x.id,p_act:a,p_note:note,p_cn:null});
      if(error)throw error;
      ERPShell.toast(x.req_no+(a==="VERIFY"?" verified · "+(data&&data.return_no||""):a==="REJECT"?" sent back to "+(x.by||"the Cashier"):" cancelled"));
    }catch(e){await ERPShell.alert("Failed: "+err(e))}
    finally{busy=false}
    load();
  }
  async function add(){
    if(busy)return;busy=true;
    try{
      const [b,p]=await Promise.all([db.rpc("lwb_acc_ret_bills"),window.LWBParties?LWBParties.load():[]]);
      if(b.error)throw b.error;
      const bills=b.data||[],par=new Map(bills.map(x=>[key(x.party),key(x.parent)]));
      const names=[...new Set(p.map(x=>String(x.customer_name).trim()).concat(bills.map(x=>x.party)))].sort();
      LWBBillChange.ret({client:db,order:null,party:"",parties:names,request:true,onSaved:load,
        billsOf:n=>{const k=key(n),m=par.get(k)||k;return bills.filter(x=>key(x.party)===k||key(x.parent)===m)}});
    }catch(e){ERPShell.alert("Could not open: "+err(e))}
    finally{busy=false}
  }
  window.LWBSalesReturn={start};
})();
