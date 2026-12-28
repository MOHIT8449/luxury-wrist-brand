// PO / Sales with two brands: Coca-Cola and Rajnigandha (same steps, both switches off). Names and rates are made up.
import {serve,chromium,open as openPage,tables} from "../trip-print/harness.mjs";
export {serve,chromium};
export function data(role="manager"){
  const T=tables({role}),base=T.orders[0];T.lwb_companies.find(c=>c.id==="rj").quick_slip=false;
  const add=(n,party,sku,q,rate,status)=>{const id="p"+n;T.orders.push({...base,id,order_no:"LXY-01"+n,customer_name:party,status,transportation:"DELIVERY",sales_person:"TEST SALES",total_qty:q,total_amount:q*rate,total_weight:q*9});
    T.order_items.push({id:id+"i",order_id:id,sku_name:sku,ordered_qty:q,approved_qty:q,loaded_qty:0,rate,unit_weight:9})};
  add(501,"SAMPLE COLD DRINKS (STATION ROAD)","250 ML ORANGE",125,430,"pending");add(502,"SAMPLE MARKETING (GARDEN ROAD)","1 L WATER",40,440,"pending");
  ["SAMPLE TOBACCO (OLD CITY)","SAMPLE STORES (RIVER ROAD)","SAMPLE SALES (MAIN BAZAR)","SAMPLE CORNER (LAKE VIEW)"].forEach((p,i)=>add(510+i,p,"PAN MASALA",60+i*10,900,"approved"));
  return T}
// brand = the brand picked on top ("" = all); url = what follows warehouse-orders.html
export async function open(b,base,{role="manager",brand="cc",T=data(role),opts={}}={}){
  const c=await openPage({newContext:async o=>{const x=await b.newContext(o);await x.addInitScript(v=>{if(!sessionStorage.__set){sessionStorage.__set=1;localStorage.setItem("lwbBrand",v)}},brand);return x}},base,T,opts);
  await c.p.evaluate(()=>pickStatusFilter("pending"));await c.p.waitForTimeout(300);return c}
