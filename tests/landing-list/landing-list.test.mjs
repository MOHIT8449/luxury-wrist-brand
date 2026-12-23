// All Listings > Rate list: category-wise pack, GR and landing, With / Without ROI (Mohit, 23 Dec 2026). Rates here are made up.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import {createRequire} from "node:module";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
let chromium;try{({chromium}=createRequire(import.meta.url)("playwright"))}catch(e){}
globalThis.window=globalThis;(0,eval)(read("landing-list.js"));const L=globalThis.LWBLandingList;
// calcLanding exactly as the page has it
const page=read("listings.html"),src=page.match(/function calcLanding\(r,roi\)\{[\s\S]*?\n    \}/)[0];
const calc=new Function("settings","n","blank","r2","packScheme",src+";return calcLanding")({mepd_pct:1,roi_main:0},v=>(v===""||v==null||isNaN(+v))?0:+v,v=>v===""||v==null,v=>Math.round(+(v*100).toFixed(6))/100,()=>null);
const P=(id,cats,x)=>({id,pack_name:id,sort_no:0,case_config:10,gr:100,mepd_pct:null,free_bottle:0,oms:10,qps:0,roi:null,slab3_rate:95,cats,...x});
const packs=[
  P("JUICE A",["JUICE"],{sort_no:2}),P("CSD A",["CSD"],{sort_no:1,free_bottle:1}),P("ZERO",["AFFORDABLE"],{sort_no:3}),
  P("OWN RATE",["JUICE"],{sort_no:4,roi:3}),P("NO GR",["JUICE"],{sort_no:5,gr:0}),P("FREE, NO LIST",["CSD"],{sort_no:6,free_bottle:1,slab3_rate:0}),
  P("OLD",["CSD"],{active:false}),P("UNLINKED",[],{sort_no:0})];
const G=L.build(packs,{cats:p=>p.cats,landing:p=>calc(p,0).J,roiSet:{roi:5,skip:new Set(["AFFORDABLE"])},mainRoi:0});
const row=k=>G.flatMap(g=>g.rows).find(r=>r.name===k);
test("packs sit under their category in pack order, unlinked last, switched-off packs left out",()=>{
  assert.deepEqual(G.map(g=>[g.cat,g.rows.map(r=>r.name)]),[["CSD",["CSD A","FREE, NO LIST"]],["JUICE",["JUICE A","OWN RATE","NO GR"]],["AFFORDABLE",["ZERO"]],["No category",["UNLINKED"]]])});
test("Without ROI is GR - MEPD - OMS; With ROI takes the ROI off once",()=>{
  assert.equal(L.land(row("JUICE A"),false),89);assert.equal(L.land(row("JUICE A"),true),84);
  assert.equal(L.land(row("OWN RATE"),false),89);assert.equal(L.land(row("OWN RATE"),true),86)});
test("whole rupees: any paise go up, a full rupee stays",()=>{
  const u=(base,roi=0)=>L.land({base,roi},true);
  assert.deepEqual([u(439.55),u(448.25),u(165),u(570.01),u(439.55,5),u(100.3,.3)],[440,449,165,571,435,100])});
test("a No ROI category keeps its landing",()=>{assert.equal(L.land(row("ZERO"),true),L.land(row("ZERO"),false))});
test("free bottle packs follow the page's landing, and the full company ROI comes off",()=>{
  const d=calc(packs[1],0).J;assert.equal(L.land(row("CSD A"),false),Math.ceil(d));assert.equal(L.land(row("CSD A"),false)-L.land(row("CSD A"),true),5)});
test("no landing is guessed when GR or a free bottle pack's list rate is missing",()=>{
  assert.equal(L.land(row("NO GR"),false),null);assert.equal(row("NO GR").why,"GR not set");
  assert.equal(L.land(row("FREE, NO LIST"),true),null);assert.equal(row("FREE, NO LIST").why,"List rate not set")});
test("Excel rows: category, pack, GR, landing",()=>{
  const x=L.sheetRows(G.filter(g=>g.cat==="JUICE"),true,"23/12/2026");
  assert.match(x[1][0],/With ROI/);assert.deepEqual(x[4],["JUICE","JUICE A",10,"",100,84]);assert.deepEqual(x[6],["JUICE","NO GR",10,"","","GR not set"])});
test("free bottles are named, and only on packs that have them",()=>{
  assert.equal(L.freeTxt(row("CSD A")),"1 free bottle on 10");assert.equal(L.freeTxt({free:2.5,per:28}),"2.5 free bottles on 28");assert.equal(L.freeTxt({free:3,per:0}),"3 free bottles / case");
  assert.equal(L.freeTxt(row("JUICE A")),"");assert.deepEqual(L.sheetRows(G,false,"x")[4].slice(0,4),["CSD","CSD A",10,1])});
