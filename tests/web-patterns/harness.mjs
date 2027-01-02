// The real pages on a small local server with a stand-in for the Supabase library. People, parties and tasks are made up.
import {serve,chromium} from "../sku-price-scheme/harness.mjs";
export {serve,chromium};
const day=n=>new Date(Date.now()+n*864e5).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}),at=n=>new Date(Date.now()+n*864e5).toISOString();
const PPL={u1:["TEST ADMIN","admin"],u2:["TEST HEAD","manager"],u3:["RAVI TEST","sales"],u4:["AMIT TEST","sales"]};
const TK=(id,title,to,by,status,due,x={})=>({id,title,details:"",assigned_to:to,assigned_to_name:PPL[to][0],assigned_to_role:PPL[to][1],assigned_by:by,assigned_by_name:PPL[by][0],assigned_by_role:PPL[by][1],status,due_date:day(due),
  created_at:at(-3),last_activity_at:at(-1),done_at:status==="DONE"?at(-1):null,priority:"NORMAL",checklist:[],update_count:0,...x});
const C=(n,name,x={})=>({id:"c"+n,customer_code:"CUST-00"+n,customer_name:name,gstin:null,pan:"ABCDE1234F",gst_registration_status:"UNREGISTERED",billing_address:"Main road",city:"SURAT",state:"GUJARAT",mobile:"987650000"+n,credit_days:7,is_active:true,kyc_orders_used:0,...x});
export const tables=(role="admin")=>({user_profiles:[{id:"u1",full_name:"TEST USER",role,active:true}],
  lwb_tasks:[TK(1,"Clean the godown","u1","u1","OPEN",2),TK(2,"Collect cheque from Shree Traders","u3","u1","OPEN",1),TK(3,"Call all pending parties","u3","u1","OPEN",0,{batch_id:"b1"}),TK(4,"Call all pending parties","u4","u1","OPEN",0,{batch_id:"b1"}),
    TK(5,"Check vehicle papers","u1","u2","OPEN",-2),TK(6,"Visit new market","u4","u1","DONE",-1),TK(7,"Upload bank statement","u2","u1","OPEN",0,{auto_key:"BANK_UPLOAD"}),TK(8,"Not my task","u3","u2","OPEN",3)],
  lwb_customer_master:[C(1,"SHREE TRADERS"),C(2,"OM COLD DRINKS",{mobile:null,city:null}),C(3,"PATEL GENERAL STORE",{credit_days:15})],
  orders:[1,2,3,4,5,6].map(n=>({id:"o"+n,order_no:"LXY-0"+n,customer_name:["SHREE TRADERS","OM COLD DRINKS","PATEL GENERAL STORE"][n%3],status:n<4?"approved":"loaded",order_date:at(0),created_at:at(0),sales_person:"TEST SALES",transportation:"Company Vehicle",total_qty:100*n,total_amount:21000*n,total_weight:900*n}))});
function fake(T){
  window.__calls=[];window.__fail={};
  const from=name=>{let rows=(T[name]||[]).map(x=>({...x})),one=false;
    const o={then(a,b){return Promise.resolve({data:one?rows[0]||null:rows,error:null,count:rows.length}).then(a,b)}};
    for(const k of ["select","order","limit","is","or","gte","lte","gt","lt","neq","not","ilike","like","contains","filter","match","abortSignal","insert","update","upsert","delete"])o[k]=()=>o;
    o.range=(a,b)=>{rows=rows.slice(a,b+1);return o};
    o.eq=(k,v)=>{rows=rows.filter(r=>!(k in r)||r[k]===v);return o};o.in=(k,v)=>{rows=rows.filter(r=>!(k in r)||v.includes(r[k]));return o};
    o.single=o.maybeSingle=()=>{one=true;return o};return o};
  const rpc=(fn,a)=>{const o={then(x,y){let data=T.__rpc&&fn in T.__rpc?JSON.parse(JSON.stringify(T.__rpc[fn])):null,error=null;
    if(window.__fail[fn])error={message:window.__fail[fn]};
    if(["lwb_task_update","lwb_party_master_save"].includes(fn)){window.__calls.push([fn,a]);
      if(!error&&fn==="lwb_task_update"){const t=T.lwb_tasks.find(t=>t.id===a.p_id);if(a.p_status)t.status=a.p_status;t.done_at=a.p_status==="DONE"?new Date().toISOString():null}
      if(!error&&fn==="lwb_party_master_save"){Object.assign(T.lwb_customer_master.find(c=>c.id===a.p_id),a.p_row);data=a.p_id}}
    return Promise.resolve({data,error}).then(x,y)}};for(const k of ["single","maybeSingle","select","order","limit","eq","abortSignal"])o[k]=()=>o;return o};
  const ch={on(){return ch},subscribe(){return ch},unsubscribe(){}},user={id:"u1",email:"x@example.com"},session={user,access_token:"x",expires_at:4e9};
  window.supabase={createClient:()=>({from,rpc,channel:()=>ch,removeChannel(){},functions:{invoke:async()=>({data:null,error:null})},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:""}}),createSignedUrl:async()=>({data:null})})},
    auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
// data = more tables, rpc = answers of database calls by name (tests/stock-pages/fixtures.mjs)
export async function open(b,base,page,{role,data,rpc,...opts}={}){
  const c=await b.newContext({viewport:{width:1366,height:800},...opts}),p=await c.newPage();p.errs=[];p.on("pageerror",e=>p.errs.push(e.message));
  await c.route("**/*",r=>{const u=r.request().url();
    if(/vendor\/supabase-js/.test(u))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify({...tables(role),...data,__rpc:rpc||{}})+")"});
    if(/\/whats-new\.json/.test(u))return r.fulfill({contentType:"application/json",body:'{"items":[]}'});
    return u.startsWith(base)?r.continue():r.abort()});
  await p.goto(base+"/"+page);p.calls=()=>p.evaluate(()=>window.__calls);return p;
}
