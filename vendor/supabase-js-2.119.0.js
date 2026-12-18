/* Preview only: a stand-in for supabase-js that answers from sample data in this file.
   Nothing is read from or saved to the real ERP database. */
(function(){
  const ME="u-admin", today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  const ago=d=>new Date(Date.now()-d*864e5).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  const iso=(d,h)=>ago(d)+"T"+(h||"10:30")+":00+05:30";
  const SK=[["s1","250ML THUMS UP MRP 20",120],["s2","600ML SPRITE MRP 40",84],["s3","1L KINLEY MRP 20",70],["s4","2L COCA-COLA MRP 100",60],["s5","300ML MAAZA MRP 20",110]];
  const DB={
    user_profiles:[{id:ME,full_name:"MOHIT VAGHELA",role:"admin",active:true,erp_role:"admin",mobile:"9800000001"},
      {id:"u-head",full_name:"HARSH GOLAKIYA",role:"manager",active:true,erp_role:"manager",mobile:"9800000002"}],
    lwb_companies:[{id:"co-cc",name:"Coca-Cola"}],
    sku_master:SK.map(([id,n,ppp])=>({id,sku_name:n,cases_per_pallet:ppp,unit_weight_kg:9,is_active:true,company_id:"co-cc",category:"CSD",mrp:20})),
    lwb_rate_packs:[{id:1,gr:440,case_config:"24",active:true}],
    lwb_rate_pack_skus:SK.map(([id,n])=>({sku_key:n,pack_id:1})),
    lwb_ecrs_days:[{day:today,rtgs:900000,lines:[
      {sku_id:"s1",name:SK[0][1],cs:840,sug:840,disc:2},
      {sku_id:"s2",name:SK[1][1],cs:252,sug:336,disc:2,why:"Godown already has 2 pallets"},
      {sku_id:"s3",name:SK[2][1],cs:280,sug:210,disc:2},
      {sku_id:"s4",name:SK[3][1],cs:180,sug:180,disc:2},{sku_id:"s5",name:SK[4][1],cs:220,sug:220,disc:2}]}],
    lwb_ecrs_trucks:[
      {id:11,day:today,cap:6,rows:[{sku_id:"s1",pal:4},{sku_id:"s2",pal:2}],dest:"GODOWN",created_at:iso(0)},
      {id:12,day:today,cap:6,rows:[{sku_id:"s3",pal:3},{sku_id:"s4",pal:3}],dest:"DIRECT",order_id:"o-77",party_name:"SHREE GANESH TRADERS",vehicle_no:"GJ05BX4471",dispatched_at:iso(0,"09:10"),invoice_no:"9140022871",
        sent_rows:[{sku_id:"s3",cs:210},{sku_id:"s4",cs:160}],confirm_at:iso(0,"10:12"),confirm_name:"HARSH GOLAKIYA",pallets:6,sheets:12},
      {id:13,day:today,cap:6,rows:[{sku_id:"s1",pal:3},{sku_id:"s5",pal:2}],dest:"DIRECT",order_id:"o-78",party_name:"MAHADEV KIRANA",pallets:5,sheets:10,created_at:iso(0)}],
    orders:[{id:"o-77",order_no:"PO-2612-0418",customer_name:"SHREE GANESH TRADERS",order_date:ago(1),status:"Approved",total_qty:390,transportation:"DIRECT VEHICLE"},
      {id:"o-78",order_no:"PO-2612-0421",customer_name:"MAHADEV KIRANA",order_date:ago(0),status:"Pending",total_qty:300,transportation:"DIRECT VEHICLE"},
      {id:"o-79",order_no:"PO-2612-0426",customer_name:"JAY AMBE STORES",order_date:ago(0),status:"Pending",total_qty:240,transportation:"DIRECT VEHICLE"}],
    lwb_sp_entries:[
      {id:"e1",entry_date:ago(9),entry_type:"COMPANY_IN",pallets:40,sheets:80,ref_no:"9140022501",vehicle_no:"GJ05AZ1180",created_at:iso(9)},
      {id:"e2",entry_date:ago(6),entry_type:"COMPANY_OUT",pallets:18,sheets:30,ref_no:"LR 5521",vehicle_no:"GJ05AB7712",transporter_name:"Om Roadlines",verified_at:iso(4),signed_task_id:501,signed_path:"sp/501.jpg",signed_at:iso(5,"18:20"),created_at:iso(6)},
      {id:"e3",entry_date:ago(1),entry_type:"COMPANY_OUT",pallets:22,sheets:44,ref_no:"LR 5560",vehicle_no:"GJ05CK2290",transporter_name:"Om Roadlines",signed_task_id:522,created_at:iso(1)},
      {id:"e4",entry_date:ago(0),entry_type:"PARTY_OUT",party_name:"SHREE GANESH TRADERS",pallets:6,sheets:12,ref_no:"ECRS 18/12 Order 2",vehicle_no:"GJ05BX4471",note:"Direct dispatch, company truck",created_at:iso(0)},
      {id:"e0",entry_date:ago(0),entry_type:"COMPANY_IN",pallets:6,sheets:12,ref_no:"9140022871",vehicle_no:"GJ05BX4471",note:"Direct dispatch to SHREE GANESH TRADERS",created_at:iso(0)},
      {id:"e5",entry_date:ago(4),entry_type:"PARTY_OUT",party_name:"MAHADEV KIRANA",pallets:3,sheets:6,ref_no:"PO-2612-0377",created_at:iso(4)},
      {id:"e6",entry_date:ago(2),entry_type:"PARTY_IN",party_name:"MAHADEV KIRANA",pallets:3,sheets:4,ref_no:"Return",created_at:iso(2)}],
    lwb_sp_settings:[{id:1,to_address:"The Depot Manager\nHCCB Sales Depot\nSurat",letter_footer:"*For Luxury Wrist Brand\nAuthorised Signatory",plant_text:"HCCB depot, Surat"}],
    lwb_tasks:[
      {id:601,title:"🚚 Confirm company loading: ECRS 18/12 Order 2 · SHREE GANESH TRADERS",details:"Open ECRS › this truck › Company loaded. Type the vehicle / invoice and the cases the company really loaded, and the pallets / sheets on the truck. The party's direct PO becomes what came (the godown never fills the gap). Only the confirmed cases go on the way.",
        due_date:today,priority:"NORMAL",status:"OPEN",assigned_to:"u-head",assigned_to_name:"HARSH GOLAKIYA",assigned_to_role:"manager",assigned_by:ME,assigned_by_name:"System",assigned_by_role:"admin",auto_key:"ECRS_CONFIRM:12",auto_data:{truck:12},checklist:[],allow_pass:true,link_type:"PAGE",link_id:"ecrs.html?truck=12",link_label:"Open",last_activity_at:iso(0,"10:00"),created_at:iso(0,"10:00"),proof:"NONE"},
      {id:602,title:"🚚 Confirm company loading: ECRS 18/12 Order 1 · Godown",details:"Open ECRS › this truck › Company loaded. Type the vehicle / invoice and the cases the company really loaded. Only the confirmed cases go on the way. The Sales Head has no PagarGuru punch today, so it came to Admin.",
        due_date:today,priority:"NORMAL",status:"OPEN",assigned_to:ME,assigned_to_name:"MOHIT VAGHELA",assigned_to_role:"admin",assigned_by:ME,assigned_by_name:"System",assigned_by_role:"admin",auto_key:"ECRS_CONFIRM:11",auto_data:{truck:11},checklist:[],allow_pass:true,link_type:"PAGE",link_id:"ecrs.html?truck=11",link_label:"Open",last_activity_at:iso(0,"10:00"),created_at:iso(0,"10:00"),proof:"NONE"},
      {id:522,title:"📄 Upload signed pallet return page · "+ago(1).slice(8,10)+"/"+ago(1).slice(5,7)+" · GJ05CK2290",details:"Pallet / sheet return letter printed: 22 pallets, 44 sheets, vehicle GJ05CK2290, LR LR 5560. Add a photo of the letterhead page signed by the driver (he loaded these pallets / sheets). The task needs the photo to close.",
        due_date:ago(1),priority:"NORMAL",status:"OPEN",assigned_to:"u-head",assigned_to_name:"HARSH GOLAKIYA",assigned_to_role:"manager",assigned_by:ME,assigned_by_name:"System",assigned_by_role:"admin",auto_key:"SP_SIGNED:e3",auto_data:{sp_entry:"e3"},checklist:[],allow_pass:true,link_type:"PAGE",link_id:"sheet-pallet.html#letter",link_label:"Open",last_activity_at:iso(1,"17:40"),created_at:iso(1,"17:40"),proof:"PHOTO"}],
    lwb_customer_master:[{id:"c1",customer_name:"SHREE GANESH TRADERS",mobile:"9800000011",grade:"A",active:true,is_active:true},{id:"c2",customer_name:"MAHADEV KIRANA",mobile:"9800000012",grade:"B",active:true,is_active:true}],
    lwb_rate_settings:[{id:1}]
  };
  const RPC={
    lwb_ecrs_confirm_state:()=>({mode:"AUTO",is_admin:true,owner:"u-head",owner_name:"HARSH GOLAKIYA",why:"NO_PG_LINK",why_text:"",head:"u-head",head_name:"HARSH GOLAKIYA",head_fixed:false,heads:[{id:"u-head",name:"HARSH GOLAKIYA"}]}),
    lwb_ecrs_confirm:a=>({id:a.p_truck,label:"ECRS 18/12 Order 2",dest:"DIRECT",order_no:"PO-2612-0418",party:"SHREE GANESH TRADERS",mobile:"",vehicle:"GJ05BX4471",po_cases:390,final_cases:370,pallets:a.p_pallets??6,sheets:a.p_sheets??12}),
    lwb_party_rate_offer_list:()=>[
      {id:301,offer_no:"RO-2612-031",party_name:"SHREE GANESH TRADERS",offer_type:"CONTINUOUS",state:"RUNNING",status:"ACTIVE",offer_date:ago(2),by:"MOHIT",roi_lines:0,recheck_lines:0,lines:[{item:"250ML PET",rate:438,grade:"A"},{item:"600ML PET",rate:512}]},
      {id:302,offer_no:"RO-2612-030",party_name:"MAHADEV KIRANA",offer_type:"ONE_TIME",state:"RUNNING",status:"ACTIVE",offer_date:ago(3),by:"HARSH",roi_lines:0,recheck_lines:0,lines:[{item:"1L KINLEY",rate:96}]},
      {id:303,offer_no:"RO-2612-027",party_name:"JAY AMBE STORES",offer_type:"DATED",state:"RUNNING",status:"ACTIVE",offer_date:ago(5),valid_from:ago(5),valid_to:ago(-10),by:"MOHIT",roi_lines:0,recheck_lines:0,lines:[{item:"2L PET",rate:301}]}],
    lwb_party_rate_offer_channels:()=>({"301":"DIRECT","302":"GODOWN","303":"ANY"}),
    lwb_party_rate_offer_channel_set:a=>a.p_channel
  };
  const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
  function q(kind,name,args){
    const st={kind,name,args,f:[],single:0,write:null};
    const res=()=>{
      if(kind==="rpc"){const f=RPC[name];return {data:f?clone(f(args||{})):null,error:null}}
      if(st.write&&st.write!=="select"){const v=st.payload;return {data:st.single?(Array.isArray(v)?v[0]:v):v,error:null}}
      let rows=clone(DB[name]||[]);
      st.f.forEach(([op,c,v])=>{rows=rows.filter(r=>{const x=r[c];
        if(op==="eq")return x==null||String(x)===String(v);
        if(op==="in")return Array.isArray(v)?v.map(String).includes(String(x)):true;
        if(op==="ilike")return x==null||new RegExp("^"+String(v).replace(/%/g,".*")+"$","i").test(String(x));
        return true})});
      if(st.single)return {data:rows[0]||null,error:null};
      return {data:rows,error:null,count:rows.length};
    };
    const b=new Proxy(function(){}, {get(_,p){
      if(p==="then")return (ok,bad)=>Promise.resolve(res()).then(ok,bad);
      if(p==="catch")return f=>Promise.resolve(res()).catch(f);
      if(p==="finally")return f=>Promise.resolve(res()).finally(f);
      return (...a)=>{
        if(p==="eq"||p==="in"||p==="ilike")st.f.push([p,a[0],a[1]]);
        else if(p==="single"||p==="maybeSingle")st.single=1;
        else if(["insert","update","upsert","delete"].includes(p)){st.write=p;st.payload=a[0]}
        return b};
    }});
    return b;
  }
  const PIC="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#fff"/><text x="40" y="80" font-size="28" font-family="Arial">Signed return letter (sample)</text></svg>');
  const user={id:ME,email:"admin@example.com",user_metadata:{}};
  const client={
    auth:{getSession:async()=>({data:{session:{user,access_token:"preview"}},error:null}),getUser:async()=>({data:{user},error:null}),
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({error:null}),refreshSession:async()=>({data:{session:{user}},error:null})},
    from:t=>q("from",t),rpc:(n,a)=>q("rpc",n,a),
    storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:PIC},error:null}),upload:async()=>({data:{path:"x"},error:null}),
      getPublicUrl:()=>({data:{publicUrl:""}}),remove:async()=>({data:[],error:null}),list:async()=>({data:[],error:null})})},
    channel:()=>{const c={on:()=>c,subscribe:()=>c,unsubscribe:()=>Promise.resolve(),send:()=>Promise.resolve()};return c},
    removeChannel:()=>Promise.resolve(),removeAllChannels:()=>Promise.resolve(),getChannels:()=>[],
    functions:{invoke:async()=>({data:null,error:null})}
  };
  document.addEventListener("DOMContentLoaded",()=>{const b=document.createElement("div");b.textContent="PREVIEW · sample data · nothing is saved";
    b.style.cssText="position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;font:600 12px/1 Arial;padding:6px 12px;border-radius:14px;opacity:.85;pointer-events:none";document.body.appendChild(b)});
  window.supabase={createClient:()=>client};
})();
