// Same self-contained editor for ERP and standalone A4 printouts. No network requests.
window.LWBPrintTemplate=String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Luxury Wrist Brand | Print Formats</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eff3f8;color:#102947;font:15px/1.4 Arial,sans-serif}
main{max-width:1360px;margin:0 auto;display:grid;grid-template-columns:minmax(308px,395px) minmax(0,1fr);gap:22px;padding:20px}
aside{align-self:start;padding:18px;background:white;border:1px solid #d9e0ec;border-radius:12px}
h1{font-size:21px;margin:0 0 10px}label{display:block;font-size:13px;font-weight:600;margin-top:9px}
input,textarea,select,button{font:inherit;padding:9px 10px;border:1px solid #c6d1df;border-radius:6px;width:100%;color:#102947;background:white;min-width:0}
input,textarea,select{display:block;max-width:100%;margin-top:4px;font-size:16px;font-weight:400}
textarea{resize:vertical}button{cursor:pointer;font-weight:700;min-height:43px}button:hover{border-color:#ff6a13}
#go{background:#102947;color:white}button:focus-visible,input:focus,textarea:focus,select:focus{outline:2px solid #ff6a13}
.pair,.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.actions{margin:15px 0 8px;grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
small{display:block;color:#52647b;margin:5px 0;font-size:13px}
#status{font-weight:bold;margin:0 0 9px}#stage{min-width:0}
#pages{width:210mm;transform-origin:top left}
article{width:210mm;height:296mm;background:white;position:relative;display:flex;flex-direction:column;padding:15mm 17mm 12mm;font:11.5pt/1.52 Arial,sans-serif;color:#16293e;box-shadow:0 4px 20px #10294715;margin-bottom:5mm;break-after:page;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact}
article:last-child{break-after:auto;margin:0}
article:before{content:'';position:absolute;inset:0;background:center/46% auto no-repeat var(--mark);opacity:.036;pointer-events:none}
header,footer{display:flex;align-items:center;gap:3mm;flex:none;color:#102947}
header{padding-bottom:6mm;border-bottom:1.4pt solid #ff6a13;margin-bottom:7mm}
article img{aspect-ratio:624/212}header img{width:36mm}header b{font:800 13pt/1 Arial;border-left:1px solid #ff6a13;padding-left:3mm}
header span{margin-left:auto;letter-spacing:.7pt;font-size:8pt;font-weight:700}
footer{border-top:1pt solid #ff6a13;padding-top:3mm;font-size:9pt;justify-content:space-between;line-height:1.65}
footer span{white-space:nowrap;font-weight:bold}
.body{flex:1;min-height:0;position:relative;white-space:pre-wrap;padding-bottom:2mm}
.dep{display:flex;justify-content:space-between;gap:4mm;margin:0 0 6mm}.sub{font-weight:bold;color:#102947;border-left:2pt solid #ff6a13;padding:1mm 0 1mm 3mm;margin:5mm 0}
.signature{padding-top:10mm;font-weight:bold}.meta{color:#445674;font-size:10pt}
.biz{align-self:center;width:90mm;height:54mm;display:flex;flex-direction:column;align-items:center;justify-content:center;border:.25mm dashed #c7ced5;background:white}
.biz img{width:38mm}.biz b{font-size:13pt;letter-spacing:.2pt;margin-top:3mm}.biz span{font-size:7pt;letter-spacing:1.1pt;color:#b84300;font-weight:bold;margin-top:1.5mm}
.biz.back{align-items:flex-start;position:relative;padding:5mm;line-height:1.55;font-size:8.5pt;white-space:pre-wrap}
.biz.back img{position:absolute;right:5mm;top:5mm;width:17mm}
.biz.back b{margin:0;font-size:12pt;line-height:1.2;max-width:59mm}
.biz.back div{margin-top:3mm;border-top:1pt solid #ff6a13;padding-top:2mm;width:100%}
.business{padding-top:24mm;gap:10mm}.business:before{display:none}
[hidden]{display:none!important}
@media(max-width:780px){main{padding:10px;display:block}aside{padding:14px}#stage{margin-top:16px}}
@page{size:A4 portrait;margin:0}
@media print{aside,#status{display:none!important}body,main,#stage,#viewport,#pages{display:block!important;overflow:visible!important;width:auto!important;height:auto!important;transform:none!important;margin:0!important;padding:0!important;background:#fff}article{margin:0;box-shadow:none}}
</style></head>
<body><main><aside>
<h1>Print Formats</h1>
<form id="fields" autocomplete="off">
<label>Format<select id="mode"><option value="letter">A4 letter</option><option value="blank">Blank letterhead</option><option value="card">Visiting card</option><option value="pallet">Pallet &amp; sheet return · Manual</option></select></label>
<div id="textFields">
<div class="pair"><label>Date<input type="date" id="day"></label><label>Reference<input id="ref" maxlength="50"></label></div>
<label>To / Address<textarea id="to" rows="2" maxlength="500"></textarea></label>
<div id="pallet" hidden><small>Print only. For a ledger entry, use Sheet &amp; Pallet → Return Letter.</small>
<div class="pair"><label>Pallets<input type="number" min="0" max="9999999" id="pallets"></label><label>Sheets<input type="number" min="0" max="9999999" id="sheets"></label></div>
<label>Distributor code<input id="code" maxlength="60"></label>
<label>Transporter<input id="transport" maxlength="90"></label>
<div class="pair"><label>Vehicle no.<input id="vehicle" maxlength="24"></label><label>Driver mobile<input id="mobile" maxlength="20" type="tel"></label></div>
<label>LR no.<input id="lr" maxlength="40"></label></div>
<label id="subField">Subject<input id="subject" maxlength="180"></label>
<label>Description / Letter text<textarea id="bodyText" rows="6" placeholder="Type or paste your letter here…"></textarea></label>
<label>Signatory<input id="sign" value="Authorised Signatory" maxlength="85"></label>
</div>
<div id="cardFields" hidden><label>Name<input id="name" value="Mohit Vaghela" maxlength="32"></label><label>Designation<input id="role" value="Proprietor" maxlength="35"></label><label>Phone<input id="phone" value="+91 92743 82694" maxlength="24"></label><small>Both sides print on one A4 proof. The dashed lines mark the 90 × 54 mm trim size.</small></div>
<div class="actions"><button type="button" id="go">Print / Save PDF</button><button type="reset">Reset</button></div></form>
<small>Choose A4 portrait, actual size (100%), margins none and headers/footers off. Save as PDF to keep a copy. Entries stay on this screen only.</small>
</aside>
<section id="stage"><div id="status" aria-live="polite"></div><div id="viewport"><div id="pages"></div></div></section>
</main>
<script>
'use strict';
const mark='data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2MjQiIGhlaWdodD0iMjEyIiB2aWV3Qm94PSIwIDAgNjI0IDIxMiIgcm9sZT0iaW1nIiBhcmlhLWxhYmVsPSJMdXh1cnkgV3Jpc3QgQnJhbmQiPjxwYXRoIGZpbGw9IiMxMDI5NDciIGZpbGwtcnVsZT0iZXZlbm9kZCIgZD0iTTQ4IDI5SDEwMUw2NiAxNThIMTg4TDIwMyAyMDVIMFogTTQ5MiAyOUg1NzRDNjIzIDI5IDYzNSA5MCA2MDEgMTE0QzY0MiAxNDEgNjE5IDIwNSA1NjkgMjA1SDM3OEw0NDYgOThINTYwQzU3NSA5OCA1ODAgNzEgNTYwIDcxSDQ2NVogTTQ3MCAxNDBMNDUzIDE2N0g1NjFDNTc4IDE2NyA1NzggMTQwIDU2MSAxNDBaIi8+PHBhdGggZmlsbD0iI0IyNjMzNiIgZD0iTTE1NSAyOUgyMTNMMjM5IDExMEwzMjUgMjZMMzU1IDExNkw0NDQgMEg0OTlMMzU5IDIwNUgzMzRMMzAxIDExNEwyMTcgMjEyWiIvPjwvc3ZnPg==';
const $=id=>document.getElementById(id), value=id=>$(id).value.trim(), pages=$('pages');
document.body.style.setProperty('--mark','url("'+mark+'")');
const office='402, Unitech Business Hub, Yogi Chowk, Surat, Gujarat 395010';
function today(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(t=>p.find(q=>q.type===t).value).join('-')}
$('day').defaultValue=today();
function add(parent,tag,cls,text){const node=document.createElement(tag);node.className=cls||'';if(text!=null)node.textContent=text;parent.append(node);return node}
function logo(parent){const im=add(parent,'img');im.src=mark;im.alt='LWB';im.width=624;im.height=212;im.style.height='auto'}
function paper(){
 const sheet=add(pages,'article'),h=add(sheet,'header');logo(h);
 add(h,'b','','LUXURY\nWRIST BRAND').style.whiteSpace='pre';
 add(h,'span','','DISTRIBUTOR & SUPER STOCKIST');
 const area=add(sheet,'div','body'),f=add(sheet,'footer');
 add(f,'div','',office+'\n+91 92743 82694     /     luxurywristbrand.com').style.whiteSpace='pre-line';
 add(f,'span');return area
}
function scale(){
 const z=Math.min(1,$('stage').clientWidth/pages.offsetWidth);
 pages.style.transform='scale('+z+')';$('viewport').style.height=Math.ceil(pages.offsetHeight*z)+'px';
 $('viewport').style.overflow='hidden';
}
function card(){
 const page=add(pages,'article','business'),front=add(page,'div','biz');logo(front);add(front,'b','','LUXURY WRIST BRAND');add(front,'span','','DISTRIBUTOR & SUPER STOCKIST');
 const back=add(page,'div','biz back');logo(back);add(back,'b','',value('name'));add(back,'section','',value('role'));add(back,'div','',[value('phone'),'luxurywristbrand.com','402, Unitech Business Hub, Yogi Chowk','Surat, Gujarat 395010'].filter(Boolean).join('\n'));
}
function render(){
 const mode=value('mode'),pal=mode==='pallet',biz=mode==='card',blank=mode==='blank';
 $('textFields').hidden=biz||blank;$('cardFields').hidden=!biz;$('pallet').hidden=!pal;$('subField').hidden=pal;
 pages.replaceChildren();
 if(biz)card();else{
 let area=paper();
 if(!blank){
 const dep=add(area,'div','dep meta');add(dep,'div','',value('ref')?'Ref. '+value('ref'):'');add(dep,'div','',value('day')?value('day').split('-').reverse().join('/'):'');
 if(value('to'))add(area,'div','','To,\n'+value('to'));
 const sub=pal?'Return of pallets and sheets':value('subject');
 if(sub)add(area,'div','sub','Subject: '+sub);
 if(pal)add(area,'div','','Dear Sir/Madam,\n\nPlease acknowledge receipt of the following return.\n\n'+[['Distributor code','code'],['Pallets','pallets'],['Sheets','sheets'],['Transporter','transport'],['Vehicle no.','vehicle'],['Driver mobile','mobile'],['LR no.','lr']].map(([k,id])=>k+'     '+(value(id)||(['pallets','sheets'].includes(id)?'0':'—'))).join('\n')+'\n\n');
 const overflow=()=>area.scrollHeight>area.clientHeight;
 let text=value('bodyText');
 if(text&&!sub)text='\n'+text;
 const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
 while(text){
 const block=add(area,'div','',text.slice(0,12000));
 if(!overflow()&&text.length<=12000)break;
 let low=0,high=Math.min(text.length,12000);
 while(low<high){const mid=Math.ceil((low+high)/2);block.textContent=text.slice(0,mid);if(overflow())high=mid-1;else low=mid}
 let cut=low,stop=Math.max(text.lastIndexOf(' ',low-1),text.lastIndexOf('\n',low-1));
 if(stop>=0&&stop>=low-160&&stop<low)cut=stop+1;
 else if(low&&graphemes)cut=graphemes.segment(text).containing(low)?.index??low;
 else if(low&&/[\uD800-\uDBFF]/.test(text[low-1]))cut--;
 if(!cut&&area.childElementCount===1)cut=low||1;
 block.textContent=text.slice(0,cut);text=text.slice(cut);area=paper();
 }
 if(value('sign')||pal){
 const sig=add(area,'div','signature','For Luxury Wrist Brand\n\n'+value('sign')+(pal?'                 Driver signature ______________':''));
 if(overflow()){sig.remove();area=paper();area.append(sig)}
 }
 }}
 const count=pages.childElementCount;
 pages.querySelectorAll('footer span').forEach((s,i)=>s.textContent=count>1?(i+1)+' / '+count:'SURAT    /    EST. 2018');
 const bad=[...pages.querySelectorAll('.body,.biz')].some(e=>e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1);
 $('go').disabled=bad;$('status').textContent=bad?'Please shorten the overflowing field before printing.':'Print preview · A4 · '+count+(count===1?' page':' pages');scale()
}
let editing='letter';
const drafts={};
$('mode').addEventListener('input',()=>{
 const next=value('mode');
 if(!['letter','pallet'].includes(next)||next===editing)return;
 const shared=['day','ref','to','bodyText','sign'];
 drafts[editing]=Object.fromEntries(shared.map(id=>[id,$(id).value]));
 for(const id of shared)$(id).value=drafts[next]?.[id]??$(id).defaultValue;
 editing=next;
});
$('fields').oninput=render;$('fields').onsubmit=e=>e.preventDefault();
$('fields').onreset=e=>{if(!confirm('Clear this draft?'))e.preventDefault();else{editing='letter';delete drafts.letter;delete drafts.pallet;requestAnimationFrame(render)}};
$('go').onclick=()=>{render();if($('go').disabled)return;if(value('mode')==='pallet'&&(document.querySelector('#pallet input:invalid')||!(+$('pallets').value||+$('sheets').value))){alert('Enter a positive whole quantity for pallets or sheets.');return}window.focus();window.print()};
window.addEventListener('resize',scale);window.addEventListener('beforeprint',render);
document.fonts.ready.then(render);render();
</script></body></html>
`;
