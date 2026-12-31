/* Tasks: Board / List / Timeline + the task detail panel (Mohit, 22 Dec 2026; look taken from his screen recording).
   One card = one piece of work, however many people got it. Opening it shows who has done it, who has not and which
   parties / items are pending. A Sales Head's number is the whole team's.
   Party numbers: lwb_task_work(kind) (lwb_task_work_setup.sql). Everything else: the task rows the page already has.
   LWBTaskBoard.mount(box,{client,me,rows:()=>[tasks],body:x=>html,link:x=>html,onPick(id),onClose()}) · view(v) · person(id) · open(taskId) · redraw() · reload() */
(function(){
  const CSS=`
  .tb-bar{display:flex;gap:8px;align-items:center;margin:0 0 10px;flex-wrap:wrap}
  .tb-seg{display:inline-flex;background:#e9edf1;border-radius:10px;padding:3px}
  .tb-seg button,body .tb-seg button{display:inline-flex;gap:6px;align-items:center;border:0;background:none;border-radius:8px;height:32px;min-height:0;padding:0 13px;font:inherit;font-size:13px;font-weight:600;color:#56636f;cursor:pointer;box-shadow:none}
  .tb-seg button.on{background:#fff;color:#102947;box-shadow:0 1px 3px rgba(16,32,44,.16)}
  .tb-seg button:hover,body .tb-seg button:hover{background:none}.tb-seg button.on,body .tb-seg button.on:hover{background:#fff}
  .tb-seg svg,.tb-ic{width:15px;height:15px;flex:none}
  .tb-bar input,.tb-bar select{height:38px;border:1px solid var(--erp-line);border-radius:10px;background:#fff;font:inherit;font-size:13.5px;padding:0 11px;min-width:0;box-sizing:border-box}
  .tb-bar input{flex:0 1 250px}.tb-bar select{max-width:210px;font-weight:600}
  .tb-sum{margin-left:auto;font-size:12.5px;color:var(--erp-muted)}.tb-sum b{color:#102947}.tb-sum b.r{color:#c62828}
  .tb-chips{display:none}
  .tb-dot{width:9px;height:9px;border-radius:50%;border:2px solid #94a0ab;box-sizing:border-box;flex:none;display:inline-block}
  .tb-dot.LATE{background:#d64545;border-color:#d64545}.tb-dot.PROG{background:#235695;border-color:#235695}.tb-dot.DONE{background:#1b8a4c;border-color:#1b8a4c}
  .tb-cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;align-items:start}
  .tb-col{background:#eceff3;border-radius:14px;padding:8px;min-width:0}
  .tb-col>h3{margin:2px 5px 8px;font-size:13.5px;font-weight:700;display:flex;gap:7px;align-items:center;color:#102947}.tb-col>h3 em{font-style:normal;color:var(--erp-muted);font-weight:600}
  .tb-col>h3 small{margin-left:auto;font-size:11px;font-weight:500;color:var(--erp-muted)}
  .tb-card{background:#fff;border:1px solid #e3e8ec;border-radius:11px;padding:10px 11px;margin-bottom:8px;cursor:pointer;display:grid;gap:6px;box-shadow:0 1px 2px rgba(16,32,44,.05);transition:box-shadow .15s,transform .15s}
  .tb-card:last-child{margin-bottom:0}.tb-card:hover,.tb-card:focus-visible{box-shadow:0 5px 16px rgba(16,32,44,.13);transform:translateY(-1px);outline:none}
  .tb-card[draggable=true]{cursor:grab}.tb-card.drag{opacity:.45}.tb-grip{margin-left:auto;color:#94a0ab;font-size:13px;line-height:1;letter-spacing:-1px}
  .tb-cols.moving{align-items:stretch}.tb-cols.moving .tb-col{opacity:.5}.tb-cols.moving .tb-col.can{opacity:1;outline:2px dashed #ff6a13;outline-offset:-2px}.tb-cols.moving .tb-col.over{background:#fff3eb}
  .tb-tags{display:flex;gap:5px;flex-wrap:wrap}.tb-tag{font-size:11px;font-weight:600;background:#eff2f5;color:#56636f;border-radius:7px;padding:2px 7px;white-space:nowrap}
  .tb-tag.u{background:#fdeee6;color:#c2410c}.tb-tag.r{background:#fdecec;color:#c62828}.tb-tag.g{background:#e5f5ec;color:#157a41}.tb-tag.b{background:#e8f0fd;color:#235695}.tb-tag.a{background:#fff4dc;color:#925a00}
  .tb-card b.t{font-size:14px;font-weight:700;line-height:1.3;color:#102947;overflow-wrap:anywhere}
  .tb-pr{display:flex;gap:7px;align-items:center;font-size:12.5px;color:#56636f}.tb-pr b{margin-left:auto;color:#102947}.tb-pr strong{color:#c62828;font-weight:700}
  .tb-ft{display:flex;align-items:center;border-top:1px solid #eef1f4;padding-top:7px;gap:6px}
  .tb-avs{display:inline-flex}.tb-av{width:25px;height:25px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:700;border:2px solid #fff;margin-left:-7px;background:#dfe7ec;color:#22364f;box-sizing:border-box;flex:none}.tb-av:first-child{margin-left:0}
  .tb-av.manager{background:#12304a;color:#fff}.tb-av.sales,.tb-av.salesman{background:#ffd9b8;color:#7d3f00}.tb-av.warehouse{background:#cfe0fb;color:#225492}.tb-av.accounts{background:#dbe6f3;color:#1a4170}.tb-av.admin{background:#ff6a13;color:#1c2730}.tb-av.driver,.tb-av.transport{background:#d9ecd9;color:#2a5f2d}.tb-av.x{background:#eef1f4;color:#56636f}
  .tb-due{margin-left:auto;font-size:11.5px;font-weight:600;color:#56636f;background:#f2f4f7;border-radius:7px;padding:3px 7px;white-space:nowrap}.tb-due.r{background:#fdecec;color:#c62828}.tb-due.a{background:#fff4dc;color:#925a00}
  .tb-none{font-size:12.5px;color:var(--erp-muted);padding:10px 6px}
  .tb-box{background:#fff;border:1px solid var(--erp-line);border-radius:14px;overflow:hidden}
  .tb-l{display:grid;grid-template-columns:minmax(0,1fr) 84px 230px 130px 118px;gap:10px;align-items:center;padding:7px 14px;border-top:1px solid #f0f3f5}
  .tb-l.h{font-size:11px;letter-spacing:.3px;text-transform:uppercase;color:var(--erp-muted);font-weight:600;border-top:0;background:#fafbfc}
  .tb-l.s{font-weight:700;font-size:13px;grid-template-columns:auto auto 1fr;gap:7px;background:#fafbfc;color:#102947}.tb-l.s em{font-style:normal;color:var(--erp-muted);font-weight:600}
  .tb-l.c{cursor:pointer}.tb-l.c:hover,.tb-l.c:focus-visible{background:#f5f8fa;outline:none}
  .tb-l .t{min-width:0}.tb-l .t b{display:block;font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#102947}.tb-l .t small{display:block;font-size:11.5px;color:var(--erp-muted)}
  .tb-l .tb-due{margin:0;justify-self:start}
  .tb-tl{display:grid;grid-template-columns:minmax(0,270px) minmax(0,1fr)}
  .tb-tl>div{border-top:1px solid #f0f3f5;min-height:42px;box-sizing:border-box}
  .tb-tl .n{padding:5px 12px;cursor:pointer;min-width:0;align-self:stretch}.tb-tl .n b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#102947}.tb-tl .n small{font-size:11.5px;color:var(--erp-muted)}
  .tb-tl .g{position:relative;background:repeating-linear-gradient(90deg,#eef1f4 0 1px,transparent 1px calc(100%/6));cursor:pointer}
  .tb-tl .hd{min-height:28px;font-size:11px;font-weight:600;color:var(--erp-muted);background:#fafbfc;border-top:0}.tb-tl .hd.g{cursor:default}.tb-tl .hd span{position:absolute;top:6px;padding-left:4px;white-space:nowrap}
  .tb-tl .sec{grid-column:1/-1;min-height:0;padding:6px 12px;font-size:13px;font-weight:700;background:#fafbfc;display:flex;gap:7px;align-items:center}.tb-tl .sec em{font-style:normal;color:var(--erp-muted);font-weight:600}
  .tb-b{position:absolute;top:9px;height:23px;border-radius:7px;background:#dde4ea;overflow:hidden;font-size:11px;font-weight:700;color:#22323e;box-sizing:border-box;min-width:6px}
  .tb-b u{position:absolute;inset:0 auto 0 0;background:#a9bccb}.tb-b.LATE{background:#f9d9d4}.tb-b.LATE u{background:#e77e6c}.tb-b.DONE{background:#cfead9}.tb-b.DONE u{background:#a5d8b8}.tb-b.PROG{background:#d5e3fb}.tb-b.PROG u{background:#9dbff5}
  .tb-b span{position:relative;padding:0 7px;line-height:23px;white-space:nowrap}
  .tb-now{position:absolute;top:0;bottom:0;width:2px;background:#d6532d;z-index:1;pointer-events:none}
  .tb-ring{flex:none;transform:rotate(-90deg)}
  /* Detail panel: right side on a computer, full screen on a phone */
  .tb-dim{position:fixed;inset:0;background:rgba(12,24,34,.42);z-index:940;display:flex;justify-content:flex-end}
  .tb-dw{background:#fff;width:min(600px,100%);height:100%;display:flex;flex-direction:column;box-shadow:-12px 0 40px rgba(12,24,34,.22);animation:tbIn .18s ease-out;outline:none}
  @keyframes tbIn{from{transform:translateX(30px);opacity:.4}}@media(prefers-reduced-motion:reduce){.tb-dw{animation:none}}
  .tb-dh{padding:12px 16px 10px;border-bottom:1px solid #eef1f4;display:grid;gap:8px}
  .tb-dh .top{display:flex;gap:8px;align-items:flex-start}.tb-dh .top>div{flex:1;min-width:0;display:grid;gap:5px}
  .tb-dh h2{margin:0;font-size:18px;line-height:1.25;font-weight:700;color:#102947;font-family:inherit;overflow-wrap:anywhere}
  .tb-dh small.m{font-size:12px;color:var(--erp-muted)}
  body .tb-x{width:36px;height:36px;min-height:0;padding:0;border:0;border-radius:10px;background:#eff2f5;font-size:15px;cursor:pointer;flex:none;color:#102947;box-shadow:none}
  .tb-hero{display:flex;gap:12px;align-items:center;background:#f5f8fa;border-radius:12px;padding:10px 12px}
  .tb-hero .rg{position:relative;width:58px;height:58px;flex:none}.tb-hero .rg b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13.5px}
  .tb-hero .x{flex:1;min-width:0}.tb-hero .x b{display:block;font-size:19px;line-height:1.2;color:#c62828}.tb-hero .x b.g{color:#157a41}.tb-hero .x span{font-size:12.5px;color:#56636f}
  .tb-hero .x i{font-style:normal;font-weight:700;color:#157a41}
  .tb-tabs{display:flex;padding:0 10px;border-bottom:1px solid #e6ebef}
  .tb-tabs button,body .tb-tabs button{flex:1 1 0;min-width:0;border:0;border-bottom:2.5px solid transparent;border-radius:0;background:none;height:42px;min-height:0;padding:0 4px;font:inherit;font-size:13.5px;font-weight:600;color:#56636f;cursor:pointer;box-shadow:none;white-space:nowrap}
  .tb-tabs button.on{border-color:#12304a;color:#102947}.tb-tabs em{font-style:normal;font-size:11.5px;background:#eff2f5;border-radius:8px;padding:1px 6px;margin-left:4px}
  .tb-dc{flex:1;overflow:auto;overscroll-behavior:contain;padding:10px 16px 16px}
  .tb-hd{display:flex;align-items:center;gap:8px;margin:12px 0 4px;font-size:12.5px;color:#56636f}.tb-hd:first-child{margin-top:0}.tb-hd b{color:#102947;font-size:13.5px}.tb-hd span:last-child{margin-left:auto;font-weight:700;color:#c62828;white-space:nowrap}.tb-hd span.g:last-child{color:#157a41}
  .tb-p{display:grid;grid-template-columns:22px 32px minmax(0,1fr) auto;gap:9px;align-items:center;padding:8px 6px 8px 0;position:relative;cursor:pointer;border-radius:10px}
  .tb-p:hover,.tb-p:focus-visible{background:#f5f8fa;outline:none}
  .tb-p:not(:last-child)::before{content:"";position:absolute;left:10px;top:calc(50% + 10px);height:calc(100% - 20px);width:2px;background:#dbe2e8}
  .tb-nd{width:22px;height:22px;border-radius:50%;border:2px solid #b8c3cc;box-sizing:border-box;background:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff}
  .tb-nd.ok{background:#1b8a4c;border-color:#1b8a4c}.tb-nd.go{border-color:#e09a1a;color:#e09a1a}.tb-nd.go::after{content:"";width:8px;height:8px;border-radius:50%;background:#e09a1a}
  .tb-p .tb-av{width:32px;height:32px;font-size:11px;margin:0;border:0}
  .tb-p .w{min-width:0}.tb-p .w b{font-size:13.5px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#102947}.tb-p .w small{font-size:11.5px;color:var(--erp-muted);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tb-p .w i{display:block;height:5px;border-radius:3px;background:#e8edf1;margin-top:4px;overflow:hidden}.tb-p .w i u{display:block;height:100%;background:#1b8a4c;border-radius:3px}
  .tb-p .e{text-align:right;font-size:11.5px;color:var(--erp-muted);white-space:nowrap}.tb-p .e b{display:block;font-size:14px;color:#c62828}.tb-p .e b.g{color:#157a41}
  .tb-f{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}.tb-f input,.tb-f select{height:36px;border:1px solid var(--erp-line);border-radius:9px;font:inherit;font-size:13.5px;padding:0 10px;background:#fff;min-width:0;box-sizing:border-box}.tb-f input{flex:1 1 130px}.tb-f select{flex:1 1 130px;max-width:230px;font-weight:600}
  .tb-f .tb-seg{flex:0 0 auto}.tb-f .tb-seg button{height:30px;padding:0 11px;font-size:12.5px}
  .tb-i{display:flex;gap:9px;align-items:center;padding:8px 2px;border-bottom:1px solid #f0f3f5}.tb-i:last-child{border-bottom:0}.tb-i[data-tbt]{cursor:pointer}
  .tb-i .w{flex:1;min-width:0}.tb-i .w b{font-size:13.5px;font-weight:600;display:block;overflow-wrap:anywhere;color:#102947}.tb-i .w small{font-size:11.5px;color:var(--erp-muted)}
  .tb-i .tb-tags{justify-content:flex-end;max-width:46%}
  .tb-call{width:34px;height:34px;border:1px solid var(--erp-line);border-radius:9px;display:inline-flex;align-items:center;justify-content:center;flex:none;color:#12304a}
  body .tb-more{width:100%;height:38px;min-height:0;border:1px solid var(--erp-line);background:#fff;border-radius:9px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;margin-top:8px;color:#102947;box-shadow:none}
  .tb-dc .tk-body{border:0;padding:0;background:none}.tb-pick{width:100%;height:38px;border:1px solid var(--erp-line);border-radius:9px;font:inherit;font-size:13.5px;font-weight:600;padding:0 10px;margin-bottom:10px;background:#fff}
  .tb-df{border-top:1px solid #eef1f4;padding:10px 16px calc(10px + env(safe-area-inset-bottom))}.tb-df a.sl-btn,.tb-df a.sl-btn:hover{color:#fff!important;width:100%;height:42px;box-sizing:border-box;justify-content:center;margin:0!important}
  body.tb-open{overflow:hidden}body.tb-open .lwbk-tip{display:none}
  @media(max-width:1000px) and (min-width:761px){.tb-cols{grid-template-columns:repeat(2,minmax(0,1fr))}.tb-l{grid-template-columns:minmax(0,1fr) 170px 100px 110px}.tb-l>.pri{display:none}}
  @media(max-width:760px){
    .tb-bar{gap:6px;margin-bottom:8px}.tb-seg.v{flex:1 1 100%}.tb-seg.v button{flex:1;justify-content:center;height:34px}.tb-bar input,.tb-bar select{flex:1 1 0;max-width:none;font-size:14px}.tb-sum{flex:1 1 100%;margin:0}
    .tb-chips{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:8px}
    .tb-chips button,body .tb-chips button{border:1px solid var(--erp-line);background:#fff;border-radius:11px;height:auto;min-height:0;padding:6px 4px;font:inherit;font-size:11.5px;font-weight:600;color:#56636f;cursor:pointer;display:grid;justify-items:center;gap:1px;box-shadow:none}
    .tb-chips b{font-size:18px;line-height:1.15;color:#102947}.tb-chips .LATE b{color:#c62828}.tb-chips .PROG b{color:#235695}.tb-chips .DONE b{color:#157a41}.tb-chips button.on{border-color:#12304a;box-shadow:inset 0 0 0 1px #12304a;background:#f3f7fa}
    .tb-cols{grid-template-columns:minmax(0,1fr)}.tb-col{display:none;background:none;padding:0}.tb-col.on{display:block}.tb-col>h3{display:none}
    .tb-l.h{display:none}.tb-l{grid-template-columns:minmax(0,1fr) auto;gap:3px 8px;padding:8px 11px}.tb-l>.pri,.tb-l>.tb-avs{display:none}.tb-l .t{grid-column:1/-1}.tb-l .t b{white-space:normal}
    .tb-tl{grid-template-columns:minmax(0,1fr)}.tb-tl .hd:not(.g){display:none}.tb-tl .n{min-height:0;padding:6px 11px 0}.tb-tl .g:not(.hd){border-top:0;min-height:36px}.tb-b{top:5px}.tb-tl .hd span:nth-of-type(even){display:none}
    .tb-dh{padding:10px 12px 8px}.tb-dh h2{font-size:16.5px}.tb-dc{padding:10px 12px 14px}.tb-df{padding:8px 12px calc(8px + env(safe-area-inset-bottom))}
  }`;
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const svg=d=>'<svg class="tb-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+"</svg>";
  const IC={board:svg('<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="9" rx="2"/>'),list:svg('<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>'),
    time:svg('<path d="M4 6h9M8 12h11M5 18h7"/>'),call:svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>')};
  const ROLE={admin:"Admin",manager:"Sales Head",warehouse:"Godown Manager",accounts:"Accounts",sales:"Salesman",salesman:"Salesman",driver:"Driver",transport:"Transport"};
  const COLS=[["LATE","Overdue"],["TODO","To do"],["PROG","In progress"],["DONE","Done"]];
  const PARTY=["PARTY_SHOP","PARTY_OWNER_PAN","PARTY_MOBILE","PARTY_DUP"];
  // Work that many people get under different titles: one name for the card.
  const NAME={PARTY_SHOP:"Save shop location + photo",PARTY_OWNER_PAN:"Fill party owner name + GST / PAN",PARTY_MOBILE:"Fill party mobile numbers",PARTY_DUP:"Fix duplicate party numbers",PARTY_SHOP_REDO:"Save the shop again (sent back)",
    LOAD_CLOSE:"Close deliveries before the next loading",LATE_DELIVERY:"Late delivery: give an update",LATE_DELIVERY_OK:"Late delivery: confirm delivered",ECRS_CONFIRM:"Confirm company loading",REF_PURCHASE_BILL:"Purchase vehicles: check + photos"};
  const CAT=[[/^PARTY|^FOCUS/,"Party details"],[/^APPR_/,"Approval"],[/^(OUTST|BANK|PAY_|CHQ|BILL|RG_BILL|LEDGER)/,"Accounts"],[/^(LOAD|LATE_DELIVERY|ECRS|PCHECK|REF_PURCHASE)/,"Delivery + stock"],[/^REPORT/,"Report"]];
  let o=null,box=null,V="board",who="",q="",col="",W=null,wAt=0,wBusy=false,TEAM=null,D=null,dim=null,pushed=false,back=null;
  const items=new Map();

  const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  const days=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/864e5);
  const ist=v=>v?new Date(v).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}):"";
  const dm=d=>d?new Date(d+"T00:00:00Z").toLocaleDateString("en-GB",{day:"2-digit",month:"short",timeZone:"UTC"}):"";
  const when=v=>v?new Date(v).toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"numeric",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"}):"";
  const pend=x=>x.status==="OPEN"||x.status==="IN_PROGRESS";
  const late=x=>pend(x)&&x.due_date<today();
  const clean=t=>String(t||"").replace(/^[^\p{L}\p{N}₹]+/u,"").replace(/^URGENT:\s*/i,"").replace(/\s*·\s*✅.*$/,"").replace(/^./,c=>c.toUpperCase());
  const ini=n=>String(n||"?").trim().split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  const av=(n,r)=>'<span class="tb-av '+esc(String(r||"").toLowerCase())+'" title="'+esc(n)+'">'+esc(ini(n))+"</span>";
  const plural=(n,w)=>n+" "+(n===1?w:w==="party"?"parties":w==="person"?"people":w+"s");
  const ring=(p,s,c)=>{const r=s/2-(s>30?4:2.4),l=2*Math.PI*r;return '<svg class="tb-ring" width="'+s+'" height="'+s+'" aria-hidden="true"><circle cx="'+s/2+'" cy="'+s/2+'" r="'+r+'" fill="none" stroke="#dde4ea" stroke-width="'+(s>30?6:3)+'"/><circle cx="'+s/2+'" cy="'+s/2+'" r="'+r+'" fill="none" stroke="'+(c||(p>=100?"#1b8a4c":"#d6532d"))+'" stroke-width="'+(s>30?6:3)+'" stroke-linecap="round" stroke-dasharray="'+l*Math.min(p,100)/100+" "+l+'"'+(p?"":' opacity="0"')+"/></svg>"};
  const inr=n=>"₹"+(n>=1e7?(n/1e7).toFixed(2)+" Cr":n>=1e5?(n/1e5).toFixed(2)+" L":Math.round(n).toLocaleString("en-IN"));
  const kindOf=x=>x.auto_key?String(x.auto_key).split(":")[0]:x.ref_type?"REF_"+x.ref_type:"B"+(x.batch_id||"t"+x.id);
  const isHead=id=>{const x=(o.rows()||[]).find(r=>r.assigned_to===id);return x?String(x.assigned_to_role).toLowerCase()==="manager":id===o.me.user.id&&o.me.realRole==="manager"};
  const wp=k=>((W&&W.people)||[]).filter(p=>p.kind===k);
  // Whose numbers: a person; for a Sales Head also his salesmen and the parties with no salesman (not for shops: those have an owner).
  const owns=(k,per,id,head)=>!per||id===per||isHead(per)&&(head===per||(!id&&k!=="PARTY_SHOP"));
  const headOf=(k,id)=>{const p=wp(k).find(x=>x.id===id);return p&&p.head_id};

  function scope(){
    if(!who)return null;
    if(who!=="TEAM")return new Set([who]);
    return TEAM||new Set([o.me.user.id]);
  }
  const scopeHead=()=>who==="TEAM"?o.me.user.id:who;

  // ---- One group = one card ----
  function make(key,T,per){
    const kind=kindOf(T[0]),party=PARTY.includes(kind)&&!!W&&wp(kind).length>0,open=T.filter(pend);
    const g={key,kind,party,T,open,unit:party?"party":"item"};
    const ad=(open[0]||T[0]).auto_data||{};
    g.title=NAME[kind]||(/^APPR_/.test(kind)&&ad.title)||clean((open[0]||T[0]).title);
    g.money=/^APPR_/.test(kind)?open.reduce((s,x)=>s+Math.abs(Number((x.auto_data||{}).amount)||0),0):0;
    g.cat=(CAT.find(c=>c[0].test(kind))||[0,/^B/.test(kind)?"Given task":"System"])[1];
    g.urgent=open.some(x=>x.priority==="URGENT");g.late=open.filter(late).length;
    const M=new Map();T.forEach(x=>{let m=M.get(x.assigned_to);if(!m)M.set(x.assigned_to,m={id:x.assigned_to,name:x.assigned_to_name||"Staff",role:x.assigned_to_role,T:[]});m.T.push(x)});
    g.M=[...M.values()];
    if(party){
      const P=wp(kind).filter(p=>owns(kind,per,p.id,p.head_id)),nul=P.some(p=>p.total==null);
      g.pending=P.reduce((s,p)=>s+p.pending,0);g.total=nul?null:P.reduce((s,p)=>s+p.total,0);g.today=P.reduce((s,p)=>s+p.today,0);
    }else{
      const L=lines(g);g.lines=L;
      const more=/^APPR_/.test(kind)?open.reduce((s,x)=>s+Number((x.auto_data||{}).count||0),0):0;
      if(more){g.pending=more;g.total=null}else{g.total=L.length;g.pending=L.filter(i=>!i.done).length}
      g.today=0;if(L.every(i=>i.task))g.unit="task";
    }
    if(!open.length&&!party)g.pending=0;
    g.done=g.total==null?null:g.total-g.pending;g.pct=g.total?Math.round(100*g.done/g.total):open.length?0:100;
    if(g.pct===100&&g.pending)g.pct=99;
    g.due=open.length?open.map(x=>x.due_date).sort()[0]:"";
    g.col=!open.length?"DONE":g.late?"LATE":open.some(x=>x.status==="IN_PROGRESS")||g.done>0?"PROG":"TODO";
    g.start=T.map(x=>ist(x.created_at)).sort()[0];
    g.end=open.length?open.map(x=>x.due_date).sort().pop():T.map(x=>ist(x.done_at)).sort().pop();
    return g;
  }
  // Lines of a group that is not party work: ticked steps, the "•" lines of the text, or the tasks themselves.
  function lines(g){
    const L=[],seen=new Map();
    const given=/^B/.test(g.kind),old=x=>!given&&!pend(x)&&g.open.length&&Array.isArray(x.checklist)&&x.checklist.length;   // steps of an older, finished round are not part of today's
    g.T.forEach(x=>{
      if(old(x))return;
      const C=Array.isArray(x.checklist)?x.checklist:[],B=/^APPR_|^PARTY_(MOBILE|DUP)$/.test(g.kind)?String(x.details||"").split("\n").filter(l=>/^•/.test(l)):[];
      const add=(t,done,by)=>{const p=String(t).split(" · "),had=seen.get(t);
        if(/^APPR_/.test(g.kind)&&p.length>2)p.unshift(p.splice(1,1)[0]);   // party first, then how it was paid
        if(had){had.done=had.done||done;had.ow.push(x.assigned_to);return}   // the same list given to two people counts once
        const i={name:p[0],sub:p.slice(1).join(" · "),done,by,ow:[x.assigned_to],who:x.assigned_to_name};seen.set(t,i);L.push(i)};
      if(C.length)C.forEach(z=>add(z.t,!!z.d||x.status==="DONE",z.by));
      else if(B.length)B.forEach(l=>add(l.replace(/^•\s*/,""),x.status==="DONE"));
      else L.push({task:x.id,name:g.T.length>1&&g.M.length>1&&/^B/.test(g.kind)?x.assigned_to_name:clean(x.title),sub:"TSK-"+x.id,done:!pend(x),by:x.closed_by_name,at:x.done_at,due:x.due_date,ow:[x.assigned_to],who:x.assigned_to_name});
    });
    return L;
  }
  function groups(){
    const S=scope(),from=new Date(Date.now()-7*864e5).toISOString(),G=new Map();
    (o.rows()||[]).forEach(x=>{if(!(pend(x)||x.status==="DONE"&&(x.done_at||"")>=from)||S&&!S.has(x.assigned_to))return;
      const k=kindOf(x);if(!G.has(k))G.set(k,[]);G.get(k).push(x)});
    const s=q.trim().toLowerCase();
    return [...G].map(([k,T])=>make(k,T,S?scopeHead():"")).filter(g=>!s||[g.title,g.cat,...g.T.map(x=>"tsk-"+x.id+" "+x.title+" "+x.assigned_to_name+" "+x.assigned_by_name)].join(" ").toLowerCase().includes(s))
      .sort((a,b)=>b.urgent-a.urgent||(a.due<b.due?-1:a.due>b.due?1:0)||b.pending-a.pending);
  }
  const dueTag=g=>{if(!g.due)return '<span class="tb-due">Done '+esc(dm(g.end))+"</span>";const d=days(g.due,today());
    return '<span class="tb-due'+(d>0?" r":d===0?" a":"")+'">'+(d>0?plural(d,"day")+" late":d===0?"Due today":"Due "+esc(dm(g.due)))+"</span>"};
  const avs=g=>{const M=[...g.M].sort((a,b)=>b.T.some(pend)-a.T.some(pend));return '<span class="tb-avs">'+M.slice(0,4).map(m=>av(m.name,m.role)).join("")+(M.length>4?'<span class="tb-av x">+'+(M.length-4)+"</span>":"")+"</span>"};
  const count=g=>g.total==null?"<span><strong>"+g.pending+"</strong> "+(g.party?"pending":"waiting")+(g.money?" · "+inr(g.money):"")+"</span>":"<span>"+g.done+"/"+g.total+" "+(g.unit==="party"?"parties":g.unit+(g.total===1?"":"s"))+"</span>";

  // Drag a card to another column (25 Dec 2026): a computer with a mouse only; on a phone the panel's buttons do the same.
  const wide=()=>matchMedia("(min-width:761px) and (hover:hover) and (pointer:fine)").matches;
  const moves=g=>o.canMove&&wide()?["PROG","DONE","TODO"].filter(k=>k!==g.col&&o.canMove(g.T,k)):[];
  let dragG=null;
  function dragStop(){dragG=null;document.querySelectorAll(".tb-cols.moving,.tb-col.can,.tb-col.over,.tb-card.drag").forEach(e=>e.classList.remove("moving","can","over","drag"))}
  function drags(){
    document.addEventListener("dragstart",e=>{const c=e.target.closest&&e.target.closest(".tb-card[draggable=true]");if(!c)return;
      dragG=groups().find(g=>g.key===c.dataset.tbg)||null;if(!dragG)return;
      e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",dragG.title);const can=moves(dragG);
      setTimeout(()=>{if(!dragG)return;c.classList.add("drag");c.closest(".tb-cols").classList.add("moving");document.querySelectorAll(".tb-col").forEach(s=>s.classList.toggle("can",can.includes(s.dataset.tbcol)))})});
    document.addEventListener("dragover",e=>{if(!dragG)return;const s=e.target.closest&&e.target.closest(".tb-col.can");
      document.querySelectorAll(".tb-col.over").forEach(z=>z!==s&&z.classList.remove("over"));if(s){e.preventDefault();e.dataTransfer.dropEffect="move";s.classList.add("over")}});
    document.addEventListener("drop",e=>{if(!dragG)return;const s=e.target.closest&&e.target.closest(".tb-col.can"),g=dragG;dragStop();if(s){e.preventDefault();o.onMove(g.T,s.dataset.tbcol)}});
    document.addEventListener("dragend",dragStop);
  }
  function board(G){
    if(!col||!G.some(g=>g.col===col))col=(COLS.find(c=>G.some(g=>g.col===c[0]))||COLS[0])[0];
    return '<div class="tb-chips">'+COLS.map(([k,t])=>'<button type="button" class="'+k+(col===k?" on":"")+'" data-tbc="'+k+'"><b>'+G.filter(g=>g.col===k).length+"</b>"+t+"</button>").join("")+"</div>"+
      '<div class="tb-cols">'+COLS.map(([k,t])=>{const L=G.filter(g=>g.col===k);
        return '<section class="tb-col'+(col===k?" on":"")+'" data-tbcol="'+k+'"><h3><i class="tb-dot '+k+'"></i>'+t+" <em>"+L.length+"</em>"+(k==="DONE"?"<small>last 7 days</small>":"")+"</h3>"+
          (L.length?L.map(g=>'<article class="tb-card" tabindex="0" role="button" data-tbg="'+esc(g.key)+'"'+(moves(g).length?' draggable="true"':"")+'><div class="tb-tags"><span class="tb-tag">'+esc(g.cat)+"</span>"+(g.urgent?'<span class="tb-tag u">Urgent</span>':"")+(moves(g).length?'<span class="tb-grip" title="Drag to another column" aria-hidden="true">⠿</span>':"")+"</div>"+
            '<b class="t">'+esc(g.title)+"</b>"+'<div class="tb-pr">'+(g.total==null?"":ring(g.pct,18))+count(g)+(g.total==null?"":"<b>"+g.pct+"%</b>")+"</div>"+
            '<div class="tb-ft">'+avs(g)+(g.M.length===1?'<span style="font-size:11.5px;color:#56636f;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(g.M[0].name)+"</span>":"")+dueTag(g)+"</div></article>").join(""):'<div class="tb-none">Nothing here.</div>')+"</section>"}).join("")+"</div>";
  }
  function list(G){
    return '<div class="tb-box"><div class="tb-l h"><span>Task</span><span class="pri">Priority</span><span>Progress</span><span>Team</span><span>Due</span></div>'+
      COLS.map(([k,t])=>{const L=G.filter(g=>g.col===k);if(!L.length)return "";
        return '<div class="tb-l s"><i class="tb-dot '+k+'"></i>'+t+"<em>"+L.length+"</em></div>"+L.map(g=>'<div class="tb-l c" tabindex="0" role="button" data-tbg="'+esc(g.key)+'"><div class="t"><b>'+esc(g.title)+"</b><small>"+esc(g.cat)+" · "+(g.M.length===1?esc(g.M[0].name):g.M.length+" people")+"</small></div>"+
          '<span class="pri"><span class="tb-tag'+(g.urgent?' u">Urgent':'">Normal')+'</span></span><div class="tb-pr">'+(g.total==null?"":ring(g.pct,18)+"<b style=\"margin:0\">"+g.pct+"%</b>")+count(g)+"</div>"+avs(g)+dueTag(g)+"</div>").join("")}).join("")+
      (G.length?"":'<div class="tb-none">No task here.</div>')+"</div>";
  }
  function time(G){
    const t=today(),a=-21,b=9,span=b-a,pos=d=>Math.max(0,Math.min(100,100*(days(t,d)-a)/span)),add=n=>new Date(Date.parse(t+"T00:00:00Z")+n*864e5).toISOString().slice(0,10);
    const now='<i class="tb-now" style="left:'+pos(t)+'%"></i>';
    return '<div class="tb-box tb-tl"><div class="hd n">Task</div><div class="hd g">'+[0,1,2,3,4,5].map(i=>'<span style="left:'+100*i/6+'%">'+dm(add(a+i*5))+"</span>").join("")+"</div>"+
      COLS.map(([k,n])=>{const L=G.filter(g=>g.col===k);if(!L.length)return "";
        return '<div class="sec"><i class="tb-dot '+k+'"></i>'+n+"<em>"+L.length+"</em></div>"+L.map(g=>{const s=pos(g.start),e=Math.max(pos(k==="LATE"?t:add(days(t,g.end)+1)),s+4),l=e>100?100-(e-s):s;
          return '<div class="n" tabindex="0" role="button" data-tbg="'+esc(g.key)+'"><b>'+esc(g.title)+"</b><small>"+(g.M.length===1?esc(g.M[0].name):g.M.length+" people")+" · "+(g.due?"due "+dm(g.due):"done "+dm(g.end))+'</small></div><div class="g" data-tbg="'+esc(g.key)+'">'+now+
            '<div class="tb-b '+k+'" style="left:'+l+"%;width:"+(e-s)+'%"><u style="width:'+(g.total==null?0:g.pct)+'%"></u><span>'+(g.total==null?g.pending:g.pct+"%")+"</span></div></div>"}).join("")}).join("")+"</div>";
  }
  function bar(){
    const P=new Map();(o.rows()||[]).forEach(x=>{if(pend(x))P.set(x.assigned_to,x.assigned_to_name||"Staff")});
    if(who&&who!=="TEAM"&&!P.has(who)){const x=(o.rows()||[]).find(r=>r.assigned_to===who);P.set(who,x?x.assigned_to_name:"Selected person")}
    const B=(k,t)=>'<button type="button" data-tbv="'+k+'" class="'+(V===k?"on":"")+'">'+IC[k]+t+"</button>",O=(v,t)=>'<option value="'+esc(v)+'"'+(who===v?" selected":"")+">"+esc(t)+"</option>";
    return '<div class="tb-bar"><div class="tb-seg v" role="group" aria-label="View">'+B("board","Board")+B("list","List")+B("time","Timeline")+'</div><input type="search" id="tbQ" placeholder="Search tasks" aria-label="Search" value="'+esc(q)+'" autocomplete="off">'+
      '<select id="tbWho" aria-label="Person">'+O("","Everyone")+(o.me.realRole==="admin"?"":O("TEAM","My team"))+O(o.me.user.id,"Me")+[...P].filter(p=>p[0]!==o.me.user.id).sort((a,b)=>a[1].localeCompare(b[1])).map(p=>O(p[0],p[1])).join("")+'</select><span class="tb-sum" id="tbSum"></span></div><div id="tbMain"></div>';
  }
  function main(){
    const m=document.getElementById("tbMain");if(!m)return;
    const G=groups(),op=G.filter(g=>g.open.length),ppl=new Set(op.flatMap(g=>g.open.map(x=>x.assigned_to)));
    m.innerHTML=V==="list"?list(G):V==="time"?time(G):board(G);
    document.getElementById("tbSum").innerHTML="<b>"+plural(op.length,"task")+"</b> open · <b>"+plural(ppl.size,"person")+"</b>"+(op.some(g=>g.late)?' · <b class="r">'+op.filter(g=>g.late).length+" overdue</b>":"");
  }
  function draw(){if(!box)return;if(!document.getElementById("tbCss")){const s=document.createElement("style");s.id="tbCss";s.textContent=CSS;document.head.appendChild(s)}
    if(!box.hidden&&document.activeElement&&document.activeElement.id==="tbQ")main();else{box.innerHTML=bar();main()}panel()}

  // ---- Detail panel ----
  const dper=()=>D.per==="NONE"?"":D.per;
  function cur(){
    if(!D)return null;
    const all=o.rows()||[];
    if(D.one){const x=all.find(r=>r.id===D.one);return x?make("T"+x.id,[x],dper()):null}
    const from=new Date(Date.now()-7*864e5).toISOString(),T=all.filter(x=>kindOf(x)===D.key&&(pend(x)||x.status==="DONE"&&((x.done_at||"")>=from||/^B/.test(D.key))));
    if(!T.length)return null;
    const S=scope(),mine=dper()?T.filter(x=>x.assigned_to===dper()):S&&!D.all?T.filter(x=>S.has(x.assigned_to)):T;
    const g=make(D.key,mine.length?mine:T,dper()||(S&&!D.all?scopeHead():""));g.all=T;return g;
  }
  const itemsOf=g=>{
    if(!g.party)return g.lines||[];
    const r=items.get(g.kind);if(!r||!r.items)return null;
    const S=scope(),per=dper()||(S&&!D.all?scopeHead():"");
    return r.items.filter(i=>owns(g.kind,per,i.owner_id,headOf(g.kind,i.owner_id))).map(i=>({name:i.name,sub:i.area,done:i.done,by:i.by,at:i.at,miss:i.miss,mobile:i.mobile,owner:i.owner_id}));
  };
  async function loadItems(kind){
    const c=items.get(kind);if(c&&(c.busy||Date.now()-c.at<30000))return;
    items.set(kind,{...(c||{}),busy:true,at:Date.now()});
    const r=await o.client.rpc("lwb_task_work",{p_kind:kind});
    items.set(kind,{at:Date.now(),items:r.error?(c&&c.items)||[]:r.data.items||[],err:r.error?"The list could not load. Close and open the task again.":""});
    if(r.error)items.get(kind).at=0;
    panel();
  }
  function person(p,g){   // p: {id,name,role,total,done,pending,today,sub,T}
    const op=(p.T||[]).filter(pend),lt=op.filter(late).length,ok=p.pending===0&&!op.length||p.pending===0&&g.party,go=!ok&&(p.done>0||op.some(x=>x.status==="IN_PROGRESS"));
    const st=!p.T||ok&&g.party?"":!p.T.length?"No task given":op.length?(lt?"Late · due "+dm(op[0].due_date):"Due "+dm(op[0].due_date)):"Task done";
    return '<div class="tb-p" tabindex="0" role="button" data-tbp="'+esc(p.id||"NONE")+'"><span class="tb-nd '+(ok?"ok":go?"go":"")+'">'+(ok?"✓":"")+"</span>"+av(p.name,p.role)+'<div class="w"><b>'+esc(p.name)+(p.id===o.me.user.id?" (you)":"")+"</b><small>"+esc([p.sub||ROLE[String(p.role||"").toLowerCase()]||"",st].filter(Boolean).join(" · "))+"</small>"+
      (p.total?'<i><u style="width:'+100*(p.total-p.pending)/p.total+'%"></u></i>':"")+'</div><div class="e">'+(ok?'<b class="g">Done</b>':"<b>"+p.pending+" pending</b>")+(p.total?p.total-p.pending+" of "+p.total+(p.today?" · +"+p.today+" today":""):"")+"</div></div>";
  }
  function peopleTab(g){
    const T=id=>g.all.filter(x=>x.assigned_to===id);
    if(!g.party){
      const L=[...new Set(g.T.map(x=>x.assigned_to))].map(id=>{const t=T(id),l=make("p",t,id);return {id,name:t[0].assigned_to_name,role:t[0].assigned_to_role,T:t,total:l.total,pending:l.pending,done:l.done}}).sort((a,b)=>b.pending-a.pending);
      const no=L.filter(p=>p.pending||p.T.some(pend)),ok=L.filter(p=>!no.includes(p));
      return (no.length?'<div class="tb-hd"><b>Not done yet</b><span>'+plural(no.length,"person")+"</span></div><div>"+no.map(p=>person(p,g)).join("")+"</div>":"")+(ok.length?'<div class="tb-hd"><b>Done</b><span class="g">'+plural(ok.length,"person")+"</span></div><div>"+ok.map(p=>person(p,g)).join("")+"</div>":"");
    }
    // Party work: every Sales Head with the team below, then parties with no salesman.
    const S=scope(),per=S&&!D.all?scopeHead():"",P=wp(g.kind).filter(p=>owns(g.kind,per,p.id,p.head_id)),H=new Map();
    P.forEach(p=>{const k=p.id?p.head_id||"-":"0";if(!H.has(k))H.set(k,{name:k==="0"?"No salesman yet":k==="-"?"No Sales Head":p.head_name,L:[]});H.get(k).L.push(p)});
    const heads=g.all.filter(x=>pend(x)&&String(x.assigned_to_role).toLowerCase()==="manager").map(x=>x.assigned_to_name);
    return [...H].sort((a,b)=>(a[0]<"1")-(b[0]<"1")||b[1].L.length-a[1].L.length).map(([k,h])=>{const n=h.L.reduce((s,p)=>s+p.pending,0);
      return '<div class="tb-hd"><b>'+esc(h.name)+"</b><span>"+(k==="0"||k==="-"?"":"Sales Head · whole team")+'</span><span class="'+(n?"":"g")+'">'+(n?n+" pending":"All done")+"</span></div><div>"+
        h.L.sort((a,b)=>b.pending-a.pending).map(p=>person({...p,name:p.name||"Parties with no salesman",role:p.role||"x",done:p.total==null?0:p.total-p.pending,T:p.id?T(p.id):null,
          sub:!p.id?"With "+(heads.join(", ")||"the Sales Head"):p.id===k?"Own parties, no salesman":""},g)).join("")+"</div>"}).join("")||'<div class="tb-none">No party in this task.</div>';
  }
  function itemsTab(g){
    const A=itemsOf(g),err=g.party&&(items.get(g.kind)||{}).err;
    if(!A)return '<div class="tb-none">Loading the list…</div>';
    if(err)return '<div class="tb-none" style="color:#c62828">'+esc(err)+"</div>";
    const s=(D.q||"").trim().toLowerCase(),none=D.per==="NONE",B=none?A.filter(i=>!i.owner):A,nP=B.filter(i=>!i.done).length,nD=B.length-nP;
    if(!D.st)D.st=nP||!nD?"P":"D";
    const names=new Map();if(g.party)wp(g.kind).forEach(p=>names.set(p.id,p.name));
    const L=B.filter(i=>(D.st==="D")===i.done&&(!s||[i.name,i.sub,i.who,names.get(i.owner)].join(" ").toLowerCase().includes(s))),max=D.more||60;
    const sel=whoSel(g);
    return '<div class="tb-f"><div class="tb-seg"><button type="button" data-tbs="P" class="'+(D.st==="P"?"on":"")+'">Pending '+nP+'</button><button type="button" data-tbs="D" class="'+(D.st==="D"?"on":"")+'">Done '+nD+"</button></div>"+sel+
      (B.length>8?'<input type="search" id="tbIQ" placeholder="Search" aria-label="Search in the list" value="'+esc(D.q||"")+'" autocomplete="off">':"")+"</div>"+
      (L.length?L.slice(0,max).map(i=>{const m=String(i.mobile||"").replace(/\D/g,"").slice(-10),w=g.party?(D.per&&!isHead(D.per)?"":names.get(i.owner)||"No salesman"):g.M.length>1?i.who:"";
        return '<div class="tb-i"'+(i.task?' tabindex="0" role="button" data-tbt="'+i.task+'"':"")+'><div class="w"><b>'+esc(i.name)+"</b><small>"+esc([i.sub,w].filter(Boolean).join(" · "))+"</small></div>"+
          '<div class="tb-tags">'+(i.done?'<span class="tb-tag g">'+esc(["✓",i.by,i.at?when(i.at):""].filter(Boolean).join(" "))+"</span>":(i.miss||[]).map(t=>'<span class="tb-tag r">'+esc(t)+"</span>").join("")+(i.due?'<span class="tb-tag '+(i.due<today()?"r":"a")+'">Due '+esc(dm(i.due))+"</span>":""))+"</div>"+
          (!i.done&&/^[6-9]\d{9}$/.test(m)?'<a class="tb-call" href="tel:'+m+'" aria-label="Call '+esc(i.name)+'">'+IC.call+"</a>":"")+"</div>"}).join("")+(L.length>max?'<button type="button" class="tb-more" data-tbmore>Show more ('+(L.length-max)+")</button>":"")+
          (g.total==null&&!g.party&&g.pending>L.length?'<div class="tb-none">First '+L.length+" of "+g.pending+". Open the page below for all.</div>":"")
        :'<div class="tb-none">'+(B.length?D.st==="P"?"✓ Nothing pending here.":"Nothing done yet.":"The full list is on its own page: use the button below.")+"</div>");
  }
  function whoSel(g){
    if(D.one)return "";
    const P=new Map();g.all.forEach(x=>P.set(x.assigned_to,x.assigned_to_name));if(g.party){wp(g.kind).forEach(p=>P.set(p.id||"NONE",p.name||"No salesman"))}
    if(P.size<2||!["admin","manager","warehouse"].includes(o.me.realRole))return "";
    return '<select id="tbPer" aria-label="Person"><option value="">All people</option>'+[...P].sort((a,b)=>String(a[1]).localeCompare(b[1])).map(([v,t])=>'<option value="'+esc(v)+'"'+(D.per===v?" selected":"")+">"+esc(t)+(v!=="NONE"&&isHead(v)?" (team)":"")+"</option>").join("")+"</select>";
  }
  // The task whose notes and buttons are shown.
  function picked(g){
    const L=[...g.T].sort((a,b)=>pend(b)-pend(a)||a.id-b.id);let x=L.find(r=>r.id===D.pick);
    if(!x){x=L.find(r=>r.assigned_to===o.me.user.id)||L[0]}return [x,L];
  }
  function panel(){
    if(!D){if(dim){dim.remove();dim=null;document.body.classList.remove("tb-open")}return}
    const g=cur();if(!g){close();return}
    if(!dim){dim=document.createElement("div");dim.className="tb-dim";dim.innerHTML='<div class="tb-dw" role="dialog" aria-modal="true" tabindex="-1"></div>';document.body.appendChild(dim);document.body.classList.add("tb-open");D.fresh=1}
    const n0=D.per==="NONE"?wp(g.kind).find(p=>!p.id):null;   // only the parties with no salesman
    if(n0){g.total=n0.total;g.pending=n0.pending;g.today=n0.today;g.done=n0.total-n0.pending;g.pct=n0.total?Math.floor(100*g.done/n0.total):0}
    if(g.party)loadItems(g.kind);
    const [x,L]=picked(g),multi=!D.one&&(new Set(g.all.map(r=>r.assigned_to)).size>1||g.party&&wp(g.kind).length>1),hasItems=g.party||g.unit!=="task"||g.T.length>1&&!/^B/.test(g.kind);
    const tabs=[multi&&["people","People",g.party?wp(g.kind).filter(p=>p.id).length:new Set(g.all.map(r=>r.assigned_to)).size],hasItems&&["items",g.party?"Parties":g.unit==="task"?"List":"Items",g.pending],["task","Task + notes",""]].filter(Boolean);
    if(PARTY.includes(g.kind)&&!W&&wBusy){const w=dim.firstChild;w.innerHTML='<div class="tb-dh"><div class="top"><div><h2>'+esc(g.title)+'</h2></div><button type="button" class="tb-x" data-tbx aria-label="Close">✕</button></div></div><div class="tb-dc"><div class="tb-none">Loading…</div></div>';return}
    if(!D.tab||!tabs.some(t=>t[0]===D.tab))D.tab=g.kind==="PARTY_GRADE_NEED"&&pend(x)?"task":tabs[0][0];   // the grades are picked in the task itself
    if(D.per&&D.tab==="people"){D.per="";return panel()}
    if(D.tab==="task"&&D.told!==x.id){D.told=x.id;D.pick=x.id;o.onPick&&o.onPick(x.id)}
    const w=dim.firstChild,old=w.querySelector(".tb-dc"),sc=old&&D.last===D.tab+D.per+D.st?old.scrollTop:0,ae=document.activeElement,keep=ae&&w.contains(ae)&&ae.id?[ae.id,ae.selectionStart,ae.selectionEnd]:null;
    const u=g.party?"parties":g.unit==="task"?"tasks":"items",name=D.per==="NONE"?"Parties with no salesman":D.per?((g.all||[]).find(r=>r.assigned_to===D.per)||{}).assigned_to_name||(wp(g.kind).find(p=>p.id===D.per)||{}).name:"";
    const by=[...new Set(g.T.map(r=>/^System$/.test(r.assigned_by_name)?"the system":r.assigned_by_name))];
    const link=x&&o.link?o.link(x):"";
    w.setAttribute("aria-label",g.title);
    w.innerHTML='<div class="tb-dh"><div class="top"><div><div class="tb-tags"><span class="tb-tag">'+esc(g.cat)+"</span>"+(g.urgent?'<span class="tb-tag u">Urgent</span>':"")+(g.col==="LATE"?'<span class="tb-tag r">Overdue</span>':g.col==="DONE"?'<span class="tb-tag g">Done</span>':"")+"</div><h2>"+esc(g.title)+'</h2><small class="m">'+
        esc([name,g.due?"Due "+dm(g.due):"","given "+dm(g.start)+(by.length<3?" by "+by.join(", "):"")].filter(Boolean).join(" · "))+'</small></div><button type="button" class="tb-x" data-tbx aria-label="Close">✕</button></div>'+
      '<div class="tb-hero">'+(g.total==null?"":'<span class="rg">'+ring(g.pct,58)+"<b>"+g.pct+"%</b></span>")+'<div class="x">'+(g.pending?"<b>"+g.pending+" "+(g.pending===1?u.replace("ies","y").replace(/s$/,""):u)+(g.total==null&&!g.party?" waiting":" pending")+"</b>":'<b class="g">'+(g.open.length?"Nothing pending":"All done")+"</b>")+
        "<span>"+(g.total==null?"":g.done+" of "+g.total+" done")+(g.today?" · <i>+"+g.today+" today</i>":"")+(multi&&!D.per&&!g.party?(g.total==null?"":" · ")+plural(new Set(g.open.map(r=>r.assigned_to)).size,"person")+" with an open task":"")+"</span></div></div></div>"+
      (tabs.length>1?'<div class="tb-tabs" role="tablist">'+tabs.map(([k,t,n])=>'<button type="button" role="tab" aria-selected="'+(D.tab===k)+'" data-tbtab="'+k+'" class="'+(D.tab===k?"on":"")+'">'+t+(n===""?"":"<em>"+n+"</em>")+"</button>").join("")+"</div>":"")+
      '<div class="tb-dc">'+(D.tab==="people"?peopleTab(g):D.tab==="items"?itemsTab(g):(L.length>1?'<select class="tb-pick" id="tbPick" aria-label="Task">'+L.map(r=>'<option value="'+r.id+'"'+(r.id===x.id?" selected":"")+">"+esc(r.assigned_to_name+" · TSK-"+r.id+(g.M.length===L.length?"":" · "+clean(r.title))+(pend(r)?"":" · done"))+"</option>").join("")+"</select>":"")+(g.party&&pend(x)?'<div class="tb-none" style="padding:0 0 6px">The numbers above are live. The text below is from the day the task was given.</div>':"")+o.body(x))+"</div>"+
      (link?'<div class="tb-df">'+link+"</div>":"");
    D.last=D.tab+D.per+D.st;w.querySelector(".tb-dc").scrollTop=sc;
    if(keep){const e=document.getElementById(keep[0]);if(e){e.focus({preventScroll:true});try{e.setSelectionRange(keep[1],keep[2])}catch(_){}}}else if(D.fresh){D.fresh=0;w.focus({preventScroll:true})}
  }
  function show(d){
    if(!D){back=document.activeElement;if(!pushed){try{history.pushState({tb:1},"");pushed=true}catch(e){}}}
    D={per:"",q:"",st:"",tab:"",...d};panel();
  }
  function close(fromPop){
    if(!D&&!dim)return;D=null;panel();o.onClose&&o.onClose();
    if(pushed){pushed=false;if(!fromPop)history.back()}
    if(back&&back.isConnected)try{back.focus({preventScroll:true})}catch(e){}
  }
  function openTask(id){
    const x=(o.rows()||[]).find(r=>r.id===id);if(!x)return false;
    const k=kindOf(x),party=PARTY.includes(k),from=new Date(Date.now()-7*864e5).toISOString();
    // A finished old task opens alone; else inside its work, on this person's part.
    if(!pend(x)&&(x.done_at||"")<from&&!/^B/.test(k)||x.status==="CANCELLED"){show({one:id,pick:id,tab:"task"});return true}
    const T=(o.rows()||[]).filter(r=>kindOf(r)===k);
    show({key:k,all:1,per:T.some(r=>r.assigned_to!==x.assigned_to)||party?x.assigned_to:"",pick:id,tab:party||(Array.isArray(x.checklist)&&x.checklist.length>0&&x.assigned_to!==o.me.user.id)||/^APPR_/.test(k)?"items":"task"});
    return true;
  }
  function pickPerson(v){D.per=v;D.st="";D.more=0;D.q="";D.pick=0;D.told=0}

  function click(e){
    const c=s=>e.target.closest(s);let b;
    if(dim&&dim.contains(e.target)){
      if(e.target===dim||c("[data-tbx]")){close();return}
      if(b=c("[data-tbtab]")){D.tab=b.dataset.tbtab;D.told=0;panel();return}
      if(b=c("[data-tbs]")){D.st=b.dataset.tbs;D.more=0;panel();return}
      if(b=c("[data-tbmore]")){D.more=(D.more||60)+100;panel();return}
      if(c("a.tb-call"))return;
      if(b=c("[data-tbt]")){D.pick=Number(b.dataset.tbt);D.told=0;D.tab="task";panel();return}
      if(b=c("[data-tbp]")){pickPerson(b.dataset.tbp);D.tab="items";panel();return}
      return;
    }
    if(!box||!box.contains(e.target))return;
    if(b=c("[data-tbv]")){V=b.dataset.tbv;try{localStorage.setItem("lwbTaskView",V)}catch(_){}draw();return}
    if(b=c("[data-tbc]")){col=b.dataset.tbc;main();return}
    if(b=c("[data-tbg]"))show({key:b.dataset.tbg});
  }
  async function team(){
    if(TEAM||o.me.realRole==="admin")return;
    const r=await o.client.rpc("lwb_task_center",{p_days:1});if(r.error||!r.data)return;
    const P=r.data.people||[],S=new Set([o.me.user.id]);let n=0;while(n!==S.size){n=S.size;P.forEach(p=>S.has(p.up_id)&&S.add(p.id))}TEAM=S;
  }
  async function reload(){
    if(!o)return;
    if(wBusy||Date.now()-wAt<15000){draw();return}wBusy=true;draw();
    let r={error:1};try{[r]=await Promise.all([o.client.rpc("lwb_task_work",{p_kind:null}),team()])}catch(e){}wBusy=false;wAt=Date.now();
    if(!r.error&&r.data)W=r.data;
    items.forEach(i=>{i.at=0});draw();
  }
  window.LWBTaskBoard={
    mount(b,opt){box=b;o=opt;try{const v=localStorage.getItem("lwbTaskView");if(["board","list","time"].includes(v))V=v}catch(e){}
      if(o.me.realRole==="manager"||o.me.realRole==="warehouse")who="TEAM";
      if(this._c)return;this._c=1;drags();
      document.addEventListener("click",click);
      document.addEventListener("keydown",e=>{
        if(e.key==="Escape"&&dim&&!document.querySelector(".mp-modal:not([hidden])")){close();return}
        if(e.key==="Tab"&&dim&&dim.contains(document.activeElement)){const F=[...dim.querySelectorAll('button,a[href],input,select,textarea,[tabindex="0"]')].filter(z=>!z.disabled&&z.offsetParent),a=document.activeElement;
          if(e.shiftKey&&(a===F[0]||a===dim.firstChild)){e.preventDefault();F[F.length-1].focus()}else if(!e.shiftKey&&a===F[F.length-1]){e.preventDefault();F[0].focus()}return}
        if((e.key==="Enter"||e.key===" ")&&e.target.matches&&e.target.matches("[data-tbg],[data-tbp],[data-tbt]")){e.preventDefault();e.target.click()}});
      document.addEventListener("input",e=>{if(e.target.id==="tbQ"){q=e.target.value;main()}else if(e.target.id==="tbIQ"){D.q=e.target.value;D.more=0;panel()}});
      document.addEventListener("change",e=>{if(e.target.id==="tbWho"){who=e.target.value;main()}else if(e.target.id==="tbPer"){pickPerson(e.target.value);panel()}else if(e.target.id==="tbPick"){D.pick=Number(e.target.value);D.told=0;panel()}});
      addEventListener("popstate",()=>{if(D){pushed=false;close(true)}});
    },
    open:openTask,close,redraw:draw,reload,person(id){who=id;q="";col="";draw()},isOpen:()=>!!D
  };
})();
