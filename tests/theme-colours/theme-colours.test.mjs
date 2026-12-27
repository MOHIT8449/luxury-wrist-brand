// Logo colours (Mohit, 22 Dec 2026): navy, neon orange and white. The older teal / gold and black / lime must not come back.
import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
const R=new URL("../../",import.meta.url),read=f=>fs.readFileSync(new URL(f,R),"utf8");
const files=fs.readdirSync(R).filter(f=>/\.(html|css|js)$/.test(f));
const OLD=/#(c8ff00|99bd0e|050606|002f37|00434d|002e36|0b434c|c9a24a|c9b26a|ecd28c|e4c77a|c9a227|f4f2ec|f5f3ef)\b/i;
const lum=h=>{const f=i=>{const x=parseInt(h.slice(i,i+2),16)/255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4};return .2126*f(1)+.7152*f(3)+.0722*f(5)};
const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)};
test("no page, script or sheet uses an old theme colour",()=>{
  const bad=[];for(const f of files)read(f).split("\n").forEach((l,i)=>{const m=OLD.exec(l);if(m)bad.push(f+":"+(i+1)+" "+m[0])});
  assert.deepEqual(bad,[])});
test("the theme pairs are readable (4.5:1)",()=>{
  const css=read("lwb-neon.css"),v=n=>css.match(new RegExp("--nl-"+n+":(#[0-9a-f]{6})"))[1];
  for(const [a,b] of [[v("ink"),"#ffffff"],[v("grey"),"#ffffff"],[v("deep"),"#ffffff"],[v("deep"),v("peach")],[v("navy"),v("orange")],[v("muted"),v("navy")]])
    assert.ok(ratio(a,b)>=4.5,a+" on "+b)});
test("every page loads the theme, and the logo keeps its own colours",()=>{
  assert.match(read("erp-shell.js"),/lwb-neon\.css\?v=/);
  for(const f of ["index","login","careers","order","privacy","terms","share","404","cashbook","coca-cola-distributor-surat","rajnigandha-wholesaler-surat"]){
    assert.match(read(f+".html"),/<html[^>]*data-neon=/,f);assert.match(read(f+".html"),/lwb-neon\.css\?v=/,f)}
  assert.match(read("assets/lwb-mark.svg"),/#B26336/)});
