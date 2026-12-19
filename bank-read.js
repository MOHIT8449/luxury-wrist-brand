/* LWB ERP — read a bank statement file (Excel / CSV) in the browser. Every bank has its own columns:
   the header row and the Date / Narration / Ref / Withdrawal / Deposit (or Amount + Dr/Cr) / Balance
   columns are found by themselves. Used by Bank Statement and Approvals > Bank payment check.
   Needs excel-io.js (LWBExcel.lib loads SheetJS). */
(function(){
  'use strict';
  const r2=n=>Math.round((Number(n)||0)*100)/100;
  const key=s=>String(s||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  const F=[
    {k:"date",t:"Date",req:1,syn:["TXNDATE","TRANSACTIONDATE","TRANDATE","TRANSDATE","DATE","POSTDATE","POSTINGDATE","TXNPOSTEDDATE","BOOKINGDATE","VALUEDATE","VALUEDT"]},
    {k:"narration",t:"Narration",syn:["NARRATION","DESCRIPTION","PARTICULARS","TRANSACTIONREMARKS","TRANSACTIONDESCRIPTION","TRANSACTIONDETAILS","TRANSACTIONPARTICULARS","REMARKS","DETAILS"]},
    {k:"ref",t:"Ref / Cheque no.",syn:["CHQREFNO","CHQREFNUMBER","REFNOCHEQUENO","CHEQUENO","CHEQUENUMBER","CHQNO","CHQNUMBER","REFNO","REFERENCENO","REFERENCENUMBER","REFERENCE","UTRNO","UTR","CHEQUEREFNO","TRANSACTIONID","TRANID"]},
    {k:"debit",t:"Withdrawal / Debit",syn:["WITHDRAWALAMT","WITHDRAWALAMOUNT","WITHDRAWALAMOUNTINR","WITHDRAWAL","WITHDRAWALS","WITHDRAWALDR","DEBIT","DEBITAMOUNT","DEBITINR","DR","DRAMOUNT"]},
    {k:"credit",t:"Deposit / Credit",syn:["DEPOSITAMT","DEPOSITAMOUNT","DEPOSITAMOUNTINR","DEPOSIT","DEPOSITS","DEPOSITCR","CREDIT","CREDITAMOUNT","CREDITINR","CR","CRAMOUNT"]},
    {k:"amount",t:"Amount (one column)",syn:["AMOUNT","TRANSACTIONAMOUNT","TXNAMOUNT","AMOUNTINR","AMT"]},
    {k:"type",t:"Dr / Cr column",syn:["DRCR","CRDR","DEBITCREDIT","TYPE","TRANSACTIONTYPE","TXNTYPE"]},
    {k:"balance",t:"Balance",syn:["BALANCE","CLOSINGBALANCE","BALANCEINR","AVAILABLEBALANCE","RUNNINGBALANCE","BAL","BALANCEAMT"]}];
  function detect(aoa){
    let best=null;
    for(let r=0;r<Math.min(aoa.length,60);r++){
      const row=aoa[r]||[],map={},used=new Set();
      for(const f of F){let hit=-1,rank=99;
        row.forEach((v,c)=>{if(used.has(c))return;const h=key(v);if(!h||h.length>40)return;
          const i=f.syn.indexOf(h);if(i>=0&&i<rank){hit=c;rank=i}
          else if(rank===99&&hit<0&&f.syn.some(s=>s.length>=5&&h.startsWith(s)))hit=c});
        if(hit>=0){map[f.k]=hit;used.add(hit)}}
      const ok=map.date!=null&&((map.debit!=null&&map.credit!=null)||map.amount!=null);
      const score=Object.keys(map).length+(ok?10:0);
      if(!best||score>best.score)best={row:r,map,score,ok};
    }
    return best;
  }
  const MON={JAN:1,FEB:2,MAR:3,APR:4,MAY:5,JUN:6,JUL:7,AUG:8,SEP:9,OCT:10,NOV:11,DEC:12};
  function toDate(v){
    if(v==null||v==="")return "";
    const iso=(y,m,d)=>{y=Number(y);if(y<100)y+=2000;const s=y+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0"),x=new Date(s+"T12:00:00Z");return isNaN(x)||x.toISOString().slice(0,10)!==s?"":s};
    if(v instanceof Date){if(isNaN(v))return "";const x=new Date(v.getTime()+12*36e5);return iso(x.getFullYear(),x.getMonth()+1,x.getDate())}
    if(typeof v==="number"){if(v<20000||v>80000)return "";const x=new Date(Math.round((v-25569)*864e5));return iso(x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate())}
    const s=String(v).trim();let m;
    if((m=s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/)))return iso(m[1],m[2],m[3]);
    if((m=s.match(/^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{2,4})\b/)))return iso(m[3],m[2],m[1]);
    if((m=s.match(/^(\d{1,2})[-\/ ]?([A-Za-z]{3})[A-Za-z]*[-\/ ,]*(\d{2,4})\b/))&&MON[m[2].toUpperCase()])return iso(m[3],MON[m[2].toUpperCase()],m[1]);
    return "";
  }
  function toAmt(v){
    if(v==null||v==="")return {n:0,s:""};
    if(typeof v==="number")return {n:v,s:""};
    let s=String(v).trim().toUpperCase(),side="";
    if(/\bCR\.?$/.test(s))side="C";else if(/\bDR\.?$/.test(s))side="D";
    const neg=/^\(.*\)$/.test(s)||/^-/.test(s)||/-$/.test(s);
    const n=Number(s.replace(/[^0-9.]/g,""));
    return {n:isFinite(n)?(neg?-n:n):0,s:side};
  }
  function build(aoa,det){
    const m=det.map,rows=[];let bad=0;
    for(let r=det.row+1;r<aoa.length;r++){
      const a=aoa[r]||[],g=k=>m[k]==null?"":a[m[k]];
      const d=toDate(g("date"));
      const narr=String(g("narration")||"").replace(/\s+/g," ").trim();
      if(!d){ // a long narration may go on in the next row without a date
        if(narr&&rows.length&&!toAmt(g("debit")).n&&!toAmt(g("credit")).n&&!toAmt(g("amount")).n&&!/^(TOTAL|OPENING|CLOSING|BALANCE)/i.test(narr))rows[rows.length-1].narration=(rows[rows.length-1].narration+" "+narr).slice(0,500);
        continue}
      let debit=0,credit=0;
      if(m.debit!=null||m.credit!=null){const x=toAmt(g("debit")),y=toAmt(g("credit"));debit=Math.abs(x.n);credit=Math.abs(y.n)}
      if(!debit&&!credit&&m.amount!=null){const x=toAmt(g("amount")),t=key(g("type"));
        const side=/^(D|DR|DEBIT|W)/.test(t)?"D":/^(C|CR|CREDIT)/.test(t)?"C":x.s||(x.n<0?"D":"C");
        if(side==="D")debit=Math.abs(x.n);else credit=Math.abs(x.n)}
      if(debit&&credit){if(debit>credit){debit-=credit;credit=0}else{credit-=debit;debit=0}}
      if(!debit&&!credit){bad++;continue}
      const bal=m.balance!=null?toAmt(g("balance")):null;
      rows.push({date:d,narration:narr,ref:String(g("ref")||"").trim().replace(/^0+$/,"")||"",debit:r2(debit),credit:r2(credit),balance:bal&&String(g("balance")).trim()!==""?r2(bal.s==="D"?-Math.abs(bal.n):bal.n):null});
    }
    return {rows,bad};
  }
  async function readFile(f){
    await LWBExcel.lib();
    const book=XLSX.read(await f.arrayBuffer(),{cellDates:true,raw:false,dateNF:"dd/mm/yyyy"});
    let pick=null;
    for(const name of book.SheetNames){const aoa=XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:"",raw:true});
      const det=detect(aoa);if(det&&(!pick||det.score>pick.det.score))pick={aoa,det}}
    if(!pick)throw Error("This file is empty.");
    return pick;
  }
  // One call: file -> {rows, bad, det, aoa, ok}. rows = [{date, narration, ref, debit, credit, balance}]
  async function read(f,saved){
    const {aoa,det}=await readFile(f);
    if(saved&&!det.ok&&saved.sig===key((aoa[saved.row]||[]).join("|")))Object.assign(det,{row:saved.row,map:saved.map,ok:true});
    const ok=det.map.date!=null&&((det.map.debit!=null||det.map.credit!=null)||det.map.amount!=null);
    const b=ok?build(aoa,det):{rows:[],bad:0};
    return {aoa,det,ok,rows:b.rows,bad:b.bad};
  }
  const sig=(aoa,det)=>({row:det.row,map:det.map,sig:key((aoa[det.row]||[]).join("|"))});
  window.LWBBankRead={F,detect,toDate,toAmt,build,readFile,read,sig,key};
})();
