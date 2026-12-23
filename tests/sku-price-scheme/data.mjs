// Made-up rates.
const day=n=>new Date(Date.now()+330*6e4+n*864e5).toISOString().slice(0,10);
const SK=(id,name,cat,pcs)=>({id,sku_name:name,category:cat,pcs_per_case:pcs,hsn_code:"22011020",gst_rate:5,mrp_per_case:null,unit_weight_kg:15,cases_per_pallet:60,company_id:"c1",pack_unit:null,is_active:true,image_url:null,image_raw_url:null,seq_no:null});
const PK=(id,name,x)=>({id,pack_name:name,sort_no:1,case_config:10,gr:100,oms:10,free_bottle:0,qps:0,mepd_pct:0,roi:null,mrp:null,slab3_rate:95,active:true,unit_weight:15,bottle:null,slab_landing:null,slab_margins:[],min_margin:null,...x});
const TM=(id,pack,field,value,mode=null)=>({id,pack_id:pack,field,value,mode,valid_from:day(-20),valid_to:null,note:null,source:"rate_ledger",created_at:day(-20)+"T05:00:00Z",created_by:"u1"});
export const today=day(0),plus=day;
export const tables=()=>({
  user_profiles:[{id:"u1",full_name:"TEST ADMIN",role:"admin",active:true}],
  lwb_companies:[{id:"c1",name:"COCA-COLA",pack_unit:"CASE",active:true,sort_no:1}],
  sku_master:[SK("w1","1L WATER","WATER",10),SK("a1","250ML ORANGE","CSD",10),SK("a2","250ML LEMON","CSD",10),SK("n1","NO PACK SKU","CSD",10)],
  lwb_rate_packs:[PK("P1","WATER 1L"),PK("P2","CSD 250ML",{sort_no:2,gr:200,oms:null,free_bottle:1,slab3_rate:190,mepd_pct:1})],
  lwb_rate_pack_skus:[{sku_key:"1L WATER",pack_id:"P1"},{sku_key:"250ML ORANGE",pack_id:"P2"},{sku_key:"250ML LEMON",pack_id:"P2"}],
  lwb_rate_settings:[{id:1,mepd_pct:1,roi_main:5}],lwb_mepd_schemes:[],
  lwb_party_roi_settings:[{id:1,roi_per_case:5,no_roi_categories:[]}],lwb_rate_slab_roi:[],
  lwb_rate_slabs:[{code:"s3",name:"3 & 4 TON",kind:"rule",is_base:true,active:true,sort_no:1,diff:0},{code:"s7",name:"A+",kind:"grade",is_base:false,active:true,sort_no:2,diff:0},{code:"s8",name:"A",kind:"grade",is_base:false,active:true,sort_no:3,diff:0}],
  lwb_rate_slab_rates:[{pack_id:"P1",code:"s7",rate:92},{pack_id:"P1",code:"s8",rate:94}],
  lwb_pack_terms:[TM(1,"P1","gr",100),TM(2,"P1","oms",10,"cash"),TM(3,"P1","mepd",0),TM(4,"P1","qps",0),TM(5,"P2","gr",200),TM(6,"P2","oms",1,"bottles"),TM(7,"P2","mepd",1),TM(8,"P2","qps",0)],
  lwb_rate_history:[]
});
