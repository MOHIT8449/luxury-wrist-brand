/* LUXURY WRIST BRAND ERP — Reconciliation (Mohit, 23 Dec 2026, voice): every kind of entry checked in one place.
 * Data: lwb_acc_recon_board(from,to) (lwb_acc_recon_setup.sql); pallets and sheets from sp-match.js, the same rule as
 * Sheet & Pallet > Company Match. States: OPEN = does not match, WAIT = other side not due yet, OK = matched.
 * Verify keeps its own calls: a bank entry = lwb_acc_verify_line, a Cashier's bill = lwb_tally_bill_verify.
 * "Checked" = lwb_acc_recon_mark with a reason; the row comes back by itself when its amounts change.
 */
(function(){
  "use strict";
  const S=LWBSales,client=S.client,el=S.el,esc=S.esc,short=S.short;
  const rs=v=>(Number(v)<0?"−":"")+"₹"+Math.abs(Math.round(Number(v||0)*100)/100).toLocaleString("en-IN",{maximumFractionDigits:2});
  const n0=v=>Number(v||0).toLocaleString("en-IN",{maximumFractionDigits:2}),d=v=>LWBDate.d(v);
  const toast=(t,k)=>ERPShell.toast(t,k||"success");
  const errText=e=>{const m=String((e&&e.message)||e||"");
    if(/lwb_acc_recon/i.test(m)&&/schema cache|does not exist|Could not find/i.test(m))return "Reconciliation is being set up. Try again in a few minutes.";
    if(/failed to fetch|network/i.test(m))return "No internet. Check the connection and try again.";
    return m.replace(/^.*?ERROR:\s*/,"")};
  const rpc=async(n,a)=>{const r=await client.rpc(n,a);if(r.error)throw Error(errText(r.error));return r.data};

  // key, icon, name, what is compared, column A, column B, unit, page
  const G=[["Money",[
    ["bank","🏦","Bank statement","Each line of the uploaded statement against the ERP entry","Bank","ERP","₹","bank-statement.html"],
    ["upi","📱","UPI received","UPI payments in the ERP against the bank","ERP","Bank","₹","accounts-dashboard.html#verify"],
    ["neft","💳","RTGS / NEFT received","Bank transfers in the ERP against the bank","ERP","Bank","₹","accounts-dashboard.html#verify"],
    ["cheque","📝","Cheques","Cheque received, deposited and cleared","ERP","Cleared","₹","accounts-dashboard.html?tab=cheques&m=cheques"],
    ["cdm","🏧","Cash deposited in bank","Cash given to the bank against the bank","ERP","Bank","₹","accounts-dashboard.html#verify"],
    ["bankout","↗️","Paid from bank","Bank payments and cash withdrawn against the bank","ERP","Bank","₹","bank-statement.html"],
    ["cash","💵","Cash in hand","Cash book against the notes counted at the handover","Cash book","Counted","₹","accounts-dashboard.html#cash"],
    ["driver","🚚","Driver collection","Money the driver collected against the office receipt","Driver","Office","₹","driver-collections.html"]]],
   ["Bills & goods",[
    ["sale","🧾","Sales","Loaded value of the PO against the Tally bill","Loaded","Tally bill","₹","party-billing.html?tab=made&m=bills"],
    ["purchase","🛒","Purchase","Company bill, godown check and Tally entry","Bill","In Tally","₹","purchase-register.html"],
    ["ret","↩️","Returns","Goods returned, count verified and credit note made","Return","Credit note","₹","party-billing.html?tab=ret&m=bills"],
    ["damage","⚠️","Damage & claims","Damage entry approved, company claim settled","Pieces","Settled","","damage-register.html"],
    ["load","📦","Loading","Approved quantity of the PO against the loaded quantity","Approved","Loaded","CS","warehouse-orders.html"],
    ["delivery","🏁","Delivery","Loaded POs against delivered POs","Loaded","Delivered","₹","warehouse-orders.html"],
    ["pallet","🪵","Pallets & sheets","Company statement against our pallet ledger","Company","Our ledger","P","sheet-pallet.html#match"],
    ["stock","🌙","Stock count","ERP stock against the night count of the godown","ERP","Counted","","stock-audit.html"]]]];
  const SEC=new Map(G.flatMap(g=>g[1]).map(x=>[x[0],{k:x[0],ic:x[1],t:x[2],sub:x[3],a:x[4],b:x[5],u:x[6],page:x[7]}]));
  let D=null,pal=null,P={p:"all",from:null,to:null},cur="",tab="OPEN",q="",why="",sel=new Set(),lim=60,seq=0;

  const cell=(s,v,x)=>v==null?null:s.k==="pallet"?n0(v[0])+" P"+(v[1]?" · "+n0(v[1])+" S":""):s.u==="₹"?rs(v):n0(v)+(s.u?" "+s.u:"");
  const nil=(s,i)=>s.k==="ret"&&i.a==null?"—":s.k==="bank"?"No entry":s.k==="sale"?(i.a!=null&&/PO change|not written/.test(i.why)?"—":"No bill"):s.k==="purchase"&&/^MISS/.test(i.k)?"Not in ERP":s.k==="cash"?"Not counted":"Not yet";
  function diff(s,i){
    if(s.k==="pallet"){if(!i.a||!i.b)return "";const p=i.b[0]-i.a[0],h=i.b[1]-i.a[1];return [p?(p>0?"+":"")+n0(p)+" P":"",h?(h>0?"+":"")+n0(h)+" S":""].filter(Boolean).join(" · ")}
    if(i.a==null||i.b==null)return "";const v=Math.round((i.b-i.a)*100)/100;return !v?"":s.u==="₹"?(v>0?"+":"")+rs(v):(v>0?"+":"−")+n0(Math.abs(v))+(s.u?" "+s.u:"");
  }

  /* ---------- pallets and sheets (company ILS statement) ---------- */
  async function pallets(){
    const all=async(t,sel,o)=>{const out=[];for(let p=0;p<20;p++){const r=await client.from(t).select(sel).order(o).order("id").range(p*1000,p*1000+999);if(r.error)throw r.error;out.push(...(r.data||[]));if((r.data||[]).length<1000)break}return out};
    const [set,up,stmt,ent,rem,bills]=await Promise.all([client.from("lwb_sp_settings").select("start_date").eq("id",1).maybeSingle(),
      client.from("lwb_sp_stmt_uploads").select("*").order("uploaded_at",{ascending:false}).limit(1),all("lwb_sp_stmt","*","line_date"),all("lwb_sp_entries","*","entry_date"),
      client.from("lwb_sp_stmt_remarks").select("*").limit(5000),all("lwb_goods_inward","id,invoice_no,supplier_name,received_date,vehicle_no","received_date")]);
    for(const r of [set,up,rem])if(r.error)throw r.error;
    const settings=set.data||{},upl=(up.data||[])[0]||null;
    const m=LWBSpMatch.run({upl,stmt,settings,rows:settings.start_date?ent.filter(r=>r.entry_date>=settings.start_date):ent,bills,remarks:new Map((rem.data||[]).map(x=>[x.item_key,x]))});
    if(m.none)return {none:true,items:[]};
    return {to:m.last,bal:[m.coBal,m.ourBal],items:m.items.map(i=>({sec:"pallet",k:i.key,d:i.date,ref:i.inv||"",party:(i.kind==="in"?"Received from company":"Returned to company")+(i.veh?" · "+i.veh:""),a:i.co,b:i.our,
      st:i.st.c==="ok"?"OK":i.st.c==="warn"?"WAIT":"OPEN",why:i.st.t.replace(/^Query · /,"").replace(/^./,c=>c.toUpperCase()),link:"sheet-pallet.html#match",sig:[i.st.t,(i.co||[]).join("/"),(i.our||[]).join("/")].join("|").slice(0,190)}))};
  }
  function addPallets(){
    const M=new Map((D.marks||[]).map(x=>[x.k,x])),L=(pal&&pal.items||[]).filter(i=>i.d>=D.from&&i.d<=D.to),c={ok:0,wait:0,open:0,checked:0,open_amt:0,wait_amt:0};
    for(const i of L){delete i.note;const m=M.get(i.k);if(i.st==="OPEN"&&m&&m.sig===i.sig){i.note=m.note;i.cat=m.cat;i.cby=m.cby;c.checked++}else c[i.st==="OK"?"ok":i.st==="WAIT"?"wait":"open"]++}
    D.sections.pallet=c;D.items=D.items.filter(i=>i.sec!=="pallet").concat(L.filter(i=>i.st!=="OK").sort((a,b)=>b.d.localeCompare(a.d)));
  }

  /* ---------- load + draw ---------- */
  function range(){
    const t=S.isoDay(new Date()),back=n=>S.isoDay(new Date(Date.parse(t+"T12:00:00+05:30")-n*864e5));
    return P.p==="today"?[t,t]:P.p==="7"?[back(6),t]:P.p==="month"?[t.slice(0,8)+"01",t]:P.p==="all"?[null,t]:[P.from,P.to];
  }
  async function load(){
    const my=++seq,[f,t]=range();el("rf").disabled=true;
    try{
      const [b,p]=await Promise.all([rpc("lwb_acc_recon_board",{p_from:f,p_to:t}),pallets().catch(e=>({err:errText(e),items:[]}))]);
      if(my!==seq)return;D=b;pal=p;addPallets();sel.clear();
      el("from").value=D.from;el("to").value=D.to;
      if(!cur&&matchMedia("(min-width:901px)").matches){const o=[...SEC.keys()].map(k=>[k,D.sections[k]||{}]).find(x=>x[1].open);cur=o?o[0]:"bank"}
      draw();
    }catch(e){if(my!==seq)return;if(D)toast(e.message,"error");else el("det").innerHTML='<div class="rc-em">'+esc(errText(e))+"</div>",el("grid").classList.add("det")}
    finally{if(my===seq)el("rf").disabled=false}
  }
  const C=k=>Object.assign({ok:0,wait:0,open:0,checked:0,open_amt:0,wait_amt:0},D.sections[k]);
  function draw(){
    document.querySelectorAll("#per [data-p]").forEach(b=>b.classList.toggle("on",b.dataset.p===P.p));
    const T=[...SEC.keys()].map(C).reduce((a,c)=>{for(const x of ["ok","wait","open","checked"])a[x]+=c[x];return a},{ok:0,wait:0,open:0,checked:0}),all=T.ok+T.wait+T.open+T.checked;
    el("kpi").innerHTML=[["x","Not matching",n0(T.open),"to check now"],["w","Waiting",n0(T.wait),"other side not due yet"],["n","Checked",n0(T.checked),"with a reason"],["o","Matched",(all?Math.floor(T.ok/all*1000)/10:100)+"%",n0(T.ok)+" of "+n0(all)]]
      .map(x=>'<div class="rc-c '+x[0]+'">'+x[1]+"<b>"+x[2]+"</b>"+x[3]+"</div>").join("");
    el("list").innerHTML=G.map(g=>"<h2>"+esc(g[0])+"</h2>"+g[1].map(([k])=>{const s=SEC.get(k),c=C(k),n=c.ok+c.wait+c.open+c.checked;
      const sub=c.open?(s.u==="₹"&&c.open_amt?short(c.open_amt)+" to check":n0(c.open)+" to check"):k==="stock"&&!D.last_count?"No night count yet":k==="pallet"&&pal.err?"Could not be loaded":!n?"No entry in these dates":c.wait?"Nothing wrong, "+n0(c.wait)+" waiting":n0(c.ok+c.checked)+" matched";
      return '<button type="button" class="rc-s'+(k===cur?" on":"")+'" data-s="'+k+'"'+(k===cur?' aria-current="true"':"")+"><i>"+s.ic+"</i><span><b>"+esc(s.t)+"</b><small>"+esc(sub)+'</small></span><span class="rc-n">'
        +(c.open?'<span class="rc-p" title="Not matching">'+n0(c.open)+"</span>":"")+(c.wait?'<span class="rc-p w" title="Waiting">'+n0(c.wait)+"</span>":"")+(!c.open&&!c.wait?(n?'<span class="rc-p o">✓</span>':'<span class="rc-p z">–</span>'):"")+"</span></button>"}).join("")).join("");
    el("grid").classList.toggle("det",!!cur);drawDet();
  }
  const inTab=(i,t)=>t==="CHECKED"?i.note!=null:i.note==null&&i.st===t;
  const base=()=>D.items.filter(i=>i.sec===cur&&inTab(i,tab));
  const group=i=>i.why.split(" · ")[0]+(cur==="bank"&&i.grp?" · "+i.grp:"");
  function rows(){const w=q.toLowerCase().split(/\s+/).filter(Boolean);
    return base().filter(i=>(!why||group(i)===why)&&w.every(x=>[i.party,i.ref,i.why,i.grp,i.by,d(i.d),Array.isArray(i.a)?"":i.a,Array.isArray(i.b)?"":i.b].join(" ").toLowerCase().includes(x)))}
  function info(){
    if(cur==="stock")return D.last_count?"Last night count: "+d(D.last_count):"<b>The godown has not submitted any night count yet.</b> Stock can be matched after the first count.";
    if(cur==="pallet")return pal.err?"<b>"+esc(pal.err)+"</b>":pal.none?"<b>No company statement is uploaded.</b> Upload it on Sheet & Pallet › Company Match.":"Company statement up to "+d(pal.to)+" · Balance: company <strong>"+cell(SEC.get("pallet"),pal.bal[0])+"</strong>, our ledger <strong>"+cell(SEC.get("pallet"),pal.bal[1])+"</strong>";
    if(["bank","upi","neft","cheque","cdm","bankout"].includes(cur)){const none=D.banks.filter(b=>!b.to);
      return "Statement up to: "+(D.banks.filter(b=>b.to).map(b=>esc(b.name)+" "+d(b.to)).join(" · ")||"none")+(none.length?" · <b>No statement: "+none.map(b=>esc(b.name)).join(", ")+"</b>":"")}
    return "";
  }
  function drawDet(){
    if(!cur)return;
    const s=SEC.get(cur),c=C(cur),L0=base(),w=new Map();L0.forEach(i=>w.set(group(i),(w.get(group(i))||0)+1));if(why&&!w.has(why))why="";
    const inf=info();
    el("det").className="rc-d"+(tab==="WAIT"?" wt":tab==="CHECKED"?" ck":"");
    el("det").innerHTML='<div class="rc-dh"><div class="rc-dt1"><button type="button" class="rc-b s rc-back" data-back>‹ All</button><h2>'+s.ic+" "+esc(s.t)+'</h2><a class="rc-b s" href="'+esc(s.page)+'">Open page ↗</a></div><p>'+esc(s.sub)+(inf?"<br>"+inf:"")+"</p>"
      +'<div class="rc-f"><div class="rc-seg">'+[["OPEN","Not matching",c.open],["WAIT","Waiting",c.wait],["CHECKED","Checked",c.checked]].map(x=>'<button type="button" data-t="'+x[0]+'" class="'+(tab===x[0]?"on":"")+'">'+x[1]+" "+n0(x[2])+"</button>").join("")+'</div><input type="search" id="fq" placeholder="Search party, no., amount" aria-label="Search" autocomplete="off"></div>'
      +(w.size>1?'<div class="rc-w">'+[["","All"]].concat([...w].sort((a,b)=>b[1]-a[1]).map(x=>[x[0],x[0]+" "+n0(x[1])])).map(x=>'<button type="button" data-w="'+esc(x[0])+'" class="'+(why===x[0]?"on":"")+'">'+esc(x[1])+"</button>").join("")+"</div>":"")+'</div><div id="tb"></div>';
    el("fq").value=q;el("fq").oninput=()=>{q=el("fq").value;lim=60;drawRows()};
    drawRows();
  }
  const id=i=>i.sec+"|"+i.k,find=x=>D.items.find(i=>id(i)===x);
  function drawRows(){
    const s=SEC.get(cur),c=C(cur),L=rows(),tick=tab==="OPEN"||tab==="WAIT"&&L.some(i=>i.act==="BILL"),total=tab==="OPEN"?c.open:tab==="WAIT"?c.wait:c.checked,shown=base().length;
    if(!L.length){el("tb").innerHTML='<div class="rc-em">'+(q||why?"Nothing found.":tab==="OPEN"?(c.ok+c.wait+c.checked?"<b>✓ Everything matches</b>"+n0(c.ok+c.checked)+" entries are matched in these dates.":"No entry in these dates."):tab==="WAIT"?"Nothing is waiting.":"No row is marked as checked.")+"</div>";return}
    const can=i=>tab==="OPEN"||i.act==="BILL",pick=L.filter(i=>can(i)),on=pick.length&&pick.every(i=>sel.has(id(i)));
    el("tb").innerHTML='<table class="rc-t"><colgroup><col style="width:34px"><col style="width:98px"><col><col style="width:104px"><col style="width:104px"><col style="width:96px"><col style="width:21%"><col style="width:'+(tab==="CHECKED"?"88px":"196px")+'"></colgroup><thead><tr><th>'+(tick?'<input type="checkbox" id="allc" aria-label="Select all"'+(on?" checked":"")+">":"")+'</th><th>Date</th><th>Party / no.</th><th class="m">'+esc(s.a)+'</th><th class="m">'+esc(s.b)+'</th><th class="m">Difference</th><th>'+(tab==="CHECKED"?"Reason":"Problem")+"</th><th></th></tr></thead><tbody>"
      +L.slice(0,lim).map(i=>{const x=esc(id(i)),a=cell(s,i.a),b=cell(s,i.b),df=diff(s,i);
        return '<tr><td class="c0">'+(tick&&can(i)?'<input type="checkbox" data-c="'+x+'" aria-label="Select"'+(sel.has(id(i))?" checked":"")+">":"")+'</td><td class="c1">'+d(i.d)+'</td><td class="c2"><b>'+esc(i.party||"—")+"</b><small>"+esc([i.ref,cur==="bank"||i.grp?i.grp:"",i.by&&"by "+i.by].filter(Boolean).join(" · "))+"</small></td>"
          +'<td class="m c3" data-l="'+esc(s.a)+'">'+(a==null?'<span class="rc-nil">'+(cur==="pallet"?"Not shown":"—")+"</span>":a)+'</td><td class="m c4" data-l="'+esc(s.b)+'">'+(b==null?'<span class="rc-nil">'+(cur==="pallet"?"No entry":nil(s,i))+"</span>":b)+'</td><td class="m c5" data-l="Difference"><span class="rc-df">'+df+"</span></td>"
          +'<td class="c6 y">'+(tab==="CHECKED"?esc(i.note)+"<small>"+esc((i.cby||"")+" · "+LWBDate.dt(i.cat))+"</small><small>"+esc(i.why)+"</small>":esc(i.why))+'</td><td class="c7"><div class="rc-a">'
          +(tab==="CHECKED"?'<button type="button" class="rc-b s" data-u="'+x+'">Undo</button>':(i.act==="BANK"?'<button type="button" class="rc-b s g" data-v="'+x+'">Verify</button>':i.act==="BILL"?'<button type="button" class="rc-b s g" data-bv="'+x+'">Verify</button>':"")
            +(tab==="OPEN"?'<button type="button" class="rc-b s" data-m="'+x+'">Checked</button>':"")+(i.link?'<a class="rc-b s" href="'+esc(i.link)+'">Open</a>':""))+"</div></td></tr>"}).join("")+"</tbody></table>"
      +(L.length>lim?'<div class="rc-more"><button type="button" class="rc-b" data-more>Show more ('+n0(L.length-lim)+" left)</button></div>":"")
      +(total>shown?'<div class="rc-more">The newest '+n0(shown)+" of "+n0(total)+" are here. Choose shorter dates to see the others.</div>":"")+'<div class="rc-bar" id="bar" hidden></div>';
    bar();
  }
  const picked=()=>rows().filter(i=>sel.has(id(i)));
  function bar(){const b=el("bar");if(!b)return;const L=picked(),bills=L.length&&L.every(i=>i.act==="BILL");b.hidden=!L.length;
    b.innerHTML="<span><b>"+n0(L.length)+"</b> selected</span>"+'<button type="button" class="rc-b s" data-clr>Clear</button>'+(bills?'<button type="button" class="rc-b s g" data-bvs>Verify bills</button>':'<button type="button" class="rc-b s g" data-ms>Mark checked</button>')}

  /* ---------- popups ---------- */
  let back=null;const onKey=e=>{if(e.key==="Escape"&&!document.querySelector(".erp-dlg-back")){e.preventDefault();close()}};
  function close(){el("pop").innerHTML="";document.removeEventListener("keydown",onKey);if(back&&back.isConnected)back.focus();back=null}
  function pop(html){back=document.activeElement;el("pop").innerHTML='<div class="rc-bk"><div class="rc-m" role="dialog" aria-modal="true" aria-labelledby="popT">'+html+"</div></div>";document.addEventListener("keydown",onKey);
    el("pop").querySelectorAll("[data-x]").forEach(b=>b.onclick=close)}
  const line=i=>{const s=SEC.get(i.sec),a=cell(s,i.a),b=cell(s,i.b);return [i.party,i.ref,d(i.d),a!=null?s.a+" "+a:"",b!=null?s.b+" "+b:""].filter(Boolean).join(" · ")};
  async function run(btn,f,done){const er=el("popE"),B=[...el("pop").querySelectorAll("button")];if(er)er.hidden=true;B.forEach(b=>b.disabled=true);
    try{await f();close();toast(done);await load()}catch(e){B.forEach(b=>b.disabled=false);const x=el("popE");if(x){x.hidden=false;x.textContent=errText(e)}else toast(errText(e),"error")}}
  function openMark(L){
    if(!L.length)return;
    pop('<header><b id="popT">Mark '+(L.length===1?"this row":n0(L.length)+" rows")+' as checked</b><small>'+esc(L.length===1?line(L[0]):SEC.get(L[0].sec).t+" · "+L[0].why+(new Set(L.map(i=>i.why)).size>1?" and more":""))+'</small></header><section><label for="mN">What did you find?</label><textarea id="mN" maxlength="300" placeholder="For example: own transfer to ICICI 0154, round off, bill corrected in Tally"></textarea><small style="color:#54677e">No amount changes. The row goes to Checked, and comes back if its amount changes.</small><div class="rc-er" id="popE" hidden></div></section><footer><button type="button" class="rc-b" data-x>Cancel</button><button type="button" class="rc-b g" id="mG">Mark checked</button></footer>');
    el("mN").focus();
    el("mG").onclick=e=>{const t=el("mN").value.trim();if(t.length<3){el("popE").hidden=false;el("popE").textContent="Write what you found.";el("mN").focus();return}
      run(e.target,async()=>{for(let i=0;i<L.length;i+=500)await rpc("lwb_acc_recon_mark",{p_items:L.slice(i,i+500).map(x=>({sec:x.sec,k:x.k,sig:x.sig})),p_note:t})},L.length===1?"Marked as checked":n0(L.length)+" rows marked as checked")};
  }
  function openBank(i){
    const cur0=D.banks.find(b=>b.name===i.grp);
    pop('<header><b id="popT">Is this money in the bank?</b><small>'+esc(line(i))+'</small></header><section><label for="bB">Bank</label><select id="bB"><option value="">Choose the bank</option>'+D.banks.map(b=>'<option value="'+esc(b.id)+'"'+(cur0&&cur0.id===b.id?" selected":"")+">"+esc(b.name)+'</option>').join("")+'</select><label for="bN">Reason, when it is not in the bank</label><textarea id="bN" maxlength="300" placeholder="For example: party sent a wrong screenshot"></textarea><div class="rc-er" id="popE" hidden></div></section><footer><button type="button" class="rc-b" data-x>Cancel</button><button type="button" class="rc-b r" id="bX">Not in bank</button><button type="button" class="rc-b g" id="bG">✓ In bank</button></footer>');
    const bad=t=>{el("popE").hidden=false;el("popE").textContent=t},go=(ok,b,n)=>rpc("lwb_acc_verify_line",{p_src:i.src,p_id:i.sid,p_ok:ok,p_bank_id:b,p_note:n});
    el("bG").onclick=e=>{const b=Number(el("bB").value);if(!b)return bad("Choose the bank where this money came.");run(e.target,()=>go(true,b,null),"Verified: money is in the bank")};
    el("bX").onclick=e=>{const n=el("bN").value.trim();if(!n){el("bN").focus();return bad("Write the reason.")}run(e.target,()=>go(false,null,n),"Marked as not in bank")};
  }
  async function verifyBills(L){
    if(!L.length||!await ERPShell.confirm(L.length===1?"Verify this bill?\n\n"+line(L[0]):"Verify "+L.length+" bills?\n\nTheir amounts match the loaded value."))return;
    try{await rpc("lwb_tally_bill_verify",{p_order_ids:L.map(i=>i.sid)});toast(L.length===1?"Bill verified":L.length+" bills verified");await load()}catch(e){toast(errText(e),"error")}
  }

  (async()=>{
    const me=await S.start(["admin","accounts"]);if(!me)return;
    el("loading").hidden=true;el("page").hidden=false;
    const h=location.hash.slice(1);if(SEC.has(h))cur=h;
    const open=(k,push)=>{cur=k;tab="OPEN";why="";q="";lim=60;sel.clear();if(D&&k&&!C(k).open&&C(k).wait)tab="WAIT";if(push)history.pushState(null,"",k?"#"+k:location.pathname);if(D)draw();if(matchMedia("(max-width:900px)").matches)scrollTo(0,0)};
    addEventListener("popstate",()=>{const k=location.hash.slice(1);open(SEC.has(k)?k:"",false)});
    el("rf").onclick=load;
    el("per").onclick=e=>{const b=e.target.closest("[data-p]");if(b){P.p=b.dataset.p;lim=60;load()}};
    const dates=()=>{const f=el("from").value,t=el("to").value;if(!f||!t)return;if(t<f)return toast("The From date is after the To date","error");P={p:"",from:f,to:t};load()};
    el("from").onchange=dates;el("to").onchange=dates;
    el("list").onclick=e=>{const b=e.target.closest("[data-s]");if(b)open(b.dataset.s,true)};
    el("det").onclick=e=>{const t=e.target.closest("button,input[type=checkbox]");if(!t)return;const x=t.dataset;
      if("back" in x)return open("",true);
      if(x.t){tab=x.t;why="";lim=60;sel.clear();return drawDet()}
      if("w" in x){why=x.w;lim=60;sel.clear();return drawDet()}
      if("more" in x){lim+=100;return drawRows()}
      if(t.id==="allc"){ // a column filter hides table rows: then only the rows on the screen are ticked
        const V=[...el("tb").querySelectorAll("[data-c]")],vis=V.filter(c=>c.offsetParent).map(c=>c.dataset.c),L=vis.length<V.length?vis:rows().filter(i=>tab==="OPEN"||i.act==="BILL").map(id);
        L.forEach(k=>t.checked?sel.add(k):sel.delete(k));V.forEach(c=>c.checked=sel.has(c.dataset.c));return bar()}
      if(x.c){t.checked?sel.add(x.c):sel.delete(x.c);return bar()}
      if("clr" in x){sel.clear();return drawRows()}
      if("ms" in x)return openMark(picked());if("bvs" in x)return verifyBills(picked());
      if(x.m)return openMark([find(x.m)]);if(x.v)return openBank(find(x.v));if(x.bv)return verifyBills([find(x.bv)]);
      if(x.u){const i=find(x.u);return rpc("lwb_acc_recon_unmark",{p_sec:i.sec,p_k:i.k}).then(()=>{toast("Row is back in Not matching");return load()}).catch(er=>toast(errText(er),"error"))}};
    await load();
  })();
})();
