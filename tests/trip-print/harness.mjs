// The real warehouse-orders.html on a small local server with a stand-in for the Supabase library. Parties, rates are made up.
import {serve,chromium} from "../sku-price-scheme/harness.mjs";
export {serve,chromium};
const now=new Date().toISOString();
const O=(n,party,status="loaded",x={})=>({id:"o"+n,order_no:"LXY-0"+n,customer_name:party,status,order_date:now,created_at:now,sales_person:"TEST SALES",transportation:"Company Vehicle",total_qty:0,total_amount:0,total_weight:0,...x});
const I=(o,sku,q,rate,loaded=q)=>({id:o+sku,order_id:o,sku_name:sku,ordered_qty:q,approved_qty:q,loaded_qty:loaded,rate,unit_weight:10,created_at:now});
const A=(o,trip,drop,x={})=>({id:"a"+o,order_id:o,trip_id:trip,...(drop===undefined?{}:{drop_no:drop}),vehicle_no:"GJ05AB1234",driver_name:"TEST DRIVER",driver_mobile:"9000000001",loading_person:"TEST GODOWN MANAGER",assigned_at:now,...x});
export function tables({drops=[2,3,1],role="manager"}={}){
  const order_items=[I("o1","250 ML ORANGE",100,200),I("o1","1 L WATER",50,110),I("o2","250 ML ORANGE",40,205),I("o2","2.25 L COLA",30,560),
    I("o3","1 L WATER",25,112,20),I("o3","600 ML LEMON",60,430),I("o4","1 L WATER",10,110),I("o5","250 ML ORANGE",5,200),I("o6","PAN MASALA",12,900),I("o7","PAN MASALA",8,900),I("o7","TOBACCO",3,500)];
  const orders=[O(1,"SHREE TRADERS"),O(2,"OM COLD DRINKS"),O(3,"NEW BHAVANI AGENCY"),O(4,"SINGLE PARTY"),O(5,"NO TRANSPORT YET","approved"),O(6,"PAN CORNER"),O(7,"CITY PAN HOUSE")];
  orders.forEach(o=>{const l=order_items.filter(i=>i.order_id===o.id);o.total_qty=l.reduce((t,i)=>t+i.loaded_qty,0);o.total_amount=l.reduce((t,i)=>t+i.loaded_qty*i.rate,0)});
  return {user_profiles:[{id:"u1",full_name:"TEST HEAD",role,active:true}],lwb_companies:[{id:"cc",name:"COCA-COLA",quick_slip:false,active:true},{id:"rj",name:"RAJNIGANDHA",quick_slip:true,active:true}],
    sku_master:["2.25 L COLA","250 ML ORANGE","600 ML LEMON","1 L WATER"].map((n,i)=>({id:"s"+i,sku_name:n,company_id:"cc",is_active:true,seq_no:i+1})).concat(["PAN MASALA","TOBACCO"].map((n,i)=>({id:"r"+i,sku_name:n,company_id:"rj",is_active:true,seq_no:9+i}))),
    orders,order_items,dispatch_assignments:[A("o1",7,drops?.[0]),A("o2",7,drops?.[1]),A("o3",7,drops?.[2]),A("o4",8),A("o6",9),A("o7",9)],lwb_customer_master:[]};
}
// Eight parties with long names, six SKUs.
export function longTrip(){const T=tables({role:"admin"}),S=["SMALL POUCH 4GM 20/- ( BOX MRP 1040 )","POUCH 2.2GM 10/- (BOX MRP 540)","MINI 0.25GM RS.4.5/- (BOX MRP-216/-)","MINI 0.45GM RS.4.5/- (MRP 225)","TIN 100 GM BOX MRP 350/-","FLAVOUR 2.2 GM 10/- ( MRP 520 )"];
  S.forEach((n,i)=>T.sku_master.push({id:"L"+i,sku_name:n,company_id:"rj",is_active:true,seq_no:20+i}));
  ["SAMPLE DAIRY AND TOBACCO (NORTH ROAD)","SAMPLE TOBACCO (OLD MARKET AREA)","SAMPLE BHAI (GARDEN STREET)","SAMPLE STORES (MINI MARKET)","SAMPLE SALES (CITY MARKET)","SAMPLE TRADERS (RIVER SIDE ROAD)","SAMPLE AGENCY (STATION ROAD WEST)","SAMPLE CORNER (LAKE VIEW STREET)"].forEach((n,k)=>{const id="or"+(k+1);
    T.orders.push(O("r"+(k+1),n,"loaded",{total_qty:60}));S.forEach((x,i)=>T.order_items.push(I(id,x,10+i+k,200)));T.dispatch_assignments.push(A(id,12))});return T}
