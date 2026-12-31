// All Listings > Rate list: category-wise pack, GR and landing with paise; ROI only on a pack that has its own (Mohit, 23 + 31 Dec 2026). Rates here are made up.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import {createRequire} from "node:module";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
let chromium;try{({chromium}=createRequire(import.meta.url)("playwright"))}catch(e){}
globalThis.window=globalThis;(0,eval)(read("landing-list.js"));const L=globalThis.LWBLandingList;
// calcLanding exactly as the page has it
const page=read("listings.html"),src=page.match(/function calcLanding\(r\)\{[\s\S]*?\n    \}/)[0];
const calc=new Function("settings","n","blank","r2","packScheme",src+";return calcLanding")({mepd_pct:1,roi_main:0},v=>(v===""||v==null||isNaN(+v))?0:+v,v=>v===""||v==null,v=>Math.round(+(v*100).toFixed(6))/100,()=>null);
const P=(id,cats,x)=>({id,pack_name:id,sort_no:0,case_config:10,gr:100,mepd_pct:null,free_bottle:0,oms:10,qps:0,roi:null,slab3_rate:95,cats,...x});
const packs=[
  P("JUICE A",["JUICE"],{sort_no:2}),P("CSD A",["CSD"],{sort_no:1,free_bottle:1}),P("ZERO",["AFFORDABLE"],{sort_no:3}),
  P("OWN RATE",["JUICE"],{sort_no:4,roi:3}),P("NO GR",["JUICE"],{sort_no:5,gr:0}),P("FREE, NO LIST",["CSD"],{sort_no:6,free_bottle:1,slab3_rate:0}),
  P("OLD",["CSD"],{active:false}),P("UNLINKED",[],{sort_no:0})];
const G=L.build(packs,{cats:p=>p.cats,landing:p=>calc(p).J});
const row=k=>G.flatMap(g=>g.rows).find(r=>r.name===k);
test("packs sit under their category in pack order, unlinked last, switched-off packs left out",()=>{
  assert.deepEqual(G.map(g=>[g.cat,g.rows.map(r=>r.name)]),[["CSD",["CSD A","FREE, NO LIST"]],["JUICE",["JUICE A","OWN RATE","NO GR"]],["AFFORDABLE",["ZERO"]],["No category",["UNLINKED"]]])});
test("landing is GR - MEPD - OMS; With ROI only on the pack that has its own ROI, and only for Admin",()=>{
  assert.equal(L.land(row("JUICE A")),89);assert.equal(L.withRoi(row("JUICE A"),true),null);
  assert.equal(L.land(row("OWN RATE")),89);assert.equal(L.withRoi(row("OWN RATE"),true),86);assert.equal(L.withRoi(row("OWN RATE"),false),null)});
test("landing keeps its paise",()=>{assert.deepEqual([439.55,448.25,165,570.01].map(base=>L.land({base,roi:0})),[439.55,448.25,165,570.01])});
test("free bottle packs follow the page's landing",()=>{assert.equal(L.land(row("CSD A")),r2(calc(packs[1]).J))});
test("no landing is guessed when GR or a free bottle pack's list rate is missing",()=>{
  assert.equal(L.land(row("NO GR")),null);assert.equal(row("NO GR").why,"GR not set");
  assert.equal(L.land(row("FREE, NO LIST")),null);assert.equal(row("FREE, NO LIST").why,"List rate not set")});
test("Excel rows: category, pack, GR, landing",()=>{
  const x=L.sheetRows(G.filter(g=>g.cat==="JUICE"),true,"23/12/2026");
  assert.deepEqual(x[3].slice(-2),["Landing","With ROI"]);assert.deepEqual(x[4],["JUICE","JUICE A",10,"",100,89,""]);assert.deepEqual(x[5].slice(-2),[89,86]);assert.deepEqual(x[6],["JUICE","NO GR",10,"","","GR not set",""]);
  assert.equal(L.sheetRows(G,false,"x")[3].length,6)});
test("free bottles are named, and only on packs that have them",()=>{
  assert.equal(L.freeTxt(row("CSD A")),"1 free bottle on 10");assert.equal(L.freeTxt({free:2.5,per:28}),"2.5 free bottles on 28");assert.equal(L.freeTxt({free:3,per:0}),"3 free bottles / case");
  assert.equal(L.freeTxt(row("JUICE A")),"");assert.deepEqual(L.sheetRows(G,false,"x")[4].slice(0,4),["CSD","CSD A",10,1])});
