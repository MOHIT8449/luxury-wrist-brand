// Approved rate request: kept for the party, shown at once in the open Order Review, never overwritten, history (29 Dec 2026).
import {test,before,after} from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open,data} from "../po-top-row/harness.mjs";
const opt={skip:chromium?false:"playwright not installed"},SHOTS=process.env.SHOTS;let s,b;
before(async()=>{if(chromium){s=await serve();b=await chromium.launch()}});after(async()=>{await b?.close();s?.close()});
const t0="2026-12-29T06:07:00Z",PHONE={viewport:{width:390,height:844}};
async function page(opts={}){
  const T=data("manager"),l=T.order_items.find(i=>i.order_id==="p501");
  Object.assign(l,{rate:445,asked_rate:442,ask_fixed_rate:445,ask_note:"please change rate",ask_status:"PENDING"});
  T.order_items.push({...l,id:"p501b",sku_name:"1 L WATER",ordered_qty:40,approved_qty:40,rate:180,asked_rate:null,ask_fixed_rate:null,ask_note:null,ask_status:null});
  const c=await open(b,s.url,{role:"manager",brand:"",T,opts:{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}});
  await c.p.evaluate(({t0})=>{
    sessionStorage.setItem("lwbRrkSeen",'["ap501i"]');window.__decide=[];window.__writes=[];window.__alerts=[];
    window.alert=async m=>{window.__alerts.push(String(m))};window.confirm=async()=>true;window.LWBPush=undefined;
    window.__line={id:"p501i",rate:445,asked_rate:442,ask_fixed_rate:445,ask_status:"PENDING"};
    const from=db.from,rpc=db.rpc;
    const row=(id,x)=>({id,order_no:"LXY-01501",party:"SAMPLE COLD DRINKS (STATION ROAD)",sku:"250 ML ORANGE",qty:125,rate:445,fixed:445,asked:442,note:"please change rate",status:"PENDING",at:t0,by:"TEST SALESMAN",can_change:true,...x});
    db.from=t=>{const o=from(t);
      if(t==="order_items"){const sel=o.select;o.select=c=>{if(!/ask_status/.test(c||""))return sel(c);const q={eq:()=>q,then:(a,z)=>Promise.resolve({data:[{...window.__line}],error:null}).then(a,z)};return q}}
      const u=o.update;o.update=v=>{window.__writes.push([t,v]);return u(v)};return o};
    window.__lwbBellClient=db;db.rpc=(f,a)=>{
      if(f==="lwb_rate_ask_list")return Promise.resolve({error:null,data:[row("p501i",{status:window.__line.ask_status,rate:window.__line.rate,decided_by:"TEST HEAD",decided_at:t0}),
        row("h1",{order_no:"LXY-01400",party:"SAMPLE STORES (RIVER ROAD)",sku:"1 L WATER",fixed:180,asked:175,rate:180,status:"APPROVED",decided_by:"TEST HEAD",decided_at:"2026-12-21T05:00:00Z"}),
        row("h2",{order_no:"LXY-01390",party:"SAMPLE SALES (MAIN BAZAR)",status:"REJECTED",decided_by:"TEST HEAD",decided_at:"2026-12-20T05:00:00Z"})]});
      if(f==="lwb_rate_ask_decide"){window.__decide.push(a);Object.assign(window.__line,{rate:442,ask_status:"APPROVED"});return Promise.resolve({data:{},error:null})}
      return rpc(f,a)}},{t0});
  await c.p.evaluate(()=>reviewOrder("p501"));await c.p.waitForSelector("#itemsBody tr.rate-ask");return c}