function fake(T){
  window.__marks=[];window.__prints=[];
  window.print=()=>{const a=document.getElementById("poPrintArea");window.__prints.push({cls:a.className,pages:[...a.querySelectorAll(".po-bulk-page")].map(x=>x.innerHTML),html:a.innerHTML})};
  const from=name=>{let rows=(T[name]||[]).map(x=>({...x})),one=false;
    const o={then(a,b){return Promise.resolve({data:one?rows[0]||null:rows,error:null,count:rows.length}).then(a,b)}};
    for(const k of ["select","order","limit","is","or","gte","lte","gt","lt","neq","not","ilike","like","contains","filter","match","abortSignal","insert","update","upsert","delete"])o[k]=()=>o;
    o.range=(a,b)=>{rows=rows.slice(a,b+1);return o};
    o.eq=(k,v)=>{rows=rows.filter(r=>!(k in r)||r[k]===v);return o};o.in=(k,v)=>{rows=rows.filter(r=>!(k in r)||v.includes(r[k]));return o};
    o.single=o.maybeSingle=()=>{one=true;return o};return o};
  const rpc=(fn,a)=>{const o={then(x,y){let data=null;
    if(fn==="lwb_po_print_mark")window.__marks.push(a.p_order_id);
    if(fn==="lwb_trip_of_orders")data=T.dispatch_assignments.filter(d=>a.p_order_ids.includes(d.order_id)&&d.trip_id).map(d=>({order_id:d.order_id,trip_id:d.trip_id,trip_no:"T-2312-0"+d.trip_id}));
    return Promise.resolve({data,error:null}).then(x,y)}};for(const k of ["single","maybeSingle","select","order","limit","eq","abortSignal"])o[k]=()=>o;return o};
  const ch={on(){return ch},subscribe(){return ch},unsubscribe(){}},user={id:"u1",email:"x@example.com"},session={user,access_token:"x",expires_at:4e9};
  window.supabase={createClient:()=>({from,rpc,channel:()=>ch,removeChannel(){},functions:{invoke:async()=>({data:null,error:null})},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:""}}),createSignedUrl:async()=>({data:null})})},
    auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})}})};
}
export async function open(b,base,T=tables(),opts={}){
  const c=await b.newContext({viewport:{width:1366,height:800},...opts}),p=await c.newPage(),errs=[];p.on("pageerror",e=>/reading 'total'/.test(e.message)||errs.push(e.message));
  await c.route("**/*",r=>{const u=r.request().url();
    if(/vendor\/supabase-js/.test(u))return r.fulfill({contentType:"text/javascript",body:"("+fake+")("+JSON.stringify(T)+")"});
    if(/\/whats-new\.json/.test(u))return r.fulfill({contentType:"application/json",body:'{"items":[]}'});
    return u.startsWith(base)?r.continue():r.abort()});
  await p.goto(base+"/warehouse-orders.html");await p.waitForFunction(()=>typeof orders!=="undefined"&&orders.length>5&&!document.querySelector("#ordersArea.loading"),null,{timeout:15000});await p.evaluate(()=>pickStatusFilter("all"));await p.waitForSelector("#ordersArea .po-row",{timeout:8000});await p.waitForTimeout(600);
  return {p,errs,close:()=>c.close(),prints:()=>p.evaluate(()=>window.__prints),marks:()=>p.evaluate(()=>window.__marks)};
}
