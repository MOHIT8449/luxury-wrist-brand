/* Pending tasks side column (Mohit, 11 Dec 2026): the main Dashboard (only there, Mohit 19 Dec 2026) shows its pending tasks in a column
   on the right (computer) or as one small strip (tablet, phone). Everyone opens on his own tasks; a person with a
   team below him has a "My team" tab; only Admin sees everybody (Mohit, 28 Dec 2026; lwb_task_team_scope_setup.sql). Data: lwb_tasks (RLS) + lwb_task_center (lwb_task_center_setup.sql).
   <script src="task-side.js" data-main="#dashboard"></script> */
(function(){
  const me_=document.currentScript,SEL=(me_&&me_.dataset.main)||".erp-main";
  const CSS=`
  .tks-wrap{display:grid;grid-template-columns:minmax(0,1fr) 284px;gap:12px;align-items:start}
  .tks-body{min-width:0}
  .tks{position:sticky;top:calc(var(--erp-top,58px) + 10px);background:#fff;border:1px solid var(--erp-line,#dce1e8);border-radius:12px;padding:10px 11px;box-shadow:0 1px 2px rgba(13,33,57,.05);max-height:calc(100vh - var(--erp-top,58px) - 24px);overflow:auto}
  .tks h4{margin:0 0 7px;font-size:14px;display:flex;align-items:center;gap:6px}.tks h4 .sp{flex:1}
  .tks .cnt{background:#c62828;color:#fff;border-radius:9px;padding:0 7px;font-size:11px;font-weight:800}.tks .cnt.ok{background:#13824a}
  .tks-mini{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px}.tks-mini div{border-radius:8px;padding:5px 4px;text-align:center}
  .tks-mini b{display:block;font-size:18px;line-height:1.15}.tks-mini small{font-size:10.5px;font-weight:700;color:#435264}
  .tks-seg{display:flex;gap:4px;margin-bottom:4px;flex-wrap:wrap}.tks-seg button{border:0;font:inherit;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:12px;background:#eceff3;color:#5c718b;cursor:pointer}
  .tks-seg button.on{background:var(--erp-red,#102846);color:#fff}
  .tks-i{display:grid;grid-template-columns:4px minmax(0,1fr) auto;gap:8px;padding:6px 0;border-bottom:1px solid #e8ecf1;align-items:center;text-decoration:none;color:inherit}
  .tks-i:last-of-type{border-bottom:0}.tks-i>i{align-self:stretch;border-radius:3px;background:#e0a21b}.tks-i>i.r{background:#e05252}.tks-i>i.g{background:#13824a}.tks-i>i.b{background:#235695}.tks-i>i.p{background:#3a6496}
  .tks-i b{display:block;font-size:12.8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tks-i small{display:block;font-size:11px;color:#5c718b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tks-p{display:inline-block;border-radius:9px;padding:1px 7px;font-size:10.5px;font-weight:800;white-space:nowrap}
  .tks-p.r{background:#fdecec;color:#c62828}.tks-p.a{background:#fff4dc;color:#b26b00}.tks-p.b{background:#e8f0fc;color:#235695}.tks-p.p{background:#e4ecf6;color:#3a6496}.tks-p.g{background:#e5f5ec;color:#13824a}
  .tks-bar{width:56px;height:6px;border-radius:4px;background:#e4e8ed;overflow:hidden;display:block;margin-top:3px}.tks-bar>u{display:block;height:100%;border-radius:4px}
  .tks-all{display:block;text-align:center;margin-top:7px;border:1.5px solid var(--erp-line,#dce1e8);border-radius:8px;padding:6px;font-size:12.5px;font-weight:700;color:var(--erp-ink,#0d2139);text-decoration:none}
  .tks-none{font-size:12.5px;color:#5c718b;padding:6px 0}
  .tks-more{display:none}
  body.tks-on #taskAlert a.tk-al[href="tasks.html"],body.tks-on #taskAlert a.tk-al.team,body.tks-on #taskBtn{display:none!important}
  .tks:not(.all) .tks-l>.tks-i:nth-child(n+6){display:none}.tks.open:not(.all) .tks-l>.tks-i:nth-child(n+6){display:grid}
  .tks:not(.all) .tks-more{display:block;border:0;background:none;font:inherit;font-size:12px;font-weight:700;color:var(--erp-red,#102846);padding:4px 0;cursor:pointer}
  .tks:not(.all) .tks-i b{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.3}
  @media(max-width:1299px){.tks-wrap{grid-template-columns:minmax(0,1fr) 252px}}
  @media(max-width:999px){
    .tks-wrap{grid-template-columns:minmax(0,1fr)}.tks{order:-1;position:static;max-height:none;margin-bottom:10px}
  }
  @media(min-width:761px) and (max-width:999px){   /* the phone strip is in lwb-app.css (.la-open) */
    .tks h4,.tks-mini{cursor:pointer}
    .tks:not(.show)>:is(.tks-seg,.tks-l,.tks-more,.tks-all){display:none}.tks:not(.show) .tks-mini{margin-bottom:0}
  }`;
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  const late=d=>Math.round((Date.parse(today()+"T00:00:00Z")-Date.parse(d+"T00:00:00Z"))/864e5);
  let C=null,uid="",role="",seg="",mine=[],given=[],team=null,doneToday=0,aside=null,busy=false;

  function client(){
    if(window.LWBSales&&window.LWBSales.client)return window.LWBSales.client;
    return window.__lwbBellClient||(window.__lwbBellClient=window.supabase.createClient("https://qstgwhbgbznxemajtave.supabase.co","sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o"));
  }
  function place(main){
    if(aside)return true;
    if(!document.getElementById("tksCss")){const s=document.createElement("style");s.id="tksCss";s.textContent=CSS;document.head.appendChild(s)}
    const wrap=document.createElement("div"),body=document.createElement("div");wrap.className="tks-wrap";body.className="tks-body";
    [...main.children].forEach(c=>{if(c.tagName!=="SCRIPT"&&c.tagName!=="STYLE")body.appendChild(c)});
    aside=document.createElement("aside");aside.className="tks"+(role==="admin"?" all":"");aside.id="taskSide";aside.innerHTML='<div class="tks-none">Loading tasks…</div>';
    wrap.append(body,aside);main.appendChild(wrap);document.body.classList.add("tks-on");
    aside.addEventListener("click",e=>{if(e.target.closest("h4,.tks-mini")){aside.classList.toggle("show");return}
      const b=e.target.closest("[data-tks]");if(b){seg=b.dataset.tks;draw();return}
      if(e.target.closest(".tks-more"))aside.classList.toggle("open"),draw()});
    return true;
  }
  async function load(){
    if(busy)return;busy=true;
    try{
      const day=today(),start=new Date(day+"T00:00:00+05:30").toISOString();
      const q=[C.from("lwb_tasks").select("id,title,due_date,priority,status,assigned_by_name,auto_key,ref_type,checklist,parent_id").eq("assigned_to",uid).in("status",["OPEN","IN_PROGRESS"]).order("due_date").limit(300),
        C.from("lwb_tasks").select("id",{count:"exact",head:true}).eq("assigned_to",uid).eq("status","DONE").gte("done_at",start),
        C.from("lwb_tasks").select("id,title,due_date,status,assigned_to_name").eq("assigned_by",uid).neq("assigned_to",uid).in("status",["OPEN","IN_PROGRESS"]).order("due_date").limit(300)];
      if(["admin","manager","warehouse"].includes(role))q.push(C.rpc("lwb_task_center",{p_days:7}));
      const [a,b,g,t]=await Promise.all(q);
      mine=a.error?[]:a.data||[];doneToday=b.error?0:b.count||0;given=g.error?[]:g.data||[];team=t&&!t.error?t.data:null;
      // Not Admin: the team tab is only the people below; nobody below = no team tab.
      if(team&&role!=="admin"){const P=(team.people||[]).filter(p=>p.id!==uid);team=P.length?{...team,people:P}:null}
      if(!seg||(seg==="team"&&!team))seg=team&&role==="admin"?"team":"mine";
      draw();
    }catch(e){if(aside)aside.innerHTML='<div class="tks-none">Tasks could not load.</div>'}
    busy=false;
  }
  function item(x,who){
    const d=late(x.due_date),auto=!!(x.auto_key||x.ref_type),S=Array.isArray(x.checklist)?x.checklist:[],p=S.length?Math.round(100*S.filter(z=>z.d).length/S.length):null;
    return '<a class="tks-i" href="tasks.html?id='+x.id+'"><i class="'+(d>0?"r":auto?"p":x.status==="IN_PROGRESS"?"b":"")+'"></i><div><b>'+esc(x.title)+"</b><small>"+
      (who?esc(who):auto?"⚙ Auto":"from "+esc(x.assigned_by_name||"Staff"))+(p!=null?" · "+p+"% steps":"")+"</small></div>"+
      (d>0?'<span class="tks-p r">'+d+"d late</span>":d===0?'<span class="tks-p a">Today</span>':'<span class="tks-p b">'+esc(x.due_date.slice(8,10)+"/"+x.due_date.slice(5,7))+"</span>")+"</a>";
  }
  function draw(){
    if(!aside)return;
    const T=team&&team.people||[],tl=T.reduce((s,p)=>s+p.pending,0),to=T.reduce((s,p)=>s+p.overdue,0),td=T.reduce((s,p)=>s+p.done_today,0);
    const isTeam=seg==="team"&&team,mineLate=mine.filter(x=>late(x.due_date)>0).length;
    const n=isTeam?tl:mine.length,o=isTeam?to:mineLate,dn=isTeam?td:doneToday;
    let h='<h4>📋 '+(isTeam?"Team pending":"My tasks")+'<span class="sp"></span><span class="cnt'+(n?"":" ok")+'">'+n+"</span></h4>"+
      '<div class="tks-mini"><div style="background:#fff4dc"><b style="color:#b26b00">'+n+'</b><small>Pending</small></div><div style="background:#fdecec"><b style="color:#c62828">'+o+'</b><small>Overdue</small></div><div style="background:#e5f5ec"><b style="color:#13824a">'+dn+"</b><small>Done today</small></div></div>";
    const segs=[["mine","Mine "+mine.length]];if(team&&role==="admin")segs.unshift(["team","Team"]);else if(team)segs.push(["team","My team "+T.reduce((s,p)=>s+p.pending,0)]);if(given.length)segs.push(["given","Given by me "+given.length]);
    if(segs.length>1)h+='<div class="tks-seg">'+segs.map(([k,t])=>'<button type="button" data-tks="'+k+'" class="'+(seg===k?"on":"")+'">'+esc(t)+"</button>").join("")+"</div>";
    let list="";
    if(isTeam){
      const P=T.filter(p=>p.pending).sort((a,b)=>b.overdue-a.overdue||(b.oldest||0)-(a.oldest||0)||b.pending-a.pending).slice(0,12);
      list=P.length?P.map(p=>{const pc=p.done_pct,col=pc==null?"#ccc":pc>=70?"#13824a":pc>=40?"#e0a21b":"#e05252";
        return '<a class="tks-i" href="tasks.html?view=ov"><i class="'+(p.overdue?"r":p.pending?"":"g")+'"></i><div><b>'+esc(p.name)+" · "+p.pending+"</b><small>"+esc(p.role_label)+(p.oldest!=null?" · oldest "+p.oldest+"d":"")+(p.auto_open?" · ⚙ "+p.auto_open+" auto":"")+"</small></div>"+
          '<div style="text-align:right">'+(p.overdue?'<span class="tks-p r">'+p.overdue+" late</span>":'<span class="tks-p g">on time</span>')+'<span class="tks-bar"><u style="width:'+(pc||0)+"%;background:"+col+'"></u></span></div></a>'}).join(""):'<div class="tks-none">✓ Nobody has a pending task.</div>';
    }else{
      const L=(seg==="given"?given:mine).slice().sort((a,b)=>late(b.due_date)-late(a.due_date)||(b.priority==="URGENT")-(a.priority==="URGENT"));
      list=L.length?L.slice(0,12).map(x=>item(x,seg==="given"?"to "+(x.assigned_to_name||"Staff"):"")).join(""):'<div class="tks-none">✓ No pending task'+(seg==="given"?" given by you.":" for you.")+"</div>";
      if(L.length>12)list+='<div class="tks-none">+'+(L.length-12)+" more</div>";
    }
    h+='<div class="tks-l">'+list+"</div>";
    const cnt=(list.match(/class="tks-i"/g)||[]).length;
    if(cnt>5)h+='<button type="button" class="tks-more">'+(aside.classList.contains("open")?"Show less":"Show all "+cnt)+"</button>";
    h+='<a class="tks-all" href="tasks.html'+(team?"?view=ov":"")+'">'+(team?"📊 Task Center →":"All my tasks →")+"</a>";
    aside.innerHTML=h;
  }
  async function start(){
    const main=document.querySelector(SEL);if(!main||!window.supabase)return;
    try{if(window.ERPShell&&ERPShell.hiddenPages&&ERPShell.hiddenPages().includes("tasks.html"))return}catch(e){}
    C=client();
    const s=await C.auth.getSession(),u=s.data&&s.data.session&&s.data.session.user;if(!u)return;uid=u.id;
    const r=await C.rpc("lwb_task_my_role");role=r.error?"":String(r.data||"");
    if(!role||role==="cashier")return;
    place(main);load();
    setInterval(()=>{if(!document.hidden)load()},120000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)load()});
    document.addEventListener("lwb:task-changed",load);
  }
  window.LWBTaskSide={reload:load};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>setTimeout(start,300));else setTimeout(start,300);
})();
