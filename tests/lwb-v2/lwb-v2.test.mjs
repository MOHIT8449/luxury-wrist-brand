// New design (v2): every opted-in page (Sales, Purchase, Stock & Dispatch, Accounts, Masters, Admin, Common) opts in, the look file has no logic, and KPI cards are never painted as green buttons.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
const SALES="order-entry warehouse-orders my-sales direct-vehicle web-orders quick-slip rajni-rates party-calls party-mobile party-owner market-report sales-targets sales-tracking party-buying sales-team driver-returns sales-return credit-note sales payment-collection party-rates po-maker goods-inward purchase-register ecrs purchase-claims stock-transit damage-register stock-transfer stock-audit opening-stock godown-report labour loading-dispatch gate-pass transport-allocation vehicle-report driver-delivery driver-trip live-tracking vehicle-gps finance party-billing accounts-dashboard accounts-books bank-statement attendance stts-ledger documents driver-collections sheet-pallet sales-bill-scans daily-report whatsapp-reports money-overview tally-check party-mapping party-ledger pay-hide customer-master listings sku-master rates companies supplier-master fleet-master fixed-assets settings users staff-app team-report change-history brand-reset order-history-days accounts-reset backups system-test dashboard approvals tasks dial-book complaint-box keyboard-shortcuts reports".split(" ");
test("every opted-in page (Sales, Purchase, Stock & Dispatch, Accounts, Masters, Admin, Common) loads lwb-v2.css once and has body class lwb-v2",()=>{for(const p of SALES){const s=read(p+".html");
  assert.equal((s.match(/href="lwb-v2\.css/g)||[]).length,1,p);assert.match(s,/<body[^>]*class="[^"]*\blwb-v2\b/,p);
  assert.ok(s.indexOf("lwb-v2.css")<s.indexOf("</head>"),p+" link in head")}});
const top=s=>{const o=[];let d=0,b="";for(const ch of s){if(ch==="(")d++;if(ch===")")d--;if(ch===","&&!d){o.push(b);b=""}else b+=ch}o.push(b);return o};
test("lwb-v2.css only styles body.lwb-v2 and has no imports or urls",()=>{const c=read("lwb-v2.css").replace(/\/\*[\s\S]*?\*\//g,"");
  assert.doesNotMatch(c,/@import|url\(/);
  for(const r of c.split("}").map(x=>x.split("{")[0].trim()).filter(x=>x&&!x.startsWith("@")))for(const sel of top(r))assert.match(sel.trim(),/^body\.erp\.lwb-v2\b/,sel)});
test("the green button colour skips KPI cards",()=>{for(const f of ["erp-shell.css","lwb-corporate.css"]){const c=read(f);
  for(const m of c.matchAll(/:is\(\.green,\.btn-green,\.approve,\.accept\)([^{]*)\{background/g))assert.match(m[1],/:not\(\[class\*=kpi\]\)/,f)}});
test("charts draw from numbers only and My Sales wires the hero",()=>{
  const js=read("lwb-v2-charts.js");assert.doesNotMatch(js,/fetch\(|client\.|supabase|addEventListener/);
  const g={};new Function("window",js)(g);const V=g.LWBV2;
  assert.match(V.ring(64.7,"64.7%","achieved"),/stroke-dasharray/);assert.doesNotMatch(V.ring(null,"—","not set"),/stroke-dasharray/);
  assert.equal((V.bars([["01",10],["02",20,true]]).match(/class="v2-bar[ "]/g)||[]).length,2);
  assert.match(V.top([["<b>x</b>",5,"1 cs"]]),/&#60;b&#62;x/);
  const ms=read("my-sales.html");assert.match(ms,/lwb-v2-charts\.js/);assert.match(ms,/id="v2hero"/);assert.match(ms,/body\.ms-list-mode #v2hero/);
  const fn=ms.slice(ms.indexOf("function v2Hero"),ms.indexOf("// ---- My Orders"));assert.doesNotMatch(fn,/client\.|rpc\(|\.from\(/)});
test("Direct dispatch and Sales Tracking draw the hero from page numbers only",()=>{
  for(const [f,end] of [["direct-vehicle.html","function filtered"],["sales-tracking.html","async function exportExcel"]]){const s=read(f);
    assert.match(s,/lwb-v2-charts\.js/,f);assert.match(s,/id="v2hero"/,f);
    const fn=s.slice(s.indexOf("function v2Hero"),s.indexOf(end,s.indexOf("function v2Hero")));assert.ok(fn.length>100,f);assert.doesNotMatch(fn,/client\.|rpc\(|\.from\(|await /,f)}});
test("donut and Party Call Report hero",()=>{
  const g={};new Function("window",read("lwb-v2-charts.js"))(g);const d=g.LWBV2.donut([["A",3,"#000"],["B",1,"#111"],["C",0,"#222"]],"75%","x");
  assert.equal((d.match(/stroke-dasharray/g)||[]).length,2);assert.equal((d.match(/<li>/g)||[]).length,3);
  const s=read("party-calls.html");assert.match(s,/id="v2hero"/);const fn=s.slice(s.indexOf("function v2Hero"),s.indexOf("function reportRows"));
  assert.ok(fn.length>100);assert.doesNotMatch(fn,/client\.|rpc\(|\.from\(|await /)});
test("Daily Labour day-wise chart draws from DAYS only",()=>{const s=read("labour.html");assert.match(s,/lwb-v2-charts\.js/);
  const fn=s.slice(s.indexOf("function v2Days"),s.indexOf("async function excel"));assert.ok(fn.length>100);assert.doesNotMatch(fn,/rpc\(|client\.|await /)});
test("print pages stay out and print is plain",()=>{for(const p of ["tax-invoice","accounts-invoice","sales-invoice-test"])assert.doesNotMatch(read(p+".html"),/lwb-v2/,p);
  assert.match(read("lwb-v2.css"),/@media print\{[\s\S]*box-shadow:none/)});
test("Party and SKU master heroes draw from the loaded list only, and the 2-card hero is one column on phone",()=>{
  for(const [f,end] of [["customer-master.html","function render()"],["sku-master.html","function render()"]]){const s=read(f);
    assert.match(s,/lwb-v2-charts\.js/,f);assert.match(s,/id="v2hero"/,f);assert.match(s,/function render\(\)\{v2Hero\(\);/,f);
    const fn=s.slice(s.indexOf("function v2Hero"),s.indexOf(end,s.indexOf("function v2Hero")));assert.ok(fn.length>100,f);assert.doesNotMatch(fn,/client\.|db\.|rpc\(|\.from\(|await /,f)}
  assert.match(read("lwb-v2.css"),/@media \(max-width:760px\)\{body\.erp\.lwb-v2 \.erp-main \.v2-hero\.v2-hero2\{grid-template-columns:minmax\(0,1fr\)\}\}/)});
test("Team Work Report chart draws from the loaded POs only",()=>{const s=read("team-report.html");assert.match(s,/lwb-v2-charts\.js/);assert.match(s,/id="v2hero"/);
  assert.match(s,/renderKpis\(\);v2Hero\(\);renderTabs\(\);/);const fn=s.slice(s.indexOf("function v2Hero"),s.indexOf("let current=null"));
  assert.ok(fn.length>100);assert.doesNotMatch(fn,/client\.|rpc\(|\.from\(|await /)});
