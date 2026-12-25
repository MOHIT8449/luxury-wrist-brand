/* LUXURY WRIST BRAND ERP: paper print of Ledger & Outstanding (Mohit, 25 Dec 2026).
   LWBBooksPrint.table(cols, items) -> table html with S.No., column names on top and a total at the end
     cols: {h, v(x) value, html(x) cell, n:number, sum:true} + print only: ph = heading on paper, pv(x) = cell on paper,
           pt(total) = total cell
   LWBBooksPrint.clean(html) -> cell / table html without the screen controls (call button, filters, phone-only lines)
   LWBBooksPrint.doc({title, sub, note, body, printed}) -> the full A4 page: heading row again on every page, page numbers */
(function(){
  if(window.LWBBooksPrint)return;
  const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const rs=v=>(v<0?"−":"")+"₹"+Math.abs(Math.round(Number(v)||0)).toLocaleString("en-IN");
  const OFF="button,input,select,script,.dl-cb,.lwb-cf-grid,.ab-ph,.ab-cfph";
  function clean(html){
    const t=document.createElement("template");t.innerHTML=html;
    // a column heading is itself a filter button: keep its name, drop the button and its ▾
    t.content.querySelectorAll("th").forEach(th=>{const i=th.querySelector(".lwb-cf-lab i");if(i)i.remove();const x=th.textContent.replace(/[▾▲▼]/g,"").trim();th.textContent=x});
    t.content.querySelectorAll(OFF).forEach(e=>e.remove());
    return t.innerHTML;
  }
  function table(cols,items){
    const c=x=>x.n?' class="n"':"",
      // a date, bill no. or PO stays on one line; only names and long lists of bill numbers wrap
      cw=(k,x)=>k.n?' class="n"':/^\S{1,14}$/.test(String(k.v(x)))?' class="w"':"",
      cell=(k,x)=>k.pv?k.pv(x):k.html?clean(k.html(x)):esc(k.v(x));
    const tot=cols.some(k=>k.sum)?'<tr class="tot"><td></td>'+cols.map((k,i)=>{
      const s=k.sum?items.reduce((a,x)=>a+(Number(k.v(x))||0),0):0;
      return "<td"+c(k)+">"+(k.sum?(k.pt?k.pt(s):rs(s)):i===0?"Total":"")+"</td>"}).join("")+"</tr>":"";
    return '<table><thead><tr><th class="s">S.No.</th>'+cols.map(k=>"<th"+c(k)+">"+esc(k.ph||k.h)+"</th>").join("")+"</tr></thead><tbody>"+
      items.map((x,i)=>'<tr><td class="s">'+(i+1)+"</td>"+cols.map(k=>"<td"+cw(k,x)+">"+cell(k,x)+"</td>").join("")+"</tr>").join("")+tot+"</tbody></table>";
  }
  const CSS=`@page{size:A4;margin:10mm 9mm 13mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font:9px Arial,sans-serif;color:#556}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:11.5px/1.3 Arial,sans-serif;color:#142841;margin:0}
header{border-bottom:2px solid #102947;padding:0 0 6px;margin:0 0 8px}
h1{font-size:17px;margin:0;letter-spacing:.02em}h2{font-size:13px;margin:3px 0 0}header p{margin:3px 0 0;color:#556;font-size:11px}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tfoot{display:table-row-group}tr{break-inside:avoid}
th,td{border:1px solid #b9c2ce;padding:4px 6px;text-align:left;vertical-align:middle;overflow-wrap:break-word}
th{background:#102947;color:#fff;font-size:11px;white-space:nowrap}
tbody tr:nth-child(even) td{background:#f5f7fa}
.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.w{white-space:nowrap}.s{text-align:center;width:42px;white-space:nowrap}th.n{text-align:right}
td small{display:block;color:#556;font-size:10px}
tbody tr.tot td,tfoot td{font-weight:700;background:#e4eaf2;border-top:2px solid #102947}
i{font-style:normal;font-size:10px;margin-left:2px}
.ab-due,.ab-dr,.ab-d3,.ab-d4{color:#b3122b}.ab-adv{color:#13824a}.ab-d2{color:#9a5b00}
.ab-vt{font-weight:700;margin-right:6px}.ab-mode{margin-left:4px;font-size:10px;color:#556}
.ab-sum{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}.ab-sum div{flex:1;border:1px solid #b9c2ce;padding:4px 7px}.ab-sum small{display:block;color:#556;font-size:10px;white-space:nowrap}.ab-sum b{white-space:nowrap}
footer{margin:7px 0 0;color:#556;font-size:10px}
@media screen{html{background:#e8ecf1}body{background:#fff;width:210mm;max-width:100%;min-height:297mm;margin:12px auto;padding:10mm 9mm;box-shadow:0 2px 14px rgba(0,0,0,.18)}}`;
  const doc=o=>'<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=830"><title>'+esc(o.title)+"</title><style>"+CSS+"</style></head><body><header><h1>LUXURY WRIST BRAND</h1><h2>"+esc(o.title)+"</h2>"+(o.sub?"<p>"+esc(o.sub)+"</p>":"")+"</header>"+o.body+"<footer>"+(o.note?esc(o.note)+" ":"")+"Printed "+esc(o.printed)+"</footer></body></html>";
  window.LWBBooksPrint={clean,table,doc};
})();
