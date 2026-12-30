/* LUXURY WRIST BRAND ERP — Excel-style column filter / sort on report tables (Mohit, 17 Nov 2026).
   Each column head gets a ▾ button. It opens a small popup:
     text column  -> sort A-Z / Z-A, search + tick boxes of the values (nothing ticked = all)
     number       -> sort low / high, Min and Max
     opt.sortNum:[i] -> text column (tick boxes) sorted low / high by row.num[i]
     date (ISO)   -> sort old / new, From and To
   On phone (table head hidden) the same buttons show as a row of column chips above the table.
   const cf=LWBCol.create({onChange})
   cf.apply(key, head, rows, {split:[i]}) -> rows filtered + sorted (rows = [{data:[...]}]; split = values joined by ", ")
   cf.th(key, head, i) -> html for the ▾ button inside a <th>
   cf.chips(key, head) -> html of the phone chip row ("" when there is nothing to show)
   cf.count(key) / cf.clear(key)
   Clicks on [data-cf] are handled by cf itself (document listener). */
(function(){
  if(window.LWBCol)return;
  const D=document;
  const css=`
.lwb-cf{border:0;background:transparent;cursor:pointer;color:inherit;opacity:.55;font-size:10px;padding:2px 3px;margin-left:2px;border-radius:4px;line-height:1;vertical-align:middle}
.lwb-cf:hover{opacity:1;background:rgba(0,0,0,.07)}
.lwb-cf.on{opacity:1;background:var(--erp-red,#102947);color:#fff}
th .lwb-cf{font-weight:700}
.lwb-cf.lwb-cf-lab{font:inherit;font-weight:inherit;text-transform:inherit;letter-spacing:inherit;opacity:1;padding:3px 5px!important;margin:-3px 0 -3px -5px;border:0!important;border-radius:6px;background:transparent;box-shadow:none!important;height:auto!important;min-height:0!important;min-width:0!important;width:auto!important;color:inherit;white-space:nowrap;text-align:inherit;line-height:inherit}
.lwb-cf.lwb-cf-lab i{font-style:normal;font-size:10px;opacity:.6;margin-left:1px}
.lwb-cf.lwb-cf-lab:hover{background:rgba(16,41,71,.08)}
.lwb-cf.lwb-cf-lab.on{background:var(--erp-red,#102947)!important;color:#fff!important}
.lwb-cf.lwb-cf-lab.on i{opacity:1}
.lwb-cf-btn{display:flex;align-items:center;gap:4px;width:100%;min-width:0;height:28px;border:1.5px solid var(--erp-line,#d5dde8);border-radius:6px;padding:0 6px 0 8px;background:#fff;color:var(--erp-ink,#172b48);font:inherit;font-size:12.5px;font-weight:500;text-transform:none;letter-spacing:0;cursor:pointer;text-align:left}
.lwb-cf-btn span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lwb-cf-btn::after{content:"▾";flex:0 0 auto;font-size:11px;color:#6b7280}
.lwb-cf-btn.on{border-color:var(--erp-red,#102947);background:#e6ebf1;font-weight:700}
.lwb-cf-x{color:#b91c1c;border-color:#fca5a5}.lwb-cf-x::after{content:none}
tr.lwb-cf-tr th{padding-top:0!important;padding-bottom:6px!important;background:inherit}
.lwb-cf-grid{display:none}
.lwb-cf-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.lwb-cf-bl{font-size:11px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:#7b8794;margin-right:2px}
.lwb-cf-bl b{display:inline-block;min-width:18px;padding:0 5px;border-radius:999px;background:#102947;color:#fff;font-size:11px;text-align:center;letter-spacing:0}
.lwb-cf-pill{display:inline-flex;align-items:center;gap:4px;height:28px;max-width:220px;padding:0 10px 0 12px;border:1px solid #d1d9e2;border-radius:999px;background:#fff;color:#334050;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s}
.lwb-cf-pill span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.lwb-cf-pill em{font-style:normal;font-weight:700}
.lwb-cf-pill::after{content:"";width:6px;height:6px;margin:-3px 0 0 2px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);opacity:.55;flex:0 0 auto}
.lwb-cf-pill:hover{border-color:#ff6a13;background:#fffaf0}
.lwb-cf-pill.on{background:#102947;border-color:#102947;color:#fff}
.lwb-cf-pill.on::after{opacity:.9}
.lwb-cf-pill.lwb-cf-px{color:#b42318;border-color:#f3c2bd;background:#fff}
.lwb-cf-pill.lwb-cf-px::after{content:none}
.lwb-cf-pill.lwb-cf-px:hover{background:#fef3f2}
@media(max-width:640px){
 .lwb-cf-grid{display:block;border-bottom:1px solid var(--erp-line,#e5e7eb)}
 .lwb-cf-grid summary{padding:8px 12px;font-size:13px;font-weight:700;cursor:pointer;color:var(--erp-ink,#172b48)}
 .lwb-cf-grid summary b{background:var(--erp-red,#102947);color:#fff;border-radius:9px;padding:0 7px;font-size:11.5px;margin-left:4px}
 .lwb-cf-grid>div{display:grid;grid-template-columns:1fr 1fr;gap:6px 8px;padding:0 12px 10px}
 .lwb-cf-grid label{display:block;min-width:0;font-size:10.5px;font-weight:600;color:var(--erp-muted,#6b7280);text-transform:uppercase;letter-spacing:.3px}
 .lwb-cf-grid .lwb-cf-btn{height:32px;font-size:13px;margin-top:2px}
 .lwb-cf-grid .lwb-cf-x{align-self:end}
}
.lwb-cf-pop{position:fixed;z-index:2147483000;display:flex;flex-direction:column;background:#fff;color:#102947;border:1px solid #ff6a13;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.22);overflow:hidden;font:14px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:none;letter-spacing:0;font-weight:400}
.lwb-cf-pop h4{margin:0;padding:8px 10px 6px;font-size:13px;font-weight:700;color:#172b48;border-bottom:1px solid #e5e7eb}
.lwb-cf-row{display:flex;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid #e5e7eb;font-size:12.5px;color:#6b7280;flex-wrap:wrap}
.lwb-cf-row button{border:1px solid #d5dde8;background:#fff;border-radius:6px;padding:4px 9px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;color:#172b48}
.lwb-cf-row button.on{background:#102947;border-color:#102947;color:#fff}
.lwb-cf-row .sp{margin-left:auto}
.lwb-cf-row label{display:flex;flex-direction:column;gap:2px;flex:1 1 0;min-width:0;font-size:11.5px;font-weight:600}
.lwb-cf-row label input{height:32px;border:1.5px solid #d5dde8;border-radius:6px;padding:0 6px;font:inherit;font-size:14px;min-width:0;width:100%}
.lwb-cf-pop input[type=search]{flex:0 0 auto;height:36px;border:0;border-bottom:1px solid #e5e7eb;padding:0 10px;font:inherit;font-size:16px;background:#fffbea;outline:none;min-width:0}
.lwb-cf-pop ul{list-style:none;margin:0;padding:4px 0;overflow-y:auto;overscroll-behavior:contain;flex:1 1 auto}
.lwb-cf-pop li label{display:flex;align-items:center;gap:8px;padding:6px 10px;cursor:pointer}
.lwb-cf-pop li label:hover{background:#fef3c7}
.lwb-cf-pop li label small{margin-left:auto;color:#9ca3af;font-size:11.5px}
.lwb-cf-pop li input{width:16px;height:16px;margin:0;flex:0 0 auto;accent-color:#102947}
.lwb-cf-ck{display:flex!important;flex-direction:row!important;align-items:center;gap:8px;font-size:12.5px!important;color:#172b48;cursor:pointer;flex:0 0 auto!important;padding-left:2px}
.lwb-cf-ck input{width:16px!important;height:16px!important;margin:0;accent-color:#102947}
mark.lwb-hit{background:#fde68a;color:inherit;border-radius:2px;padding:0 1px}
.lwb-cf-pop li.none{padding:8px 10px;color:#6b7280;font-style:italic}`;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const norm=s=>String(s??"").toLowerCase().replace(/\s+/g," ").trim();
  const isNum=v=>typeof v==="number"&&Number.isFinite(v);
  const isDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}/.test(v);
  const empty=v=>v==null||v==="";
  let styled=false,open=null;
  function close(){if(!open)return;open.pop.remove();open=null}
  D.addEventListener("mousedown",e=>{if(open&&!open.pop.contains(e.target)&&!e.target.closest("[data-cf]"))close()},true);
  D.addEventListener("keydown",e=>{if(e.key==="Escape"&&open){e.stopPropagation();close()}},true);
  window.addEventListener("resize",()=>{if(open&&!open.pop.contains(D.activeElement))close()});

  function create(o){
    o=o||{};
    if(!styled){styled=true;const s=D.createElement("style");s.textContent=css;D.head.appendChild(s)}
    const state={};      // key -> {f:{col:{...}}, sort:{col,dir}}
    const seen={};       // key -> {head, rows, split}
    const st=k=>state[k]||(state[k]={f:{},sort:null});
    const typeOf=(rows,i)=>{let n=0,d=0,t=0;for(const r of rows){const v=r.data[i];if(empty(v))continue;if(isNum(v))n++;else if(isDate(v))d++;else t++}return t?"text":d&&!n?"date":n?"num":"text"};
    // One value -> the key(s) it is ticked by. Date: the day; number: the number; split: each part.
    const vals=(v,split,t)=>split?String(v??"").split(", ").map(x=>x.trim()).filter(Boolean):
      empty(v)?["(blank)"]:t==="date"?[String(v).slice(0,10)]:t==="num"?[String(Number(v))]:[String(v).trim()||"(blank)"];
    function pass(r,col,f,split){
      const v=r.data[col];
      if(f.set&&!vals(v,split,f.t).some(x=>f.set.has(x)))return false;
      if(f.min!=null||f.max!=null){
        if(empty(v))return false;
        const x=f.t==="date"?String(v).slice(0,10):Number(v);
        if(f.min!=null&&x<f.min)return false;if(f.max!=null&&x>f.max)return false;
      }
      return true;
    }
    function apply(key,head,rows,opt){
      const s=st(key),split=new Set((opt&&opt.split)||[]),list=new Set((opt&&opt.list)||[]),byNum=new Set((opt&&opt.sortNum)||[]);
      seen[key]={head,rows,split,list,byNum};
      // drop filters for columns this view does not have (e.g. head changed)
      for(const c of Object.keys(s.f))if(!head.includes(c))delete s.f[c];
      if(s.sort&&!head.includes(s.sort.col))s.sort=null;
      let out=rows;
      for(const [name,f] of Object.entries(s.f)){const i=head.indexOf(name);if(i<0)continue;out=out.filter(r=>pass(r,i,f,split.has(i)))}
      if(s.sort){const i=head.indexOf(s.sort.col);if(i>=0){const dir=s.sort.dir;out=out.slice().sort((a,b)=>{
        // sortNum column: shown / filtered as text, sorted by the row's number (row.num[i]), e.g. Party Due ₹
        const x=byNum.has(i)?(a.num||{})[i]:a.data[i],y=byNum.has(i)?(b.num||{})[i]:b.data[i];if(empty(x)&&empty(y))return 0;if(empty(x))return 1;if(empty(y))return -1;
        return (isNum(x)&&isNum(y)?x-y:String(x).localeCompare(String(y),undefined,{numeric:true}))*dir})}}
      return out;
    }
    const on=(key,h)=>!!(state[key]&&(state[key].f[h]||(state[key].sort&&state[key].sort.col===h)));
    // label given: the whole head text is the button (click "Sales Person" itself to filter).
    function th(key,head,i,label){
      const h=head[i],s=state[key],ar=s&&s.sort&&s.sort.col===h?(s.sort.dir>0?"▲":"▼"):"▾";
      return '<button type="button" class="lwb-cf'+(label!=null?" lwb-cf-lab":"")+(on(key,h)?" on":"")+'" data-cf="'+i+'" data-cfk="'+esc(key)+'" title="Filter / sort '+esc(h)+'" aria-label="Filter / sort '+esc(h)+'">'+(label!=null?esc(label)+" <i>"+ar+"</i>":ar)+"</button>";
    }
    // What a column's filter box says, like the Category filter on top: All / one value / "3 selected" / ≥ 30.
    const nf=v=>typeof v==="number"?v.toLocaleString("en-IN"):/^\d{4}-\d{2}-\d{2}$/.test(v)?v.slice(8,10)+"/"+v.slice(5,7):String(v);
    const show1=(x,t)=>t==="num"&&x!=="(blank)"?Number(x).toLocaleString("en-IN"):t==="date"&&/^\d{4}-\d{2}-\d{2}$/.test(x)?x.slice(8,10)+"/"+x.slice(5,7)+"/"+x.slice(0,4):x;
    function label(key,h){
      const s=state[key],f=s&&s.f[h],ar=s&&s.sort&&s.sort.col===h?(s.sort.dir>0?" ↑":" ↓"):"";
      if(!f)return "All"+ar;
      if(f.set){const a=[...f.set];return (a.length===1?show1(a[0],f.t):a.length+" selected")+ar}
      return (f.min!=null&&f.max!=null?nf(f.min)+" – "+nf(f.max):f.min!=null?"≥ "+nf(f.min):"≤ "+nf(f.max))+ar;
    }
    const box=(key,head,i)=>'<button type="button" class="lwb-cf-btn'+(on(key,head[i])?" on":"")+'" data-cf="'+i+'" data-cfk="'+esc(key)+'" title="Filter / sort '+esc(head[i])+'"><span>'+esc(label(key,head[i]))+"</span></button>";
    // Desktop: a row of filter boxes under the table head, one per column.
    function row(key,head,cls){return '<tr class="lwb-cf-tr">'+head.map((h,i)=>'<th class="'+(cls?cls(i):"")+'">'+box(key,head,i)+"</th>").join("")+"</tr>"}
    // Phone (no table head): the same boxes with the column name on top, in a grid that opens with one tap.
    function chips(key,head){
      const n=count(key);
      return '<details class="lwb-cf-grid"'+(n?" open":"")+'><summary>⚙ Filter columns'+(n?' <b>'+n+" on</b>":"")+"</summary><div>"+head.map((h,i)=>'<label>'+esc(h)+box(key,head,i)+"</label>").join("")+
        (n?'<button type="button" class="lwb-cf-btn lwb-cf-x" data-cf="x" data-cfk="'+esc(key)+'"><span>✕ Clear all</span></button>':"")+"</div></details>";
    }
    // Computer: one slim row of filter pills ("Customer ▾"; a set filter turns dark: "Customer: Shree ▾"), Mohit 19 Dec 2026.
    function bar(key,head){
      const n=count(key);
      return '<div class="lwb-cf-bar"><span class="lwb-cf-bl">Filter'+(n?' <b>'+n+'</b>':"")+'</span>'+head.map((h,i)=>{const a=on(key,h),v=a?label(key,h):"";
        const t=v.indexOf("All")===0?v.slice(3):": "+v;   // "All ↑" (sort only) -> " ↑"; else ": Shree" / ": 3 selected"
        return '<button type="button" class="lwb-cf-pill'+(a?" on":"")+'" data-cf="'+i+'" data-cfk="'+esc(key)+'" title="Filter / sort '+esc(h)+'"><span>'+esc(h)+(a?"<em>"+esc(t)+"</em>":"")+"</span></button>"}).join("")+
        (n?'<button type="button" class="lwb-cf-pill lwb-cf-px" data-cf="x" data-cfk="'+esc(key)+'"><span>✕ Clear</span></button>':"")+"</div>";
    }
    const count=key=>{const s=state[key];return s?Object.keys(s.f).length+(s.sort?1:0):0};
    function clear(key){delete state[key];close();o.onChange&&o.onChange()}
    const fire=()=>{o.onChange&&o.onChange()};

    function show(btn,key,i){
      close();
      const sv=seen[key];if(!sv)return;
      const h=sv.head[i],s=st(key),split=sv.split.has(i),t=split?"text":typeOf(sv.rows,i),f=s.f[h]||{};
      const range=t!=="text"&&!sv.list.has(i);
      const pop=D.createElement("div");pop.className="lwb-cf-pop";
      const sortTxt=t==="num"||(sv.byNum&&sv.byNum.has(i))?["↑ Low to high","↓ High to low"]:t==="date"?["↑ Oldest first","↓ Newest first"]:["↑ A to Z","↓ Z to A"];
      const sd=s.sort&&s.sort.col===h?s.sort.dir:0;
      let body='<h4>'+esc(h)+'</h4><div class="lwb-cf-row"><button type="button" data-s="1"'+(sd>0?' class="on"':"")+">"+sortTxt[0]+'</button><button type="button" data-s="-1"'+(sd<0?' class="on"':"")+">"+sortTxt[1]+'</button><button type="button" class="sp" data-c="1">Clear</button></div>';
      if(range){const it=t==="date"?"date":"number",mv=x=>x==null?"":esc(x);
        body+='<div class="lwb-cf-row"><label>'+(t==="date"?"From":"Min")+'<input type="'+it+'" data-r="min" value="'+mv(f.min)+'"'+(it==="number"?' inputmode="decimal"':"")+'></label><label>'+(t==="date"?"To":"Max")+'<input type="'+it+'" data-r="max" value="'+mv(f.max)+'"'+(it==="number"?' inputmode="decimal"':"")+"></label></div>"}
      body+='<input type="search" placeholder="Search in '+esc(h)+'..." autocomplete="off"><div class="lwb-cf-row lwb-cf-all"><label class="lwb-cf-ck"><input type="checkbox" data-a="all"> Select all</label><span class="sp"></span></div><ul></ul>';
      pop.innerHTML=body;D.body.appendChild(pop);open={pop,btn};
      pop.addEventListener("click",e=>{
        const b=e.target.closest("button");if(!b)return;
        if(b.dataset.s){const d=Number(b.dataset.s);s.sort=sd===d?null:{col:h,dir:d};close();fire();return}
        if(b.dataset.c){delete s.f[h];if(s.sort&&s.sort.col===h)s.sort=null;close();fire();return}
      });
      const cnt=new Map();for(const r of sv.rows)for(const x of vals(r.data[i],split,t))cnt.set(x,(cnt.get(x)||0)+1);
      const list=[...cnt].sort(split?(a,b)=>b[1]-a[1]:t==="num"?(a,b)=>(a[0]==="(blank)")-(b[0]==="(blank)")||Number(a[0])-Number(b[0]):t==="date"?(a,b)=>b[0].localeCompare(a[0]):(a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));
      const sel=new Set(f.set||[]);
      const q=pop.querySelector("input[type=search]"),ul=pop.querySelector("ul"),lab=pop.querySelector(".lwb-cf-all .sp"),all=pop.querySelector("[data-a=all]");
      const shown=()=>{const w=norm(q.value).split(" ").filter(Boolean);return list.filter(([x])=>{const n=norm(show1(x,t))+" "+norm(x);return w.every(t=>n.includes(t))})};
      const save=()=>{const cur=s.f[h]||{};const nf2={t};if(sel.size)nf2.set=new Set(sel);if(cur.min!=null)nf2.min=cur.min;if(cur.max!=null)nf2.max=cur.max;
        if(nf2.set||nf2.min!=null||nf2.max!=null)s.f[h]=nf2;else delete s.f[h];fire()};
      const draw=()=>{const sh=shown();
        ul.innerHTML=sh.length?sh.slice(0,400).map(([x,n])=>'<li><label><input type="checkbox" value="'+esc(x)+'"'+(sel.has(x)?" checked":"")+">"+esc(show1(x,t))+"<small>"+n+"</small></label></li>").join(""):'<li class="none">Nothing found</li>';
        const on=sh.filter(([x])=>sel.has(x)).length;all.checked=!!sh.length&&on===sh.length;all.indeterminate=on>0&&on<sh.length;
        lab.textContent=sel.size?sel.size+" ticked":"Showing all"};
      ul.addEventListener("change",e=>{const c=e.target;if(c.type!=="checkbox")return;c.checked?sel.add(c.value):sel.delete(c.value);draw();save()});
      all.addEventListener("change",()=>{const sh=shown();if(all.checked)for(const [x] of sh)sel.add(x);else for(const [x] of sh)sel.delete(x);draw();save()});
      q.addEventListener("input",draw);draw();
      if(range){
        const rd=()=>{const g=n=>{const x=pop.querySelector('[data-r="'+n+'"]').value;return x===""?null:t==="date"?x:Number(x)};
          const nf2={t,min:g("min"),max:g("max")};if(sel.size)nf2.set=new Set(sel);
          if(nf2.set||nf2.min!=null||nf2.max!=null)s.f[h]=nf2;else delete s.f[h];fire()};
        pop.querySelectorAll("[data-r]").forEach(x=>x.addEventListener("change",rd));
      }
      const F=window.LWBFit,r=F?F.rect(btn):btn.getBoundingClientRect(),vw=F?F.vw():innerWidth,vh=F?F.vh():innerHeight,w=Math.min(vw-16,310);
      const left=Math.max(8,Math.min(r.left,vw-w-8)),below=vh-r.bottom-8,above=r.top-8,up=below<240&&above>below;
      pop.style.width=w+"px";pop.style.left=left+"px";pop.style.maxHeight=Math.min(400,up?above:below)+"px";
      if(up)pop.style.bottom=(vh-r.top+4)+"px";else pop.style.top=(r.bottom+4)+"px";
      const fi=pop.querySelector("input[type=search]");if(fi&&!("ontouchstart" in window))fi.focus({preventScroll:true});
    }
    D.addEventListener("click",e=>{
      const b=e.target.closest("[data-cf]");if(!b||!seen[b.dataset.cfk])return;
      e.preventDefault();e.stopPropagation();
      if(b.dataset.cf==="x"){clear(b.dataset.cfk);return}
      if(open&&open.btn===b){close();return}
      show(b,b.dataset.cfk,Number(b.dataset.cf));
    },true);
    // Sort from outside (phone filter menu, lwb-phone.js): col null = the list's own order.
    const sorted=key=>state[key]&&state[key].sort||null;
    const sort=(key,col,dir)=>{st(key).sort=col?{col,dir}:null;close();fire()};
    return {apply,th,row,chips,bar,count,clear,close,sort,sorted};
  }
  // Yellow-mark the words of a page search inside el (text only; buttons and inputs left alone).
  function mark(el,q){
    if(!el)return;const w=norm(q).split(" ").filter(x=>x.length>1);if(!w.length)return;
    const re=new RegExp("("+w.map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|")+")","gi");
    const tw=D.createTreeWalker(el,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest("button,input,select,textarea,mark,script,style")?2:re.test(n.nodeValue)?(re.lastIndex=0,1):2});
    const hits=[];while(tw.nextNode())hits.push(tw.currentNode);
    for(const n of hits){const f=D.createDocumentFragment();String(n.nodeValue).split(re).forEach((p,k)=>{if(!p)return;if(k%2){const m=D.createElement("mark");m.className="lwb-hit";m.textContent=p;f.appendChild(m)}else f.appendChild(D.createTextNode(p))});n.replaceWith(f)}
  }
  window.LWBCol={create,mark};
})();
