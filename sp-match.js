/* LUXURY WRIST BRAND ERP — Sheet & Pallet: company statement (ILS) against our ledger, line by line.
 * One rule for Sheet & Pallet > Company Match and Reconciliation (moved out of sheet-pallet.html, 23 Dec 2026).
 * LWBSpMatch.run({upl, stmt, settings, rows, bills, remarks}) -> {none:true} or {items, q, balances ...}
 *   rows = lwb_sp_entries from the ledger start date; remarks = Map(item_key -> lwb_sp_stmt_remarks row).
 */
(function(){
  "use strict";
  const num=v=>Number(v||0).toLocaleString("en-IN");
  const dmy=(d,sep="/")=>d?d.slice(8,10)+sep+d.slice(5,7)+sep+d.slice(0,4):"";
  const key=v=>String(v||"").trim().toUpperCase().replace(/\s+/g," ");
  const OPENING="OPENING BALANCE";
  const isParty=t=>t==="PARTY_OUT"||t==="PARTY_IN";
  const addDays=(d,n)=>{const x=new Date(d+"T00:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
  const dayGap=(a,b)=>Math.round((new Date(a+"T00:00:00Z")-new Date(b+"T00:00:00Z"))/864e5);
  const dig=v=>String(v||"").replace(/\D/g,"").replace(/^0+/,"");
  const vno=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  const sgn=n=>(n>0?"+":"")+num(n);
  function run({upl,stmt,settings,rows,bills,remarks}){
    if(!upl||!stmt.length)return {none:true,flags:new Map(),q:0};
    const from=upl.from_date,to=upl.to_date,start=settings.start_date||from;
    const lines=stmt.filter(l=>l.line_date>=from&&l.line_date<=to);
    const last=lines.reduce((m,l)=>l.line_date>m?l.line_date:m,from);
    const groups=new Map(),receipts=[];
    for(const l of lines){
      const P=(l.leap||0)+(l.chep||0)+(l.own||0);
      if(/receipt|return/i.test(l.entry_type)){receipts.push({date:l.line_date,veh:vno(l.vehicle_no),inv:l.inv_no||"",doc:l.ref_doc||"",p:-P,s:-(l.sheets||0),leap:-(l.leap||0),own:-(l.own||0),chep:-(l.chep||0)});continue}
      const k=dig(l.inv_no)||("D"+(l.ref_doc||l.id));
      if(!groups.has(k))groups.set(k,{date:l.line_date,veh:vno(l.vehicle_no),inv:l.inv_no||"",doc:l.ref_doc||"",p:0,s:0,leap:0,own:0,chep:0,rev:false});
      const g=groups.get(k);g.p+=P;g.s+=(l.sheets||0);g.leap+=(l.leap||0);g.own+=(l.own||0);g.chep+=(l.chep||0);
      if(/rev/i.test(l.entry_type))g.rev=true;if(l.line_date<g.date)g.date=l.line_date;
    }
    const ours=rows.filter(r=>!isParty(r.entry_type)&&r.ref_no!==OPENING&&r.entry_date>=start&&r.entry_date<=addDays(to,0));
    const ins=ours.filter(r=>r.entry_type==="COMPANY_IN"),outs=ours.filter(r=>r.entry_type==="COMPANY_OUT");
    const used=new Set(),flags=new Map(),items=[];
    const billOf=inv=>{const d=dig(inv);return d?bills.find(b=>dig(b.invoice_no)===d):null};
    const add=(arr)=>arr.reduce((a,r)=>[a[0]+r.pallets,a[1]+r.sheets],[0,0]);
    for(const g of [...groups.values()].sort((a,b)=>a.date.localeCompare(b.date))){
      const d=dig(g.inv);let m=d?ins.filter(r=>!used.has(r.id)&&dig(r.ref_no)===d):[],how="inv";
      if(!m.length&&g.veh){const c=ins.filter(r=>!used.has(r.id)&&vno(r.vehicle_no)===g.veh&&Math.abs(dayGap(r.entry_date,g.date))<=4).sort((a,b)=>Math.abs(dayGap(a.entry_date,g.date))-Math.abs(dayGap(b.entry_date,g.date)));if(c.length){m=[c[0]];how="veh"}}
      m.forEach(r=>used.add(r.id));
      const o=add(m),bill=billOf(g.inv)||(m[0]&&billOf(m[0].ref_no))||null,dp=o[0]-g.p,ds=o[1]-g.s;
      let st;
      if(!m.length)st={c:"bad",t:bill?"Query · pallets not entered on purchase bill":"Query · purchase bill not entered"};
      else if(dp||ds)st={c:"bad",t:"Query · difference "+(dp?sgn(dp)+" P ":"")+(ds?sgn(ds)+" S":"")};
      else st={c:"ok",t:"✓ Match"};
      if(m.length&&how==="veh")st.x="Invoice no. on our entry: "+(m[0].ref_no||"blank");
      const it={key:"IN:"+(dig(g.inv)||g.doc),kind:"in",date:g.date,inv:g.inv,veh:g.veh,co:[g.p,g.s],coTxt:"Leap "+num(g.leap)+(g.own?" · Own "+num(g.own):"")+(g.chep?" · Chep "+num(g.chep):"")+(g.rev?" · has reversal":""),
        our:m.length?o:null,ourTxt:m.length?m.map(r=>dmy(r.entry_date)+(r.ref_no?" · "+r.ref_no:"")).join(", "):(bill?"Bill "+bill.invoice_no+" · "+dmy(bill.received_date):"No entry"),st,ids:m.map(r=>r.id)};
      items.push(it);m.forEach(r=>flags.set(r.id,st));
    }
    for(const r of ins.filter(r=>!used.has(r.id))){
      const st=r.entry_date>last?{c:"warn",t:"After statement date"}:{c:"bad",t:"Query · not in company statement"};
      items.push({key:"INE:"+r.id,kind:"in",date:r.entry_date,inv:r.ref_no||"",veh:vno(r.vehicle_no),co:null,coTxt:"Not in statement",our:[r.pallets,r.sheets],ourTxt:dmy(r.entry_date)+(r.note?" · "+r.note:""),st,ids:[r.id]});flags.set(r.id,st);
    }
    const usedO=new Set();
    for(const c of receipts.sort((a,b)=>a.date.localeCompare(b.date))){
      const cand=outs.filter(r=>!usedO.has(r.id)&&dayGap(c.date,r.entry_date)>=-2&&dayGap(c.date,r.entry_date)<=15);
      const m=cand.find(r=>c.veh&&vno(r.vehicle_no)===c.veh)||cand.find(r=>r.pallets===c.p&&r.sheets===c.s)||null;
      if(m)usedO.add(m.id);
      const dp=m?m.pallets-c.p:0,ds=m?m.sheets-c.s:0;
      const st=!m?{c:"bad",t:"Query · return not in our ledger"}:(dp||ds)?{c:"bad",t:"Query · company got "+(dp?num(c.p)+" P ":"")+(ds?num(c.s)+" S":"")+" (we sent "+num(m.pallets)+" P · "+num(m.sheets)+" S)"}:{c:"ok",t:"✓ Match"};
      items.push({key:"OUT:"+(c.doc||c.date+c.veh),kind:"out",date:c.date,inv:c.doc,veh:c.veh,co:[c.p,c.s],coTxt:"Receipt · Leap "+num(c.leap)+(c.own?" · Own "+num(c.own):""),our:m?[m.pallets,m.sheets]:null,ourTxt:m?dmy(m.entry_date)+(m.vehicle_no?" · "+m.vehicle_no:""):"No return entry",st,ids:m?[m.id]:[]});
      if(m)flags.set(m.id,st);
    }
    for(const r of outs.filter(r=>!usedO.has(r.id))){
      const st=dayGap(last,r.entry_date)<=10?{c:"warn",t:"Company receipt pending"}:{c:"bad",t:"Query · company has not shown this return"};
      items.push({key:"OUTE:"+r.id,kind:"out",date:r.entry_date,inv:r.ref_no||"",veh:vno(r.vehicle_no),co:null,coTxt:"Not in statement",our:[r.pallets,r.sheets],ourTxt:dmy(r.entry_date)+(r.vehicle_no?" · "+r.vehicle_no:""),st,ids:[r.id]});flags.set(r.id,st);
    }
    // Purchase bills of the same supplier(s) that the company statement does not show
    const sup=new Set(items.filter(i=>i.kind==="in"&&i.co).map(i=>{const b=bills.find(b=>dig(b.invoice_no)===dig(i.inv));return b?key(b.supplier_name):""}).filter(Boolean));
    const shown=new Set(items.map(i=>dig(i.inv)).filter(Boolean));ins.forEach(r=>shown.add(dig(r.ref_no)));
    for(const b of bills.filter(b=>sup.has(key(b.supplier_name))&&b.received_date>=start&&b.received_date<=last&&!shown.has(dig(b.invoice_no))))
      items.push({key:"BILL:"+(dig(b.invoice_no)||b.id),kind:"in",date:b.received_date,inv:b.invoice_no,veh:vno(b.vehicle_no),co:null,coTxt:"Not in statement",our:null,ourTxt:"Purchase bill · no pallets entered",st:{c:"warn",t:"Bill not in company statement"},ids:[]});
    items.sort((a,b)=>a.date.localeCompare(b.date)||a.kind.localeCompare(b.kind));
    for(const it of items){const rm=remarks.get(it.key);if(rm&&rm.status==="CLOSED"&&it.st.c!=="ok"){it.st={c:"ok",t:"✓ Closed",was:it.st.t};it.ids.forEach(id=>flags.set(id,it.st))}}
    // Balances: company = statement; ours = this ledger from the start date (opening row + in − out)
    const op=upl.opening||{},cl=upl.closing||{};
    const coOpen=[(+op.leap||0)+(+op.chep||0)+(+op.own||0),+op.sheets||0];
    const coIn=[...groups.values()].reduce((a,g)=>[a[0]+g.p,a[1]+g.s],[0,0]),coOut=receipts.reduce((a,c)=>[a[0]+c.p,a[1]+c.s],[0,0]);
    const coBal=[coOpen[0]+coIn[0]-coOut[0],coOpen[1]+coIn[1]-coOut[1]];
    const ourOpen=add(rows.filter(r=>r.entry_type==="COMPANY_IN"&&r.ref_no===OPENING&&r.entry_date<=from)),ourIn=add(ins),ourOut=add(outs);
    const ourBal=[ourOpen[0]+ourIn[0]-ourOut[0],ourOpen[1]+ourIn[1]-ourOut[1]];
    const q=items.filter(i=>i.st.c==="bad").length;
    return {from,to,last,items,flags,q,coOpen,coIn,coOut,coBal,coClose:[(+cl.leap||0)+(+cl.chep||0)+(+cl.own||0),+cl.sheets||0],ourOpen,ourIn,ourOut,ourBal,op,startOk:settings.start_date===from};
  }
  window.LWBSpMatch={run};
})();
