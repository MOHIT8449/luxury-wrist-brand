// Order photo colours (Mohit, 26 Dec 2026): each Coca-Cola salesman has his own colour, same as his WhatsApp picture.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
const src=fs.readFileSync(new URL("../../po-share.js",import.meta.url),"utf8");
const from=src.indexOf("  const TH="),to=src.indexOf("  const RED=");
const theme=new Function(src.slice(from,to)+"return theme;")();
const bar=(by,role="sales")=>theme({by,role}).d;
test("the four salesmen have their own colours",()=>{
  assert.equal(bar("NADIM TINWALA"),"#5b2a9b");assert.equal(bar("Mayur Desai "),"#7a4a1f");
  assert.equal(bar("BIMAL BHAVNAGARI"),"#a3166b");assert.equal(bar("WILLIAM MAKWANA"),"#0f6e78")});
test("Admin and Sales Head keep theirs, another salesman still gets one",()=>{
  assert.equal(bar("NADIM TINWALA","admin"),"#1e497e");assert.equal(bar("HARSH GOLAKIYA","manager"),"#146c43");
  assert.match(bar("NEW SALESMAN"),/^#[0-9a-f]{6}$/);assert.match(bar("CONSTRUCTOR"),/^#/)});