const boxes=p=>p.$$eval('#itemsBody input[data-field="rate"]',e=>e.map(x=>x.value));
for(const [name,opts] of [["web",{}],["phone",PHONE]])
  test("popup Approve "+name+": kept for the party, open review takes the rate, only that line highlighted",opt,async()=>{
    const {p,errs,close}=await page(opts);
    assert.match(await p.textContent("#itemsBody .ask-tag"),/not approved yet: ₹445 → ₹442/);
    await p.fill('#itemsBody tr:nth-child(2) input[data-field="approved_qty"]',"30");   // an edit in progress stays
    await p.evaluate(()=>openRateAsks());await p.waitForSelector(".rrk [data-askok]");
    if(SHOTS)await p.screenshot({path:SHOTS+"/1-popup-"+name+".png"});
    await p.click(".rrk [data-askok]");await p.waitForFunction(()=>/Rate changed/.test(document.querySelector("#itemsBody .ask-tag")?.textContent));
    assert.deepEqual(await p.evaluate(()=>window.__decide),[{p_item:"p501i",p_ok:true,p_keep:true}]);
    assert.deepEqual(await boxes(p),["442","180"]);assert.equal(await p.locator("#itemsBody tr.rate-ask").count(),1);
    assert.match(await p.textContent("#summaryAmount"),/60,650/);   // 125 x 442 + 30 x 180
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(SHOTS){await p.waitForTimeout(3500);await p.screenshot({path:SHOTS+"/2-review-"+name+".png"})}
    await p.evaluate(()=>openRateAsks());await p.waitForSelector(".rrk-hi");
    const h=await p.$$eval(".rrk-hi",e=>e.map(x=>x.textContent));assert.equal(h.length,3);
    assert.match(h[0],/✓ Approved.*₹445 → ₹442.*TEST SALESMAN.*TEST HEAD/);assert.match(h[1],/PO has ₹180 now/);assert.match(h[2],/✕ Rejected/);
    if(SHOTS)await p.screenshot({path:SHOTS+"/3-history-"+name+".png"});
    await p.fill(".rrk-q","river");assert.equal(await p.locator(".rrk-hi").count(),1);
    await close();assert.deepEqual(errs,[])});
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("Approve on the line itself "+name+": rate comes at once, other edits stay",opt,async()=>{
    const {p,errs,close}=await page(opts);await p.fill('#itemsBody tr:nth-child(2) input[data-field="approved_qty"]',"30");
    assert.equal(await p.locator("#itemsBody .ask-do").count(),1);
    assert.equal(await p.evaluate(()=>{const b=document.querySelector("#itemsBody .ask-do"),t=[...b.children].map(x=>x.getBoundingClientRect());return t.every(r=>r.right<=innerWidth&&Math.abs(r.top+r.height/2-t[0].top-t[0].height/2)<3)&&document.documentElement.scrollWidth<=innerWidth}),true);
    if(SHOTS){await p.waitForTimeout(900);await p.screenshot({path:SHOTS+"/5-line-"+name+".png"})}
    await p.click("#itemsBody .ask-do .ok");await p.waitForFunction(()=>/Rate changed/.test(document.querySelector("#itemsBody .ask-tag")?.textContent));
    assert.deepEqual(await p.evaluate(()=>window.__decide),[{p_item:"p501i",p_ok:true,p_keep:true}]);
    assert.deepEqual(await boxes(p),["442","180"]);assert.equal(await p.inputValue('#itemsBody tr:nth-child(2) input[data-field="approved_qty"]'),"30");assert.equal(await p.locator("#itemsBody .ask-do").count(),0);
    if(SHOTS)await p.screenshot({path:SHOTS+"/6-after-"+name+".png"});await close();assert.deepEqual(errs,[])});
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("siren of a rate request "+name+": Approve / Reject in place of Done, only that PO, closes when nothing is left",opt,async()=>{
    const {p,errs,close}=await page(opts);
    await p.mouse.click(2,2);
    await p.evaluate(async()=>{const rpc=db.rpc;window.__tasks=[];window.__vibe=[];navigator.vibrate=v=>{window.__vibe.push(v);return true};window.AudioContext=window.webkitAudioContext=function(){window.__sound=1};db.rpc=(f,a)=>{
        if(f==="lwb_task_my_sirens"&&a&&a.p_popup===true)return Promise.resolve({data:window.__quiet?[]:[{id:576,title:"Lower rate asked: SAMPLE COLD DRINKS (STATION ROAD) · LXY-01501",details:"250 ML ORANGE ₹445 → asked ₹442",assigned_by_name:"TEST SALESMAN",siren_count:1}],error:null});
        if(/^lwb_task_/.test(f)){window.__tasks.push([f,a]);return Promise.resolve({data:"DONE",error:null})}
        if(f==="lwb_rate_ask_list")return rpc(f,a).then(r=>({...r,data:[...r.data,{...r.data[0],id:"z9",order_no:"LXY-01777",status:"PENDING"}]}));return rpc(f,a)};
      delete window.LWBSiren;await new Promise(ok=>{const x=document.createElement("script");x.src="task-siren.js?t=1";x.onload=ok;document.head.appendChild(x)});LWBSiren.init({db,user:{id:"u"},role:"manager"})});
    await p.waitForSelector(".lsr");assert.equal(await p.locator('.lsr [data-s="done"]').count(),0);
    assert.deepEqual(await p.evaluate(()=>[window.__vibe,window.__sound]),[[[250,150,250]],undefined]);   // two vibrations, no sound (1 Jan 2027)
    assert.doesNotMatch(await p.textContent(".lsr"),/siren|ring/i);
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll(".lsr-btns button")].every(b=>b.scrollWidth<=b.clientWidth+1)),true);
    if(SHOTS)await p.waitForTimeout(400),await p.screenshot({path:SHOTS+"/7-siren-"+name+".png"});
    await p.click('.lsr [data-s="rate"]');await p.waitForSelector(".rrk [data-ask]");assert.equal(await p.locator(".lsr").count(),0);
    assert.deepEqual(await p.$$eval(".rrk [data-ask]",e=>e.map(x=>x.dataset.ask)),["p501i"]);
    if(SHOTS)await p.screenshot({path:SHOTS+"/8-siren-popup-"+name+".png"});
    await p.click(".rrk [data-askok]");await p.waitForFunction(()=>window.__decide.length);
    assert.equal(await p.evaluate(()=>window.__tasks.some(x=>x[0]==="lwb_task_update")),false);   // the decision closes it in the database
    await p.evaluate(()=>LWBSiren.show({id:577,title:"Lower rate asked: SAMPLE COLD DRINKS (STATION ROAD) · LXY-01501"}));await p.click('.lsr [data-s="rate"]');
    await p.waitForFunction(()=>!document.querySelector(".lsr"));assert.equal((await p.evaluate(()=>window.__tasks.find(x=>x[0]==="lwb_task_update")))[1].p_id,577);
    await p.evaluate(()=>LWBSiren.show({id:578,title:"Send the truck to SAMPLE TRADERS",details:"Party is waiting since morning.",assigned_by_name:"TEST HEAD",assigned_by_role:"Sales Head",siren_count:2}));assert.equal(await p.locator('.lsr [data-s="done"]').count(),1);
    if(SHOTS){await p.waitForTimeout(400);await p.screenshot({path:SHOTS+"/9-task-popup-"+name+".png"})}
    await p.evaluate(()=>{window.__quiet=0;LWBSiren.hide();return LWBSiren.show({id:576,title:"Send the truck"})});await p.evaluate(()=>LWBSiren.check());assert.equal(await p.locator(".lsr").count(),1);   // still waiting: stays
    await p.evaluate(()=>{window.__quiet=1;return LWBSiren.check()});assert.equal(await p.locator(".lsr").count(),0);   // handled on another screen: closes by itself
    await p.evaluate(()=>LWBSiren.show({id:578,title:"Send the truck"}));await p.click('.lsr [data-s="later"]');assert.equal(await p.locator(".lsr").count(),0);assert.ok(await p.evaluate(()=>window.__tasks.some(x=>x[0]==="lwb_task_siren_seen"&&x[1].p_id===578)));
    await close();assert.deepEqual(errs,[])});
