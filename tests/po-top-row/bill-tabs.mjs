// Bill facts for the PO / Sales and My Orders pages. Names, numbers are made up.
import {tables} from "../trip-print/harness.mjs";
const at=h=>new Date(Date.now()-h*3600e3).toISOString();
export const flags=p=>p.evaluate(([a,c])=>{flowFlags.clear();for(const id of ["o1","o2","o3","o4","o6","o7"])flowFlags.set(id,{order_id:id,loaded_at:a,...(id<"o3"?{bill_no:"90"+id[1],bill_at:c}:{})});renderOrders()},[at(5),at(2)]);
const mine=(n,party,status,x={})=>({id:"m"+n,order_no:"LXY-0"+n,customer_name:party,status,order_date:at(3),total_qty:40,total_amount:17600,mine:true,office:false,can_edit:false,items:[],brands:[],...x});
export const MINE=[mine(701,"SAMPLE COLD DRINKS","loaded",{billed_at:at(1),driver_name:"TEST DRIVER",vehicle_no:"GJ05AB1234"}),mine(702,"SAMPLE MARKETING","loaded",{driver_name:"TEST DRIVER",vehicle_no:"GJ05AB1234"}),
  mine(703,"SAMPLE STORES","delivered",{billed_at:at(2),delivery_status:"DELIVERED",delivered_at:at(1)}),mine(704,"SAMPLE CORNER","approved"),
  mine(705,"SAMPLE AGENCY","delivered",{delivery_status:"DELIVERED",delivered_at:at(1),order_date:at(24*20)}),mine(706,"SAMPLE SALES","cancelled",{billed_at:at(2)}),mine(707,"SAMPLE DAIRY","loaded",{mine:false,office:true})];
function fake(T,M){
  const wrap=data=>{const o={then:(a,b)=>Promise.resolve({data,error:null}).then(a,b)};for(const k of ["select","order","limit","range","is","or","gte","lte","gt","lt","neq","not","in","filter","abortSignal"])o[k]=()=>o;
    o.eq=(k,v)=>wrap(data.filter(r=>!(k in r)||r[k]===v));o.single=o.maybeSingle=()=>wrap(data[0]||null);return o};
  const user={id:"u1",email:"x@example.com"},session={user,access_token:"x",expires_at:4e9},ch={on:()=>ch,subscribe:()=>ch,unsubscribe(){}};
  window.supabase={createClient:()=>({from:n=>wrap(T[n]||[]),rpc:f=>{const o=wrap(f==="lwb_my_orders"?M:f==="lwb_my_sales_plan"?{kind:"FIELD",parties:[],notes:[]}:f==="lwb_party_activity"?[]:null);return o},channel:()=>ch,removeChannel(){},functions:{invoke:async()=>({data:null,error:null})},
    auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})}}
export async function openMine(b,base,opts={}){
  const c=await b.newContext({viewport:{width:1366,height:800},...opts}),p=await c.newPage(),errs=[];p.on("pageerror",e=>errs.push(e.message));
  const T=tables({role:"sales"});T.user_profiles[0].full_name="TEST SALESMAN";
  await c.route("**/*",r=>{const u=r.request().url();
    if(/vendor\/supabase-js/.test(u))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify(T)+","+JSON.stringify(MINE)+")"});
    return u.startsWith(base)?r.continue():r.abort()});
  await p.goto(base+"/my-sales.html#orders");await p.waitForSelector(".mo-card",{timeout:15000});await p.waitForTimeout(500);
  return {p,errs,close:()=>c.close()}}
