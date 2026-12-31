// The real pages (sku-master.html, listings.html) on a small local server, with a stand-in for the
// Supabase library that answers from the tables given. Nothing leaves this computer.
import http from "node:http";import fs from "node:fs";import path from "node:path";import {fileURLToPath} from "node:url";import {createRequire} from "node:module";
export const ROOT=fileURLToPath(new URL("../../",import.meta.url));
export let chromium;try{({chromium}=createRequire(import.meta.url)("playwright"))}catch(e){}
const TYPE={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".png":"image/png",".svg":"image/svg+xml",".woff2":"font/woff2"};
export function serve(){return new Promise(ok=>{const s=http.createServer((q,r)=>{const f=path.join(ROOT,decodeURIComponent(q.url.split("?")[0]));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end()}
  r.writeHead(200,{"content-type":TYPE[path.extname(f)]||"application/octet-stream"});fs.createReadStream(f).pipe(r)}).listen(0,"127.0.0.1",()=>ok({url:"http://127.0.0.1:"+s.address().port,close:()=>s.close()}))})}
// Runs in the page instead of vendor/supabase-js. window.top.__calls keeps every write.
function fake(T){
  const top=window.top;top.__T=top.__T||T;top.__calls=top.__calls||[];
  const q=name=>{let rows=(top.__T[name]||[]).map(x=>({...x})),one=false,write=null;
    const o={then(a,b){if(write)top.__calls.push(write);return Promise.resolve({data:one?rows[0]||null:rows,error:null,count:rows.length}).then(a,b)}};
    for(const k of ["select","order","limit","range","in","is","or","gte","lte","gt","lt","neq","not","ilike","like","contains","filter","match","abortSignal"])o[k]=()=>o;
    o.eq=(k,v)=>{rows=rows.filter(r=>!(k in r)||r[k]===v);if(write)write.id=v;return o};
    o.single=o.maybeSingle=()=>{one=true;return o};
    for(const k of ["insert","update","upsert","delete"])o[k]=v=>{write={table:name,op:k,v};return o};
    return o};
  const rate=L=>(L||[]).forEach(z=>{const r=top.__T.lwb_rate_slab_rates.find(x=>x.pack_id===z.pack_id&&x.code===z.code);if(r)r.rate=z.rate;else top.__T.lwb_rate_slab_rates.push({...z})});
  const rpc=(fn,a)=>{const o={then(x,y){let data=null;
      if(fn==="lwb_pack_terms_save"||fn==="lwb_pack_terms_save_grades"){top.__calls.push({rpc:fn,a});
        const p=top.__T.lwb_rate_packs.find(x=>x.id===a.p_pack),t=new Date(Date.now()+330*6e4).toISOString().slice(0,10);
        for(const z of a.p_terms){top.__T.lwb_pack_terms.push({id:9000+top.__T.lwb_pack_terms.length,pack_id:p.id,field:z.field,mode:z.mode,value:z.value,valid_from:z.from,valid_to:z.to,source:"sku_master",created_at:new Date().toISOString(),created_by:"u1"});
          if(z.from<=t&&(!z.to||z.to>=t)){if(z.field==="oms"){p.oms=z.mode==="cash"?z.value:null;p.free_bottle=z.mode==="bottles"?z.value:0}else p[z.field==="mepd"?"mepd_pct":z.field]=z.value}}
        rate(a.p_rates);data=a.p_terms.length}
      else if(fn==="lwb_party_rate_offer_save"){top.__calls.push({rpc:fn,a});if(top.__fail)return Promise.resolve({data:null,error:{message:top.__fail}}).then(x,y);data={id:77,offer_no:"RO-TEST-01"}}
      else if(fn==="lwb_party_rate_offer_cancel")top.__calls.push({rpc:fn,a});
      else if(top.__T.rpc&&fn in top.__T.rpc)data=top.__T.rpc[fn];
      else if(fn==="lwb_listing_calc_apply")top.__applied=a;
      else if(fn==="lwb_grade_rates_change"){top.__calls.push({rpc:fn,a});rate(a.p_rates);data=a.p_rates.length}
      else if(fn==="lwb_listing_rates_save"){top.__calls.push({rpc:fn,a});const p=top.__T.lwb_rate_packs.find(x=>x.id===a.p_pack);let bad=null;
        for(const z of a.p_rates){const r=top.__T.lwb_rate_slab_rates.find(x=>x.pack_id===p.id&&x.code===z.code),was=z.code==="s3"?p.slab3_rate||null:r?r.rate:null;
          if(was!==z.old)bad={message:"A rate was changed by someone else just now. Close this and open it again."}}
        if(bad)return Promise.resolve({data:null,error:bad}).then(x,y);
        for(const z of a.p_rates)z.code==="s3"?p.slab3_rate=z.rate:rate([{pack_id:p.id,code:z.code,rate:z.rate}]);
        if(a.p_roi)top.__T.lwb_rate_slab_roi=top.__T.lwb_rate_slab_roi.filter(x=>x.pack_id!==p.id).concat(a.p_roi.map(code=>({pack_id:p.id,code})));data={changed:a.p_rates.length}}
      else if(fn==="lwb_rate_pack_new"){top.__calls.push({rpc:fn,a});data="PN";top.__T.lwb_rate_packs.push({...top.__T.lwb_rate_packs[0],id:"PN",sort_no:9,pack_name:a.p_name,case_config:a.p_case,gr:a.p_gr,mrp:a.p_mrp,oms:null,free_bottle:0,mepd_pct:null,slab3_rate:a.p_list||0});top.__T.lwb_rate_pack_skus.push({sku_key:a.p_sku,pack_id:"PN"})}
      else if(fn==="lwb_pack_party_rates")data=(top.__T.party_rates||[]).filter(x=>a.p_packs.includes(x.pack_id));
      else if(/save|set|link|limits_sync/.test(fn))top.__calls.push({rpc:fn,a});
      else if(fn==="lwb_pack_terms_people"||fn==="lwb_rate_history_people")data={u1:"MOHIT"};
      return Promise.resolve({data,error:null}).then(x,y)}};for(const k of ["single","maybeSingle","select","order","limit","eq","abortSignal"])o[k]=()=>o;return o};
  const ch={on(){return ch},subscribe(){return ch},unsubscribe(){}};
  const user={id:"u1",email:"x@example.com"},session={user,access_token:"x",expires_at:4e9};
  window.supabase={createClient:()=>({from:q,rpc,channel:()=>ch,removeChannel(){},functions:{invoke:async()=>({data:null,error:null})},
    storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:""}}),createSignedUrl:async()=>({data:null})})},
    auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
export async function page(browser,base,tables,opts={}){
  const c=await browser.newContext({viewport:{width:1360,height:860},...opts}),p=await c.newPage(),errs=[];
  p.on("pageerror",e=>errs.push(e.message));
  await c.route("**/*",r=>{const u=r.request().url();
    if(/vendor\/supabase-js/.test(u))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify(tables)+")"});
    if(/\/whats-new\.json/.test(u))return r.fulfill({contentType:"application/json",body:'{"items":[]}'});
    return u.startsWith(base)?r.continue():(opts.images&&r.request().resourceType()==="image")?r.continue():r.abort()});
  return {p,errs,calls:()=>p.evaluate(()=>window.__calls),close:()=>c.close()};
}
