/* Task Center (Mohit, 11 Dec 2026): one page for who has which task, how much is done, what is late.
   Used by tasks.html for Admin / Sales Head / Godown Manager. Data: lwb_task_center(p_days) (lwb_task_center_setup.sql); Admin edits the tree with lwb_task_set_boss (lwb_task_tree_setup.sql).
   LWBTaskCenter.mount(box, {client, view:"ov"|"tree", mine:()=>[tasks], onPerson(id,name), onTask(id)}) */
(function(){
  const CSS=`
  .tc-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 10px}.tc-bar .sp{flex:1}
  .tc-chip{border:1.5px solid var(--erp-line);background:#fff;border-radius:16px;padding:4px 11px;font:inherit;font-size:12.5px;font-weight:700;color:var(--erp-muted);cursor:pointer}
  .tc-chip.on{background:var(--erp-red);border-color:var(--erp-red);color:#fff}
  .tc-k{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:0 0 10px}
  .tc-kp{border-radius:10px;padding:8px 11px;border:1.5px solid transparent;text-align:left;font:inherit;cursor:default;min-width:0}
  .tc-kp b{display:block;font-size:22px;line-height:1.1}.tc-kp span{display:block;font-size:12px;font-weight:700;color:#435264}.tc-kp small{display:block;font-size:11px;color:var(--erp-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tc-k1{background:#fff4dc;border-color:#ffb385}.tc-k1 b{color:#b26b00}.tc-k2{background:#e5f5ec;border-color:#bfe3cd}.tc-k2 b{color:#13824a}
  .tc-k3{background:#fdecec;border-color:#f3c2c2}.tc-k3 b{color:#c62828}.tc-k4{background:#e4ecf6;border-color:#d0def0}.tc-k4 b{color:#3a6496}.tc-k5{background:#e3e9f1;border-color:#bccadc}.tc-k5 b{color:#102846}
  .tc-g{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:10px;align-items:start}.tc-g>*{min-width:0}
  .tc-card{background:#fff;border:1px solid var(--erp-line);border-radius:12px;padding:10px 12px;min-width:0}
  .tc-card h3{margin:0 0 6px;font-size:14.5px;display:flex;align-items:center;gap:6px}.tc-card h3 .sp{flex:1}.tc-card h3 button{border:0;background:none;color:var(--erp-red);font:inherit;font-size:12px;font-weight:700;cursor:pointer;padding:0}
  .tc-row{display:grid;grid-template-columns:minmax(0,1.6fr) 62px 62px 62px 58px minmax(110px,1fr) 58px;gap:6px;align-items:center;padding:5px 4px;border-bottom:1px solid #e8ecf1}
  .tc-row.tap{cursor:pointer}.tc-row.tap:hover{background:#f5f8fa}
  .tc-row:last-child{border-bottom:0}.tc-row.h{font-size:10.5px;text-transform:uppercase;letter-spacing:.3px;color:var(--erp-muted);font-weight:700;border-bottom:1.5px solid var(--erp-line)}
  .tc-row .n{text-align:center;font-weight:800;font-size:14px}.tc-row.h .n{font-size:10.5px;font-weight:700}
  .tc-who{display:flex;align-items:center;gap:7px;min-width:0}.tc-who>div{min-width:0}.tc-who b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tc-who small{display:block;font-size:11px;color:var(--erp-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tc-av{width:26px;height:26px;border-radius:50%;flex:none;display:inline-flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:800;background:#e3e8ef;color:#102846}
  .tc-av.sales{background:#ffe3c2;color:#8a4b00}.tc-av.warehouse{background:#dbe7fb;color:#235695}.tc-av.accounts{background:#e3ebf6;color:#3a6496}.tc-av.admin{background:#ff6a13;color:#102846}.tc-av.driver,.tc-av.transport{background:#dce2e9;color:#b84300}
  .tc-pc{display:flex;align-items:center;gap:6px}.tc-pc i{flex:1;height:8px;border-radius:5px;background:#e4e8ed;overflow:hidden;display:block}.tc-pc i>u{display:block;height:100%;border-radius:5px;background:#13824a}
  .tc-pc.a i>u{background:#e0a21b}.tc-pc.r i>u{background:#e05252}.tc-pc b{font-size:12.5px;min-width:36px;text-align:right}
  .tc-pc.g b{color:#13824a}.tc-pc.a b{color:#b26b00}.tc-pc.r b{color:#c62828}.tc-pc.x b{color:var(--erp-muted)}
  .c-a{color:#b26b00}.c-g{color:#13824a}.c-r{color:#c62828}.c-m{color:#8c9eb3}
  .tc-open{height:28px;padding:0 9px;border:1.5px solid var(--erp-line);border-radius:7px;background:#fff;font:inherit;font-size:12px;font-weight:700;cursor:pointer;color:var(--erp-ink)}
  .tc-donut{width:136px;height:136px;border-radius:50%;margin:4px auto 8px;display:flex;align-items:center;justify-content:center}
  .tc-donut>div{width:100px;height:100px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center}.tc-donut b{font-size:26px}.tc-donut small{font-size:11px;color:var(--erp-muted);font-weight:700}
  .tc-leg{display:grid;grid-template-columns:repeat(3,1fr);text-align:center}.tc-leg b{display:block;font-size:17px}.tc-leg small{font-size:11px;color:var(--erp-muted);font-weight:600}
  .tc-tk{display:grid;grid-template-columns:4px minmax(0,1fr) auto;gap:8px;padding:6px 0;border-bottom:1px solid #e8ecf1;align-items:center;cursor:pointer}.tc-tk:last-child{border-bottom:0}
  .tc-tk>i{align-self:stretch;border-radius:3px;background:#e0a21b}.tc-tk>i.r{background:#e05252}.tc-tk>i.b{background:#235695}.tc-tk>i.p{background:#3a6496}
  .tc-tk b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tc-tk small{display:block;font-size:11.5px;color:var(--erp-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tc-pl{display:inline-block;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:800;white-space:nowrap}
  .tc-pl.r{background:#fdecec;color:#c62828}.tc-pl.a{background:#fff4dc;color:#b26b00}.tc-pl.p{background:#e4ecf6;color:#3a6496}.tc-pl.b{background:#e8f0fc;color:#235695}.tc-pl.u{background:#c62828;color:#fff}
  .tc-none{font-size:13px;color:var(--erp-muted);padding:8px 2px}
  .tc-tree .tc-row.l1{background:#f5f6f7;border:1px solid #d7dfe9;border-radius:8px;margin-top:5px}
  .tc-tree .tc-who{padding-left:calc(var(--lv,0) * 22px);position:relative}
  .tc-tree .tc-row.kid .tc-who:before{content:"";position:absolute;left:calc(var(--lv) * 22px - 14px);top:-8px;height:22px;width:10px;border-left:2px solid #cbd3dd;border-bottom:2px solid #cbd3dd;border-bottom-left-radius:6px}
  .tc-note{font-size:11.5px;color:var(--erp-muted);margin-top:6px}
  .tc-ed{font-size:12.5px!important;height:30px!important;min-height:0!important;line-height:1.2!important;padding:2px 6px!important;box-sizing:border-box;max-width:100%;border:1.5px solid #ff6a13;border-radius:7px;background:#fffaf0;font:inherit;font-size:12px;font-weight:700;color:var(--erp-ink);padding:0 4px;min-width:0;width:100%}
  .tc-ed.auto{border-color:var(--erp-line);background:#fff;color:var(--erp-muted);font-weight:600}
  .tc-tree.edit .tc-row{grid-template-columns:minmax(0,1fr) 62px 62px minmax(150px,300px)}
  .tc-pin{display:inline-block;font-size:10px;font-weight:800;color:#8a6a12;background:#fbf1d6;border-radius:8px;padding:0 6px;margin-left:4px;vertical-align:1px}
  .tc-rules{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:6px 12px;margin:0 0 4px}
  .tc-rule{display:flex;gap:7px;align-items:flex-start;font-size:12.5px;line-height:1.35;min-width:0}.tc-rule>div{min-width:0}.tc-rule b{overflow-wrap:anywhere}.tc-rule small{color:var(--erp-muted)}
  .tc-rule .tc-pl{flex:none;margin-top:1px}
  .tc-edbtn{height:30px;padding:0 11px;border:1.5px solid #ff6a13;border-radius:8px;background:#fffaf0;color:#8a6a12;font:inherit;font-size:12.5px;font-weight:800;cursor:pointer}
  .tc-edbtn.on{background:#ff6a13;color:#102947}
  .tc-tbl{width:100%;border-collapse:collapse}.tc-tbl th{font-size:10.5px;text-transform:uppercase;letter-spacing:.3px;color:var(--erp-muted);text-align:left;padding:4px 5px;border-bottom:1.5px solid var(--erp-line);font-weight:700}
  .tc-tbl td{padding:6px 5px;border-bottom:1px solid #e8ecf1;vertical-align:middle;font-size:13px}.tc-tbl tr:last-child td{border-bottom:0}.tc-tbl .n{text-align:right;font-weight:800;white-space:nowrap}
  .tc-tbl a.tc-go,.tc-go{display:inline-flex;align-items:center;height:28px;padding:0 10px;border-radius:7px;background:#13824a;color:#fff!important;font-weight:800;font-size:12px;text-decoration:none;white-space:nowrap;border:0;cursor:pointer;font-family:inherit}
  .tc-go.g{background:#fff;color:var(--erp-ink)!important;border:1.5px solid var(--erp-line)}
  .sp-only{display:none}@media(max-width:700px){.sp-only{display:inline}}.tc-rl{padding:5px 0;border-bottom:1px solid #e8ecf1;font-size:12.5px}.tc-rl:last-child{border:0}.tc-rl small{display:block;color:var(--erp-muted);font-size:11.5px}
  .tc-f{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px}.tc-f .w{grid-column:1/-1}.tc-f label{display:block;font-size:11.5px;font-weight:700;color:#435264;margin-bottom:3px}
  .tc-f input,.tc-f select,.tc-f textarea{width:100%;box-sizing:border-box;border:1.5px solid var(--erp-line);border-radius:7px;font:inherit;font-size:13px;padding:6px 8px;background:#fff;min-width:0}
  .tc-f textarea{min-height:66px;resize:vertical;text-transform:none!important}
  .tc-chips{display:flex;gap:5px;flex-wrap:wrap}.tc-chips button{border:1.5px solid var(--erp-line);background:#fff;border-radius:15px;padding:4px 10px;font:inherit;font-size:12px;font-weight:700;color:#435264;cursor:pointer}
  .tc-chips button.on{background:var(--erp-ink,#102846);border-color:var(--erp-ink,#102846);color:#fff}
  .tc-ppl{display:flex;flex-wrap:wrap;gap:4px;max-height:150px;overflow:auto;border:1.5px solid var(--erp-line);border-radius:8px;padding:5px}
  .tc-ppl label{display:inline-flex;gap:4px;align-items:center;font-size:12px;border:1px solid var(--erp-line);border-radius:12px;padding:2px 8px;font-weight:600;margin:0;color:var(--erp-ink)}
  .tc-ppl label input{width:auto}
  .tc-btns{display:flex;gap:6px;justify-content:flex-end;margin-top:9px;flex-wrap:wrap}
  .tc-rep{padding:7px 0;border-bottom:1px solid #e8ecf1}.tc-rep:last-child{border:0}.tc-rep .q{font-size:11px;color:var(--erp-muted);font-weight:700;margin-top:3px}.tc-rep .a{font-size:13px;white-space:pre-wrap}
  @media(max-width:700px){.tc-tbl .hp{display:none}.tc-ex{display:none}.tc-tbl td:last-child{white-space:normal!important;width:1%}.tc-tbl td:last-child .tc-go+.tc-go{margin-top:4px}.tc-tbl td .tc-go{padding:0 7px;height:26px}.tc-f{grid-template-columns:1fr}.tc-tbl td{font-size:12.5px;padding:6px 3px}.tc-tbl th{padding:4px 3px}}
  @media(max-width:1100px){.tc-g{grid-template-columns:1fr}.tc-g>.tc-side{order:-1}.tc-k{grid-template-columns:repeat(4,minmax(0,1fr))}.tc-k .tc-k4{display:none}}
  @media(max-width:700px){
    .tc-bar .tc-note{display:none}.tc-chip{padding:3px 10px}.tc-donut-card{display:none}
    .tc-k{gap:5px}.tc-kp span{font-size:11px}.tc-kp small{font-size:10px}
    .tc-row{grid-template-columns:minmax(0,1fr) 46px 34px 84px;gap:4px;padding:6px 2px}.tc-row.h .n,.tc-row.h{font-size:9.5px;letter-spacing:0}
    .tc-row>.d,.tc-row>.o,.tc-row>.go{display:none}.tc-row .n{font-size:13.5px}
    .tc-pc b{min-width:30px;font-size:12px}.tc-kp b{font-size:19px}.tc-kp{padding:6px 8px}
    .tc-tree .tc-who{padding-left:calc(var(--lv,0) * 14px)}.tc-tree .tc-row.kid .tc-who:before{left:calc(var(--lv) * 14px - 11px);width:8px}
    .tc-who b{font-size:12.5px}
    .tc-tree.edit .tc-row{grid-template-columns:minmax(0,1fr) 40px 40px 128px}.tc-tree.edit .tc-row>.d,.tc-tree.edit .tc-row>.o{display:block}
    .tc-rules{grid-template-columns:1fr}
  }`;
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const ini=n=>String(n||"?").trim().split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  const pctCls=p=>p==null?"x":p>=70?"g":p>=40?"a":"r";
  const bar=p=>'<div class="tc-pc '+pctCls(p)+'"><i><u style="width:'+(p||0)+'%"></u></i><b>'+(p==null?"—":p+"%")+"</b></div>";
  const old=d=>d==null?'<span class="c-m">—</span>':'<span class="'+(d>=4?"c-r":"c-m")+'" style="font-weight:700;font-size:12.5px">'+(d===0?"today":d+" d")+"</span>";
  let o=null,box=null,days=7,data=null,err="",busy=false,edit=false,saving="";
  let plans=null,planErr="",planEdit=null,repOpen=0,repDay=null,repBusy=false;

  function style(){if(document.getElementById("tcCss"))return;const s=document.createElement("style");s.id="tcCss";s.textContent=CSS;document.head.appendChild(s)}
  async function load(){
    if(busy)return;busy=true;
    const r=await o.client.rpc("lwb_task_center",{p_days:days});
    busy=false;err=r.error?(/lwb_task_center/.test(r.error.message)?"Task Center setup is pending. Try again in a few minutes.":r.error.message):"";data=r.error?null:r.data;draw();
  }
  const people=()=>(data&&data.people)||[];
  function totals(list){
    const t={pending:0,done_today:0,overdue:0,auto_open:0,done_period:0,oldest:null,busy:0};
    list.forEach(p=>{t.pending+=p.pending;t.done_today+=p.done_today;t.overdue+=p.overdue;t.auto_open+=p.auto_open;t.done_period+=p.done_period;
      if(p.oldest!=null&&(t.oldest==null||p.oldest>t.oldest))t.oldest=p.oldest;if(p.pending)t.busy++});
    t.pct=t.done_period+t.pending?Math.round(100*t.done_period/(t.done_period+t.pending)):null;return t;
  }
  const period=()=>days===1?"today":days===7?"7 days":"30 days";
  function head(){
    return '<div class="tc-bar"><span class="tc-note" style="margin:0">Done % = done in '+period()+' ÷ (done + still pending)</span><span class="sp"></span>'+
      [[1,"Today"],[7,"7 days"],[30,"Month"]].map(([d,t])=>'<button type="button" class="tc-chip'+(days===d?" on":"")+'" data-tcd="'+d+'">'+t+"</button>").join("")+"</div>";
  }
  function kpis(t){
    const K=(c,n,l,s)=>'<div class="tc-kp '+c+'"><b>'+n+"</b><span>"+l+"</span><small>"+(s||"&nbsp;")+"</small></div>";
    return '<div class="tc-k">'+K("tc-k1",t.pending,"Pending now",t.busy+" "+(t.busy===1?"person":"people"))+K("tc-k2",t.done_today,"Done today",t.done_period+" in "+period())+
      K("tc-k3",t.overdue,"Overdue",t.oldest!=null?"oldest "+t.oldest+" day"+(t.oldest===1?"":"s"):"")+K("tc-k4",t.auto_open,"Auto tasks open","made by the system")+
      K("tc-k5",t.pct==null?"—":t.pct+"%","Team done",period())+"</div>";
  }
  const hdr='<div class="tc-row h"><div>Person</div><div class="n">Pending</div><div class="n d">Done today</div><div class="n">Late</div><div class="n o">Oldest</div><div>Done %</div><div class="go"></div></div>';
  function row(p,cls,lv,team){
    const v=team||p;
    return '<div class="tc-row tap '+(cls||"")+'" data-tcp="'+esc(p.id)+'" data-tcn="'+esc(p.name)+'" style="--lv:'+(lv||0)+'"><div class="tc-who"><span class="tc-av '+esc(p.role)+'">'+esc(ini(p.name))+'</span><div><b>'+esc(p.name)+(p.id===data.me?" (you)":"")+(p.up_manual?'<span class="tc-pin" title="Set by Admin">📌 set</span>':"")+"</b><small>"+esc(p.role_label)+
      (team?" · team "+team.size:"")+(p.requests?" · ⬆ "+p.requests+" request"+(p.requests>1?"s":""):"")+(p.auto_open?" · ⚙ "+p.auto_open+" auto":"")+(p.given_open?" · gave "+p.given_open:"")+"</small></div></div>"+
      '<div class="n c-a">'+v.pending+'</div><div class="n d c-g">'+v.done_today+'</div><div class="n '+(v.overdue?"c-r":"c-m")+'">'+v.overdue+'</div><div class="n o">'+old(v.oldest)+"</div><div>"+bar(v.pct!==undefined?v.pct:v.done_pct)+"</div>"+
      '<div class="go"><button type="button" class="tc-open" data-tcp="'+esc(p.id)+'" data-tcn="'+esc(p.name)+'">Tasks</button></div></div>';
  }
  function mineCard(){
    const list=(o.mine&&o.mine())||[],today=data.today;
    const late=x=>Math.round((Date.parse(today+"T00:00:00Z")-Date.parse(x.due_date+"T00:00:00Z"))/864e5);
    list.sort((a,b)=>late(b)-late(a));
    return '<div class="tc-card"><h3>🖐 Waiting on you <span class="sp"></span>'+(list.length?'<span class="tc-pl r">'+list.length+"</span>":"")+"</h3>"+
      (list.length?list.slice(0,6).map(x=>{const d=late(x),auto=!!(x.auto_key||x.ref_type);
        return '<div class="tc-tk" data-tct="'+x.id+'"><i class="'+(d>0?"r":auto?"p":x.status==="IN_PROGRESS"?"b":"")+'"></i><div><b>'+esc(x.title)+"</b><small>"+(auto?"⚙ Auto":"from "+esc(x.assigned_by_name||"Staff"))+" · TSK-"+x.id+"</small></div>"+
          (d>0?'<span class="tc-pl r">'+d+" d late</span>":d===0?'<span class="tc-pl a">Today</span>':'<span class="tc-pl b">'+esc(x.due_date.slice(8,10)+"/"+x.due_date.slice(5,7))+"</span>")+"</div>"}).join("")+
        (list.length>6?'<div class="tc-note">+'+(list.length-6)+" more in Task list</div>":""):'<div class="tc-none">✓ Nothing pending with you.</div>')+"</div>";
  }
  function overview(){
    const P=people(),t=totals(P);
    const list=P.filter(p=>p.pending||p.done_period||p.id===data.me).sort((a,b)=>b.overdue-a.overdue||(b.oldest||0)-(a.oldest||0)||b.pending-a.pending||a.name.localeCompare(b.name));
    const g=t.done_period,pe=t.pending-t.overdue,tot=g+t.pending||1,a1=Math.round(100*g/tot),a2=a1+Math.round(100*pe/tot);
    return head()+kpis(t)+'<div class="tc-g"><div class="tc-card"><h3>👥 Who has what <span class="sp"></span><button type="button" data-tcv="tree">Team tree →</button></h3>'+hdr+
      (list.length?list.map(p=>row(p)).join(""):'<div class="tc-none">No task in '+period()+".</div>")+
      '<div class="tc-note">Late first. Red “Oldest” = pending 4 days or more. Tap a person to see the tasks.</div></div>'+
      '<div class="tc-side" style="display:grid;gap:10px">'+mineCard()+'<div class="tc-card tc-donut-card"><h3>📈 Overall progress <span class="sp"></span><span class="tc-pl b">'+period()+"</span></h3>"+
      '<div class="tc-donut" style="background:conic-gradient(#13824a 0 '+a1+'%,#e0a21b '+a1+"% "+a2+'%,#e05252 '+a2+'% 100%)"><div><b>'+(t.pct==null?"—":t.pct+"%")+"</b><small>Completed</small></div></div>"+
      '<div class="tc-leg"><div><b class="c-g">'+g+'</b><small>Done</small></div><div><b class="c-a">'+pe+'</b><small>Pending</small></div><div><b class="c-r">'+t.overdue+"</b><small>Overdue</small></div></div></div></div></div>";
  }
  function rules(){
    const R=(c,who,to,note)=>'<div class="tc-rule"><span class="tc-pl '+c+'">'+who+"</span><div><b>→ "+to+"</b>"+(note?"<br><small>"+note+"</small>":"")+"</div></div>";
    return '<div class="tc-card" style="margin-bottom:10px"><h3>🔑 Who can give a task to whom</h3><div class="tc-rules">'+
      R("u","Admin","anyone","Sales Head, Godown Manager, Accounts, Salesman, Driver")+
      R("b","Sales Head","own level + all below","Godown Manager, Accounts, Salesman, Driver")+
      R("b","Godown Manager","Accounts, Salesman, Driver","+ his team in this tree")+
      R("p","Accounts","Salesman, Driver","+ his team in this tree")+
      R("a","Salesman / Driver","own level","+ his team in this tree")+
      R("r","Anyone","⬆ Request to a senior / Admin","Normal only, no reminder popup. Shows as “⬆ Request” in his list.")+
      "</div></div>";
  }
  function tree(){
    const P=people(),by=new Map(P.map(p=>[p.id,p])),kids=new Map();
    P.forEach(p=>{const up=p.up_id&&by.has(p.up_id)&&p.up_id!==p.id?p.up_id:null;p._up=up;if(up){if(!kids.has(up))kids.set(up,[]);kids.get(up).push(p)}});
    const below=p=>{const all=[];const seen=new Set([p.id]);const walk=x=>(kids.get(x.id)||[]).forEach(k=>{if(seen.has(k.id))return;seen.add(k.id);all.push(k);walk(k)});walk(p);return all};
    const sum=p=>{const all=[p].concat(below(p));const t=totals(all);t.size=all.length-1;return t};
    const order=(a,b)=>(a.role_label>b.role_label?1:a.role_label<b.role_label?-1:0)||b.overdue-a.overdue||a.name.localeCompare(b.name);
    const ed=edit&&data.can_edit;
    const pick=p=>{if(p.role==="admin")return '<span class="c-m" style="font-size:12px">Top</span>';
      const no=new Set([p.id].concat(below(p).map(x=>x.id)));
      return '<select class="tc-ed'+(p.up_manual?"":" auto")+'" data-tcb="'+esc(p.id)+'"'+(saving===p.id?" disabled":"")+'><option value="">Auto'+(p._up&&!p.up_manual?" ("+esc(by.get(p._up).name)+")":"")+"</option>"+
        P.filter(x=>!no.has(x.id)).sort((a,b)=>(a.role==="admin"?-1:b.role==="admin"?1:0)||order(a,b)).map(x=>'<option value="'+esc(x.id)+'"'+(p.up_manual&&p.up_id===x.id?" selected":"")+">"+esc(x.name)+" · "+esc(x.role_label)+"</option>").join("")+"</select>"};
    const erow=(p,cls,lv,team)=>{const v=team||p;
      return '<div class="tc-row '+(cls||"")+'" style="--lv:'+(lv||0)+'"><div class="tc-who"><span class="tc-av '+esc(p.role)+'">'+esc(ini(p.name))+'</span><div><b>'+esc(p.name)+(p.up_manual?'<span class="tc-pin">📌 set</span>':"")+"</b><small>"+esc(p.role_label)+(team?" · team "+team.size:"")+"</small></div></div>"+
        '<div class="n c-a">'+v.pending+'</div><div class="n '+(v.overdue?"c-r":"c-m")+'">'+v.overdue+"</div><div>"+pick(p)+"</div></div>"};
    const out=[];const seen=new Set();
    const walk=(p,lv)=>{if(seen.has(p.id))return;seen.add(p.id);const k=kids.get(p.id)||[];
      out.push((ed?erow:row)(p,(lv===1&&k.length?"l1 ":"")+(lv?"kid":""),lv,k.length?sum(p):null));k.slice().sort(order).forEach(c=>walk(c,lv+1))};
    P.filter(p=>!p._up).sort((a,b)=>(a.role==="admin"?-1:b.role==="admin"?1:0)||order(a,b)).forEach(p=>walk(p,0));
    P.forEach(p=>walk(p,0)); // anyone left by a loop shows at the top level
    const eh='<div class="tc-row h"><div>Person</div><div class="n">Pending</div><div class="n">Late</div><div>Reports to</div></div>';
    return head()+rules()+'<div class="tc-card tc-tree'+(ed?" edit":"")+'"><h3>🌳 Team tree <span class="sp"></span>'+
      (data.can_edit?'<button type="button" class="tc-edbtn'+(ed?" on":"")+'" data-tce="1">'+(ed?"✓ Done":"✏️ Edit tree")+"</button>":"")+"</h3>"+
      (ed?'<div class="tc-note" style="margin:0 0 6px;color:#8a6a12;font-weight:700">Pick “Reports to” for a person. It saves at once. Auto = salesman under his Sales Head, others under the senior who gives them most tasks.</div>':"")+
      (ed?eh:hdr)+out.join("")+'<div class="tc-note">A row with a team = own tasks + everyone below. 📌 = set by Admin; the boss can give tasks to his team and sees their tasks.</div></div>';
  }

  /* ---- Approval tasks, Outstanding, Reporting (Mohit, 11 Dec 2026; lwb_task_auto_links_setup.sql, lwb_task_report_setup.sql) ---- */
  const inr=n=>{n=Number(n)||0;const a=Math.abs(n);return (n<0?"−":"")+"₹"+(a>=1e7?(a/1e7).toFixed(2)+" Cr":a>=1e5?(a/1e5).toFixed(2)+" L":Math.round(a).toLocaleString("en-IN"))};
  const isAdm=()=>data&&data.role==="admin";
  const open=k=>((o.tasks&&o.tasks())||[]).filter(x=>(x.status==="OPEN"||x.status==="IN_PROGRESS")&&k(String(x.auto_key||""))&&(isAdm()||data.role==="manager"||x.assigned_to===data.me));
  const ago=d=>d?Math.max(0,Math.round((Date.parse(data.today+"T00:00:00Z")-Date.parse(String(d).slice(0,10)+"T00:00:00Z"))/864e5)):null;
  const K=(c,n,l,s)=>'<div class="tc-kp '+c+'"><b>'+n+"</b><span>"+l+"</span><small>"+(s||"&nbsp;")+"</small></div>";
  function apView(){
    const L=open(k=>k.startsWith("APPR_")).map(x=>({x,d:x.auto_data||{}})).sort((a,b)=>(a.d.pos||99)-(b.d.pos||99)||String(a.x.assigned_to_name).localeCompare(b.x.assigned_to_name));
    const tot=L.reduce((t,r)=>t+(r.d.count||0),0),late=L.filter(r=>ago(r.d.oldest)>=2),money=L.reduce((t,r)=>t+(Number(r.d.amount)||0),0),ppl=new Set(L.map(r=>r.x.assigned_to)).size;
    const R=(a,b)=>'<div class="tc-rl"><b>'+a+"</b><small>"+b+"</small></div>";
    return '<div class="tc-k">'+K("tc-k4",tot,"Approvals waiting",L.length+" tasks")+K("tc-k3",late.length,"Waiting 2+ days",late.length?"oldest "+Math.max(...late.map(r=>ago(r.d.oldest)))+" d":"")+K("tc-k1",ppl,"People","with approvals")+K("tc-k5",inr(money),"Money waiting","")+"</div>"+
      '<div class="tc-g"><div class="tc-card"><h3>⚙ Approval tasks — who has what</h3>'+(L.length?'<table class="tc-tbl"><tr><th>Approval</th><th>With</th><th class="n">Items</th><th class="n hp">₹</th><th class="n">Old</th><th></th></tr>'+
      L.map(({x,d})=>{const a=ago(d.oldest);return "<tr><td><b>"+esc((d.icon||"⚙")+" "+(d.title||x.title))+"</b>"+(a>=2?' <span class="tc-pl r">late</span>':"")+'</td><td>'+esc(x.assigned_to_name||"")+(x.assigned_to===data.me?" (you)":"")+
        '</td><td class="n c-a">'+(d.count||0)+'</td><td class="n hp">'+(d.amount!=null?inr(d.amount):'<span class="c-m">—</span>')+'</td><td class="n '+(a>=2?"c-r":"c-m")+'">'+(a==null?"—":a?a+" d":"today")+
        '</td><td><a class="tc-go" href="approvals.html#'+esc(d.kind||"")+'">Open</a></td></tr>'}).join("")+"</table>":'<div class="tc-none">✓ Nothing waiting for approval.</div>')+
      '<div class="tc-note">Updates by itself every 10 minutes. A task closes when its list is empty. '+(isAdm()?"Admin can open any row and approve.":"You see the approvals that are yours.")+"</div></div>"+
      '<div class="tc-side tc-card"><h3>🔀 Who gets which approval</h3>'+R("Sales Head of the party","New order · Market order · Order change · Loaded qty · Stock transfer · Driver return · Labour cash · New party")+
      R("Admin","Low rate · Driver trip rent · Bank payment check · Sales return · Old cash payment change")+R("No Sales Head found","→ Admin")+'<div class="tc-note">Party → its salesman → his Sales Head (Team tree).</div></div></div>';
  }
  function osView(){
    const L=open(k=>k==="OUTSTANDING"||k==="OUTSTANDING_NOHEAD").map(x=>({x,d:x.auto_data||{}})).sort((a,b)=>(a.d.nohead?1:0)-(b.d.nohead?1:0)||(b.d.due||0)-(a.d.due||0));
    const S=f=>L.reduce((t,r)=>t+(Number(r.d[f])||0),0),nh=L.find(r=>r.d.nohead);
    const steps=nh?(nh.x.checklist||[]).filter(s=>!s.d):[];
    return '<div class="tc-k">'+K("tc-k3",inr(S("due")),"Outstanding",S("parties")+" parties")+K("tc-k1",inr(S("over30")),"Over 30 days","")+K("tc-k2",inr(S("today")),"Collected today","")+
      K("tc-k4",nh?nh.d.parties:0,"Parties without Sales Head",nh?inr(nh.d.due):"")+"</div>"+
      '<div class="tc-g"><div class="tc-card"><h3>₹ Collect payment — by Sales Head</h3>'+(L.length?'<table class="tc-tbl"><tr><th>Sales Head</th><th class="n">Parties</th><th class="n">Due</th><th class="n hp">&gt; 30 d</th><th class="n">Today</th><th></th></tr>'+
      L.map(({x,d})=>"<tr"+(d.nohead?' style="background:#fff8ea"':"")+"><td><b>"+esc(d.nohead?"No Sales Head yet":x.assigned_to_name)+"</b>"+(d.nohead?'<small style="display:block;color:var(--erp-muted);font-size:11px">task with '+esc(x.assigned_to_name)+"</small>":"")+
        '</td><td class="n">'+(d.parties||0)+'</td><td class="n c-r">'+inr(d.due)+'</td><td class="n hp c-r">'+inr(d.over30)+'</td><td class="n c-g">'+(d.today?inr(d.today):"—")+
        '</td><td><button type="button" class="tc-go g" data-tct="'+x.id+'">Parties</button></td></tr>').join("")+"</table>":'<div class="tc-none">✓ No party has money due.</div>')+
      '<div class="tc-note">One task per Sales Head, parties oldest first. A party ticks by itself when its payment is entered. Updates every 10 minutes.</div></div>'+
      '<div class="tc-side tc-card"><h3>❓ Parties without Sales Head <span class="sp"></span>'+(steps.length?'<span class="tc-pl r">'+steps.length+"</span>":"")+"</h3>"+
      (steps.length?steps.slice(0,6).map(s=>{const p=String(s.t).split(" · ");return '<div class="tc-rl"><b>'+esc(p[0])+'</b><small><b class="c-r">'+esc(p[1]||"")+"</b>"+(p[2]?" · "+esc(p[2])+" old":"")+"</small></div>"}).join("")+
        (steps.length>6?'<div class="tc-note">+'+(steps.length-6)+" more</div>":""):'<div class="tc-none">✓ Every party with money due has a Sales Head.</div>')+
      '<div class="tc-note">Give the party its salesman in Party Master; it then joins his Sales Head’s task.</div><a class="tc-go g" style="margin-top:6px" href="customer-master.html">Party Master →</a></div></div>';
  }
  async function loadPlans(){
    const r=await o.client.rpc("lwb_task_report_plans");
    planErr=r.error?(/lwb_task_report/.test(r.error.message)?"Reporting setup is pending. Try again in a few minutes.":r.error.message):"";plans=r.error?[]:(r.data||[]);draw();
  }
  const WD=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"],RL={manager:"Sales Head",warehouse:"Godown Manager",accounts:"Accounts",sales:"Salesman",driver:"Driver",transport:"Transport"};
  const t12=t=>{const [h,m]=String(t||"18:00").split(":").map(Number);return ((h%12)||12)+":"+String(m).padStart(2,"0")+" "+(h<12?"AM":"PM")};
  function whoText(p){return p.who==="ROLE"?"All "+p.roles.map(r=>RL[r]||r).join(", "):p.who==="NAMES"?p.members.map(m=>m.name.split(" ")[0]).join(", "):"His team (tree)"}
  function planForm(){
    const p=planEdit,P=people().filter(x=>x.role!=="admin"||isAdm());
    const chip=(k,v,t,on)=>'<button type="button" data-tcf="'+k+'" data-v="'+esc(v)+'" class="'+(on?"on":"")+'">'+t+"</button>";
    return '<div class="tc-card"><h3>✏ '+(p.id?"Edit reporting":"New reporting")+'</h3><div class="tc-f">'+
      '<div class="w"><label>Boss (gets the reports)</label>'+(isAdm()?'<select data-tcx="boss_id">'+P.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===p.boss_id?" selected":"")+">"+esc(x.name)+" · "+esc(x.role_label)+"</option>").join("")+"</select>":"<b>You</b>")+"</div>"+
      '<div class="w"><label>Who reports</label><div class="tc-chips">'+chip("who","TEAM","His team (tree)",p.who==="TEAM")+chip("who","ROLE","By role",p.who==="ROLE")+chip("who","NAMES","Pick names",p.who==="NAMES")+"</div></div>"+
      (p.who==="ROLE"?'<div class="w"><div class="tc-chips">'+Object.entries(RL).map(([k,t])=>chip("role",k,t,p.roles.includes(k))).join("")+"</div></div>":"")+
      (p.who==="NAMES"?'<div class="w"><div class="tc-ppl">'+P.filter(x=>x.id!==p.boss_id).map(x=>'<label><input type="checkbox" data-tcn2="'+esc(x.id)+'"'+(p.people.includes(x.id)?" checked":"")+">"+esc(x.name)+"</label>").join("")+"</div></div>":"")+
      '<div><label>How often</label><div class="tc-chips">'+chip("every","DAILY","Daily",p.every==="DAILY")+chip("every","WEEKLY","Weekly",p.every==="WEEKLY")+"</div></div>"+
      '<div><label>Time'+(p.every==="WEEKLY"?" + day":"")+'</label><div style="display:flex;gap:6px"><input type="time" data-tcx="at_time" value="'+esc(p.at_time)+'">'+
        (p.every==="WEEKLY"?'<select data-tcx="weekday">'+WD.map((d,i)=>'<option value="'+i+'"'+(i===Number(p.weekday)?" selected":"")+">"+d+"</option>").join("")+"</select>":"")+"</div></div>"+
      '<div class="w"><label>Questions (one per line, max 6)</label><textarea data-tcx="questions">'+esc(p.questions.join("\n"))+"</textarea></div>"+
      '<div class="w tc-note" style="margin:0">Filled by itself: POs made that day (count + ₹), tasks done today, pending, late. The task goes 1 hour before the time; the boss gets one 🔔 summary at the time.</div></div>'+
      '<div class="tc-btns">'+(p.id?'<button type="button" class="tc-go g" data-tcpd="'+p.id+'" style="color:#c62828!important">Delete</button>':"")+'<button type="button" class="tc-go g" data-tcpc="1">Cancel</button><button type="button" class="tc-go" data-tcps="1">Save</button></div></div>';
  }
  function rpView(){
    if(plans===null){loadPlans();return '<div class="tc-card tc-none">Loading reporting…</div>'}
    if(planErr)return '<div class="tc-card tc-none">'+esc(planErr)+"</div>";
    const today=data.today;
    const list='<div class="tc-card"><h3>📝 Reporting — who reports to whom, when <span class="sp"></span><button type="button" class="tc-go" data-tcpn="1">+ Add</button></h3>'+
      (plans.length?'<table class="tc-tbl"><tr><th>Boss</th><th class="hp">Team</th><th>When</th><th class="n">Last</th><th></th></tr>'+plans.map(p=>{const done=p.total&&p.sent===p.total,day=p.last_day===today;
        return "<tr><td><b>"+esc(p.boss)+'</b><small style="display:block;color:var(--erp-muted);font-size:11px">'+esc(p.boss_role)+'<span class="sp-only"> · '+esc(whoText(p))+"</span></small></td><td class=\"hp\">"+esc(whoText(p))+' <small class="c-m">('+p.members.length+")</small></td><td><b>"+(p.every==="DAILY"?"Daily":"Weekly · "+WD[p.weekday])+" · "+t12(p.at_time)+"</b>"+(p.active?"":' <span class="tc-pl a">off</span>')+
          '</td><td class="n">'+(p.total?'<span class="tc-pl '+(done?"g":day?"r":"a")+'" style="'+(done?"background:#e5f5ec;color:#13824a":"")+'">'+p.sent+" / "+p.total+(day?"":" · "+esc(String(p.last_day).slice(8,10)+"/"+String(p.last_day).slice(5,7)))+"</span>":'<span class="c-m">—</span>')+
          '</td><td style="white-space:nowrap"><button type="button" class="tc-go g" data-tcpr="'+p.id+'">Read</button> <button type="button" class="tc-go g" data-tcpe="'+p.id+'">Edit</button></td></tr>'}).join("")+"</table>"
        :'<div class="tc-none">No reporting yet. Tap + Add: e.g. Admin ← Accounts + Sales Heads, daily 6 PM.</div>')+"</div>";
    let rep="";
    if(repOpen){const p=plans.find(x=>x.id===repOpen);
      rep='<div class="tc-card" style="margin-top:10px"><h3>📖 Reports · '+esc(p?p.boss:"")+(repDay?" · "+esc(String(repDay.day).slice(8,10)+"/"+String(repDay.day).slice(5,7)):"")+'<span class="sp"></span><button type="button" data-tcpx="1">Close</button></h3>'+
        (!repDay?'<div class="tc-none">Loading…</div>':repDay.rows.length?repDay.rows.map(r=>{const a=r.auto||{};
          return '<div class="tc-rep"><div style="display:flex;gap:6px;align-items:center"><b style="flex:1">'+esc(r.name)+' <small class="c-m">'+esc(r.role)+"</small></b>"+(r.sent_at?'<span class="tc-pl" style="background:#e5f5ec;color:#13824a">Sent</span>':'<span class="tc-pl r">Not sent</span>')+"</div>"+
            '<small class="c-m" style="font-size:11.5px">'+(a.orders!=null?"🛒 "+a.orders+" PO · "+inr(a.order_value)+" · ":"")+"✅ "+(a.done||0)+" done · ⏳ "+(a.pending||0)+" pending"+(a.late?' · <b class="c-r">'+a.late+" late</b>":"")+"</small>"+
            (r.sent_at?(repDay.questions||[]).map((q,i)=>r.answers&&r.answers[i]?'<div class="q">'+esc(q)+'</div><div class="a">'+esc(r.answers[i])+"</div>":"").join(""):"")+"</div>"}).join(""):'<div class="tc-none">No report on this day yet.</div>')+"</div>"}
    return '<div class="tc-g"><div>'+list+rep+"</div>"+(planEdit?'<div class="tc-side">'+planForm()+"</div>":'<div class="tc-side tc-card tc-ex"><h3>💡 Examples</h3><div class="tc-rl"><b>Admin · daily 6 PM</b><small>Pick names: Accounts + all Sales Heads</small></div><div class="tc-rl"><b>Sales Head · daily 7 PM</b><small>By role: Driver</small></div><div class="tc-rl"><b>Sales Head · daily 6:30 PM</b><small>By role: Salesman (or his team in the tree)</small></div><div class="tc-rl"><b>HR Sales Head · weekly Sat</b><small>Pick names: godown + office staff</small></div></div>')+"</div>";
  }
  function planRead(){const g=s=>box.querySelector('[data-tcx="'+s+'"]');const p=planEdit;
    if(g("boss_id"))p.boss_id=g("boss_id").value;if(g("at_time"))p.at_time=g("at_time").value||"18:00";if(g("weekday"))p.weekday=Number(g("weekday").value);
    if(g("questions"))p.questions=g("questions").value.split("\n").map(x=>x.trim()).filter(Boolean)}
  async function planClick(e){
    const n=e.target.closest("[data-tcpn]");if(n){planEdit={id:null,boss_id:data.me,who:"ROLE",roles:[],people:[],every:"DAILY",weekday:6,at_time:"18:00",questions:["What did you do today?","Problem / help needed?","Plan for tomorrow"]};draw();return true}
    const ed=e.target.closest("[data-tcpe]");if(ed){const p=plans.find(x=>x.id===Number(ed.dataset.tcpe));planEdit=JSON.parse(JSON.stringify(p));planEdit.people=p.who==="NAMES"?p.members.map(m=>m.id):p.people||[];draw();return true}
    const f=e.target.closest("[data-tcf]");if(f){planRead();const k=f.dataset.tcf,v=f.dataset.v;
      if(k==="role"){const i=planEdit.roles.indexOf(v);i<0?planEdit.roles.push(v):planEdit.roles.splice(i,1)}else planEdit[k]=v;draw();return true}
    const c=e.target.closest("[data-tcpc]");if(c){planEdit=null;draw();return true}
    const sv=e.target.closest("[data-tcps]");if(sv){planRead();const p=planEdit;
      const r=await o.client.rpc("lwb_report_plan_save",{p:{id:p.id,boss_id:p.boss_id,who:p.who,roles:p.roles,people:p.people,every:p.every,weekday:p.weekday,at_time:p.at_time,questions:p.questions,active:true}});
      if(r.error){alert(r.error.message.replace(/^.*?ERROR:\s*/,""));return true}
      planEdit=null;window.ERPShell&&ERPShell.toast&&ERPShell.toast("Reporting saved.");await loadPlans();return true}
    const d=e.target.closest("[data-tcpd]");if(d){if(!confirm("Delete this reporting? Open report tasks are cancelled."))return true;
      const r=await o.client.rpc("lwb_report_plan_delete",{p_id:Number(d.dataset.tcpd)});if(r.error){alert(r.error.message);return true}planEdit=null;await loadPlans();return true}
    const rd=e.target.closest("[data-tcpr]");if(rd){repOpen=Number(rd.dataset.tcpr);repDay=null;draw();
      const r=await o.client.rpc("lwb_task_report_day",{p_plan:repOpen,p_day:null});repDay=r.error?{rows:[],questions:[]}:r.data;draw();return true}
    const x=e.target.closest("[data-tcpx]");if(x){repOpen=0;repDay=null;draw();return true}
    return false;
  }
  const head2=t=>'';
  function draw(){
    if(!box)return;style();
    if(err){box.innerHTML='<div class="tc-card tc-none">'+esc(err)+"</div>";return}
    if(!data){box.innerHTML='<div class="tc-card tc-none">Loading Task Center…</div>';return}
    box.innerHTML=o.view==="tree"?tree():o.view==="ap"?head2("⚙ Approval tasks")+apView():o.view==="os"?head2("₹ Outstanding")+osView():o.view==="rp"?rpView():overview();
  }
  function click(e){
    if(!box||!box.contains(e.target))return;
    const d=e.target.closest("[data-tcd]");if(d){days=Number(d.dataset.tcd);data=null;draw();load();return}
    const v=e.target.closest("[data-tcv]");if(v){o.view=v.dataset.tcv;o.onView&&o.onView(o.view);draw();return}
    const p=e.target.closest("[data-tcp]");if(p){o.onPerson&&o.onPerson(p.dataset.tcp,p.dataset.tcn);return}
    const t=e.target.closest("[data-tct]");if(t){o.onTask&&o.onTask(Number(t.dataset.tct));return}
    const x=e.target.closest("[data-tce]");if(x){edit=!edit;draw();return}
    if(o.view==="rp")planClick(e);
  }
  async function change(e){
    const nb=e.target.closest&&e.target.closest("[data-tcn2]");if(nb&&planEdit){const id=nb.dataset.tcn2,i=planEdit.people.indexOf(id);nb.checked?(i<0&&planEdit.people.push(id)):(i>=0&&planEdit.people.splice(i,1));return}
    const sel=e.target.closest&&e.target.closest("[data-tcb]");if(!sel||!box||!box.contains(sel))return;
    const id=sel.dataset.tcb,boss=sel.value||null;saving=id;draw();
    const r=await o.client.rpc("lwb_task_set_boss",{p_user:id,p_boss:boss});saving="";
    if(r.error){const m=/lwb_task_set_boss/.test(r.error.message)?"Tree setup is pending. Try again in a few minutes.":r.error.message;
      if(window.ERPShell&&ERPShell.toast)ERPShell.toast(m);else alert(m);draw();return}
    if(window.ERPShell&&ERPShell.toast)ERPShell.toast(boss?"Saved. Tree updated.":"Set back to Auto.");
    load();
  }
  window.LWBTaskCenter={
    mount(el,opts){box=el;o=opts;if(!this._c){document.addEventListener("click",click);document.addEventListener("change",change);this._c=1}draw();load()},
    view(v){if(o){o.view=v;draw()}},
    reload(){if(o)load()},
    redraw:draw
  };
})();
