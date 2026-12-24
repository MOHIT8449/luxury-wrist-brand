/* LUXURY WRIST BRAND ERP — report table as an A4 PDF / A4 print (Mohit, 24 Dec 2026). Used by reports.html.
   LWBReportPdf.bytes(model) -> PDF bytes, .download(model,file), .print(model).
   model = {title, sub, info, kpis:[[label,value,small]], cols:[{t,n,wide}], rows:[{sun,c:[cell]}], foot:[[cell]], note}
   cell = {t:text, s:small second line, k:"red"|"green"|"blue"|"amber"|"mut"|"", b:bold}
   Portrait when the columns fit, else landscape. The heading row repeats on every page. */
(function(root){
  "use strict";
  const LIB={pdf:"/vendor/pdf-lib-1.17.1.min.js",kit:"/vendor/fontkit-1.1.1.umd.min.js",reg:"/assets/fonts/roboto-400.ttf",bold:"/assets/fonts/roboto-700.ttf"};
  const HEX={red:"#c62828",green:"#13824a",blue:"#1d4f91",amber:"#9a5b00",mut:"#6b7785"},INK="#1b2f4b",NAVY="#102947";
  const A4=[595.28,841.89],M=26;
  const script=src=>new Promise((ok,bad)=>{const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=()=>bad(Error("Could not load the PDF tool. Check internet."));document.head.appendChild(s)});
  let libs=null;
  function load(){
    if(!libs)libs=(async()=>{
      if(!root.PDFLib)await script(LIB.pdf);if(!root.fontkit)await script(LIB.kit);
      const f=await Promise.all([LIB.reg,LIB.bold].map(async u=>{const r=await fetch(u);if(!r.ok)throw Error("Could not load the PDF letters. Check internet.");return new Uint8Array(await r.arrayBuffer())}));
      return {PDFLib:root.PDFLib,fontkit:root.fontkit,fonts:f};
    })().catch(e=>{libs=null;throw e});
    return libs;
  }
  const clean=s=>String(s==null?"":s).replace(/\s+/g," ").trim();

  // A report that needs a little more than one page is made a bit smaller, so a month stays on one A4 sheet.
  async function bytes(m,given){
    const libs=given||await load();let doc=await build(m,libs,9);
    if(doc.getPageCount()===2)for(const cap of [8.5,8,7.5,7]){const d=await build(m,libs,cap);if(d.getPageCount()===1){doc=d;break}}
    return doc.save();
  }
  async function build(m,libs,cap){
    const {PDFLib,fontkit,fonts}=libs,{PDFDocument,rgb}=PDFLib;
    const doc=await PDFDocument.create();doc.registerFontkit(fontkit);doc.setTitle(clean(m.title));
    const reg=await doc.embedFont(fonts[0],{subset:true}),bold=await doc.embedFont(fonts[1],{subset:true});
    const col=h=>rgb(parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255);
    const memo=new Map(),wide=(t,b,sz)=>{const k=(b?"b":"r")+t;let w=memo.get(k);if(w==null)memo.set(k,w=(b?bold:reg).widthOfTextAtSize(t,100)/100);return w*sz};
    const wrap=(t,b,sz,w,max)=>{
      const out=[];let line="";
      for(let word of clean(t).split(" ")){
        while(wide(word,b,sz)>w&&word.length>1){let n=word.length-1;while(n>1&&wide(word.slice(0,n),b,sz)>w)n--;if(line){out.push(line);line=""}out.push(word.slice(0,n));word=word.slice(n)}
        const next=line?line+" "+word:word;if(line&&wide(next,b,sz)>w){out.push(line);line=word}else line=next;
      }
      if(line||!out.length)out.push(line);
      if(max&&out.length>max){out.length=max;let l=out[max-1];while(l&&wide(l+"…",b,sz)>w)l=l.slice(0,-1);out[max-1]=l+"…"}
      return out;
    };
    // ---- column widths: natural size, text columns share what is left and wrap
    const C=m.cols,all=m.rows.map(r=>r.c).concat(m.foot),PX=4;
    const natural=sz=>C.map((c,i)=>{let w=wide(clean(c.t).toUpperCase(),true,sz*.86);for(const r of all){const x=r[i];if(!x||(i===0&&m.foot.includes(r)))continue;w=Math.max(w,wide(clean(x.t),true,sz),x.s?wide(clean(x.s),false,sz*.84):0)}return w+2*PX});
    function fit(W,sz){
      const nat=natural(sz),flex=C.map((c,i)=>!c.n&&i>0||!!c.wide),low=nat.map((w,i)=>flex[i]?Math.min(w,Math.max(60,wide(clean(C[i].t).toUpperCase(),true,sz*.86)+2*PX)):w);
      const need=low.reduce((a,b)=>a+b,0);if(need>W)return null;
      let left=W-need;const want=nat.map((w,i)=>w-low[i]),sum=want.reduce((a,b)=>a+b,0);
      const ws=low.map((w,i)=>w+(sum?want[i]*Math.min(1,left/sum):0));left=W-ws.reduce((a,b)=>a+b,0);
      return ws.map(w=>w+left/ws.length);
    }
    let size,sz,ws=null;
    for(const [s,land] of [[9,0],[8.5,0],[8,0],[7.5,0],[9,1],[8.5,1],[8,1],[7.5,1],[7,1],[6.5,1],[6,1],[5.5,1],[5,1]]){if(s>cap)continue;size=land?[A4[1],A4[0]]:A4;sz=s;ws=fit(size[0]-2*M,s);if(ws)break}
    if(!ws){const W=size[0]-2*M,n=natural(sz),t=n.reduce((a,b)=>a+b,0);ws=n.map(w=>w*W/t)}
    const [PW,PH]=size,W=PW-2*M,X=[M];ws.forEach((w,i)=>X.push(X[i]+w));
    const LH=sz*1.28,SH=sz*1.08,PY=3;
    let pg,y;const pages=[];
    const text=(t,x,yy,s,b,h)=>pg.drawText(t,{x,y:yy,size:s,font:b?bold:reg,color:col(h)});
    const box=(x,yy,w,h,f)=>pg.drawRectangle({x,y:yy,width:w,height:h,color:col(f)});
    const line=(yy,c,t)=>pg.drawLine({start:{x:M,y:yy},end:{x:M+W,y:yy},thickness:t||.5,color:col(c)});
    const at=(i,t,b,s)=>C[i].n?X[i+1]-PX-wide(t,b,s):X[i]+PX;
    function newPage(first){
      pg=doc.addPage([PW,PH]);pages.push(pg);y=PH-M;
      box(M,y-24,W,24,NAVY);text("LUXURY WRIST BRAND",M+8,y-16,10,true,"#ffffff");
      const t=clean(m.title);text(t,M+W-8-wide(t,true,10),y-16,10,true,"#ffffff");y-=24;
      if(first){
        y-=14;text(clean(m.sub),M,y,10,true,INK);
        if(m.info)for(const l of wrap(m.info,false,8.5,W,4)){y-=12;text(l,M,y,8.5,false,HEX.mut)}
        y-=8;
        if(m.kpis&&m.kpis.length){const n=m.kpis.length,g=6,w=(W-g*(n-1))/n;
          m.kpis.forEach((k,i)=>{const x=M+i*(w+g);pg.drawRectangle({x,y:y-36,width:w,height:36,borderColor:col("#d5dbe2"),borderWidth:.7});
            text(wrap(k[0],true,6.5,w-10,1)[0].toUpperCase(),x+5,y-10,6.5,true,HEX.mut);let s=12;while(s>7&&wide(clean(k[1]),true,s)>w-10)s-=.5;text(clean(k[1]),x+5,y-23,s,true,INK);if(k[2])text(wrap(k[2],false,6.5,w-10,1)[0],x+5,y-32,6.5,false,HEX.mut)});
          y-=44}
      }else y-=8;
      const hs=sz*.86,h=hs+9;box(M,y-h,W,h,"#e4eaf2");
      C.forEach((c,i)=>{const t=wrap(clean(c.t).toUpperCase(),true,hs,ws[i]-2*PX,1)[0];text(t,at(i,t,true,hs),y-h+4.5,hs,true,INK)});y-=h;
    }
    function row(cells,bg,isFoot){
      const L=cells.map((c,i)=>{if(!c)return null;const b=!!c.b||isFoot;
        const over=isFoot&&i===0;return {b,lines:over?[clean(c.t)]:wrap(c.t,b,sz,ws[i]-2*PX),small:c.s?wrap(c.s,false,sz*.84,ws[i]-2*PX):[],c}});
      const h=Math.max(...L.map(l=>l?l.lines.length*LH+l.small.length*SH:0),LH)+2*PY;
      if(y-h<M+16)newPage(false);
      if(bg)box(M,y-h,W,h,bg);
      L.forEach((l,i)=>{if(!l)return;let yy=y-PY-sz*.95;
        for(const t of l.lines){if(t)text(t,at(i,t,l.b,sz),yy,sz,l.b,HEX[l.c.k]||INK);yy-=LH}
        for(const t of l.small){text(t,at(i,t,false,sz*.84),yy+sz*.12,sz*.84,false,HEX.mut);yy-=SH}});
      y-=h;line(y,"#dfe4ea");
    }
    newPage(true);
    if(!m.rows.length)row([{t:"Nothing in these dates / filters."}],"",true);
    for(const r of m.rows)row(r.c,r.sun?"#eef1f4":"");
    if(m.foot.length){line(y,NAVY,1);for(const f of m.foot)row(f,"#f2f5f9",true)}
    if(m.note){const ls=wrap(m.note,false,7.5,W);if(y-ls.length*10-6<M+14)newPage(false);y-=4;for(const l of ls){y-=10;text(l,M,y,7.5,false,HEX.mut)}}
    pages.forEach((p,i)=>{pg=p;text(clean(m.made),M,M-8,7,false,HEX.mut);const t="Page "+(i+1)+" of "+pages.length;text(t,M+W-wide(t,false,7),M-8,7,false,HEX.mut)});
    return doc;
  }

  async function download(m,file){
    const u=URL.createObjectURL(new Blob([await bytes(m)],{type:"application/pdf"})),a=document.createElement("a");
    a.href=u;a.download=file+".pdf";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
  }

  // ---- A4 print: the same table as plain HTML; the browser makes the pages.
  const esc=s=>clean(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function html(m){
    const n=m.cols.length,month=m.rows.length>14&&m.rows.length<33,sz=n>11?7:month?7.4:n>8?8:9.5,td=(c,i,b)=>!c?"<td></td>":'<td class="'+(m.cols[i].n?"n ":"")+(c.b||b?"b":"")+'"'+(HEX[c.k]?' style="color:'+HEX[c.k]+'"':"")+">"+esc(c.t)+(c.s?"<small>"+esc(c.s)+"</small>":"")+"</td>";
    return "<style>@page{size:A4 "+(n>10?"landscape":"portrait")+";margin:8mm}"+
      "#lwbPrint{display:none}@media print{html,body{background:#fff!important;margin:0!important;padding:0!important}body>*:not(#lwbPrint){display:none!important}#lwbPrint{display:block!important}"+
      "#lwbPrint,#lwbPrint *{font-family:Roboto,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}"+
      "#lwbPrint{color:"+INK+";font-size:"+sz+"pt}#lwbPrint h1{margin:0;font-size:13pt;font-weight:700;background:"+NAVY+";color:#fff;padding:5px 8px;display:flex;justify-content:space-between}#lwbPrint p{margin:4px 0;font-size:9pt}"+
      "#lwbPrint table{width:100%;border-collapse:collapse}#lwbPrint th{background:#e4eaf2;text-align:left;font-size:.86em;text-transform:uppercase;padding:3px 4px}#lwbPrint td{padding:"+(month?1.6:2.5)+"px 4px;border-bottom:.5px solid #dfe4ea;vertical-align:top}"+
      "#lwbPrint .n{text-align:right;white-space:nowrap}#lwbPrint .b{font-weight:700}#lwbPrint small{display:block;font-size:.84em;font-weight:400;color:"+HEX.mut+"}#lwbPrint tr{break-inside:avoid}#lwbPrint .sun td{background:#eef1f4}#lwbPrint .ft td{background:#f2f5f9}}</style>"+
      "<h1><span>LUXURY WRIST BRAND</span><span>"+esc(m.title)+"</span></h1><p><b>"+esc(m.sub)+"</b>"+(m.info?"<br>"+esc(m.info):"")+"</p><p>"+m.kpis.map(k=>esc(k[0])+": <b>"+esc(k[1])+"</b>"+(k[2]?" ("+esc(k[2])+")":"")).join(" &nbsp;·&nbsp; ")+"</p>"+
      "<table><thead><tr>"+m.cols.map(c=>"<th"+(c.n?' class="n"':"")+">"+esc(c.t)+"</th>").join("")+"</tr></thead><tbody>"+m.rows.map(r=>"<tr"+(r.sun?' class="sun"':"")+">"+r.c.map((c,i)=>td(c,i)).join("")+"</tr>").join("")+
      m.foot.map(f=>'<tr class="ft">'+f.map((c,i)=>td(c,i,true)).join("")+"</tr>").join("")+"</tbody></table><p>"+esc(m.note)+" "+esc(m.made)+"</p>";
  }
  function print(m){
    let d=document.getElementById("lwbPrint");if(d)d.remove();
    d=document.createElement("div");d.id="lwbPrint";d.innerHTML=html(m);document.body.appendChild(d);
    addEventListener("afterprint",()=>d.remove(),{once:true});
    root.print();
  }
  root.LWBReportPdf={bytes,download,print,html};
})(typeof window!=="undefined"?window:globalThis);