test("line: Only this PO, Reject, and an error keeps the buttons",opt,async()=>{
  let c=await page();await c.p.check("#itemsBody .ask-do input");await c.p.click("#itemsBody .ask-do .ok");await c.p.waitForFunction(()=>window.__decide.length);assert.equal((await c.p.evaluate(()=>window.__decide))[0].p_keep,false);await c.close();
  c=await page();await c.p.evaluate(()=>{const r=db.rpc;db.rpc=(f,a)=>f==="lwb_rate_ask_decide"&&!window.__ok2?Promise.resolve({error:{message:"other team"}}):f==="lwb_rate_ask_decide"?(window.__decide.push(a),window.__line.ask_status="REJECTED",Promise.resolve({data:{},error:null})):r(f,a)});
  await c.p.click("#itemsBody .ask-do .no");await c.p.waitForFunction(()=>window.__alerts.length);assert.match((await c.p.evaluate(()=>window.__alerts))[0],/other team/);assert.equal(await c.p.isEnabled("#itemsBody .ask-do .no"),true);
  await c.p.evaluate(()=>{window.__ok2=1});await c.p.click("#itemsBody .ask-do .no");await c.p.waitForFunction(()=>!document.querySelector("#itemsBody tr.rate-ask"));
  assert.deepEqual(await c.p.evaluate(()=>window.__decide),[{p_item:"p501i",p_ok:false,p_keep:false}]);assert.equal((await boxes(c.p))[0],"445");await c.close()});
