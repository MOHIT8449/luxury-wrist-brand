/* LUXURY WRIST BRAND ERP — Akhand Anand Bank RTGS / NEFT form (rtgs-form.js).
 *
 * Mohit (21 Dec 2026): the bank's paper form, redrawn so it prints filled on plain A4.
 * The fixed details (our account, the party's account) are saved once; each time only the
 * amount, cheque number and date are entered.
 *
 *   LWBRtgs.words(12345.5)   -> "Rupees Twelve Thousand Three Hundred Forty Five and Fifty Paise Only"
 *   LWBRtgs.inr(12345.5)     -> "12,345.50"
 *   LWBRtgs.sheet(fixed, pay)-> HTML of one A4 form (class rf-sheet); print CSS is in rtgs-form.css.
 *       fixed: {branch, acc_name, acc_no, phone, ben_name, ben_acc, ben_ifsc, ben_branch, ben_bank, ben_addr}
 *       pay:   {mode:"RTGS"|"NEFT", amount, charges, cheque, date:"YYYY-MM-DD"}
 *              amount may be blank; cheque may be its first 4 digits; date "YYYY-MM" = day left blank.
 *              What is blank here stays empty on the paper, to be written by hand (Mohit, 24 Dec 2026).
 */
(function(){
  'use strict';
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ONES=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const TENS=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const two=n=>n<20?ONES[n]:TENS[Math.floor(n/10)]+(n%10?' '+ONES[n%10]:'');
  const three=n=>(n>=100?ONES[Math.floor(n/100)]+' Hundred'+(n%100?' ':''):'')+(n%100?two(n%100):'');
  // Indian system: crore, lakh, thousand, hundred.
  function intWords(n){
    if(n===0)return 'Zero';
    const out=[];
    const cr=Math.floor(n/1e7);n%=1e7;
    if(cr)out.push((cr>=1000?intWords(cr):three(cr))+' Crore');
    const lk=Math.floor(n/1e5);n%=1e5;if(lk)out.push(two(lk)+' Lakh');
    const th=Math.floor(n/1e3);n%=1e3;if(th)out.push(two(th)+' Thousand');
    if(n)out.push(three(n));
    return out.join(' ');
  }
  function words(v){
    const a=Math.round(Number(v)*100);if(!isFinite(a)||a<=0)return '';
    const r=Math.floor(a/100),p=a%100;
    return 'Rupees '+(r?intWords(r):'Zero')+(p?' and '+two(p)+' Paise':'')+' Only';
  }
  function inr(v){const n=Number(v);if(!isFinite(n)||v===''||v==null)return '';
    return n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}
  // Boxes of the paper form: one character per box.
  function boxes(val,count,cls){
    const s=String(val==null?'':val).replace(/\s+/g,'').toUpperCase();let h='';
    for(let i=0;i<count;i++)h+='<i>'+(s[i]==='_'?'':esc(s[i]||''))+'</i>';   // _ = empty box
    return '<span class="rf-box'+(cls?' '+cls:'')+'">'+h+'</span>';
  }
  const tick=on=>'<span class="rf-tick">'+(on?'✓':'')+'</span>';
  const line=(v,cls)=>'<span class="rf-line'+(cls?' '+cls:'')+'">'+esc(v||'')+'</span>';
  const ddmmyyyy=d=>{const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(d||'');return m?(m[3]||'__')+m[2]+m[1]:''};
  const dshow=d=>{const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(d||'');return m?(m[3]||'--')+'/'+m[2]+'/'+m[1]:''};

  function sheet(f,p){
    f=f||{};p=p||{};
    const amt=Number(p.amount)||0,chg=p.charges===''||p.charges==null?null:Number(p.charges)||0;
    const total=amt?amt+(chg||0):0,rt=p.mode!=='NEFT',ne=p.mode==='NEFT';
    const row=(label,val)=>'<div class="rf-row"><b class="rf-l">'+label+'</b>'+val+'</div>';
    return '<div class="rf-sheet"><div class="rf-frame">'+
      '<div class="rf-head"><img src="assets/akhand-anand-bank-logo.png" alt=""><div>'+
        '<div class="rf-bank">Akhand Anand Co-operative Bank Ltd.</div>'+
        '<p><b>Admin Office :</b> 2nd &amp; 3rd Floor, Mahavir Shopping Center, Amroli Road, Katargam, Surat.</p>'+
        '<p><b>Regd. Office :</b> Near Anath Balashram, Katargam Main Road, Surat-4</p>'+
        '<p><b>Email :</b> rtgs@aacbl.in</p></div></div>'+
      '<div class="rf-title">RTGS/NEFT FORM</div>'+
      '<div class="rf-top"><span class="rf-br">BR. '+line(f.branch,'w60')+'</span><span class="rf-date">Date : '+boxes(ddmmyyyy(p.date),8,'date')+'</span></div>'+
      '<div class="rf-top rf-mode"><span>RTGS '+tick(rt)+'</span><span>NEFT '+tick(ne)+'</span><span class="rf-utr"><b>UTR NO. :</b><span class="rf-utrbox"></span></span></div>'+
      '<div class="rf-body">'+
      '<div class="rf-sec">Details of Applicant (Remitter)</div>'+
      row('Account Name :-',line(f.acc_name,'grow'))+
      row('Account No. :-',boxes(f.acc_no,14))+
      row('Cheque No. :-',boxes(p.cheque,6))+
      row('Phone No. :-',boxes(String(f.phone||'').replace(/\D/g,'').slice(-10),10))+
      '<div class="rf-sec u">Beneficiary details</div>'+
      '<div class="rf-ben">'+
      row('Beneficiary Account Name :-',line(f.ben_name,'grow'))+
      row('Beneficiary Account No. :-',boxes(f.ben_acc,17))+
      row('Beneficiary IFSC Code :-',boxes(f.ben_ifsc,11))+
      row('Beneficiary Branch :-',line(f.ben_branch,'w90'))+
      row('Beneficiary Bank :-',line(f.ben_bank,'w90'))+
      row('Beneficiary Address :-',line(f.ben_addr,'grow sm'))+
      '<div class="rf-amts"><div>'+
        row('RTGS/NEFT Amount :-',line(amt?inr(amt):'','w54 amt'))+
        row('Bank Chg. :-',line(chg!=null?inr(chg):'','w54 amt'))+
        row('Total Amount :-',line(total?inr(total):'','w54 amt'))+
      '</div><div class="rf-note"><b>NOTE :</b> Remit the amount as per above details by RTGS/NEFT, by debiting my/our account for the amount of remittance plus your charges. We agree to abide by the terms &amp; conditions for transfer</div></div>'+
      row('Amount in words :-',line(total?words(total):'','grow sm wrap'))+
      '</div></div>'+
      '<div class="rf-signs"><span>Applicant Signature with stamp</span><span>Branch Signature with stamp</span></div>'+
      '<div class="rf-cut"><span>✂</span><span>✂</span></div>'+
      '<div class="rf-slip">'+
        '<p><b>Received your RTGS</b> '+tick(rt)+' <b>NEFT</b> '+tick(ne)+' <b>request for an amount of</b> '+line(total?inr(total):'','w34 amt')+' <b>against Cheque No.</b> '+line(p.cheque,'w22')+'</p>'+
        '<p><b>to be remitted to Account Number</b> '+line(f.ben_acc,'w52')+' <b>of</b> '+line(f.ben_bank,'w46')+' <b>Bank with</b></p>'+
        '<p><b>IFS Code</b> '+line(f.ben_ifsc,'w46')+' <b>in the name of</b> '+line(f.ben_name,'grow')+'</p>'+
        '<p><b>Account No.</b> '+line(f.acc_no,'w60')+' <b>Customer will be guided by the terms and conditions as prescribed in the request form and AKHAND ANAND CO.OP BANK LTD. will have no liability for any consequences arising out of incorrect details provided by the customer in the above request form.</b></p>'+
        '<div class="rf-slipend"><span>Date - '+boxes(ddmmyyyy(p.date),8,'date')+'</span><span class="rf-bs">Branch Signature with stamp</span></div>'+
      '</div>'+
    '</div></div>';
  }
  window.LWBRtgs={words,inr,sheet,dshow,esc};
})();
