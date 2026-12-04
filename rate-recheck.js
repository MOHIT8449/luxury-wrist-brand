/* Rate recheck popup (lwb_party_grade_setup.sql, Mohit 4 Dec 2026). Admin / Sales Head only.
   When a landing changes (GR / OMS / MEPD / scheme) the database gives each Admin / Sales Head one task
   "Verify rates: landing changed"; a salesman's "Lower rate asked" also comes as a task. This popup shows the
   open ones once per session (Later hides it until the next login), with Open and Checked buttons. */
(function(){
  const esc=t=>String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const css=`.rrk-bd{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px}
.rrk{background:#fff;border-radius:12px;width:min(520px,100%);max-height:86vh;overflow:auto;box-shadow:0 14px 44px rgba(0,0,0,.28);font:14px/1.45 inherit}
.rrk-h{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e6ebee}.rrk-h b{font-size:16px;flex:1}
.rrk-x{border:0;background:#eef1f4;border-radius:8px;width:32px;height:32px;font-size:16px;cursor:pointer}
.rrk-it{padding:10px 14px;border-bottom:1px solid #eef1f4}.rrk-t{display:flex;gap:6px;align-items:center;font-weight:800;color:#002f37}
.rrk-u{background:#c8102e;color:#fff;border-radius:999px;font-size:11px;padding:1px 8px;font-weight:800}
.rrk-d{color:#33475b;font-size:13px;margin:4px 0 8px;white-space:pre-line}
.rrk-a{display:flex;gap:6px;flex-wrap:wrap}.rrk-a a,.rrk-a button{height:32px;border-radius:8px;padding:0 10px;font-weight:700;font-size:13px;display:inline-flex;align-items:center;cursor:pointer;text-decoration:none;border:1px solid #c9d1cf;background:#fff;color:#002f37}
.rrk-a .go{background:#00434d;border-color:#00434d;color:#fff}.rrk-a .ok{background:#0f7a3d;border-color:#0f7a3d;color:#fff}`;
  async function init({db,role}){
    if(!db||!["admin","manager"].includes(String(role||"").toLowerCase()))return;
    const {data:s}=await db.auth.getSession();const me=s&&s.session&&s.session.user;if(!me)return;
    const {data,error}=await db.from("lwb_tasks").select("id,title,details,priority,created_at").eq("assigned_to",me.id)
      .in("status",["OPEN","IN_PROGRESS"]).or('title.eq."Verify rates: landing changed",title.like."Lower rate asked:*"').order("created_at",{ascending:false}).limit(8);
    if(error||!data||!data.length)return;
    let seen=[];try{seen=JSON.parse(sessionStorage.getItem("lwbRrkSeen")||"[]")}catch(e){}
    const list=data.filter(t=>!seen.includes(t.id)&&!(/Lower rate asked/.test(t.title)&&/party-rates\.html/.test(location.pathname)));
    if(!list.length)return;
    if(!document.getElementById("rrkCss")){const st=document.createElement("style");st.id="rrkCss";st.textContent=css;document.head.appendChild(st)}
    const bd=document.createElement("div");bd.className="rrk-bd";
    const ask=t=>/^Lower rate asked/.test(t.title);
    bd.innerHTML='<div class="rrk" role="dialog" aria-label="Rates to check"><div class="rrk-h"><b>Rates to check · '+list.length+'</b><button type="button" class="rrk-x" aria-label="Later">✕</button></div>'+
      list.map(t=>'<div class="rrk-it" data-id="'+t.id+'"><div class="rrk-t">'+(t.priority==="URGENT"?'<span class="rrk-u">URGENT</span>':"")+esc(t.title)+'</div>'+
        '<div class="rrk-d">'+esc(String(t.details||"").replace(/ \| /g,"\n"))+'</div><div class="rrk-a">'+
        (ask(t)?'<a class="go" href="party-rates.html#asks">Open asks</a>':'<a class="go" href="rates.html#slab-rate">Open Slab Rate</a><a href="party-rates.html">Party offers</a><button type="button" class="ok" data-done="'+t.id+'">Checked ✓</button>')+
        '</div></div>').join("")+'</div>';
    document.body.appendChild(bd);
    const later=()=>{try{sessionStorage.setItem("lwbRrkSeen",JSON.stringify(seen.concat(list.map(t=>t.id))))}catch(e){}bd.remove()};
    bd.querySelector(".rrk-x").onclick=later;
    bd.addEventListener("click",async e=>{
      if(e.target===bd){later();return}
      const b=e.target.closest("[data-done]");if(!b)return;b.disabled=true;
      const {error}=await db.rpc("lwb_task_update",{p_id:+b.dataset.done,p_status:"DONE",p_note:"Rates checked after the landing change"});
      if(error){b.disabled=false;alert("Not saved: "+error.message);return}
      b.closest(".rrk-it").remove();if(!bd.querySelector(".rrk-it"))bd.remove();
    });
  }
  window.LWBRateRecheck={init};
})();