test("Only this PO: not kept for the party",opt,async()=>{
  const {p,close}=await page();await p.evaluate(()=>openRateAsks());await p.check(".rrk [data-once]");await p.click(".rrk [data-askok]");
  await p.waitForFunction(()=>window.__decide.length);assert.equal((await p.evaluate(()=>window.__decide))[0].p_keep,false);await close()});
test("approved on another screen: Approve PO saves nothing first, then saves the new rate",opt,async()=>{
  const {p,errs,close}=await page();
  const go=async()=>{await p.evaluate(()=>{window.__r=undefined;selectedOrder.bill_type=null;approveOrder().then(r=>{window.__r=r})});await p.click(".lbt-ov .lbt-big.g");await p.waitForFunction(()=>window.__r!==undefined)};
  await p.evaluate(()=>Object.assign(window.__line,{rate:442,ask_status:"APPROVED"}));
  await go();let r=await p.evaluate(()=>({r:window.__r,w:window.__writes,a:window.__alerts}));
  assert.equal(r.r,false);assert.deepEqual(r.w,[]);assert.match(r.a[0],/250 ML ORANGE ₹445 → ₹442/);assert.equal((await boxes(p))[0],"442");
  await go();r=await p.evaluate(()=>window.__writes);
  assert.equal(r.find(x=>x[0]==="order_items"&&x[1].sku_name==="250 ML ORANGE")[1].rate,442);assert.ok(r.some(x=>x[0]==="orders"&&x[1].status==="approved"));
  await close();assert.deepEqual(errs,[])});
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("Rate card "+name+": From / Till date only while a rate is changed, sent with the save",opt,async()=>{
    const T=data("admin");const {p,errs,close}=await open(b,s.url,{role:"admin",brand:"",T,opts:{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}});
    await p.goto(s.url+"/order-entry.html");await p.waitForFunction(()=>typeof db!=="undefined"&&typeof openRateCard==="function"&&skuMasterByName.size>0,null,{timeout:15000});
    await p.evaluate(()=>{window.__save=[];window.alert=async m=>{window.__alert=String(m)};const rpc=db.rpc;db.rpc=(f,a)=>{
        if(f==="lwb_rate_card_save"){window.__save.push(a.p);return Promise.resolve({data:{offer_no:"RO-1"},error:null})}
        const D={lwb_rate_card_info:{can_edit:true,is_admin:true},lwb_rate_card_packs:[{pack:"250ML CSD",skus:["250 ML ORANGE"]},{pack:"1L WATER",skus:["1 L WATER"]}],lwb_party_offer_rates:{can_change:true,rates:[]},lwb_party_last_rates:[{sku:"250 ML ORANGE",rate:445},{sku:"1 L WATER",rate:180}]}[f];
        return D?Promise.resolve({data:D,error:null}):rpc(f,a)};
      selectedParty={customer_name:"SAMPLE COLD DRINKS (STATION ROAD)"};return loadPartyRates(selectedParty.customer_name).then(()=>openRateCard())});
    await p.waitForSelector("#rcList input.rc-in");assert.equal(await p.isVisible("#rcDt"),false);
    await p.fill("#rcList input.rc-in >> nth=0","442");assert.equal(await p.isVisible("#rcDt"),true);
    const from=await p.inputValue("#rcFrom"),till=new Date(Date.parse(from)+7*864e5).toISOString().slice(0,10);
    await p.fill("#rcTill",new Date(Date.parse(from)-864e5).toISOString().slice(0,10));await p.click("#rcSave");assert.match(await p.evaluate(()=>window.__alert),/before the From/);
    await p.fill("#rcTill",till);if(SHOTS)await p.screenshot({path:SHOTS+"/4-ratecard-"+name+".png"});
    assert.equal(await p.evaluate(()=>{const d=document.getElementById("rateCardDlg");return d.scrollWidth>d.clientWidth}),false);
    await p.click("#rcSave");await p.waitForFunction(()=>window.__save.length);const r=(await p.evaluate(()=>window.__save))[0];
    assert.deepEqual([r.lines[0].rate,r.valid_from,r.valid_to],[442,from,till]);await p.waitForFunction(()=>/Saved till/.test(document.getElementById("rcNote").textContent));assert.equal(await p.isVisible("#rcDt"),false);
    await p.evaluate(async()=>{if(!window.LWBRateRecheck)await new Promise(ok=>{const x=document.createElement("script");x.src="rate-recheck.js";x.onload=ok;document.head.appendChild(x)});LWBRateRecheck.open(db)});
    await p.click('.rrk [data-tab="hist"]');await p.click(".rrk-x");   // in front of the open Rate card
    await close();assert.deepEqual(errs,[])});

