/* LUXURY WRIST BRAND ERP — Flipkart "Add a Single Listing" look for every master's Add / Edit popup
   (Mohit, 17 Dec 2026: "same as SKU in every master"). Only the look changes: the page keeps its own fields, ids,
   Save / Clear and checks. Header (‹ back, title, buttons in one row), section tabs with filled counts (green ✓ when
   complete), rows "label | ⓘ | box | unit" with a red * on required, and a right panel with a live title card and
   the page's photos / documents.

   LWBFkForm.mount({
     card:    popup card (id or element)            title: <h2> of the form (id or element)
     grid:    element whose children are the field rows (they stay inside it, so page code that looks there still works)
     actions: element with Save / Clear / Cancel (moved to the header; text in it moves under the form)
     primary: id of the Save button               hide: [elements to hide, e.g. the old ✕ / head]
     tag:     small info element shown beside the title (optional)
     sections: [{title, ids:[input ids]}] or a function returning that (for forms that change, e.g. per tab)
     tips: {id: help text}, units: {id: "INR"}, req: [ids that are required even without * in the label]
     side: () => ({heading, title, empty, lines:[[label, value]]})   docs: element moved into the right panel
   }) → {refresh()} */
(function(){
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const get=x=>typeof x==="string"?document.getElementById(x):x;
  const CSS=`
.fkf{max-width:1080px!important;width:100%;padding:0!important;border-radius:10px!important;overflow:hidden;color:#212121;background:#fff!important}
.fkf>.mp-x,.fkf .fkf-gone{display:none!important}
.fkf-head{display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid #eef0f4;background:#fff;position:sticky;top:0;z-index:4}
.fkf-back{width:36px;height:36px;flex:0 0 auto;border:1px solid #dfe3ea!important;border-radius:6px!important;background:#fff!important;color:#2874f0!important;font-size:20px!important;line-height:1;cursor:pointer;display:grid;place-items:center;padding:0!important}
.fkf-head h2{margin:0!important;font-size:20px!important;font-weight:500!important;color:#212121!important;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 1 auto}
.fkf-head .fkf-tag{font-size:12px;color:#6b7684;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;background:none!important;border:0!important;padding:0!important}
.fkf-head .grow{flex:1}
.fkf-acts{margin:0!important;padding:0!important;display:flex!important;gap:10px;flex-wrap:nowrap!important;position:static!important;background:none!important;flex:0 0 auto;border:0!important}
.fkf-acts>*:not(button){display:none!important}
.fkf-acts button{height:40px!important;min-height:0!important;border-radius:6px!important;padding:0 18px!important;font-size:14.5px!important;font-weight:600!important;white-space:nowrap;flex:0 0 auto!important;width:auto!important;margin:0!important;box-shadow:none!important}
.fkf-acts button.fkf-pri{background:#2874f0!important;color:#fff!important;border:1px solid #2874f0!important}
.fkf-acts button.fkf-pri:disabled{background:#9dbdf5!important;border-color:#9dbdf5!important}
.fkf-acts button:not(.fkf-pri){background:#fff!important;color:#2874f0!important;border:1px solid #dfe3ea!important}
.fkf-tabs{display:flex;gap:4px;padding:0 18px;border-bottom:1px solid #eef0f4;overflow-x:auto;scrollbar-width:none;background:#fff;position:sticky;top:61px;z-index:3}
.fkf-tabs::-webkit-scrollbar{display:none}
.fkf-tab{border:0!important;background:none!important;color:#333!important;font:inherit;font-size:14.5px!important;font-weight:400!important;padding:12px 10px!important;border-bottom:3px solid transparent!important;border-radius:0!important;white-space:nowrap;display:inline-flex;align-items:center;gap:7px;cursor:pointer;box-shadow:none!important;height:auto!important;min-height:0!important}
.fkf-tab i{width:16px;height:16px;border-radius:50%;background:#c9ced6;display:inline-grid;place-items:center;color:#fff;font-size:10.5px;font-style:normal}
.fkf-tab.done i{background:#26a541}
.fkf-tab.on{color:#2874f0!important;border-bottom-color:#2874f0!important}
.fkf-body{display:grid;grid-template-columns:minmax(0,1fr) 300px;background:#fff}
.fkf-main{padding:2px 22px 16px;max-height:calc(100vh - 190px);overflow:auto;min-width:0}
.fkf-main .erp-card-body{padding:0!important}
.fkf .fkf-grid{display:block!important;margin:0!important}
.fkf-h{margin:0!important;padding:16px 0 12px;font-size:16.5px!important;font-weight:500!important;color:#212121!important;border-top:1px solid #eef0f4;text-transform:none!important;letter-spacing:0!important}
.fkf-h.first{border-top:0}
.fkf .fkf-row{display:grid!important;grid-template-columns:180px 20px minmax(0,340px) auto;column-gap:10px;row-gap:4px;align-items:center;margin:0 0 12px!important;padding:0!important;border:0!important;background:none!important;min-width:0}
.fkf .fkf-row[hidden]{display:none!important}
.fkf .fkf-row>label{grid-column:1;grid-row:1;margin:0!important;font-size:14px!important;font-weight:400!important;color:#333!important;line-height:1.3;text-transform:none!important;letter-spacing:0!important}
.fkf .fkf-row.req>label::after{content:" *";color:#e0245e;font-size:13px}
.fkf .fkf-row>.fkf-i{grid-column:2;grid-row:1;width:17px;height:17px;border-radius:50%;border:1.3px solid #8a94a3;color:#6b7684;background:#fff;font:italic 600 11px/1 Georgia,serif;display:inline-grid;place-items:center;cursor:help}
.fkf .fkf-row>.fkf-i.none{visibility:hidden}
.fkf .fkf-row>*:not(label):not(.fkf-i):not(.fkf-u){grid-column:3;min-width:0}
.fkf .fkf-row>label+*{grid-row:1}
.fkf .fkf-row>.fkf-u{grid-column:4;grid-row:1;font-size:12.5px;color:#6b7684;letter-spacing:.3px;white-space:nowrap}
.fkf .fkf-row>:is(.hint,.small,small,span:not(.fkf-i):not(.fkf-u)){font-size:12px;color:#6b7684}
.fkf .fkf-row:has(textarea),.fkf .fkf-row:has(.pm-brands){align-items:start}.fkf .fkf-row:has(textarea)>label,.fkf .fkf-row:has(.pm-brands)>label{padding-top:10px}
.fkf .fkf-row input:not([type=checkbox]):not([type=radio]):not([type=file]),.fkf .fkf-row select{height:42px!important;min-height:0!important;border:1px solid #dfe3ea!important;border-radius:6px!important;padding:0 12px!important;font-size:14.5px!important;background:#fff!important;width:100%!important;box-shadow:none!important}
.fkf .fkf-row textarea{min-height:64px!important;border:1px solid #dfe3ea!important;border-radius:6px!important;padding:9px 12px!important;font-size:14.5px!important;width:100%!important;box-shadow:none!important}
.fkf .fkf-row :is(input,select,textarea):focus{outline:none!important;border-color:#2874f0!important;box-shadow:0 0 0 2px #2874f022!important}
.fkf .fkf-row :is(input,select,textarea):disabled{background:#f5f6f8!important;color:#8a94a3}
.fkf .fkf-row .nu-pass{display:flex;gap:8px}.fkf .fkf-row .nu-pass input{flex:1}
.fkf-hints{font-size:12px;color:#6b7684;margin:6px 0 0}.fkf-hints:empty{display:none}
.fkf-side{border-left:1px solid #eef0f4;padding:16px;background:#fff;min-width:0;max-height:calc(100vh - 190px);overflow:auto}
.fkf-card{border:1px solid #eef0f4;border-radius:8px;padding:12px;background:#fafbfc;text-align:left}
.fkf-card h4{margin:0 0 4px!important;font-size:13px!important;font-weight:600!important;color:#6b7684!important}
.fkf-title{font-size:16px;font-weight:600;color:#212121;line-height:1.35;word-break:break-word}
.fkf-title.empty{color:#a3abb7;font-weight:400;font-size:14px}
.fkf-lines{margin:8px 0 0;display:grid;gap:4px}
.fkf-lines div{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:#6b7684}
.fkf-lines b{color:#212121;font-weight:600;text-align:right;word-break:break-word}
.fkf-docs{margin-top:14px}
.fkf-docs .ed-title{font-size:13.5px!important;font-weight:600!important;color:#333!important;margin:0 0 8px!important}
.fkf-docs>*{margin-top:0!important}
@media(max-width:760px){
  .fkf{border-radius:0!important}
  .fkf-head{padding:9px 10px;gap:8px}.fkf-head h2{font-size:16.5px!important;flex:1 1 auto}.fkf-head .grow,.fkf-head .fkf-tag{display:none}.fkf-back{width:32px;height:32px}
  .fkf-acts{gap:6px}.fkf-acts button{height:36px!important;padding:0 12px!important;font-size:13.5px!important}.fkf-acts button.fkf-clear{display:none!important}
  .fkf-tabs{top:55px;padding:0 6px}.fkf-tab{font-size:13px!important;padding:10px 6px!important}
  .fkf-body{display:flex;flex-direction:column}
  .fkf-side{display:contents}
  .fkf-card{order:0;margin:10px 12px 0}.fkf-main{order:1;max-height:none;padding:0 12px 12px}.fkf-docs{order:2;margin:0 12px 14px}
  .fkf .fkf-row{grid-template-columns:minmax(0,1fr) auto 20px;margin:0 0 11px!important}
  .fkf .fkf-row>label{grid-column:1}.fkf .fkf-row>.fkf-u{grid-column:2;grid-row:1}.fkf .fkf-row>.fkf-i{grid-column:3}
  .fkf .fkf-row>*:not(label):not(.fkf-i):not(.fkf-u){grid-column:1/-1}.fkf .fkf-row>label+*{grid-row:2}
  .fkf .fkf-row:has(textarea)>label,.fkf .fkf-row:has(.pm-brands)>label{padding-top:0}
  .fkf-h{padding:12px 0 9px;font-size:15.5px!important}
}`;
  function style(){if(document.getElementById("fkfStyle"))return;const s=document.createElement("style");s.id="fkfStyle";s.textContent=CSS;document.head.appendChild(s)}

  function mount(o){
    style();
    const card=get(o.card),h2=get(o.title),grid=get(o.grid),acts=get(o.actions),pri0=get(o.primary);
    if(!card||!grid||card.dataset.fkf)return null;card.dataset.fkf="1";card.classList.add("fkf");
    const modalOf=()=>card.closest(".mp-modal,.pm-modal")||card;
    // header
    const head=document.createElement("div");head.className="fkf-head";
    head.innerHTML='<button type="button" class="fkf-back" aria-label="Back">‹</button>';
    const closeEl=()=>card.querySelector(":scope>.mp-x")||get(o.close)||card.querySelector(".mp-cancel");
    head.firstChild.onclick=()=>{const c=closeEl();if(c)c.click()};
    if(h2)head.appendChild(h2);
    const tag=get(o.tag);if(tag){tag.classList.add("fkf-tag");head.appendChild(tag)}
    const g=document.createElement("span");g.className="grow";head.appendChild(g);
    const hints=document.createElement("div");hints.className="fkf-hints";
    if(acts){
      const cancel=card.querySelector(".mp-cancel");if(cancel&&!acts.contains(cancel))acts.appendChild(cancel);
      [...acts.children].forEach(c=>{if(c.tagName!=="BUTTON")hints.appendChild(c)});
      acts.classList.add("fkf-acts");head.appendChild(acts);
      const pri=pri0||acts.querySelector("button[type=submit]")||acts.querySelector("button");
      [...acts.querySelectorAll("button")].forEach(b=>{if(b===pri)b.classList.add("fkf-pri");else if(/clear/i.test(b.id+" "+b.textContent))b.classList.add("fkf-clear")});
      // the primary button goes first, like Flipkart's header
      if(pri)acts.prepend(pri);
    }
    (o.hide||[]).map(get).forEach(e=>e&&e.classList.add("fkf-gone"));
    const tabs=document.createElement("div");tabs.className="fkf-tabs";
    const body=document.createElement("div");body.className="fkf-body";
    const main=document.createElement("div");main.className="fkf-main";
    const side=document.createElement("div");side.className="fkf-side";
    side.innerHTML='<div class="fkf-card"><h4></h4><div class="fkf-title"></div><div class="fkf-lines"></div></div>';
    const docsWrap=document.createElement("div");docsWrap.className="fkf-docs";side.appendChild(docsWrap);
    const docs=get(o.docs);if(docs)docsWrap.appendChild(docs);
    // everything else of the card goes into the left column
    [...card.children].forEach(c=>{if(c.classList.contains("mp-x")||c.classList.contains("fkf-gone"))return;main.appendChild(c)});
    main.appendChild(hints);
    body.append(main,side);card.append(head,tabs,body);
    grid.classList.add("fkf-grid");

    // sections inside the grid: headings + rows reordered, rows stay children of the grid
    let secs=[],cur=0,building=false;
    const rowOf=id=>{const e=document.getElementById(id);if(!e||!grid.contains(e))return null;let r=e;while(r&&r.parentElement!==grid)r=r.parentElement;return r};
    function build(){
      building=true;
      grid.querySelectorAll(":scope>.fkf-h").forEach(h=>h.remove());
      const list=(typeof o.sections==="function"?o.sections():o.sections)||[];
      const used=new Set();secs=[];
      list.forEach((s,i)=>{
        const rows=s.ids.map(rowOf).filter(r=>r&&!used.has(r));rows.forEach(r=>used.add(r));
        if(!rows.length)return;
        const h=document.createElement("h3");h.className="fkf-h";h.textContent=s.title;h.id="fkfs-"+(o.key||"f")+"-"+secs.length;
        grid.appendChild(h);rows.forEach(r=>grid.appendChild(r));secs.push({title:s.title,h,rows});
      });
      const rest=[...grid.children].filter(r=>!r.classList.contains("fkf-h")&&!used.has(r)&&r.querySelector("input,select,textarea,label"));
      if(rest.length){const h=document.createElement("h3");h.className="fkf-h";h.textContent=o.other||"Other Details";h.id="fkfs-"+(o.key||"f")+"-"+secs.length;grid.appendChild(h);rest.forEach(r=>grid.appendChild(r));secs.push({title:h.textContent,h,rows:rest})}
      for(const s of secs)for(const r of s.rows)dress(r);
      building=false;
    }
    function dress(r){
      r.classList.add("fkf-row");
      const lab=r.querySelector(":scope>label")||r.querySelector("label");if(!lab)return;
      if(lab.parentElement!==r)r.prepend(lab);
      const inp=r.querySelector("input:not([type=hidden]),select,textarea");const id=inp&&inp.id;
      if(!r.querySelector(":scope>.fkf-i")){const i=document.createElement("span");const tip=(o.tips||{})[id]||"";i.className="fkf-i"+(tip?"":" none");i.textContent="i";
        if(tip){i.title=tip;i.setAttribute("data-tip",tip);i.setAttribute("role","img");i.setAttribute("aria-label",tip)}r.insertBefore(i,lab)}
      const unit=(o.units||{})[id];if(unit&&!r.querySelector(":scope>.fkf-u")){const u=document.createElement("span");u.className="fkf-u";u.textContent=unit;r.appendChild(u)}
      if((o.req||[]).includes(id))r.dataset.req="1";
    }
    const visible=r=>!r.hidden&&!r.closest("[hidden]")&&getComputedStyle(r).display!=="none";
    function filledRow(r){
      const boxes=[...r.querySelectorAll("input[type=checkbox]")];if(boxes.length>1)return boxes.some(b=>b.checked);
      const e=r.querySelector("input:not([type=hidden]):not([type=file]),select,textarea");if(!e)return true;
      return String(e.value||"").trim()!=="";
    }
    function stars(){
      for(const s of secs)for(const r of s.rows){const l=r.querySelector(":scope>label");if(!l)continue;const t=l.textContent;
        if(/\*/.test(t)){l.textContent=t.replace(/\s*\*\s*/," ").replace(/\s+/g," ").trim();r.dataset.req="1"}
        r.classList.toggle("req",r.dataset.req==="1"&&!/optional|not applicable/i.test(l.textContent))}
    }
    function refresh(){
      if(building)return;
      if([...grid.children].some(r=>!r.classList.contains("fkf-h")&&!r.classList.contains("fkf-row")&&r.querySelector("input,select,textarea")))build();
      stars();
      let first=true;
      const th=secs.map((s,i)=>{const rows=s.rows.filter(visible);s.h.hidden=!rows.length;s.h.classList.toggle("first",!!rows.length&&first);if(rows.length)first=false;
        if(!rows.length)return"";const n=rows.filter(filledRow).length;
        return '<button type="button" class="fkf-tab'+(i===cur?" on":"")+(n===rows.length?" done":"")+'" data-i="'+i+'"><i>✓</i>'+esc(s.title)+" ("+n+"/"+rows.length+")</button>"}).join("");
      if(tabs.innerHTML!==th)tabs.innerHTML=th;
      const sd=o.side?o.side():null;
      if(sd){side.querySelector("h4").textContent=sd.heading||"";const t=side.querySelector(".fkf-title");t.textContent=sd.title||sd.empty||"";t.classList.toggle("empty",!sd.title);
        const lh=(sd.lines||[]).filter(l=>l&&l[1]!=null&&String(l[1]).trim()!=="").map(([k,v])=>"<div><span>"+esc(k)+"</span><b>"+esc(v)+"</b></div>").join("");const ln=side.querySelector(".fkf-lines");if(ln.innerHTML!==lh)ln.innerHTML=lh}
      else side.querySelector(".fkf-card").hidden=true;
    }
    tabs.addEventListener("click",e=>{const b=e.target.closest("[data-i]");if(!b)return;cur=+b.dataset.i;const s=secs[cur];
      if(s){if(main.scrollHeight>main.clientHeight+4)main.scrollTo({top:s.h.offsetTop-main.offsetTop-4,behavior:"smooth"});else s.h.scrollIntoView({behavior:"smooth",block:"start"})}refresh()});
    main.addEventListener("scroll",()=>{let best=0;secs.forEach((s,i)=>{if(!s.h.hidden&&s.h.offsetTop-main.offsetTop<=main.scrollTop+40)best=i});if(best!==cur){cur=best;refresh()}});
    card.addEventListener("input",refresh);card.addEventListener("change",refresh);
    let t=0;const later=()=>{if(building)return;clearTimeout(t);t=setTimeout(refresh,30)};
    new MutationObserver(later).observe(grid,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["hidden","disabled"]});
    if(h2)new MutationObserver(later).observe(h2,{childList:true,characterData:true,subtree:true});
    const onOpen=()=>{const m=modalOf();if(!m.hidden&&!card.hidden){cur=0;main.scrollTop=0;later()}};
    new MutationObserver(onOpen).observe(card,{attributes:true,attributeFilter:["hidden"]});
    // the popup frame may be made after this runs (pages that mount it after login): watch it once it is there
    (function hook(n){const m=card.closest(".mp-modal,.pm-modal");if(m){new MutationObserver(onOpen).observe(m,{attributes:true,attributeFilter:["hidden"]});return}if(n<60)setTimeout(()=>hook(n+1),500)})(0);
    build();refresh();
    // values set by code (Edit fills the boxes without input events): refresh now and then while open
    setInterval(()=>{if(!modalOf().hidden&&!card.hidden)refresh()},1200);
    return {refresh,build};
  }
  const val=id=>{const e=document.getElementById(id);if(!e)return"";if(e.tagName==="SELECT"){const o=e.options[e.selectedIndex];return e.value===""?"":(o?o.text:e.value)}return String(e.value||"").trim()};
  window.LWBFkForm={mount,val};
})();