test("the switch is for Admin only",()=>{assert.match(page,/canRoi:me\.role==="admin"/)});
test("popup: ticks, switch, no sideways scroll on a phone, Sales Head has no ROI",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{
    const p=await b.newPage({viewport:{width:375,height:700}}),errs=[];p.on("pageerror",e=>errs.push(e.message));
    await p.setContent("<button>x</button>");await p.addScriptTag({content:read("landing-list.js")});
    const open=canRoi=>p.evaluate(([groups,canRoi])=>LWBLandingList.open({groups,canRoi,date:"23/12/2026",day:"2026-12-23"}),[G,canRoi]);
    await open(true);
    const list=p.locator("#llList");
    assert.match(await list.innerText(),/CSD A\s+1 free bottle on 10/);assert.equal(await list.locator("small.fr").count(),2);
    assert.match(await list.innerText(),/JUICE A\s+100\s+₹89(?!\.)/);
    assert.equal(await list.locator("tbody tr").count(),7);assert.doesNotMatch(await list.innerText(),/^(CSD|JUICE|AFFORDABLE|No category)$/m); // no category lines
    assert.equal(await p.evaluate(g=>LWBLandingList.draw(g,false,"x").height,G.slice(0,2)),(74+36+36*5+1)*2);
    await p.locator(".ll-sw").click();assert.match(await list.innerText(),/JUICE A\s+100\s+₹84(?!\.)/);assert.match(await list.innerText(),/ZERO\s+100\s+₹89\s+No ROI/);
    await p.locator("#llCats label",{hasText:"JUICE"}).click();assert.doesNotMatch(await list.innerText(),/JUICE A/);
    await p.locator("#llCats label",{hasText:"All"}).click();assert.match(await list.innerText(),/JUICE A/);
    await p.locator("#llCats label",{hasText:"All"}).click();assert.match(await list.innerText(),/Tick a category/);assert.ok(await p.locator("#llImg").isDisabled());
    assert.ok(await p.evaluate(()=>{const e=document.getElementById("llList");return e.scrollWidth<=e.clientWidth&&document.documentElement.scrollWidth<=innerWidth}));
    await p.keyboard.press("Escape");assert.equal(await p.locator("#ll").count(),0);
    await open(false);assert.equal(await p.locator("#llRoi").count(),0);assert.doesNotMatch(await p.locator("#ll").innerText(),/ROI/);
    assert.deepEqual(errs,[]);
  }finally{await b.close()}
});

test("landing image: every line adds up, unfinished packs say why, QPS column only when used",{skip:!chromium&&"playwright not installed"},async()=>{
  const parts=p=>{const c=calc(p,5);return {mepd:c.E,oms:c.G,qps:p.qps,roi:5,land:c.J}},B=L.breakup(packs,{cats:p=>p.cats,parts});
  const all=B.flatMap(g=>g.rows);assert.equal(all.length,7);
  for(const r of all.filter(r=>!r.why))assert.ok(Math.abs(r.gr-r.mepd-r.oms-r.qps-r.roi-r.land)<.001,r.name);
  assert.equal(all.find(r=>r.name==="NO GR").why,"GR not set");
  const b=await chromium.launch();try{const p=await b.newPage({viewport:{width:375,height:700}});
    await p.setContent("<button>x</button>");await p.addScriptTag({content:read("landing-list.js")});
    await p.evaluate(g=>LWBLandingList.openBreakup({groups:g,pick:"JUICE",date:"x",day:"d"}),B);
    assert.equal(await p.locator(".lb-r:not(.h)").count(),3);assert.doesNotMatch(await p.locator(".lb-r.h").innerText(),/QPS/);
    await p.locator(".ll-cats label",{hasText:"CSD"}).click();assert.equal(await p.locator(".lb-r:not(.h)").count(),5);
    assert.ok(await p.evaluate(()=>{const e=document.querySelector(".ll-list");return e.scrollWidth<=e.clientWidth}));
    const d=p.waitForEvent("download");await p.locator("#llImg").click();assert.equal((await d).suggestedFilename(),"Landing-list-d.png");
    assert.ok(await p.evaluate(g=>{g[0].rows[0].qps=2;return LWBLandingList.drawBreakup(g,"x").width},B)===1960);
  }finally{await b.close()}
});

test("grade margin counts ROI once, whatever the main ROI is (both pages)",()=>{
  const r2=v=>Math.round(+(v*100).toFixed(6))/100,num=v=>+v||0,blank=v=>v===""||v==null;
  const csd={case_config:28,gr:496,mepd_pct:1,free_bottle:3,qps:0,roi:null,slab3_rate:455},cash={case_config:12,gr:762,mepd_pct:1,free_bottle:0,oms:160,qps:0,roi:null,slab3_rate:615};
  for(const f of ["listings.html","rates.html"]){const t=read(f),cl=t.match(/function calcLanding\(r,roi\)\{[\s\S]*?\n    \}/)[0],gm=t.match(/function gradeMg\(r,rate,ro\)\{[\s\S]*?\n    \}/)[0];
    const mk=main=>new Function("settings","roiSet","n","blank","r2","packScheme",cl+";"+gm+";return gradeMg")({mepd_pct:1,roi_main:main},{roi:5},num,blank,r2,()=>null);
    for(const main of [0,5]){assert.equal(mk(main)(csd,440,true),6.9,f);assert.equal(mk(main)(cash,600,true),10.62,f)}
    assert.equal(mk(0)(cash,600,false),5.62);assert.equal(mk(5)(cash,600,false),10.62);
    assert.equal(mk(0)({...cash,roi:3},600,true),10.62);
  }
});

test("Party Rate Offer: landing is before ROI, an ROI line takes it off once",()=>{
  const t=read("party-rates.html"),land=read("sales-common.js").match(/function landing\(pack,settings,scheme\)\{[\s\S]*?\n  \}/)[0];
  const noRoi=t.match(/const noRoi=.*;/)[0],eff=t.match(/const effLd=.*;/)[0];
  const csd={case_config:28,gr:496,mepd_pct:1,free_bottle:3,qps:0,roi:null,slab3_rate:455};
  const f=new Function("num","key","p","st","let land=new Map();const roi=()=>5;"+land+";"+noRoi+"land.set('X',Math.round(landing(noRoi(p),st)*100)/100);const ldOf=k=>land.get(k);"+eff+"return on=>effLd('X',on)");
  for(const main of [0,5]){const e=f(v=>+v||0,String,csd,{mepd_pct:1,roi_main:main});assert.equal(e(false),439.55);assert.equal(e(true),434.55)}
  assert.match(t,/S\.landing\(q,/);assert.match(t,/parts\(q,/);
});