// Rajnigandha (29 Dec 2026): a Sales Head under another Sales Head asks him for a rate below Min.
const RULE={boss:"TEST HEAD",min:{"250 ML ORANGE":447}};
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("New PO "+name+": a rate below Min opens the request, the line stays at Min and says who decides",opt,async()=>{
    const T=data("manager");const {p,errs,close}=await open(b,s.url,{role:"manager",brand:"",T,opts:{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}});
    await p.goto(s.url+"/order-entry.html");await p.waitForFunction(()=>typeof db!=="undefined"&&skuMasterByName.size>0,null,{timeout:15000});
    await p.evaluate(R=>{askRule=R;window.__alerts=[];window.alert=async m=>{window.__alerts.push(String(m))};document.querySelector("#itemsBody .sku-name").value="250 ML ORANGE";document.querySelector("#itemsBody .qty").value="10";const r=document.querySelector("#itemsBody .rate");r.value="450";rateLeft(r)},RULE);
    assert.equal(await p.locator(".ask-pop").count(),0);
    await p.evaluate(()=>{const r=document.querySelector("#itemsBody .rate");r.value="446";rateLeft(r)});
    await p.waitForSelector(".ask-pop");assert.match(await p.textContent(".ask-pop"),/Min rate fixed₹447.*until TEST HEAD approves/);assert.equal(await p.inputValue("#askRate"),"446");
    await p.fill("#askNote","Other dealer gives 446");if(SHOTS)await p.screenshot({path:SHOTS+"/9-new-po-"+name+".png"});
    await p.click("#askSend");assert.match(await p.textContent("#itemsBody .rate-hint"),/Rate request ₹446 to TEST HEAD · goes when you save the PO/);assert.equal(await p.inputValue("#itemsBody .rate"),"447");
    await p.evaluate(()=>{askRule=null;const r=document.querySelector("#itemsBody .rate");r.value="446";rateLeft(r)});assert.equal(await p.locator(".ask-pop").count(),0);   // everybody else
    await close();assert.deepEqual(errs,[])});
