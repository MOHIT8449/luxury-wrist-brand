/* LUXURY WRIST BRAND ERP — Approvals: everything waiting for Admin / Sales Head in one place.
 * Mohit (7 Nov 2026): the "Market order — please check once" popup kept coming again and again. One small
 * dashboard instead: every kind of permission is its own card with its pending count (and ₹ total), the card
 * opens its list and the approval is given right there. The main Dashboard shows the same counts.
 *
 * LWBApprovals.load(client, {uid, role}) -> [{key, icon, title, sub, count, amount, items, manyHref, page, err}]
 *
 * Mohit (24 Nov 2026): tick many items (or Select all) and approve them together in every section. The act
 * marked many:true is the one the bulk button runs, item by item, with the same RPC / table call as its own
 * button (so every server check and side effect stays). New POs keep their full approval on PO / Sales:
 * manyHref(ids) opens it with those POs ticked for its own "Approve selected".
 * Every list comes from an RPC / table the ERP already has; this file adds no SQL. A list this login
 * may not read (RPC error) is left out, so each role sees only what it can act on. Supabase RLS / RPC
 * checks stay the real permission check.
 */
(function(){
  "use strict";
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
  const inr=n=>(num(n)<0?"−":"")+"₹"+Math.abs(num(n)).toLocaleString("en-IN",{maximumFractionDigits:2});
  const short=n=>{n=num(n);const a=Math.abs(n);
    if(a>=1e7)return "₹"+(n/1e7).toLocaleString("en-IN",{maximumFractionDigits:2})+" Cr";
    if(a>=1e5)return "₹"+(n/1e5).toLocaleString("en-IN",{maximumFractionDigits:2})+" L";
    return inr(n)};
  const dmy=v=>v?(window.LWBDate?LWBDate.d(v):String(v).slice(0,10)):"";
  const errText=e=>String((e&&e.message)||e||"Something went wrong").replace(/^.*?ERROR:\s*/,"");
  const sum=(a,f)=>a.reduce((t,x)=>t+num(f(x)),0);
  const r2=n=>Math.round(num(n)*100)/100;
  // per-unit difference with sign: +₹3.27/pc, −₹2/pc
  const pu=d=>(d>0?"+":d<0?"−":"")+"₹"+Math.abs(r2(d)).toLocaleString("en-IN",{maximumFractionDigits:2})+"/pc";
  const PO_PENDING=["pending","submitted","pending_manager","pending_approval","pending_review","new"];
  const MODE={CASH:"Cash",UPI:"UPI",BANK:"Bank / NEFT",RTGS:"RTGS",NEFT:"NEFT",CHEQUE:"Cheque",CARD:"Card",ONLINE:"Online"};
  async function rpc(c,name,args){const {data,error}=await c.rpc(name,args);if(error)throw Error(errText(error));return data}
  // Same check the bell uses: the bell row is "read" once Admin has looked at it.
  async function readBells(c,uid,type,orderIds){
    let q=c.from("erp_notifications").update({is_read:true}).eq("user_id",uid).eq("is_read",false).eq("notification_type",type);
    if(orderIds)q=q.in("order_id",orderIds);
    const {error}=await q;if(error)throw Error(errText(error));
  }
  const orderLink=id=>"warehouse-orders.html?order="+encodeURIComponent(id);

  // Each section: roles that see it, load(c, ctx) -> {items, amount?, bulk?} or null (not for this login).
  // item = {id, ref, party, amount, when, lines:[text], meta:[text], field?, acts:[{t, kind, href|run}]}
  // act kind: ok (green, does it here), no (red), go (opens the page). run(c, item, fieldValue, ui).
  // many:true = this act is also run by "Approve selected" (no confirm per item; one confirm for all).
  const SECTIONS=[
    {key:"rate",icon:"₹",title:"Low rate approval",sub:"Rate below minimum",roles:["admin"],page:"warehouse-orders.html",
     async load(c){
       const rows=(await rpc(c,"lwb_rate_waiting"))||[];
       const items=rows.filter(r=>r.can_approve).map(r=>{
         const lines=(r.lines||[]),val=sum(lines,l=>num(l.qty)*num(l.rate));
         return {id:r.order_id,orderId:r.order_id,person:r.sales_person,ref:r.order_no,party:r.party,amount:val,when:r.requested_at,
           // Mohit (17 Nov 2026): show the difference too, per unit and in ₹ for the qty, so a low rate is easy to track.
           lines:lines.filter(l=>l.min_rate!=null&&num(l.rate)<num(l.min_rate)).map(l=>{const dm=r2(num(l.rate)-num(l.min_rate));
             return l.sku+" · Rate ₹"+num(l.rate)+" · Min ₹"+num(l.min_rate)+" · Diff "+pu(dm)+" × "+num(l.qty)+" = "+(dm<0?"−":"")+inr(Math.round(Math.abs(dm)*num(l.qty)))}),
           // The same, as parts the list shows as highlighted badges (Mohit, 17 Nov 2026: highlight what I act on).
           rl:lines.filter(l=>l.min_rate!=null&&num(l.rate)<num(l.min_rate)).map(l=>({sku:l.sku,qty:num(l.qty),landing:l.landing==null?null:num(l.landing),rate:num(l.rate),min:num(l.min_rate),diff:r2(num(l.rate)-num(l.min_rate)),loss:Math.round((num(l.min_rate)-num(l.rate))*num(l.qty))})),
           meta:[r.brand,r.sales_person&&"By "+r.sales_person,r.slip?"Rajnigandha slip":"",r.note].filter(Boolean),
           detail:{info:[["Sales person",r.sales_person],["PO date",dmy(r.order_date)],["Brand",r.brand],["Type",r.slip?"Rajnigandha slip":"PO"],["Transport",r.transportation],["Driver",r.driver_name],["Vehicle",r.vehicle_no],["Note",r.note]],
             why:"Rate is below the minimum on "+lines.filter(l=>l.min_rate!=null&&num(l.rate)<num(l.min_rate)).length+" of "+lines.length+" items",
             rows:lines.map(l=>({sku:l.sku,qty:num(l.qty),rate:num(l.rate),min:l.min_rate==null?null:num(l.min_rate),landing:l.landing==null?null:num(l.landing),flag:l.min_rate!=null&&num(l.rate)<num(l.min_rate)}))},
           acts:[{t:"✓ Approve rate",kind:"ok",view:true,many:true,confirm:"Approve the rate of "+r.order_no+"?\n\n"+(r.slip?"The slip is made and goes to Accounts.":"The PO is approved and goes on for transport."),
                  done:"Rate approved.",doneNote:v=>v&&v.already?"PO was already "+(v.status||"loaded")+", so only the rate OK is saved.":r.slip?"Slip is made and sent to Accounts.":"PO is approved and goes on for transport.",
                  run:c2=>rpc(c2,"lwb_rate_approve",{p_order_id:r.order_id})},
                 {t:"Open PO",kind:"go",href:"warehouse-orders.html?rate="+encodeURIComponent(r.order_id)}]};
       });
       return {items,amount:sum(items,i=>i.amount)};
     }},
    {key:"market",icon:"⚠",title:"Market order check",sub:"Low margin",roles:["admin","manager"],page:"warehouse-orders.html",
     async load(c,ctx){
       if(!ctx.bells)return null;
       const seen=new Set(),items=[];
       for(const n of ctx.bells.filter(b=>b.notification_type==="ORDER_RATE_CHECK")){
         if(!n.order_id||seen.has(n.order_id))continue;seen.add(n.order_id);
         const seg=String(n.message||"").split(" · "),why=seg.slice(3).join(" · ").split(" | ").filter(Boolean);
         const o=ctx.orders.get(n.order_id);
         items.push({id:n.order_id,orderId:n.order_id,person:seg[2]||(o&&o.sales_person),ref:seg[0]||(o&&o.order_no)||"PO",party:seg[1]||(o&&o.customer_name)||"",amount:o?num(o.total_amount):null,when:n.created_at,
           lines:why,meta:[seg[2]&&"By "+seg[2]].filter(Boolean),
           detail:{info:[["Sales person",seg[2]||(o&&o.sales_person)]],why:"Why it needs a check",whyList:why,po:n.order_id,
             flags:why.map(w=>String(w).split(/ ₹| — /)[0].trim().toUpperCase()).filter(Boolean)},
           acts:[{t:"✓ Checked OK",kind:"ok",view:true,many:true,run:c2=>readBells(c2,ctx.uid,"ORDER_RATE_CHECK",[n.order_id])},
                 {t:"Open PO",kind:"go",href:orderLink(n.order_id)}]});
       }
       return {items,amount:sum(items,i=>i.amount)};
     }},
    {key:"po",icon:"🛒",title:"New order approval",sub:"Salesman POs",roles:["admin","manager"],page:"warehouse-orders.html",
     async load(c,ctx){
       if(!ctx.pending)return null;
       const items=ctx.pending.map(o=>({id:o.id,orderId:o.id,person:o.sales_person,ref:o.order_no,party:o.customer_name,amount:num(o.total_amount),when:o.created_at||o.order_date,
         lines:[],meta:[dmy(o.order_date),o.sales_person&&"By "+o.sales_person,o.transportation].filter(Boolean),
         detail:{info:[["Sales person",o.sales_person],["PO date",dmy(o.order_date)],["Transport",o.transportation],["Status",o.status||"New"]],po:o.id},
         acts:[{t:"Open & approve",kind:"go",href:orderLink(o.id)}]}));
       // Approve selected: PO / Sales opens with these POs ticked and runs its own bulk Approve (same checks).
       return {items,amount:sum(items,i=>i.amount),manyHref:ids=>"warehouse-orders.html?approve="+ids.map(encodeURIComponent).join(",")};
     }},
    {key:"change",icon:"✏",title:"Order change approval",sub:"Qty / rate / SKU change",roles:["admin","manager"],page:"party-billing.html?tab=chg",
     async load(c){
       const rows=((await rpc(c,"lwb_bill_change_list",{p_days:1}))||[]).filter(r=>r.status==="WAITING");
       const K={QTY:"Qty",RATE:"Rate",SKU:"SKU",ADD:"Added",REMOVE:"Removed"};
       const items=rows.map(r=>({id:r.id,orderId:r.order_id,ref:r.order_no,party:r.party,amount:num(r.diff),signed:true,when:r.requested_at,person:r.by,view:r,detail:{kind:"change"},
         lines:(r.lines||[]).filter(l=>l.kind).map(l=>{
           const k=String(l.kind).toUpperCase(),sku=l.sku||l.sku_old||"";
           if(k==="ADD")return "Added "+sku+" · "+num(l.qty)+" × ₹"+num(l.rate);
           if(k==="REMOVE")return "Removed "+(l.sku_old||sku)+" · "+num(l.qty_old)+" × ₹"+num(l.rate_old);
           const p=[];if(l.sku_old&&l.sku&&l.sku_old!==l.sku)p.push(l.sku_old+" → "+l.sku);else p.push(sku);
           if(l.qty_old!=null&&num(l.qty_old)!==num(l.qty))p.push("qty "+num(l.qty_old)+" → "+num(l.qty));
           if(l.rate_old!=null&&num(l.rate_old)!==num(l.rate))p.push("rate ₹"+num(l.rate_old)+" → ₹"+num(l.rate));
           return (K[k]?K[k]+": ":"")+p.join(" · ");
         }),
         meta:[inr(r.old_value)+" → "+inr(r.new_value),r.bill_no&&"Bill "+r.bill_no,r.reason,r.note,r.by&&"By "+r.by].filter(Boolean),
         // Approve / Open first show the full change (Mohit, 16 Nov 2026): who sent it, why, item by item
         // before -> after, amount before -> after. Approve is given from that popup.
         acts:[{t:"✓ Approve",kind:"ok",view:true,many:true,
                run:c2=>rpc(c2,"lwb_bill_change_decide",{p_id:r.id,p_approve:true,p_reply:null})},
               {t:"↩ Send back",kind:"no",ask:"Why is it sent back?",run:(c2,i,f,why)=>rpc(c2,"lwb_bill_change_decide",{p_id:r.id,p_approve:false,p_reply:why})},
               {t:"Open",kind:"view",view:true}],
         page:"party-billing.html?tab=chg&change="+encodeURIComponent(r.order_id)}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    // Loaded less than the approved qty (lwb_loading_qty_ok_setup.sql, Mohit 30 Nov 2026): Sales Head OK before the
    // Tally bill and Out for delivery; Send back = the PO goes back to Loading for the Godown Manager.
    {key:"loadqty",icon:"📦",title:"Loaded qty differs",sub:"Godown loaded less than PO",roles:["admin","manager"],page:"warehouse-orders.html",
     async load(c){
       const rows=((await rpc(c,"lwb_loading_qty_list"))||[]).filter(r=>r.can_decide);
       const items=rows.map(r=>({id:r.order_id,orderId:r.order_id,person:r.sales_person,ref:r.order_no,party:r.party,amount:num(r.value_diff),signed:true,when:r.loaded_at,
         lines:(r.lines||[]).map(l=>l.sku+" · approved "+num(l.approved)+" → loaded "+num(l.loaded)+" ("+(num(l.diff)>0?"+":"−")+Math.abs(num(l.diff))+")"),
         meta:["Loaded "+num(r.loaded_cs)+" of "+num(r.approved_cs)+" CS",r.vehicle_no&&"Vehicle "+r.vehicle_no,r.loaded_by_name&&"By "+r.loaded_by_name,r.times>1&&"Loaded "+r.times+" times"].filter(Boolean),
         detail:{info:[["Godown Manager",r.loaded_by_name],["Vehicle",r.vehicle_no],["Loaded",r.loaded_cs+" of "+r.approved_cs+" CS"],["Sales person",r.sales_person]],
           why:"Bill and Out for delivery wait for your OK",whyList:(r.lines||[]).map(l=>l.sku+": "+num(l.approved)+" → "+num(l.loaded)),po:r.order_id},
         acts:[{t:"✓ OK qty",kind:"ok",view:true,many:true,confirm:"OK the loaded qty of "+r.order_no+"?\n\nLoaded "+num(r.loaded_cs)+" of "+num(r.approved_cs)+" CS. Accounts then make the bill on the loaded qty.",
                done:"Loaded qty OK.",doneNote:()=>"Accounts told to make the bill.",run:c2=>rpc(c2,"lwb_loading_qty_decide",{p_order_id:r.order_id,p_ok:true,p_note:null})},
               {t:"↩ Send back",kind:"no",ask:"Why send it back? (the Godown Manager will see it)",run:(c2,i,f,why)=>rpc(c2,"lwb_loading_qty_decide",{p_order_id:r.order_id,p_ok:false,p_note:why})},
               {t:"Open PO",kind:"go",href:orderLink(r.order_id)}]}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    {key:"rent",icon:"🚚",title:"Driver trip rent",sub:"Fixed rent to verify",roles:["admin"],page:"fleet-master.html#rates",
     async load(c){
       const d=await rpc(c,"lwb_hired_rate_list");
       if(!d||!d.is_admin)return null;
       const items=(d.groups||[]).filter(g=>g.status==="WAITING"&&g.rate_id).map(g=>({id:String(g.rate_id),person:g.set_by_name,ref:g.no,party:g.party,amount:num(g.rate)*num(g.days),when:g.set_at,
         lines:[num(g.days)+(num(g.days)===1?" trip day":" trip days")+" · "+dmy(g.first_date)+(g.last_date&&g.last_date!==g.first_date?" to "+dmy(g.last_date):""),
                (g.orders||[]).length?"PO "+(g.orders||[]).join(", "):""].filter(Boolean),
         meta:[g.owner,g.set_by_name&&"Set by "+g.set_by_name,g.note].filter(Boolean),
         field:{type:"number",label:"₹ per trip",value:num(g.rate)},
         detail:{info:[["Vehicle / driver",g.no],["Party",g.party],["Owner",g.owner],["Trip days",num(g.days)],["From",dmy(g.first_date)],["To",g.last_date?dmy(g.last_date):""],
           ["Rent per trip","₹"+num(g.rate).toLocaleString("en-IN")],["Total","₹"+(num(g.rate)*num(g.days)).toLocaleString("en-IN")],["Set by",g.set_by_name],["Set on",dmy(g.set_at)],["POs",(g.orders||[]).join(", ")],["Note",g.note]]},
         acts:[{t:"✓ Verify",kind:"ok",many:true,run:(c2,i,rate)=>{const v=num(rate);if(!(v>0))throw Error("Enter the rent per trip");return rpc(c2,"lwb_hired_rate_verify",{p_rate_id:g.rate_id,p_ok:true,p_rate:v,p_note:null})}},
               {t:"↩ Send back",kind:"no",ask:"Why is it sent back?",run:(c2,i,f,why)=>rpc(c2,"lwb_hired_rate_verify",{p_rate_id:g.rate_id,p_ok:false,p_rate:null,p_note:why})}]}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    {key:"bank",icon:"🏦",title:"Bank payment check",sub:"Money in bank?",roles:["admin"],page:"accounts-dashboard.html#verify",
     async load(c){
       const day=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
       // Bank statement check (Mohit, 19 Dec 2026): what the uploaded statements can confirm / do not have.
       const [D,R]=await Promise.all([rpc(c,"lwb_acc_dashboard",{p_from:day,p_to:day}),rpc(c,"lwb_bank_reco_preview",{p_bank_id:null}).catch(()=>null)]);
       if(!D||!D.is_admin)return null;
       const found=new Map(((R&&R.proposals)||[]).map(x=>[x.src+"|"+x.id,x])),miss=new Set(((R&&R.missing&&R.missing.items)||[]).map(x=>x.src+"|"+x.id));
       const banks=(D.banks||[]).filter(b=>b.active),name=id=>{const b=(D.banks||[]).find(x=>String(x.id)===String(id));return b?b.name:""};
       const opts=[{v:"",t:"Choose bank…"}].concat(banks.map(b=>({v:String(b.id),t:b.name+(b.account_no?" · "+b.account_no:"")})));
       const items=(D.pending||[]).map(p=>({id:p.src+"|"+p.id,person:p.by,
         reco:found.has(p.src+"|"+p.id)?"found":miss.has(p.src+"|"+p.id)?"miss":"",
         tag:found.has(p.src+"|"+p.id)?{k:"ok",t:"🔗 Check: in statement "+dmy(found.get(p.src+"|"+p.id).lines[0].date)}:miss.has(p.src+"|"+p.id)?{k:"bad",t:"❓ Not in bank statement"}:null,ref:p.kind==="DEPOSIT"?"Cash deposit":(MODE[p.mode]||p.mode||"Bank"),party:p.kind==="DEPOSIT"&&p.ref==="CDM-SHORT"?"Remainder with "+(String(p.remark||"").split(" with ")[1]||"staff")+" · "+(name(p.bank_id)||"bank"):p.kind==="DEPOSIT"?"Cash deposited in "+(name(p.bank_id)||"bank"):(p.party||p.category||""),
         amount:num(p.amount),when:p.at||p.date,group:p.bank_id?String(p.bank_id):"",groupName:name(p.bank_id)||"Bank not chosen yet",
         lines:[],meta:[dmy(p.date),p.ref&&"Ref "+p.ref,p.order_no,p.category&&p.party?p.category:"",p.by&&"By "+p.by,p.remark].filter(Boolean),
         field:{type:"select",label:"Bank",value:p.bank_id?String(p.bank_id):"",options:opts},
         detail:{info:[["Type",p.kind==="DEPOSIT"?"Cash deposit":"Payment received"],["Mode",MODE[p.mode]||p.mode],["Date",dmy(p.date)],["Party",p.party],["Category",p.category],["Ref / UTR",p.ref],["PO",p.order_no],
           ["Bank",name(p.bank_id)||"Not chosen yet"],["Entered by",p.by],["Remark",p.remark]]},
         acts:[{t:"✓ In bank",kind:"ok",many:true,run:(c2,i,b)=>{if(!b)throw Error("Choose the bank where this money came");return rpc(c2,"lwb_acc_verify_line",{p_src:p.src,p_id:p.id,p_ok:true,p_bank_id:Number(b),p_note:null})}}].concat(
               // Remainder of a cash machine deposit (machine took less): the person gives the cash back instead.
               p.ref==="CDM-SHORT"?[{t:"↩ Cash back",kind:"no",confirm:"Cash "+inr(p.amount)+" came back (not deposited)?\nIt goes back to cash in hand.",run:c2=>rpc(c2,"lwb_bank_short_back",{p_id:p.id})}]
               :[{t:"✗ Not in bank",kind:"no",ask:"Why is it not in the bank?",run:(c2,i,f,why)=>rpc(c2,"lwb_acc_verify_line",{p_src:p.src,p_id:p.id,p_ok:false,p_bank_id:null,p_note:why})}])}));
       // per bank: count + total (bank not chosen last)
       const g=new Map();items.forEach(i=>{const x=g.get(i.group)||{name:i.groupName,count:0,amount:0};x.count++;x.amount+=i.amount;g.set(i.group,x)});
       const groups=[...g.entries()].sort((a,b)=>(a[0]==="")-(b[0]==="")||b[1].amount-a[1].amount).map(([k,v])=>({key:k,...v}));
       return {items,amount:sum(items,i=>i.amount),groups,reco:R};
     }},
    {key:"stock",icon:"📦",title:"Stock transfer approval",sub:"Damage / leakage moves",roles:["admin","manager"],page:"stock-transfer.html#approvals",
     async load(c){
       const rows=((await rpc(c,"lwb_stx_moves",{p_status:"PENDING",p_from:null,p_to:null}))||[]).filter(m=>m.can_decide);
       const lab=b=>String(b||"").replace(/_/g," ").toLowerCase().replace(/^./,x=>x.toUpperCase());
       const cs=m=>{const p=num(m.pcs_per_case)||1,q=num(m.qty_pcs);return Math.floor(q/p)+" CS"+(q%p?" "+(q%p)+" PCS":"")};
       const items=rows.map(m=>({id:String(m.id),sku:m.sku_name,person:m.requested_by_name,ref:"STM-"+m.id,party:m.sku_name,amount:null,when:m.requested_at,
         lines:[lab(m.from_bucket)+" → "+lab(m.to_bucket)+" · "+cs(m)],
         meta:[dmy(m.move_date),m.reason,m.note,m.requested_by_name&&"By "+m.requested_by_name].filter(Boolean),
         detail:{info:[["SKU",m.sku_name],["From",lab(m.from_bucket)],["To",lab(m.to_bucket)],["Qty",cs(m)+" ("+num(m.qty_pcs)+" pcs)"],["Date",dmy(m.move_date)],["Reason",m.reason],["Note",m.note],["Asked by",m.requested_by_name]]},
         acts:[{t:"✓ Approve",kind:"ok",view:true,many:true,confirm:"Approve STM-"+m.id+"?\n\n"+m.sku_name+" · "+cs(m)+"\nStock moves now.",run:c2=>rpc(c2,"lwb_stx_decide",{p_ids:[m.id],p_action:"APPROVE",p_note:null,p_qty:null})},
               {t:"✗ Reject",kind:"no",ask:"Reason for rejecting (the godown will see it)",run:(c2,i,f,why)=>rpc(c2,"lwb_stx_decide",{p_ids:[m.id],p_action:"REJECT",p_note:why,p_qty:null})},
               {t:"Open",kind:"go",href:"stock-transfer.html#approvals"}]}));
       return {items};
     }},
    {key:"dreturn",icon:"↩",title:"Driver return check",sub:"Goods back from party",roles:["admin","manager"],page:"driver-returns.html",
     async load(c){
       const rows=(await rpc(c,"lwb_office_list_driver_returns",{p_status:"PENDING_OFFICE"}))||[];
       const items=rows.map(r=>({id:String(r.id||r.return_id||r.order_id),orderId:r.order_id,person:r.driver_name,ref:r.order_no||"Return",party:r.party_name||r.customer_name||"",amount:num(r.total_return_amount||r.amount),when:r.created_at,
         lines:(r.items||[]).map(li=>li.sku+" · "+num(li.qty_cases||li.qty)+" "+(li.qty_cases!=null?"CS":(li.uom||""))+(li.reason?" · "+li.reason:"")),
         meta:[r.driver_name&&"Driver "+r.driver_name,r.vehicle_no,r.note].filter(Boolean),
         detail:{info:[["Driver",r.driver_name],["Vehicle",r.vehicle_no],["Note",r.note]],po:r.order_id,
           back:(r.items||[]).map(li=>({sku:li.sku,qty:num(li.qty_cases||li.qty),uom:li.qty_cases!=null?"CS":(li.uom||""),reason:li.reason}))},
         // Approve here = the same call as Approve on Driver Return Approval (lwb_review_driver_return).
         acts:[{t:"✓ Approve",kind:"ok",many:true,done:"Return approved.",doneNote:"Party outstanding is reduced by "+inr(r.total_return_amount||r.amount)+".",
                confirm:"Approve return of "+inr(r.total_return_amount||r.amount)+" for "+(r.party_name||r.customer_name||"")+" ("+(r.order_no||"")+")?\nThis amount will reduce the party's ERP outstanding.",
                run:c2=>rpc(c2,"lwb_review_driver_return",{p_return_id:r.id||r.return_id,p_action:"APPROVE",p_note:null})},
               {t:"Open",kind:"go",href:"driver-returns.html"+(r.order_id?"?order="+encodeURIComponent(r.order_id):"")}]}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    {key:"sreturn",icon:"↩",title:"Sales return approval",sub:"Return to approve",roles:["admin"],page:"sales-return.html",
     async load(c){
       const {data,error}=await c.from("sales_returns").select("id,order_id,return_no,return_date,total_amount,approval_status,created_at").ilike("approval_status","pending").order("created_at",{ascending:false}).limit(200);
       if(error)return null;
       const items=(data||[]).map(r=>({id:String(r.id),orderId:r.order_id,ref:r.return_no||"Return",party:"",amount:num(r.total_amount),when:r.created_at,lines:[],meta:[dmy(r.return_date)].filter(Boolean),
         detail:{info:[["Return no.",r.return_no],["Return date",dmy(r.return_date)]],po:r.order_id},
         // Approve here = the same update as Approve on Sales Return (only a return still pending).
         acts:[{t:"✓ Approve",kind:"ok",many:true,confirm:"Approve return "+(r.return_no||"")+"?",
                run:async c2=>{const {data:u,error:e2}=await c2.from("sales_returns").update({approval_status:"approved",status:"approved"}).eq("id",r.id).eq("approval_status","pending").select("id");
                  if(e2)throw Error(errText(e2));if(!(u&&u.length))throw Error("Return was not updated. Check approval status.")}},
               {t:"Open",kind:"go",href:"sales-return.html"}]}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    // Daily labour extra (Mohit, 26 Nov 2026): the cashier may give the Godown Manager at most the labour register;
    // more = this extra, approved by a Sales Head / Admin (not the one who asked). lwb_daily_labour_setup.sql.
    {key:"labour",icon:"👷",title:"Labour extra cash",sub:"More than labour list",roles:["admin","manager"],page:"labour.html",
     async load(c){
       const rows=((await rpc(c,"lwb_labour_extra_list"))||[]).filter(x=>x.can_decide);
       const items=rows.map(x=>({id:String(x.id),person:x.by,ref:"Labour "+dmy(x.day),party:x.gm,amount:num(x.amount),when:x.at,
         lines:[num(x.count)+" labour · list "+inr(x.total)+(num(x.extra_ok)?" · extra already "+inr(x.extra_ok):"")+" · given "+inr(x.paid)],
         meta:[x.plan?"Plan "+num(x.plan.count)+(x.plan.rate?" × ₹"+num(x.plan.rate):""):"No plan",x.reason,x.by&&"By "+x.by].filter(Boolean),
         field:{type:"number",label:"₹ extra",value:num(x.amount)},
         detail:{info:[["Godown Manager",x.gm],["Day",dmy(x.day)],["Labour",num(x.count)],["Labour list total",inr(x.total)],["Already given",inr(x.paid)],
           ["Extra asked",inr(x.amount)],["Why",x.reason],["Asked by",x.by]]},
         acts:[{t:"✓ Approve",kind:"ok",many:true,run:(c2,i,v)=>{const a=num(v)||num(x.amount);return rpc(c2,"lwb_labour_extra_decide",{p_id:x.id,p_ok:true,p_amount:a,p_note:null})}},
               {t:"✗ Reject",kind:"no",ask:"Why is the extra rejected?",run:(c2,i,f,why)=>rpc(c2,"lwb_labour_extra_decide",{p_id:x.id,p_ok:false,p_amount:null,p_note:why})},
               {t:"Open",kind:"go",href:"labour.html?day="+encodeURIComponent(x.day)}]}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    // Old-day / handed over cash payment change asked by Accounts (Mohit, 27 Nov 2026). lwb_receipt_past_edit_setup.sql.
    {key:"payedit",icon:"✏️",title:"Old cash payment change",sub:"Day already handed over",roles:["admin"],page:"accounts-books.html",
     async load(c){
       const rows=((await rpc(c,"lwb_receipt_edit_asks",{p_status:"WAITING",p_days:60}))||[]).filter(x=>x.can_decide);
       const adj=x=>x.adjust&&x.adjust.kind?"Cash difference "+(x.adjust.kind==="SHORT"?"Short ":"Extra ")+inr(x.adjust.from)+" → "+inr(x.adjust.to):"";
       const what=x=>x.action==="DELETE"?"Delete payment "+inr(x.total_old):"Cash "+inr(x.cash_old)+" → "+inr(x.cash_new)+(num(x.total_old)!==num(x.cash_old)||num(x.total_new)!==num(x.cash_new)?" · total "+inr(x.total_old)+" → "+inr(x.total_new):"");
       const items=rows.map(x=>({id:String(x.id),person:x.by,ref:"Paid on "+dmy(x.date_old),party:x.party,amount:num(x.cash_new)-num(x.cash_old),when:x.at,
         lines:[what(x),adj(x)].filter(Boolean),
         meta:[x.reason,x.by&&"By "+x.by,x.date_new&&x.date_new!==x.date_old?"New date "+dmy(x.date_new):""].filter(Boolean),
         detail:{info:[["Party",x.party],["Paid on",dmy(x.date_old)],["Change",what(x)],["Auto adjust",adj(x)||"None"],["Reason",x.reason],["Asked by",x.by]]},
         acts:[{t:"✓ Approve",kind:"ok",many:true,confirm:"Approve this change?\n\n"+x.party+" · "+dmy(x.date_old)+"\n"+what(x)+(adj(x)?"\n"+adj(x):""),
                run:c2=>rpc(c2,"lwb_receipt_edit_decide",{p_id:x.id,p_ok:true,p_note:null})},
               {t:"✗ Reject",kind:"no",ask:"Why is it rejected? (Accounts will see it)",run:(c2,i,f,why)=>rpc(c2,"lwb_receipt_edit_decide",{p_id:x.id,p_ok:false,p_note:why})},
               {t:"Open",kind:"go",href:"accounts-books.html"}]}));
       return {items,amount:sum(items,i=>i.amount)};
     }},
    {key:"party",icon:"👤",title:"New party check",sub:"Added by salesman",roles:["admin","manager"],page:"customer-master.html",
     async load(c,ctx){
       if(!ctx.bells)return null;
       const items=ctx.bells.filter(b=>b.notification_type==="PARTY_CREATED").map(n=>{
         const m=String(n.message||""),head=m.split(". ")[0].split(" · ");
         return {id:String(n.id),person:(m.match(/Added by ([^.]+?) from/)||[])[1]||"",ref:"Party",party:head[0]||"",amount:null,when:n.created_at,lines:[],
           meta:head.slice(1).concat(((m.match(/Added by ([^.]+?) from/)||[])[1]||"")?["By "+(m.match(/Added by ([^.]+?) from/)||[])[1]]:[]),
           detail:{info:head.slice(1).map((x,k)=>[k?"Detail":"Area / city",x]).concat([["Added by",(m.match(/Added by ([^.]+?) from/)||[])[1]||""],["Message",m]])},
           acts:[{t:"✓ Checked OK",kind:"ok",many:true,run:async c2=>{const {error}=await c2.from("erp_notifications").update({is_read:true}).eq("id",n.id).eq("user_id",ctx.uid);if(error)throw Error(errText(error))}},
                 {t:"Open Party Master",kind:"go",href:"customer-master.html"}]};
       });
       return {items};
     }},
    // Shop location saved by a salesman, waiting for a check (lwb_party_loc_confirm_setup.sql, Mohit 21 Dec 2026).
    // "Map & photo" opens the same popup as the login popup (party-loc-confirm.js).
    {key:"partyloc",icon:"📍",title:"Shop location check",sub:"Saved by a salesman at the shop",roles:["admin","manager"],page:"driver-trip.html",
     async load(c,ctx){
       const rows=await rpc(c,"lwb_party_loc_list",{});
       const items=(rows||[]).map(p=>({id:String(p.id),person:p.by||"",ref:"Location",party:p.party,amount:null,when:p.at,lines:[],
         meta:[p.area||p.city,p.landmark&&"Near "+p.landmark,p.by&&"By "+p.by,p.order_no].filter(Boolean),
         detail:{info:[["Party",p.party],["Area / city",p.area||p.city],["Landmark",p.landmark||"Not given"],["Saved by",p.by],["Saved at",p.at?dmy(p.at):""],
           ["GPS accuracy",p.acc!=null?Math.round(num(p.acc))+" m":""],["Shop photos",[p.shop_photo&&"Shop board",p.shop_photo2&&"Shop front"].filter(Boolean).join(" + ")||"None"]]},
         acts:[{t:"📍 Map & photo",kind:"view",open:()=>window.LWBPartyLoc&&LWBPartyLoc.open(p.id)},
               {t:"✓ Confirm",kind:"ok",many:true,confirm:"Confirm the location of "+p.party+"?\nIt is kept for every next trip.",
                run:c2=>rpc(c2,"lwb_party_loc_decide",{p_id:p.id,p_ok:true,p_note:null})},
               {t:"✗ Reject",kind:"no",ask:"Why is it rejected? The location, photos and landmark are removed; the salesman gets a task to save them again.",
                run:(c2,i,f,why)=>rpc(c2,"lwb_party_loc_decide",{p_id:p.id,p_ok:false,p_note:why})}]}));
       return {items};
     }}
  ];

  async function load(c,{uid,role}){
    role=String(role||"").toLowerCase();
    const list=SECTIONS.filter(s=>s.roles.includes(role));
    const ctx={uid,role,orders:new Map(),bells:null,pending:null};
    const [b,p]=await Promise.all([
      c.from("erp_notifications").select("id,order_id,title,message,notification_type,created_at").eq("user_id",uid).eq("is_read",false)
        .in("notification_type",["ORDER_RATE_CHECK","PARTY_CREATED"]).order("created_at",{ascending:false}).limit(300),
      c.from("orders").select("id,order_no,order_date,created_at,customer_name,sales_person,total_amount,status,transportation")
        .or("status.is.null,status.in.("+PO_PENDING.join(",")+")").order("order_date",{ascending:false}).limit(500)]);
    ctx.bells=b.error?null:(b.data||[]);
    ctx.pending=p.error?null:(p.data||[]);
    (ctx.pending||[]).forEach(o=>ctx.orders.set(o.id,o));
    const need=[...new Set((ctx.bells||[]).map(x=>x.order_id).filter(id=>id&&!ctx.orders.has(id)))];
    if(need.length){try{const r=await c.from("orders").select("id,order_no,customer_name,total_amount").in("id",need.slice(0,200));(r.data||[]).forEach(o=>ctx.orders.set(o.id,o))}catch(e){}}
    const res=await Promise.all(list.map(s=>s.load(c,ctx).then(r=>r,e=>({err:errText(e)}))));
    let out=list.map((s,i)=>res[i]&&!res[i].err?Object.assign({},s,res[i],{count:res[i].items.length}):null).filter(Boolean);
    // A PO waiting for the Admin rate OK is counted there, not again as a new PO.
    const rate=out.find(s=>s.key==="rate"),po=out.find(s=>s.key==="po");
    if(rate&&po){const ids=new Set(rate.items.map(i=>i.id));po.items=po.items.filter(i=>!ids.has(i.id));po.count=po.items.length;po.amount=sum(po.items,i=>i.amount)}
    try{await tag(c,out,ctx)}catch(e){}
    return out;
  }
  // Brand (company ids) and person of every item, for the Brand / By filters (Mohit, 7 Nov 2026).
  // Brand = companies of the PO's SKU lines (or the stock move's SKU); person = who brought / entered it.
  async function tag(c,secs,ctx){
    const all=secs.flatMap(s=>s.items);
    const ids=[...new Set(all.map(i=>i.orderId).filter(Boolean))];
    const miss=ids.filter(id=>!(ctx.orders.get(id)||{}).sales_person);
    for(let k=0;k<miss.length;k+=150){const r=await c.from("orders").select("id,order_no,customer_name,total_amount,sales_person").in("id",miss.slice(k,k+150));
      (r.data||[]).forEach(o=>ctx.orders.set(o.id,Object.assign({},ctx.orders.get(o.id)||{},o)))}
    all.forEach(i=>{if(!i.person&&i.orderId){const o=ctx.orders.get(i.orderId);if(o&&o.sales_person)i.person=o.sales_person}
      i.person=String(i.person||"").replace(/\s+/g," ").trim().toUpperCase()});
    if(!window.LWBBrand)return;
    const [ob,map]=await Promise.all([LWBBrand.orderBrands(c,ids),LWBBrand.skuMap(c)]);
    all.forEach(i=>{
      if(i.orderId)i.brands=[...(ob.get(i.orderId)||[])].map(String);
      else if(i.sku&&map){const b=map.get(LWBBrand.skuKey(i.sku));i.brands=b?[String(b)]:[]}
    });
  }
  // Same sections with only the items of brand b ("" = all) and person p ("" = all, "@manager" / "@sales" = a group).
  function filter(secs,{brand,person,group}){
    return secs.map(s=>{
      const items=s.items.filter(i=>(!brand||!i.brands||i.brands.includes(String(brand)))&&
        (!person||i.person===person)&&(!group||group.has(i.person)));
      const amount=sum(items,i=>i.amount);
      const groups=s.groups?(()=>{const g=new Map();items.forEach(i=>{const x=g.get(i.group)||{key:i.group,name:i.groupName,count:0,amount:0};x.count++;x.amount+=num(i.amount);g.set(i.group,x)});
        return [...g.values()].sort((a,b)=>(a.key==="")-(b.key==="")||b.amount-a.amount)})():s.groups;
      return Object.assign({},s,{items,count:items.length,amount,groups});
    });
  }
  const total=secs=>secs.reduce((t,s)=>t+s.count,0);

  // Order change popup (Mohit, 16 Nov 2026). r = lwb_bill_change_list row, po = lwb_bill_change_items (or null).
  // Every PO line is listed: what was given, what it is now, + / −, removed, added, SKU replaced, rate change.
  const qn=v=>num(v).toLocaleString("en-IN",{maximumFractionDigits:2});
  const sg=v=>(v>0?"+":v<0?"−":"")+qn(Math.abs(v));
  const when=v=>{try{return new Date(v).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})}catch(e){return dmy(v)}};
  function changeRows(r,po){
    const lines=(r.lines||[]).filter(l=>l&&l.kind),byId=new Map(),out=[];
    lines.forEach(l=>{if(l.item_id)byId.set(String(l.item_id),l)});
    const fromLine=l=>{
      const k=[].concat(l.kind).map(x=>String(x).toUpperCase());
      const q0=num(l.qty_old),q1=num(l.qty),r0=l.rate_old==null?num(l.rate):num(l.rate_old),r1=num(l.rate);
      const tags=[];
      if(k.includes("ADD"))tags.push(["add","Added"]);
      else if(k.includes("REMOVE"))tags.push(["rem","Removed"]);
      else{if(k.includes("SKU"))tags.push(["sku","Item changed"]);if(q1<q0)tags.push(["less","Less"]);if(q1>q0)tags.push(["more","Extra"])}
      if(!k.includes("ADD")&&r0!==r1)tags.push(["rate","Rate"]);
      return {sku:l.sku||l.sku_old||"",old:l.sku_old&&l.sku&&String(l.sku_old).toUpperCase()!==String(l.sku).toUpperCase()?l.sku_old:"",
        q0,q1,r0,r1,diff:l.diff!=null?num(l.diff):q1*r1-q0*r0,tags,changed:true};
    };
    if(po&&Array.isArray(po.items))po.items.forEach(it=>{
      const l=byId.get(String(it.item_id));
      if(l){out.push(fromLine(l));byId.delete(String(it.item_id));return}
      if(!(num(it.qty)>0))return;
      out.push({sku:it.sku_name,old:"",q0:num(it.qty),q1:num(it.qty),r0:num(it.rate),r1:num(it.rate),diff:0,tags:[],changed:false});
    });
    lines.forEach(l=>{if(!l.item_id||byId.has(String(l.item_id))){out.push(fromLine(l));if(l.item_id)byId.delete(String(l.item_id))}});
    return out;
  }
  // The asked change is already on the PO (Sales Head changed the PO directly): same rule as lwb_bill_change_on_po.
  function onPo(r,po){
    const lines=(r.lines||[]).filter(l=>l&&l.kind),up=v=>String(v||"").trim().toUpperCase();
    if(!po||!Array.isArray(po.items)||!lines.length)return false;
    return lines.every(l=>{
      const at=po.items.filter(it=>!l.item_id||String(it.item_id)===String(l.item_id));
      return num(l.qty)===0?!at.some(it=>num(it.qty)!==0):at.some(it=>up(it.sku_name)===up(l.sku)&&num(it.qty)===num(l.qty)&&num(it.rate)===num(l.rate));
    });
  }
  function changeView(r,po){
    const rows=changeRows(r,po),after=r.qty_col==="loaded_qty"||(po&&po.qty_col==="loaded_qty");
    const nChanged=rows.filter(x=>x.changed).length;
    const row=x=>{
      const dq=x.old?0:x.q1-x.q0;
      return '<tr class="'+(x.changed?"chg":"same")+'"><td class="it"><b>'+esc(x.sku)+'</b>'+
        (x.old?'<small class="was">was '+esc(x.old)+'</small>':"")+
        (x.r0!==x.r1?'<small class="rt">Rate ₹'+qn(x.r0)+' → ₹'+qn(x.r1)+'</small>':(x.changed?'<small>Rate ₹'+qn(x.r1)+'</small>':""))+
        (x.tags.length?'<span class="tg">'+x.tags.map(t=>'<i class="'+t[0]+'">'+esc(t[1])+'</i>').join("")+'</span>':"")+'</td>'+
        '<td class="n">'+(x.old||x.tags.some(t=>t[0]==="add")?(x.old?qn(x.q0):"—"):qn(x.q0))+'</td>'+
        '<td class="n'+(x.changed?" b":"")+'">'+(x.tags.some(t=>t[0]==="rem")?"0":qn(x.q1))+'</td>'+
        '<td class="n '+(dq<0?"neg":dq>0?"pos":"")+'">'+(dq?sg(dq):"")+'</td>'+
        '<td class="n '+(x.diff<0?"neg":x.diff>0?"pos":"")+'">'+(x.diff?sg(Math.round(x.diff)):"")+'</td></tr>';
    };
    // Goods back to / out of the godown (only after loading: lwb_bill_change_stock_setup.sql)
    const back=[],out=[];
    const same=onPo(r,po),bill=same&&po.bill&&po.bill.amount!=null?num(po.bill.amount):null;
    // Tally bill still at the old value: Approve brings it to the new value (same rule as lwb_bill_change_apply).
    const billOld=bill!=null&&Math.abs(bill-num(r.old_value))<=5&&Math.abs(bill-num(r.old_value))<=Math.abs(bill-num(r.new_value));
    if(after&&!same)rows.filter(x=>x.changed).forEach(x=>{
      if(x.old){if(x.q0)back.push(x.old+" · "+qn(x.q0)+" CS");if(x.q1)out.push(x.sku+" · "+qn(x.q1)+" CS");return}
      const d=x.q1-x.q0;if(d<0)back.push(x.sku+" · "+qn(-d)+" CS");if(d>0)out.push(x.sku+" · "+qn(d)+" CS");
    });
    const d=num(r.diff);
    const info=[["Sent by",(r.by||"—")+" · "+when(r.requested_at)],["Reason",r.reason],["Note",r.note],["Bill no.",r.bill_no],
      ["Qty counted",after?"Loaded qty (PO already loaded)":"Approved qty (before loading)"]].filter(x=>x[1]);
    return (same?'<div class="cv-same"><b>✓ Already on the PO.</b> Approve only closes this request: PO items and godown stock stay as they are.'+
        (bill==null?"":billOld?" The Tally bill changes from "+inr(bill)+" to "+inr(bill+d)+".":" Tally bill stays "+inr(bill)+".")+'</div>':"")+
      '<div class="cv-info">'+info.map(x=>'<div><span>'+esc(x[0])+'</span><b>'+esc(x[1])+'</b></div>').join("")+'</div>'+
      '<div class="cv-tot"><div><span>Before</span><b>'+inr(r.old_value)+'</b></div><div><span>After</span><b>'+inr(r.new_value)+'</b></div>'+
        '<div class="'+(d<0?"neg":"pos")+'"><span>Change</span><b>'+(d>0?"+":"")+inr(d)+'</b></div></div>'+
      '<div class="cv-h">Items · '+nChanged+' changed'+(rows.length>nChanged?" · "+(rows.length-nChanged)+" same":"")+'</div>'+
      '<table class="cv-t"><colgroup><col><col class="c"><col class="c"><col class="c"><col class="c2"></colgroup>'+
        '<thead><tr><th>Item</th><th class="n">Given</th><th class="n">Now</th><th class="n">+ / −</th><th class="n">₹ change</th></tr></thead>'+
        '<tbody>'+rows.map(row).join("")+'</tbody></table>'+
      (back.length||out.length?'<div class="cv-stock">'+(back.length?'<div>📦 <b>Back to godown:</b> '+esc(back.join(", "))+'</div>':"")+
        (out.length?'<div>🚚 <b>Out of godown:</b> '+esc(out.join(", "))+'</div>':"")+'</div>':"");
  }

  // Details popup of any approval (Mohit, 16 Nov 2026: "har approval me details chahiye").
  // po = {order, items} read from orders / order_items when the item has a PO, else null.
  function detailView(i,po){
    const d=i.detail||{},o=po&&po.order;
    const info=(d.info||[]).slice();
    if(o){[["PO date",dmy(o.order_date)],["Sales person",o.sales_person],["Transport",o.transportation],["Status",o.status],["Weight",o.total_weight?qn(o.total_weight)+" kg":""],["Priority",o.priority]]
      .forEach(([k,v])=>{if(v&&!info.some(x=>x[0]===k))info.push([k,v])})}
    const inf=info.filter(x=>x[1]!=null&&String(x[1]).trim()!=="");
    let h=inf.length?'<div class="cv-info">'+inf.map(x=>'<div><span>'+esc(x[0])+'</span><b>'+esc(x[1])+'</b></div>').join("")+'</div>':"";
    // Low rate: total ₹ lost against Min for the whole PO (Diff × Qty of the items below Min).
    let gap="";
    if(d.rows&&d.rows.some(r=>r.min!=null)){
      const loss=Math.round(d.rows.reduce((t,r)=>t+(r.flag?(r.min-r.rate)*r.qty:0),0));
      gap='<div class="neg"><span>Loss vs min</span><b>'+(loss?"−":"")+inr(loss)+'</b></div>';
    }
    if(i.amount!=null)h+='<div class="cv-tot one'+(gap?" g2":"")+'"><div><span>Amount</span><b>'+inr(i.amount)+'</b></div>'+(o&&o.total_amount!=null&&num(o.total_amount)!==num(i.amount)?'<div><span>PO total</span><b>'+inr(o.total_amount)+'</b></div>':"")+gap+'</div>';
    const why=d.whyList||(d.rows||(d.info&&d.info.length)?null:i.lines);
    if(d.why||why&&why.length)h+='<div class="cv-why">'+(d.why?'<b>'+esc(d.why)+'</b>':"")+(why&&why.length?'<ul>'+why.map(w=>'<li>'+esc(w)+'</li>').join("")+'</ul>':"")+'</div>';
    if(d.back&&d.back.length)h+='<div class="cv-h">Goods back from party</div><table class="cv-t"><colgroup><col><col class="c2"><col class="c3"></colgroup><thead><tr><th>Item</th><th class="n">Qty</th><th>Reason</th></tr></thead><tbody>'+
      d.back.map(b=>'<tr class="chg"><td class="it"><b>'+esc(b.sku)+'</b></td><td class="n b">'+qn(b.qty)+' '+esc(b.uom)+'</td><td>'+esc(b.reason||"")+'</td></tr>').join("")+'</tbody></table>';
    let rows=d.rows;
    if(!rows&&po&&po.items)rows=po.items.map(it=>{const q=it.approved_qty!=null?num(it.approved_qty):num(it.ordered_qty);const k=String(it.sku_name||"").trim().toUpperCase();
      return {sku:it.sku_name,qty:q,ordered:num(it.ordered_qty),loaded:it.loaded_qty==null?null:num(it.loaded_qty),rate:num(it.rate),wt:it.total_weight==null?null:num(it.total_weight),flag:(d.flags||[]).some(f=>f===k||k.startsWith(f))}});
    if(rows&&rows.length){
      const minCol=rows.some(r=>r.min!=null),landCol=minCol&&rows.some(r=>r.landing!=null),tq=rows.reduce((t,r)=>t+r.qty,0),ta=rows.reduce((t,r)=>t+r.qty*r.rate,0);
      // Low rate (Mohit, 17 Nov 2026): Qty · Rate · Min · Diff in their own columns, Diff highlighted. No extra lines under the item.
      const dcell=r=>{if(r.min==null)return '<td></td>';const df=r2(r.rate-r.min);return '<td class="n"><i class="dpill '+(df<0?"neg":df>0?"pos":"zero")+'">'+(df>0?"+":df<0?"−":"")+"₹"+qn(Math.abs(df))+'</i></td>'};
      h+='<div class="cv-h">PO items · '+rows.length+(rows.some(r=>r.flag)?' · '+rows.filter(r=>r.flag).length+' need your check':"")+'</div>'+
        '<table class="cv-t'+(minCol?" mincol":"")+'"><colgroup><col><col class="c"><col class="c">'+(minCol?'<col class="c">'+(landCol?'<col class="c">':"")+'<col class="c">':"")+'<col class="c2"></colgroup><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Rate</th>'+(minCol?'<th class="n">Min</th>'+(landCol?'<th class="n">Land<span class="lx">ing</span></th>':"")+'<th class="n">Diff</th>':"")+'<th class="n">Amount</th></tr></thead><tbody>'+
        rows.map(r=>'<tr class="'+(r.flag?"chg":"")+'"><td class="it"><b>'+esc(r.sku)+'</b>'+
          (r.loaded!=null&&r.loaded!==r.qty?'<small>Loaded '+qn(r.loaded)+'</small>':"")+(r.ordered&&r.ordered!==r.qty?'<small>Ordered '+qn(r.ordered)+'</small>':"")+
          (r.flag&&!minCol?'<span class="tg"><i class="less">Check</i></span>':"")+'</td>'+
          '<td class="n">'+qn(r.qty)+'</td><td class="n'+(r.flag?" neg":"")+'">₹'+qn(r.rate)+'</td>'+
          (minCol?'<td class="n">'+(r.min!=null?'<i class="rs">₹</i>'+qn(r.min):"")+'</td>'+(landCol?'<td class="n land">'+(r.landing!=null?'<i class="rs">₹</i>'+qn(r.landing):"")+'</td>':"")+dcell(r):"")+
          '<td class="n">'+qn(Math.round(r.qty*r.rate))+'</td></tr>').join("")+
        '</tbody><tfoot><tr><td>Total</td><td class="n">'+qn(tq)+'</td><td></td>'+(minCol?'<td></td><td></td>'+(landCol?'<td></td>':""):"")+'<td class="n">'+qn(Math.round(ta))+'</td></tr></tfoot></table>';
    }
    return h||'<div class="cv-note">No more details for this one.</div>';
  }
  async function poData(c,orderId){
    if(!orderId)return null;
    const [o,it]=await Promise.all([c.from("orders").select("*").eq("id",orderId).maybeSingle(),c.from("order_items").select("*").eq("order_id",orderId)]);
    if(o.error&&it.error)return null;
    // PO lines in SKU Master sequence (Mohit 6 Dec 2026); A-Z if sku-rank.js is not on the page.
    const rows=it.error?null:(window.LWBSkuRank?await LWBSkuRank.lines(c,it.data||[]):(it.data||[]).sort((a,b)=>String(a.sku_name).localeCompare(String(b.sku_name))));
    return {order:o.data||null,items:rows};
  }
  window.LWBApprovals={load,filter,total,changeView,detailView,poData,SECTIONS,esc,inr,short,dmy,errText};
})();