test("ROI is for Admin only",()=>{assert.match(page,/canRoi:me\.role==="admin"/)});
test("popup: ticks, ROI line, no switch, no sideways scroll on a phone, Sales Head has no ROI",{skip:!chromium&&"playwright not installed"},async()=>{
  const b=await chromium.launch();try{
    const p=await b.newPage({viewport:{width:375,height:700}}),errs=[];p.on("pageerror",e=>errs.push(e.message));
    await p.setContent("<button>x</button>");await p.addScriptTag({content:read("landing-list.js")});
    const open=canRoi=>p.evaluate(([groups,canRoi])=>LWBLandingList.open({groups,canRoi,date:"23/12/2026",day:"2026-12-23"}),[G,canRoi]);
    await open(true);
    const list=p.locator("#llList");
    assert.match(await list.innerText(),/CSD A\s+1 free bottle on 10/);assert.equal(await list.locator("small.fr").count(),2);
    assert.match(await list.innerText(),/JUICE A\s+100\s+₹89\.00(?!\s+With)/);
    assert.equal(await list.locator("tbody tr").count(),7);assert.doesNotMatch(await list.innerText(),/^(CSD|JUICE|AFFORDABLE|No category)$/m); // no category lines
    assert.equal(await p.evaluate(g=>LWBLandingList.draw(g,false,"x").height,G.slice(0,2)),(74+36+36*5+1)*2);
    assert.equal(await p.locator("#ll .ll-sw").count(),0);assert.match(await list.innerText(),/OWN RATE\s+100\s+₹89\.00\s+With ROI ₹86\.00/);assert.equal(await list.locator("small.wr").count(),1);
    assert.ok(await list.locator("small.wr").evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);const c=e.closest("td"),q=r.getBoundingClientRect(),z=c.getBoundingClientRect();return r.getClientRects().length===1&&q.left>=z.left&&q.right<=z.right}),"With ROI fits its column");
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/list-phone.png"});
    await p.locator("#llCats label",{hasText:"JUICE"}).click();assert.doesNotMatch(await list.innerText(),/JUICE A/);
    await p.locator("#llCats label",{hasText:"All"}).click();assert.match(await list.innerText(),/JUICE A/);
    await p.locator("#llCats label",{hasText:"All"}).click();assert.match(await list.innerText(),/Tick a category/);assert.ok(await p.locator("#llImg").isDisabled());
    assert.ok(await p.evaluate(()=>{const e=document.getElementById("llList");return e.scrollWidth<=e.clientWidth&&document.documentElement.scrollWidth<=innerWidth}));
    await p.keyboard.press("Escape");assert.equal(await p.locator("#ll").count(),0);
    await open(false);assert.doesNotMatch(await p.locator("#ll").innerText(),/ROI/);
    assert.deepEqual(errs,[]);
  }finally{await b.close()}
});

test("ROI of a pack: only its own; blank or 0 = none, no company ROI on every category (Mohit, 31 Dec 2026)",()=>{
  assert.deepEqual([null,"",0,3,"5"].map(roi=>L.roiOf({roi})),[0,0,0,3,5]);
  for(const f of ["listings.html","sku-price.js","rate-card.js","landing-list.js"])assert.doesNotMatch(read(f),/lwb_party_roi_settings|roiSet|partyRoi/,f)});