// 30 Dec 2026: "− button" / saved draft left ₹ below Min without a request and Save PO only said "type the rate again".
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("New PO "+name+": below Min without a request, Save PO opens the request and saves the PO with it",opt,async()=>{
    const T=data("manager");const {p,errs,close}=await open(b,s.url,{role:"manager",brand:"",T,opts:{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}});
    await p.goto(s.url+"/order-entry.html");await p.waitForFunction(()=>typeof db!=="undefined"&&skuMasterByName.size>0,null,{timeout:15000});
    await p.evaluate(R=>{window.__alerts=[];window.__po=[];window.alert=async m=>{window.__alerts.push(String(m))};window.confirm=async()=>true;pushShown=true;
      createPoRecord=async l=>{window.__po.push(l);throw Error("test stop")};
      selectedParty={customer_name:"SAMPLE STORE"};document.getElementById("customerName").value="SAMPLE STORE";document.getElementById("salesPerson").value="TEST TWO";document.getElementById("transportation").value="DELIVERY";
      const f=(c,v)=>{document.querySelector("#itemsBody "+c).value=v};f(".sku-name","250 ML ORANGE");f(".qty","60");f(".rate","446");document.querySelector("#itemsBody tr").dataset.hand="1";askRule=R;return saveOrder()},RULE);
    await p.waitForSelector(".ask-pop",{timeout:3000});assert.deepEqual(await p.evaluate(()=>window.__alerts),[]);
    assert.equal(await p.inputValue("#askRate"),"446");assert.equal(await p.textContent("#askSend"),"Send & save PO");
    await p.click("#askSend");assert.match((await p.evaluate(()=>window.__alerts)).at(-1),/Write why/);
    await p.fill("#askNote","Other dealer gives 446");if(SHOTS)await p.screenshot({path:SHOTS+"/14-save-asks-"+name+".png"});
    await p.click("#askSend");await p.waitForFunction(()=>window.__po.length,null,{timeout:5000});
    const l=(await p.evaluate(()=>window.__po))[0][0];assert.deepEqual([l.rate,l.asked_rate,l.ask_note.toUpperCase()],[447,446,"OTHER DEALER GIVES 446"]);
    // − button below Min asks at once
    await p.evaluate(()=>{const r=document.querySelector("#itemsBody tr");delete r.dataset.askRate;rateStep(r.querySelector(".step"),-1)});
    await p.waitForSelector(".ask-pop");assert.equal(await p.inputValue("#askRate"),"446");assert.equal(await p.textContent("#askSend"),"Add request");await p.click("#askCancel");
    // typed by hand: type, leave the box, send, Save PO
    const rate=p.locator("#itemsBody .rate").first();await rate.click();await rate.press("Control+a");await rate.pressSequentially("445");await rate.press("Tab");await p.waitForSelector(".ask-pop");
    await p.fill("#askNote","Again");await p.click("#askSend");assert.match(await p.textContent("#itemsBody .rate-hint"),/Rate request ₹445/);assert.equal(await rate.inputValue(),"447");
    assert.deepEqual(await p.evaluate(()=>draftState().items.map(i=>[i.rate,i.ask,i.askNote.toUpperCase()])[0]),["447","445","AGAIN"]);
    await p.evaluate(()=>saveOrder().catch(()=>{}));assert.equal((await p.evaluate(()=>window.__po)).at(-1)[0].asked_rate,445);
    await close();assert.deepEqual(errs,[])});
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("Order Review of the asker "+name+": Ask button below Min, then waiting, no Approve",opt,async()=>{
    const {p,errs,close}=await page(opts);
    await p.evaluate(async R=>{window.__line.ask_status=null;window.__line.asked_rate=null;selectedItems.forEach(x=>{x.asked_rate=null;x.ask_status=null});ASK_RULE={...R,min:{"250 ML ORANGE":444}};
      const from=db.from;db.from=t=>{const o=from(t);if(t==="order_items"){o.update=v=>{window.__writes.push([t,v]);if(!("asked_rate" in v))return from(t).update(v);Object.assign(window.__line,{...v,ask_status:"PENDING",ask_fixed_rate:445,ask_by:currentUser.id});const q={eq:()=>q,select:()=>Promise.resolve({data:[{...window.__line}],error:null})};return q}}return o};renderItems()},RULE);
    assert.equal(await p.locator("#itemsBody .ask-do").count(),0);
    await p.fill('#itemsBody tr:nth-child(1) input[data-field="rate"]',"442");
    assert.match(await p.textContent("#itemsBody .ask-do"),/Ask TEST ₹442/);
    await p.evaluate(()=>{selectedOrder.bill_type="GST";selectedOrder.bill_type_set_by="x";return approveOrder({quiet:true})});assert.match((await p.evaluate(()=>window.__alerts)).at(-1),/Below Min rate/);
    await p.click("#itemsBody .ask-do .ok");await p.waitForFunction(()=>/Waiting for TEST HEAD/.test(document.querySelector("#itemsBody").textContent));
    assert.equal((await boxes(p))[0],"445");assert.equal(await p.locator("#itemsBody .ask-do").count(),0);
    if(SHOTS){await p.waitForTimeout(3500);await p.screenshot({path:SHOTS+"/10-waiting-"+name+".png"})}
    const w=await p.evaluate(()=>window.__writes.length);assert.equal(await p.evaluate(()=>approveOrder({quiet:true})),false);
    assert.match((await p.evaluate(()=>window.__alerts)).at(-1),/waiting for TEST HEAD/);assert.equal(await p.evaluate(()=>window.__writes.length),w);
    await close();assert.deepEqual(errs,[])});

