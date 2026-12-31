const {test}=require("node:test");
const assert=require("node:assert/strict");
const {calculate}=require("../../listing-calculator.js");
const base={gr:460,caseConfig:28,mepd:2,mode:"cash",oms:30.8,qps:5,wpl:0,roi:5,margin:15};
test("cash OMS, MEPD percent and ROI are separate",()=>{const a=calculate(base);assert.equal(a.mepdAmount,9.2);assert.equal(a.landing,415);assert.equal(a.withRoi,410);assert.equal(a.listRate,430);assert.equal(a.roiRate,425)});
test("independent WPL reduces landing and list rate exactly once",()=>{const a=calculate({...base,wpl:4});assert.equal(a.landing,411);assert.equal(a.listRate,426);assert.equal(a.roiRate,421)});
test("free bottle deduction subtracts full margin / case * free bottles",()=>{let a=calculate({...base,gr:500,caseConfig:25,mode:"bottles",oms:2.5,margin:15});assert.equal(a.gross,47.5);assert.equal(a.marginDeduction,1.5);assert.equal(a.omsAmount,46);let b=calculate({...base,gr:500,caseConfig:25,mode:"bottles",oms:2.5,margin:10});assert.equal(b.marginDeduction,1);assert.ok(b.omsAmount>a.omsAmount)});
test("decimal support and free bottle values round to paise",()=>{let a=calculate({...base,gr:450,caseConfig:27,mode:"bottles",oms:2.25,margin:13});assert.equal(a.gross,35.25);assert.equal(a.omsAmount,34.17)});
test("new list rate round trips existing free bottle formula",()=>{for (const M of [5,10,15,20]){const a=calculate({...base,gr:500,caseConfig:25,mode:"bottles",oms:2.5,wpl:6,margin:M});const C=25,D=500,F=2.5,E=10,H=11;const mg=Math.round((a.listRate-(D-E-H-(D/C-1)*F))/(1+F/C)*100)/100;assert.equal(mg,M);const oldOms=(D/C-1)*F-mg/C*F;assert.ok(Math.abs(oldOms-a.omsAmount)<0.0051)}});
test("validation rejects invalid values and impossible results",()=>{for(const x of [{mepd:101},{margin:""},{wpl:999},{qps:""},{mode:"bottles",caseConfig:0},{mode:"bottles",oms:0},{margin:NaN}]) assert.ok(calculate({...base,...x}).error)});
test("margin below 0 works: a pack sold under its landing (Monster)",()=>{const a=calculate({...base,gr:2155,caseConfig:24,mepd:0,oms:200,qps:0,margin:-5});assert.equal(a.landing,1955);assert.equal(a.listRate,1950)});
test("free bottle pack keeps its whole-rupee list rate (675, not 675.01)",()=>{const b={...base,gr:757,caseConfig:24,mepd:1,mode:"bottles",oms:3.2,qps:0,margin:20.56};const a=calculate(b);assert.equal(a.listRate,675);assert.equal(a.landing,654.44);assert.equal(calculate({...b,wpl:5}).listRate,670)});

// Mohit, 31 Dec 2026: GR 496, 28 a case, 3.2 free bottles, margin 10: 3.2 x 16.71 - 3.2 x 0.357.
test("a free bottle is worth the bottle rate less ₹1",()=>{
  const a=calculate({gr:496,caseConfig:28,mepd:1,mode:"bottles",oms:3.2,qps:0,wpl:0,roi:0,margin:10});
  assert.equal(a.bottle,16.71);assert.equal(a.gross,53.49);assert.equal(a.marginDeduction,1.14);assert.equal(a.omsAmount,52.34);assert.equal(a.landing,438.7)});
