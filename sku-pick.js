/* LUXURY WRIST BRAND ERP — SKU drop-down with photos (Mohit, 10 Dec 2026).
   The browser's own <datalist> list opened far from the SKU box, covered the page and had no photos.
   This list opens right under the SKU box (or just above it when there is no room below), as wide as
   the box (at least 420px on a computer, full width on a phone), with the SKU photo, the name and a
   coloured stock badge (green = in stock, amber = low, red = none).
   Source of the list = the page's <datalist> (order-entry.html keeps filling it: brand, best-selling first,
   SKUs already on another line left out, "Stock 7,887 CS" label). Inputs opt in with data-sku-pick.
   Keys: type to narrow (every word anywhere in the name), ↑ ↓ move, Enter / Tab pick, Esc closes the list
   only. Computer screens are drawn at 80-90% (erp-fit.js zoom); the list is placed in the page's own units
   so it always sits right under the box. A pick sets the value and fires input (insertReplacementText) + change, the same as a datalist pick,
   so the page jumps to Qty and fills weight / rate as before. */
(function(){
  if(window.LWBSkuPick)return;
  const D=document,LOW=200,MAX=200;
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const key=s=>String(s||"").toUpperCase().replace(/\s+/g," ").trim();
  let box=null,inp=null,rows=[],act=-1,listId="";
  const css=`.lwb-sp{position:fixed;z-index:4000;display:none;flex-direction:column;background:#fff;border:1px solid #e3d6b8;border-radius:12px;box-shadow:0 14px 40px rgba(31,42,46,.18),0 2px 6px rgba(31,42,46,.08);overflow:hidden;font-family:inherit}
.lwb-sp.show{display:flex}
.lwb-sp .sp-top{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;background:#fbf6ea;border-bottom:1px solid #f1e9d6;font-size:11px;font-weight:700;color:#9a8a66;text-transform:uppercase;letter-spacing:.04em}
.lwb-sp .sp-top kbd{font:inherit;font-size:10px;padding:0 5px;border:1px solid #e3d6b8;border-radius:4px;background:#fff;color:#7a6a46;text-transform:none}
.lwb-sp .sp-list{overflow-y:auto;overscroll-behavior:contain;padding:4px}
.lwb-sp .sp-row{display:flex;align-items:center;gap:10px;padding:5px 8px;border-radius:9px;cursor:pointer;scroll-margin:4px}
.lwb-sp .sp-row+.sp-row{margin-top:1px}
.lwb-sp .sp-row:hover{background:#fffaf0}
.lwb-sp .sp-row.on{background:#fbf3df;box-shadow:inset 3px 0 0 #c8982e}
.lwb-sp .sp-img{flex:0 0 46px;width:46px;height:46px;border:1px solid #eadfc6;border-radius:8px;background:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden}
.lwb-sp .sp-img img{width:100%;height:100%;object-fit:contain;display:block}
.lwb-sp .sp-img.none{background:#f7f3ea;color:#b39c6a;font-weight:800;font-size:13px;border-style:dashed}
.lwb-sp .sp-name{flex:1;min-width:0;font-weight:700;font-size:14px;color:#1f2a2e;line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lwb-sp .sp-name mark{background:#fde9b0;color:inherit;border-radius:3px;padding:0 1px}
.lwb-sp .sp-st{flex:0 0 auto;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:800;white-space:nowrap;background:#e2f5e8;color:#12632f}
.lwb-sp .sp-st.low{background:#fff1d6;color:#8a5a00}
.lwb-sp .sp-st.out{background:#fde4e4;color:#b3261e}
.lwb-sp .sp-st.na{background:#f2f4f7;color:#8a93a0;font-weight:600}
.lwb-sp .sp-empty{padding:16px;text-align:center;color:#8a93a0;font-size:13px}
@media(max-width:640px){.lwb-sp .sp-top>span:last-child{display:none}.lwb-sp .sp-row{padding:6px}.lwb-sp .sp-img{flex-basis:42px;width:42px;height:42px}.lwb-sp .sp-name{font-size:14px;white-space:normal}}`;
  function style(){if(D.getElementById("lwbSpCss"))return;const s=D.createElement("style");s.id="lwbSpCss";s.textContent=css;D.head.appendChild(s)}
  function make(){
    if(box)return box;style();
    box=D.createElement("div");box.className="lwb-sp";box.id="lwbSkuPick";box.setAttribute("role","listbox");box.setAttribute("aria-label","SKU list");
    box.innerHTML='<div class="sp-top"><span class="sp-count"></span><span><kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Enter</kbd> pick · <kbd>Esc</kbd> close</span></div><div class="sp-list"></div>';
    // Keep the cursor in the SKU box while picking with the mouse / finger.
    box.addEventListener("mousedown",e=>{e.preventDefault();const r=e.target.closest(".sp-row");if(r)pick(rows[+r.dataset.i]);});
    box.addEventListener("touchstart",()=>{},{passive:true});
    D.body.appendChild(box);return box;
  }
  function options(){
    const dl=listId&&D.getElementById(listId);
    return dl?[...dl.options].map(o=>({v:o.value,l:o.label&&o.label!==o.value?o.label:""})).filter(o=>o.v):[];
  }
  function stockBadge(label){
    const m=String(label||"").match(/([\d,]+)\s*([A-Z]+)?/i);
    if(!m)return '<span class="sp-st na">—</span>';
    const n=Number(m[1].replace(/,/g,"")),u=m[2]||"";
    if(!n)return '<span class="sp-st out">No stock</span>';
    return '<span class="sp-st'+(n<LOW?" low":"")+'">'+esc(m[1])+" "+esc(u)+"</span>";
  }
  function mark(name,words){
    let h=esc(name);
    words.filter(w=>w.length>0).sort((a,b)=>b.length-a.length).forEach(w=>{
      const re=new RegExp("("+esc(w).replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+")","i");h=h.replace(re,"\u0001$1\u0002");
    });
    return h.replace(/\u0001/g,"<mark>").replace(/\u0002/g,"</mark>");
  }
  function photo(name){
    const I=window.LWBSkuImg,u=I&&I.url?I.url(name):"";
    if(u)return '<span class="sp-img"><img src="'+esc(u)+'" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'none\');this.remove()"></span>';
    const w=key(name).replace(/^\d+(\.\d+)?\s*(ML|L|LTR|GM|KG)\s*/,"").split(" ").filter(x=>/[A-Z]/.test(x)&&x!=="MRP");
    return '<span class="sp-img none">'+esc(((w[0]||"?")[0]+((w[1]||"")[0]||"")).replace(/[^A-Z]/g,""))+"</span>";
  }
  function render(){
    make();
    const q=key(inp.value),words=q.split(" ").filter(Boolean),all=options();
    const exact=all.some(o=>key(o.v)===q);
    // A box that already holds a full SKU name shows the whole list (to change it), the picked one on top.
    let list=exact?all.slice().sort((a,b)=>(key(b.v)===q)-(key(a.v)===q)):all.filter(o=>{const k=key(o.v);return words.every(w=>k.includes(w))});
    // Names that start with what was typed come first; otherwise the page's order (best-selling first) stays.
    if(!exact&&q)list=list.filter(o=>key(o.v).startsWith(q)).concat(list.filter(o=>!key(o.v).startsWith(q)));
    rows=list.slice(0,MAX);
    if(act>=rows.length)act=rows.length-1;
    if(act<0&&rows.length&&(q&&!exact))act=0;
    if(exact)act=0;
    box.querySelector(".sp-count").textContent=list.length+" SKU"+(list.length===1?"":"s");
    box.querySelector(".sp-list").innerHTML=rows.length?rows.map((o,i)=>'<div class="sp-row'+(i===act?" on":"")+'" role="option" data-i="'+i+'" aria-selected="'+(i===act)+'">'+photo(o.v)+'<span class="sp-name">'+mark(o.v,exact?[]:words)+"</span>"+stockBadge(o.l)+"</div>").join(""):'<div class="sp-empty">No SKU matches “'+esc(inp.value)+'”</div>';
    place();
    scrollAct();
  }
  function place(){
    if(!box||!inp)return;
    // erp-fit.js draws computer screens at 80-90% (CSS zoom): work in the page's own CSS px, or the list lands far away.
    const F=window.LWBFit,k=F?F.z():1,b=inp.getBoundingClientRect(),r={left:b.left/k,top:b.top/k,bottom:b.bottom/k,width:b.width/k};
    const vv=window.visualViewport,vw=(vv?vv.width:innerWidth)/k,vh=(vv?vv.height:innerHeight)/k,phone=vw<=640;
    const w=phone?vw-12:Math.min(Math.max(r.width,440),vw-16);
    const left=phone?6:Math.max(8,Math.min(r.left,vw-w-8));
    const below=vh-r.bottom-10,above=r.top-10,up=below<230&&above>below;
    const maxH=Math.max(150,Math.min(phone?320:420,up?above:below));
    box.style.width=w+"px";box.style.left=left+"px";
    box.querySelector(".sp-list").style.maxHeight=(maxH-30)+"px";
    if(up){box.style.top="";box.style.bottom=(vh-r.top+4)+"px";}else{box.style.bottom="";box.style.top=(r.bottom+4)+"px";}
    if(r.bottom<0||r.top>vh)close();
  }
  function scrollAct(){const el=box&&box.querySelector(".sp-row.on");if(el)el.scrollIntoView({block:"nearest"});}
  function move(d){if(!rows.length)return;act=(act+d+rows.length)%rows.length;box.querySelectorAll(".sp-row").forEach((r,i)=>{r.classList.toggle("on",i===act);r.setAttribute("aria-selected",i===act)});scrollAct();}
  function open(el){
    inp=el;listId=el.dataset.skuPick||"skuMasterList";act=-1;
    el.setAttribute("aria-expanded","true");
    render();box.classList.add("show");
  }
  function close(){if(box)box.classList.remove("show");if(inp)inp.setAttribute("aria-expanded","false");act=-1;}
  const isOpen=()=>!!(box&&box.classList.contains("show"));
  function pick(o){
    if(!o||!inp)return;
    const el=inp;close();
    el.value=o.v;
    let ev;try{ev=new InputEvent("input",{bubbles:true,inputType:"insertReplacementText",data:o.v})}catch(e){ev=new Event("input",{bubbles:true})}
    el.dispatchEvent(ev);el.dispatchEvent(new Event("change",{bubbles:true}));
  }
  const target=e=>e.target&&e.target.matches&&e.target.matches("input[data-sku-pick]")?e.target:null;
  D.addEventListener("focusin",e=>{const t=target(e);if(t)setTimeout(()=>{if(D.activeElement===t)open(t)},0);});
  D.addEventListener("click",e=>{const t=target(e);if(t&&!isOpen())open(t);});
  D.addEventListener("input",e=>{const t=target(e);if(!t||e.inputType==="insertReplacementText")return;if(t!==inp||!isOpen())open(t);else{act=-1;render();}});
  D.addEventListener("focusout",e=>{if(target(e)===inp)setTimeout(()=>{if(D.activeElement!==inp)close()},120);});
  // Capture phase: the list's keys win over the page's Enter-walks-the-line and Esc-leaves-the-page keys.
  D.addEventListener("keydown",e=>{
    if(!isOpen()||e.target!==inp)return;
    const stop=()=>{e.preventDefault();e.stopImmediatePropagation();};
    if(e.key==="ArrowDown"){stop();move(1);}
    else if(e.key==="ArrowUp"){stop();move(-1);}
    else if(e.key==="PageDown"){stop();move(Math.min(8,rows.length-1-act)||1);}
    else if(e.key==="PageUp"){stop();move(-Math.min(8,act)||-1);}
    else if(e.key==="Escape"){stop();close();}
    else if((e.key==="Enter"||e.key==="Tab")&&!e.shiftKey&&act>=0&&rows[act]){
      const same=key(inp.value)===key(rows[act].v);
      if(e.key==="Enter")stop();
      if(same){close();if(e.key==="Enter"){const r=inp.closest("tr");const f=r&&[...r.querySelectorAll(".pallet,.qty,.rate")].find(i=>i.offsetParent!==null&&!i.readOnly);if(f)f.focus();}}
      else pick(rows[act]);
    }
  },true);
  addEventListener("resize",()=>{if(isOpen())place()});
  addEventListener("scroll",()=>{if(isOpen())place()},true);
  if(window.visualViewport)visualViewport.addEventListener("resize",()=>{if(isOpen())place()});
  window.LWBSkuPick={open,close,isOpen,refresh:()=>{if(isOpen())render()}};
})();