// Second request on an approved rate (29 Dec 2026): Modify Order of the salesman, and a new PO at the fixed party rate.
for(const [name,opts] of [["web",{viewport:{width:1366,height:800}}],["phone",PHONE]])
  test("Salesman "+name+": approved rate stays fixed, Ask lower rate sends a second request, change and take back",opt,async()=>{
    const T=data("manager"),o=T.orders.find(x=>x.id==="p501"),l=T.order_items.find(i=>i.order_id==="p501");
    const {p,errs,close}=await open(b,s.url,{role:"manager",brand:"",T,opts:{...(SHOTS?{deviceScaleFactor:2}:{}),...opts}});
    T.user_profiles.forEach(u=>{u.role="sales"});
    await p.goto(s.url+"/order-entry.html");await p.waitForFunction(()=>typeof db!=="undefined"&&skuMasterByName.size>0,null,{timeout:15000});
    const load=async(line,offer)=>p.evaluate(async({o,line,offer})=>{
      window.__saved=[];window.__alerts=[];window.alert=async m=>{window.__alerts.push(String(m))};window.confirm=async()=>true;
      if(!window.__rpc){window.__rpc=db.rpc.bind(db);window.__from=db.from.bind(db)}
      db.rpc=(f,a)=>f==="lwb_party_offer_rates"?Promise.resolve({data:{can_change:false,rates:offer?[{sku_key:"250 ML ORANGE",rate:offer,offer_no:"RO-2912-07",offer_type:"CONTINUOUS"}]:[]},error:null})
        :f==="lwb_sales_modify_order"?(window.__saved.push(a),Promise.resolve({data:null,error:{message:"test stop"}})):window.__rpc(f,a);
      db.from=t=>{if(t!=="orders"&&t!=="order_items")return window.__from(t);const r={data:t==="orders"?{...o,created_by:currentUser.id}:[{...line,ask_by:currentUser.id}],error:null},q=new Proxy({},{get:(_,k)=>k==="then"?(a,z)=>Promise.resolve(r).then(a,z):()=>q});return q};
      await loadOrderForEdit(o.id);if(!offerRates.size)await loadPartyRates(o.customer_name);applyRates()},{o,line:{...l,...line},offer});
    const row=()=>p.evaluate(()=>{const r=document.querySelector("#itemsBody tr"),i=r.querySelector(".rate");return [i.value,i.readOnly,r.querySelector(".rate-hint").textContent.trim()]});
    const saved=async()=>JSON.parse(await p.evaluate(async()=>{await saveOrder().catch(()=>{});return JSON.stringify((window.__saved.at(-1)?.p_items||[]).map(({asked_rate,ask_note,ask_new,rate})=>({asked_rate,ask_note,ask_new,rate}))[0]||null)}));
    await load({rate:438,asked_rate:438,ask_fixed_rate:440,ask_status:"APPROVED",ask_note:"x"},438);
    let r=await row();assert.deepEqual(r.slice(0,2),["438",true]);assert.match(r[2],/Fixed rate ₹438.*Ask lower rate/);
    if(SHOTS){await p.evaluate(()=>{document.querySelector("#itemsBody .qty").value="125";calculateRow(document.querySelector("#itemsBody .qty"));document.querySelector("#itemsBody tr").scrollIntoView({block:"center"})});await p.waitForTimeout(400)}if(SHOTS)await p.screenshot({path:SHOTS+"/11-ask-again-"+name+".png"});
    await p.click("#itemsBody .ask-btn");assert.match(await p.textContent(".ask-pop"),/Party rate fixed₹438/);
    await p.fill("#askRate","438");await p.fill("#askNote","Other dealer gives 436");await p.click("#askSend");assert.match((await p.evaluate(()=>window.__alerts)).at(-1),/lower than ₹438/);
    await p.fill("#askRate","436");if(SHOTS)await p.screenshot({path:SHOTS+"/12-ask-pop-"+name+".png"});await p.click("#askSend");
    r=await row();assert.deepEqual(r.slice(0,2),["438",true]);assert.match(r[2],/Rate request ₹436 · goes when you save the PO.*Change/);
    if(SHOTS)await p.screenshot({path:SHOTS+"/13-asked-"+name+".png"});
    assert.deepEqual(await saved(),{asked_rate:436,ask_note:"OTHER DEALER GIVES 436",ask_new:true,rate:438});
    // opened again while it waits: shown, kept on save, may be taken back
    await load({rate:438,asked_rate:436,ask_fixed_rate:438,ask_status:"PENDING",ask_note:"again"},438);
    assert.match((await row())[2],/Rate request ₹436 sent/);assert.deepEqual(await saved(),{asked_rate:436,ask_note:"again",rate:438});
    await p.click("#itemsBody .ask-btn");await p.click("#askDrop");assert.deepEqual(await saved(),{asked_rate:null,rate:438});
    // approved for this PO only, party rate is higher: the PO keeps the approved rate
    await load({rate:436,asked_rate:436,ask_fixed_rate:438,ask_status:"APPROVED",ask_note:"x"},438);r=await row();assert.equal(r[0],"436");assert.match(r[2],/Approved rate ₹436/);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await close();assert.deepEqual(errs,[])});