test("the list rate stays: landing from the pack's own list rate, blank ROI is not counted",()=>{
  const b={gr:496,caseConfig:28,mepd:1,mode:"bottles",oms:3,qps:0,wpl:0,roi:"",keep:455},a=calculate(b);
  assert.equal(a.listRate,455);assert.equal(a.margin,12.74);assert.equal(a.landing,442.26);assert.equal(a.withRoi,442.26);assert.equal(calculate({...b,roi:5}).withRoi,437.26);
  assert.ok(calculate({...b,keep:0}).error);const c={...b,mode:"cash",oms:40};assert.equal(calculate({...c,keep:0}).landing,451.04);assert.equal(calculate({...c,oms:""}).error!==undefined,true)});
// The same sum is written in every page that works out a landing: all of them must agree.
test("every page gives the same landing for a free bottle pack",()=>{
  const fs=require("node:fs"),path=require("node:path"),read=f=>fs.readFileSync(path.join(__dirname,"../..",f),"utf8");
  const cut=(f,start)=>{const t=read(f),i=t.indexOf(start);assert.ok(i>=0,f+": "+start);let d=0,j=t.indexOf("{",i+start.length-1);for(let k=j;;k++){if(t[k]==="{")d++;if(t[k]==="}"&&!--d)return t.slice(i,k+1)}};
  const n=v=>Number(v)||0,r2=v=>Math.round(v*100)/100,blank=v=>v===""||v==null,none=()=>null,S={mepd_pct:1};
  for(const free_bottle of [3,3.2]){
    const p={pack_name:"X",case_config:28,gr:496,mepd_pct:1,free_bottle,oms:null,qps:2,wpl:1,slab3_rate:455},want=r2(calculate({gr:496,caseConfig:28,mepd:1,mode:"bottles",oms:free_bottle,qps:2,wpl:1,roi:0,
      margin:r2((455-(496-4.96-3-(496/28-1)*free_bottle))/(1+free_bottle/28))}).landing);
    const run=(f,start,names,vals,call)=>new Function(...names,cut(f,start)+";return "+call)(...vals);
    const got={
      rates:run("rates.html","function calcLanding(r){",["n","r2","blank","packScheme","settings","p"],[n,r2,blank,none,S,p],"calcLanding(p).J"),
      listings:run("listings.html","function calcLanding(r){",["n","r2","blank","packScheme","settings","LWBListingCalculator","p"],[n,r2,blank,none,S,{},p],"calcLanding(p).J"),
      order:run("order-entry.html","function calcLanding(r, roi, sku){",["number","r2","blankValue","rateSettings","p"],[n,r2,blank,S,p],"calcLanding(p,0)"),
      sales:run("sales-common.js","function landing(pack,settings,scheme){",["num","S","p"],[n,S,p],"landing(p,S,null)"),
      dashboard:run("role-dashboard.js","function landingOf(R,sku,day){",["num","nowK","p"],[n,x=>x,p],"landingOf({bySku:new Map([['X',p]]),cat:new Map(),schemes:[],S:{mepd_pct:1}},'X','2026-12-31')"),
      profit:run("profit-view.js","function parts(sku){",["num","r2","nf","k","partMap"],[n,r2,String,x=>x,new Map([["X",p]])],"parts('X').landing"),
      party:run("party-rates.html","function parts(p,st,sc,ld){",["dshort","p","S"],[String,p,S],"(o=>o.gr-o.e-o.g-o.qps)(parts(p,S,null,0))"),
      sku:run("sku-price.js","function landing(v,pack,day){",["n","r2","S","BTL_FROM","p"],[n,r2,S,"2026-12-31",p],"landing({gr:496,mode:'bottles',oms:p.free_bottle,mepd:1,qps:2,wpl:1},p).J"),
      whatsapp:run("supabase/functions/lwb-wa-order/landing.js","function landingRows(data) {",["n","r2","blank","packScheme","p"],[n,r2,blank,none,p],"landingRows({settings:{mepd_pct:1},packs:[p]})[0].landing")};
    for(const [k,v] of Object.entries(got))assert.equal(r2(v),want,k+" with "+free_bottle);
  }});
