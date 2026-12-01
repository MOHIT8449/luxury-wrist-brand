// Every ERP page: inline <script> must compile. One typo stops the page on "Checking account access..."
// (accounts-books.html, 1 Dec 2026). Run: node --test tests/html-syntax/html-syntax.test.mjs
import {test} from "node:test";import assert from "node:assert";import fs from "node:fs";import path from "node:path";import vm from "node:vm";
const root=path.resolve(import.meta.dirname,"../..");
test("inline scripts of every page compile",()=>{const bad=[];
  for(const f of fs.readdirSync(root).filter(n=>n.endsWith(".html"))){const h=fs.readFileSync(path.join(root,f),"utf8");
    const re=/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g;let m,i=0;
    while((m=re.exec(h))){i++;if(/type=["'](module|application\/ld\+json|text\/template)/.test(m[1]))continue;
      try{new vm.Script(m[2],{filename:f+"#"+i})}catch(e){bad.push(f+" script #"+i+": "+e.message)}}}
  assert.deepStrictEqual(bad,[]);});
