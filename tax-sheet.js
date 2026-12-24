/* LUXURY WRIST BRAND ERP — Tax Invoice sheet in the Tally layout (A5), shared by tax-invoice.html (Luxury, no invoice no.)
   and viha.html (Viha Enterprise, with its own number: b.no). LWBTaxSheet.sheet(bill, seller) / calc(bill) / stateOf(state, gstin).
   Needs vendor/qrcode-generator for the UPI QR and tax-sheet.css. */
window.LWBTaxSheet=(function(){
const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num=v=>{const n=Number(String(v==null?"":v).replace(/[,₹\s]/g,""));return Number.isFinite(n)?n:0};
const r2=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const money=n=>Number(n||0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const tDate=iso=>{const m=String(iso||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?Number(m[3])+"-"+MON[m[2]-1]+"-"+m[1].slice(2):""};
/* ---------- state codes (GST) ---------- */
const STATES={"JAMMU AND KASHMIR":"01","HIMACHAL PRADESH":"02","PUNJAB":"03","CHANDIGARH":"04","UTTARAKHAND":"05","HARYANA":"06","DELHI":"07","RAJASTHAN":"08","UTTAR PRADESH":"09","BIHAR":"10","SIKKIM":"11","ARUNACHAL PRADESH":"12","NAGALAND":"13","MANIPUR":"14","MIZORAM":"15","TRIPURA":"16","MEGHALAYA":"17","ASSAM":"18","WEST BENGAL":"19","JHARKHAND":"20","ODISHA":"21","CHHATTISGARH":"22","MADHYA PRADESH":"23","GUJARAT":"24","DADRA AND NAGAR HAVELI AND DAMAN AND DIU":"26","MAHARASHTRA":"27","KARNATAKA":"29","GOA":"30","LAKSHADWEEP":"31","KERALA":"32","TAMIL NADU":"33","PUDUCHERRY":"34","ANDAMAN AND NICOBAR ISLANDS":"35","TELANGANA":"36","ANDHRA PRADESH":"37","LADAKH":"38"};
const NAMES=Object.fromEntries(Object.entries(STATES).map(([n,c])=>[c,n]));
const title=s=>String(s||"").toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase());
function stateOf(state,gstin){
  const g=String(gstin||"").trim().slice(0,2),k=String(state||"").trim().toUpperCase().replace(/&/g,"AND").replace(/\s+/g," ");
  const code=STATES[k]||(/^\d{2}$/.test(g)?g:"");
  return {name:state?title(state):code&&NAMES[code]?title(NAMES[code]):"",code};
}

/* ---------- amount in words (Indian: lakh, crore) ---------- */
const ONES=["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
const TENS=["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
function w99(n){return n<20?ONES[n]:TENS[Math.floor(n/10)]+(n%10?" "+ONES[n%10]:"")}
function w999(n){return (n>=100?ONES[Math.floor(n/100)]+" Hundred"+(n%100?" ":""):"")+(n%100?w99(n%100):"")}
function words(n){
  n=Math.floor(n);if(!n)return "Zero";
  const parts=[],cr=Math.floor(n/1e7),lk=Math.floor(n/1e5)%100,th=Math.floor(n/1e3)%100,rest=n%1000;
  if(cr)parts.push((cr>999?words(cr):w999(cr))+" Crore");if(lk)parts.push(w99(lk)+" Lakh");if(th)parts.push(w99(th)+" Thousand");if(rest)parts.push(w999(rest));
  return parts.join(" ");
}
function inr(v){const a=r2(v),p=Math.round((a-Math.floor(a))*100);return "INR "+words(a)+(p?" and "+w99(p)+" paise":"")}

/* ---------- tax maths (same as Tally: rate incl. tax -> taxable = amount / (1 + GST%)) ---------- */
function calc(b){
  const incl=b.incl!==false,inter=b.inter;
  const lines=b.lines.filter(l=>l.sku&&num(l.qty)>0).map(l=>{
    const qty=num(l.qty),rate=num(l.rate),g=num(l.gst),c=num(l.cess),amt=r2(qty*rate);
    const taxable=incl?amt/(1+(g+c)/100):amt;
    return {...l,qty,rate,gst:g,cess:c,amt,taxable}});
  const groups=new Map();
  for(const l of lines){const k=(l.hsn||"")+"|"+l.gst+"|"+l.cess,x=groups.get(k)||{hsn:l.hsn||"",gst:l.gst,cess:l.cess,amt:0,taxable:0};x.amt+=l.amt;x.taxable+=l.taxable;groups.set(k,x)}
  const hs=[...groups.values()].map(x=>{
    const taxable=r2(x.taxable),tax=incl?r2(x.amt-taxable):r2(taxable*(x.gst+x.cess)/100);
    const cess=x.gst+x.cess?r2(tax*x.cess/(x.gst+x.cess)):0,gst=r2(tax-cess),half=r2(gst/2);
    return {...x,taxable,tax,cess,igst:inter?gst:0,cgst:inter?0:half,sgst:inter?0:r2(gst-half)}});
  const S2=k=>r2(hs.reduce((a,x)=>a+x[k],0));
  const taxable=S2("taxable"),tax=S2("tax"),cess=S2("cess"),exact=r2(taxable+tax),grand=Math.round(exact),round=r2(grand-exact);
  return {lines,hs,taxable,tax,cess,cgst:S2("cgst"),sgst:S2("sgst"),igst:S2("igst"),qty:lines.reduce((a,l)=>a+l.qty,0),round,grand,incl,inter};
}

/* ---------- the sheet ---------- */
function qrSvg(text){
  if(!text||!window.qrcode)return "";
  try{const q=qrcode(0,"M");q.addData(text);q.make();return q.createSvgTag({cellSize:2,margin:0,scalable:true})}catch(e){return ""}
}
function partyHtml(p){
  const st=stateOf(p.state,p.gstin);
  return `<div class="nm">${esc(p.name||"")}</div>${p.address?`<div class="adr">${esc(p.address)}</div>`:""}
    ${p.gstin?`<div class="ln"><span>GSTIN</span><span>:</span><span>${esc(p.gstin)}</span></div>`:""}
    <div class="ln"><span>State</span><span>:</span><span>${esc(st.name)}${st.code?` (Code : ${Number(st.code)})`:""}</span></div>
    <div class="ln"><span>Mobile</span><span>:</span><span>${esc(p.mobile||"")}</span></div>`;
}
// item columns; the empty space under the items keeps the same column lines (as in Tally)
const COLW=[6,33,12,14,11,9,15],COLS="<colgroup>"+COLW.map(w=>`<col style="width:${w}%">`).join("")+"</colgroup>";
function sheet(b,s){
  const t=calc(b),q3=n=>Number(n).toLocaleString("en-IN",{minimumFractionDigits:4,maximumFractionDigits:4});
  const pc=n=>(Number.isInteger(n)?n:Number(n).toFixed(2))+" %";
  const upi=s.upi?`upi://pay?pa=${encodeURIComponent(s.upi)}&pn=${encodeURIComponent(s.ac_name||s.name||"")}&am=${t.grand.toFixed(2)}&cu=INR`:"";
  const qr=qrSvg(upi);
  const rows=t.lines.map((l,i)=>`<tr><td class="c">${i+1}</td><td>${esc(l.sku)}</td><td>${esc(l.hsn||"")}</td><td class="r">${q3(l.qty)} CS</td><td class="r">${money(l.rate)}</td><td class="r">${pc(l.gst+l.cess)}</td><td class="r">${money(l.amt)}</td></tr>`).join("");
  // rate without GST: Tally lists the tax ledgers under the items
  const taxRows=t.incl?"":(t.inter?[["IGST",t.igst]]:[["CGST",t.cgst],["SGST",t.sgst]]).concat(t.cess?[["Cess",t.cess]]:[]).map(([n,v])=>`<tr class="tx"><td></td><td class="r"><b>${n}</b></td><td></td><td></td><td></td><td></td><td class="r">${money(v)}</td></tr>`).join("");
  const roundRow=t.round?`<tr class="tx"><td></td><td class="r"><b>Round Off</b></td><td></td><td></td><td></td><td></td><td class="r">${t.round>0?"":"(-)"}${money(Math.abs(t.round))}</td></tr>`:"";
  const taxCols=t.inter?`<th colspan="2">IGST</th>`:`<th colspan="2">CGST</th><th colspan="2">SGST</th>`;
  const cessH=t.cess?`<th rowspan="2">Cess<br>Amount</th>`:"";
  const half=g=>pc(t.inter?g:g/2);
  const hsRows=t.hs.map(x=>`<tr><td>${esc(x.hsn)}</td><td>${money(x.taxable)}</td>${t.inter?`<td>${half(x.gst)}</td><td>${money(x.igst)}</td>`:`<td>${half(x.gst)}</td><td>${money(x.cgst)}</td><td>${half(x.gst)}</td><td>${money(x.sgst)}</td>`}${t.cess?`<td>${money(x.cess)}</td>`:""}<td>${money(x.tax)}</td></tr>`).join("");
  const hsTot=`<tr class="t"><td style="text-align:right">Total</td><td>${money(t.taxable)}</td>${t.inter?`<td></td><td>${money(t.igst)}</td>`:`<td></td><td>${money(t.cgst)}</td><td></td><td>${money(t.sgst)}</td>`}${t.cess?`<td>${money(t.cess)}</td>`:""}<td>${money(t.tax)}</td></tr>`;
  const ship=b.same?b.bill:b.ship;
  const line1=[s.udyam?"Udyam Reg. No. : "+s.udyam:"",s.fssai?"FSSAI Lic. No. : "+s.fssai:""].filter(Boolean).join("  |  ");
  const line2=[s.contact?"Contact : "+s.contact:"",s.email?"E-Mail : "+s.email:""].filter(Boolean).join("   ");
  return `<div class="sheet">
    <div class="top"><span></span><span class="t">TAX INVOICE</span><span class="cp">(${esc(b.copy||"ORIGINAL FOR RECIPIENT")})</span></div>
    <div class="frame">
      ${b.no?"":`<svg class="cross" viewBox="0 0 20 20" aria-hidden="true"><line x1="0" y1="12" x2="12" y2="0"/><line x1="0" y1="17" x2="17" y2="0"/></svg>`}
      <div class="co"><h1>${esc(s.name||"")}</h1>${line1?`<div>${esc(line1)}</div>`:""}${s.address?`<div style="white-space:pre-line">${esc(s.address)}</div>`:""}${line2?`<div>${esc(line2)}</div>`:""}
        <div class="g">${s.gstin?`<span>GSTIN : ${esc(s.gstin)}</span>`:""}${s.pan?`<span>PAN No.: ${esc(s.pan)}</span>`:""}</div></div>
      <div class="ref"><div>${b.no?`<span class="k">Invoice No.</span><span>:</span><b>${esc(b.no)}</b>`:""}</div><div><span class="k">Invoice Date</span><span>:</span><b>${esc(tDate(b.date))}</b></div></div>
      <div class="ad"><div><div class="h">Billed To</div>${partyHtml(b.bill)}</div><div><div class="h">Shipped To</div>${partyHtml(ship)}</div></div>
      <div class="items"><table class="it">${COLS}
        <thead><tr><th>Sl.<br>No.</th><th>Description of Goods</th><th>HSN Code</th><th class="c">Qty</th><th class="c">${t.incl?"Rate Incl.<br>Tax":"Rate"}</th><th class="c">GST %</th><th class="c">${t.incl?"Total Amount":"Amount"}</th></tr></thead>
        <tbody>${rows}${taxRows}${roundRow}</tbody></table>
        <div class="fill"></div>
        <table class="it">${COLS}<tfoot><tr><td></td><td class="r">Total</td><td></td><td class="r">${q3(t.qty)} CS</td><td></td><td></td><td class="r">${money(t.grand)}</td></tr></tfoot></table></div>
      <div class="words"><div class="w"><small>Amount Chargeable (in words)</small><b>${esc(inr(t.grand))}</b></div><div class="gt"><span>Grand Total</span><span>${money(t.grand)}</span></div></div>
      <table class="hs"><thead><tr><th rowspan="2">HSN/SAC</th><th rowspan="2">Taxable<br>Value</th>${taxCols}${cessH}<th rowspan="2">Total<br>Tax Amount</th></tr>
        <tr>${t.inter?"<th>Rate</th><th>Amount</th>":"<th>Rate</th><th>Amount</th><th>Rate</th><th>Amount</th>"}</tr></thead><tbody>${hsRows}${hsTot}</tbody></table>
      <div class="tw">Tax Amount (in words) : <b>${esc(inr(t.tax))}</b></div>
      <div class="bt">
        <div class="bk"><b>Bank Details</b>
          <div class="ln"><span>Bank Name</span><span>:</span><span>${esc(s.bank_name||"")}</span></div>
          <div class="ln"><span>A/c Name</span><span>:</span><span>${esc(s.ac_name||"")}</span></div>
          <div class="ln"><span>A/c No.</span><span>:</span><span>${esc(s.ac_no||"")}</span></div>
          <div class="ln"><span>IFSC Code</span><span>:</span><span>${esc(s.ifsc||"")}</span></div></div>
        <div class="qr">${qr?"Scan and Pay"+qr:""}</div>
        <div class="sg"><b>For ${esc(s.name||"")}</b><span>Authorised Signatory</span></div>
      </div>
      <div class="dc"><b>Declaration</b>${esc(s.declaration||"")}</div>
    </div>
    <div class="ft">${s.jurisdiction?"SUBJECT TO "+esc(String(s.jurisdiction).toUpperCase())+" JURISDICTION  |  ":""}This is a Computer Generated Document</div>
  </div>`;
}
return {calc,sheet,stateOf,inr};
})();