test("landing image: every line adds up without ROI; Admin's switch adds ROI and With ROI; QPS column only when used",{skip:!chromium&&"playwright not installed"},async()=>{
  const parts=p=>{const c=calc(p);return {mepd:c.E,oms:c.G,qps:p.qps,roi:L.roiOf(p),land:c.J}},B=L.breakup(packs,{cats:p=>p.cats,parts});
  const all=B.flatMap(g=>g.rows);assert.equal(all.length,7);
  for(const r of all.filter(r=>!r.why))assert.ok(Math.abs(r.gr-r.mepd-r.oms-r.qps-r.land)<.001,r.name);
  assert.equal(all.find(r=>r.name==="NO GR").why,"GR not set");
  const b=await chromium.launch();try{const p=await b.newPage({viewport:{width:375,height:700}});
    await p.setContent("<button>x</button>");await p.addScriptTag({content:read("landing-list.js")});
    const open=canRoi=>p.evaluate(([g,canRoi])=>LWBLandingList.openBreakup({groups:g,canRoi,pick:"JUICE",date:"x",day:"d"}),[B,canRoi]);
    await open(false);assert.doesNotMatch(await p.locator("#lb").innerText(),/ROI/);await p.keyboard.press("Escape");
    await open(true);
    assert.equal(await p.locator(".lb-r:not(.h)").count(),3);assert.doesNotMatch(await p.locator(".lb-r.h").innerText(),/QPS/);
    const juice=()=>p.locator(".lb-r",{hasText:"OWN RATE"}).innerText();
    assert.match(await juice(),/₹?89[\s\S]*3[\s\S]*₹?86/);
    assert.ok(await p.evaluate(()=>{const e=document.querySelector(".ll-list");return e.scrollWidth<=e.clientWidth}));
    await p.locator(".ll-sw").click();assert.doesNotMatch(await p.locator(".lb-r.h").innerText(),/ROI/);assert.doesNotMatch(await juice(),/86/);
    await p.locator(".ll-cats label",{hasText:"CSD"}).click();assert.equal(await p.locator(".lb-r:not(.h)").count(),5);
    const d=p.waitForEvent("download");await p.locator("#llImg").click();assert.equal((await d).suggestedFilename(),"Landing-list-d.png");
    const w=await p.evaluate(g=>{const a=LWBLandingList.drawBreakup(g,"x",false).width,b=LWBLandingList.drawBreakup(g,"x",true).width;g[0].rows[0].qps=2;return [a,b,LWBLandingList.drawBreakup(g,"x",false).width]},B);
    assert.ok(w[1]>w[0]&&w[2]>w[0],String(w));
  }finally{await b.close()}
});

// Mohit, 23 Dec 2026: the company gives ROI only when it is used on a party.
const r2=v=>Math.round(+(v*100).toFixed(6))/100,num=v=>+v||0,blank=v=>v===""||v==null;
const csd={case_config:28,gr:496,mepd_pct:1,free_bottle:3,qps:0,roi:null,slab3_rate:455},cash={case_config:12,gr:762,mepd_pct:1,free_bottle:0,oms:160,qps:0,roi:null,slab3_rate:615};
test("landing is without ROI and a grade margin counts ROI once, whatever is saved as main ROI (both pages)",()=>{
  for(const f of ["listings.html","rates.html"]){const t=read(f),cl=t.match(/function calcLanding\(r\)\{[\s\S]*?\n    \}/)[0],pr=t.match(/const packRoi=.*;/)[0],gm=t.match(/const gradeMg=.*;/)[0];
    const mk=main=>new Function("settings","n","blank","r2","packScheme","packCats","LWBLandingList",cl+";"+pr+gm+";return {gradeMg,calcLanding}")({mepd_pct:1,roi_main:main},num,blank,r2,()=>null,p=>p.cats||[],L);
    for(const main of [0,5]){const x=mk(main);
      assert.equal(r2(x.calcLanding(csd).J),442.26,f);assert.equal(r2(x.calcLanding(cash).J),594.38,f);
      assert.equal(x.gradeMg({...csd,roi:5},440,true),4.19,f);assert.equal(x.gradeMg({...cash,roi:5},600,true),10.62,f);assert.equal(x.gradeMg(cash,600,true),5.62);assert.equal(x.gradeMg(cash,600,false),5.62);
      assert.equal(x.gradeMg({...cash,roi:3},600,true),8.62);assert.equal(x.gradeMg({...cash,roi:0},600,true),5.62)}
  }
});

test("every other copy of the landing formula is without ROI too",()=>{
  const old={...csd,roi:9},set={mepd_pct:1,roi_main:5};
  const land=new Function("num","n",read("sales-common.js").match(/function landing\(pack,settings,scheme\)\{[\s\S]*?\n  \}/)[0]+";return landing")(num,num);
  assert.equal(r2(land(old,set)),442.26);
  const eff=read("party-rates.html").match(/const effLd=.*;/)[0],ld=new Function("ldOf","roi",eff+"return on=>effLd('X',on)")(()=>439.55,()=>5);
  assert.equal(ld(false),439.55);assert.equal(ld(true),434.55);
  for(const f of ["rates.html","listings.html","sku-price.js","landing-list.js","party-rates.html","rate-card.js","sales-common.js","role-dashboard.js","supabase/functions/lwb-wa-order/landing.js"])
    assert.doesNotMatch(read(f).replace(/select\("[^"]*"\)/g,"").replace(/roi_main:\+s\.data\.roi_main,roi_landing:\+s\.data\.roi_main/,"").replace(/roi_main:0,roi_landing:5/,""),/[-(:=]\s*\S*\.?roi_main/,f);
});
