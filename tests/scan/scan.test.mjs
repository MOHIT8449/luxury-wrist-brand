import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
// erp-scan.js maths (page edges, straighten, clean page, PDF) without a browser.
const S=createRequire(import.meta.url)('../../erp-scan.js');

// Dark table with a bright tilted page: corners (60,30) (250,50) (230,210) (40,190) on 300x240.
const W=300,H=240,Q=[[60,30],[250,50],[230,210],[40,190]];
const inside=(x,y,q)=>{let s=0;for(let i=0;i<4;i++){const [a,b]=q[i],[c,d]=q[(i+1)%4];const v=(c-a)*(y-b)-(d-b)*(x-a);if(v<0)return false}return true};
function scene(){const g=new Uint8Array(W*H);for(let y=0;y<H;y++)for(let x=0;x<W;x++)g[y*W+x]=inside(x,y,Q)?215+((x*7+y*3)%20):50+((x+y)%25);return g}

test('page edges are found on a dark table',()=>{
  const q=S.findEdges(scene(),W,H);assert.ok(q,'page found');
  q.forEach((c,i)=>assert.ok(Math.hypot(c[0]-Q[i][0],c[1]-Q[i][1])<6,'corner '+i+' '+c+' vs '+Q[i]));
});
test('no clear page: null (the full photo is used)',()=>{
  const g=new Uint8Array(W*H);for(let i=0;i<g.length;i++)g[i]=(i*2654435761>>>24)&255;
  assert.equal(S.findEdges(g,W,H),null);
});
test('straighten: the page corners land on the picture corners',()=>{
  const src=new Uint8ClampedArray(W*H*4);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const o=(y*W+x)*4;const on=inside(x,y,Q);src[o]=on?(x<145?250:10):0;src[o+1]=on?200:0;src[o+2]=0;src[o+3]=255}
  const [w,h]=S.outSize(Q,2000);assert.ok(w>h&&w>=185&&w<=195,'size '+w+'x'+h);
  const out=S.warp(src,W,H,Q,w,h),px=(x,y)=>out[(y*w+x)*4];
  assert.equal(out[(Math.floor(h/2)*w+3)*4+1],200,'left edge is page, not table');
  assert.ok(px(5,Math.floor(h/2))>200&&px(w-5,Math.floor(h/2))<60,'left half red, right half dark');
  const m=S.squareToQuad(Q),z=m[6]+m[7]+1;assert.ok(Math.abs((m[0]+m[1]+m[2])/z-230)<1e-6&&Math.abs((m[3]+m[4]+m[5])/z-210)<1e-6);
});
test('Document look: shadow goes, paper white, text dark',()=>{
  const w=400,h=300,px=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const o=(y*w+x)*4,paper=230-x*0.3,text=(y%40<6&&x%50<35);const v=text?paper*0.3:paper;px[o]=px[o+1]=px[o+2]=v;px[o+3]=255}
  const out=S.clean(px,w,h,'doc'),at=(x,y)=>out[(y*w+x)*4];
  assert.ok(at(20,20)>235&&at(380,20)>235,'paper white on both sides: '+at(20,20)+' '+at(380,20));
  assert.ok(at(10,2)<60&&at(360,2)<60,'text dark: '+at(10,2)+' '+at(360,2));
  assert.equal(S.clean(px,w,h,'orig'),px);
});
test('PDF: pages, image sizes and xref offsets are right',()=>{
  const jpg=new Uint8Array([0xFF,0xD8,1,2,3,0xFF,0xD9]);
  const b=S.pdf([{jpg,w:1000,h:1414,gray:true},{jpg,w:800,h:600}]),t=Buffer.from(b).toString('latin1');
  assert.ok(t.startsWith('%PDF-1.4')&&t.trimEnd().endsWith('%%EOF'));
  assert.match(t,/\/Count 2/);assert.match(t,/\/DeviceGray/);assert.match(t,/\/DeviceRGB/);
  assert.match(t,/MediaBox \[0 0 595\.28 841\.7\d\]/);
  const x=+t.match(/startxref\n(\d+)/)[1];assert.equal(t.slice(x,x+4),'xref');
  const offs=[...t.slice(x).matchAll(/^(\d{10}) 00000 n $/gm)].map(m=>+m[1]);assert.equal(offs.length,8);
  offs.forEach((o,i)=>assert.equal(t.slice(o,o+String(i+1).length+6),(i+1)+' 0 obj'));
});
