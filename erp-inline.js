/* LUXURY WRIST BRAND ERP — edit one value right in the list (25 Dec 2026, "9 web app patterns": Inline Edit).
   LWBInline.cell(el,{value,label,text(v),input:{...attributes},check(v)->"error"|"",save(v)->Promise<"error"|"">})
   el shows text(value) and a pencil. Pencil -> box with ✓ and ✕; Enter saves, Esc leaves. Only this one value is
   sent. An error keeps the box open with the typed value. Who may edit is decided by the page and the database. */
(function(){
  "use strict";
  if(window.LWBInline)return;
  const D=document;
  const PEN='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
  const css=`
html body .lwb-ie button{display:inline-grid;place-items:center;width:28px;height:28px;min-width:0;min-height:0;padding:0;margin:0 0 0 4px;border:1px solid #d1d9e2;border-radius:7px;background:#fff;color:#1a4170;font:700 14px/1 inherit;cursor:pointer;box-shadow:none;vertical-align:middle;flex:none}
html body .lwb-ie button.pen{border-color:transparent;background:transparent;color:#6d839d}
html body .lwb-ie button.pen:hover,html body .lwb-ie button.pen:focus-visible{border-color:#ff6a13;background:#fff3eb;color:#b84300}
html body .lwb-ie button.ok{background:#1a4170;border-color:#1a4170;color:#fff}
html body .lwb-ie button:disabled{opacity:.5}
.lwb-ie .row{display:inline-flex;align-items:center;max-width:100%}
html body .lwb-ie input{width:120px;min-width:0;height:30px;min-height:0;box-sizing:border-box;margin:0;padding:0 8px;border:1.5px solid #ff6a13;border-radius:7px;background:#fff;color:#102947;font:inherit;font-size:14px}
.lwb-ie .er{display:block;color:#c4231d;font-size:11.5px;font-weight:600;white-space:normal;max-width:200px}
.lwb-ie .sv{color:#0f7a43;font-size:11.5px;font-weight:700;margin-left:4px;white-space:nowrap}
@media(max-width:760px){html body .lwb-ie button{width:34px;height:34px}html body .lwb-ie input{width:150px;height:34px;font-size:16px}}`;
  function cell(el,o){
    if(!D.getElementById("lwb-ie-css")){const s=D.createElement("style");s.id="lwb-ie-css";s.textContent=css;D.head.appendChild(s)}
    let v=o.value==null?"":String(o.value);
    const w=D.createElement("span");w.className="lwb-ie";w.dataset.keys="off";el.append(w);
    w.addEventListener("click",e=>e.stopPropagation());
    const btn=(cls,html,label,fn)=>{const b=D.createElement("button");b.type="button";b.className=cls;b.innerHTML=html;b.setAttribute("aria-label",label);b.title=label;b.onclick=fn;return b};
    function view(saved){
      w.textContent="";const t=D.createElement("span");t.textContent=o.text?o.text(v):v||"—";
      const pen=btn("pen",PEN,"Edit "+o.label,edit);w.append(t,pen);
      if(saved){const s=D.createElement("span");s.className="sv";s.setAttribute("role","status");s.textContent="✓ Saved";w.append(s);setTimeout(()=>s.remove(),2500);pen.focus({preventScroll:true})}
    }
    function edit(){
      w.textContent="";
      const row=D.createElement("span"),i=D.createElement("input"),er=D.createElement("span");row.className="row";er.className="er";er.setAttribute("role","alert");
      i.type="text";i.autocomplete="off";i.setAttribute("aria-label",o.label);for(const [k,x] of Object.entries(o.input||{}))i.setAttribute(k,x);i.value=v;
      const go=async()=>{
        const n=i.value.trim();er.textContent="";
        if(n===v){view();return}
        const bad=o.check&&o.check(n);if(bad){er.textContent=bad;i.focus();return}
        i.disabled=ok.disabled=no.disabled=true;let e;
        try{e=await o.save(n)}catch(x){e=x.message||"Not saved"}
        if(e){i.disabled=ok.disabled=no.disabled=false;er.textContent="Not saved: "+e;i.focus();return}
        v=n;view(true);
      };
      const ok=btn("ok","✓","Save "+o.label,go),no=btn("no","✕","Cancel",()=>view());
      i.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();e.stopPropagation();go()}else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();view();w.querySelector(".pen").focus({preventScroll:true})}};
      row.append(i,ok,no);w.append(row,er);i.focus({preventScroll:true});i.select();
    }
    view();
  }
  window.LWBInline={cell};
})();
