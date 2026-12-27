// Public brand pages for Google (Mohit, 28 Dec 2026). Run: node --test tests/brand-pages/brand-pages.test.mjs
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
const PAGES=["coca-cola-distributor-surat","rajnigandha-wholesaler-surat"];
for(const n of PAGES)test(n+": Google can show it and every file and link exists",()=>{
  const s=read(n+".html"),url="https://luxurywristbrand.com/"+n;
  assert.ok(s.includes('<link rel="canonical" href="'+url+'">'));assert.ok(read("sitemap.xml").includes("<loc>"+url+"</loc>"));
  assert.ok(read("_headers").includes("\n/"+n+"\n  ! X-Robots-Tag\n"),"public in _headers");
  assert.ok(s.match(/<title>(.*?)<\/title>/)[1].length<=60);assert.ok(s.match(/name="description" content="(.*?)"/)[1].length<=160);
  assert.equal((s.match(/<h1/g)||[]).length,1);assert.doesNotMatch(s,/[\u0900-\u097f]/);
  JSON.parse(s.match(/application\/ld\+json">(.*?)<\/script>/)[1]);
  for(const [,u] of s.matchAll(/(?:src|href)="(?!https?:|tel:|#|\.\/)\/?([^"?#]+)/g))assert.ok([u,u+".html"].some(f=>fs.existsSync(new URL(f,R))),u);
  for(const f of ["index.html","careers.html"])assert.ok(read(f).includes('href="'+n+'"'),f)});
test("Rajnigandha page keeps the health warning and names no tobacco item",()=>{
  const s=read(PAGES[1]+".html");assert.match(s,/injurious to health/);assert.doesNotMatch(s,/tobacco|zarda/i)});
for(const n of [...PAGES,"index","careers","order"])test(n+": only the one online number, no staff numbers (Mohit, 27 Dec 2026)",()=>{
  const s=read(n+".html"),nums=[...s.matchAll(/(?:tel:\+|wa\.me\/|OFFICE_WA=")(\d+)/g)].map(m=>m[1]);
  assert.deepEqual([...new Set(nums)],["919274128015"]);
  assert.deepEqual([...new Set(s.match(/\b\d{5} \d{5}\b/g)||["92741 28015"])],["92741 28015"])});
