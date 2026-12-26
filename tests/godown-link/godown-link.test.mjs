// luxurywristbrand.com/godown: WhatsApp photo card, then Google Maps. Run: node --test tests/godown-link/
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../../',import.meta.url);
const MAP='https://maps.app.goo.gl/mf5Y8FScJ1DD3zgj9';

test('the page carries its own card tags and never redirects without JavaScript', async ()=>{
  const h=await readFile(new URL('godown.html',root),'utf8');
  assert.match(h,/property="og:url" content="https:\/\/luxurywristbrand\.com\/godown"/);
  assert.match(h,/property="og:image" content="https:\/\/luxurywristbrand\.com\/og-godown-2\.jpg"/);
  assert.ok(!/http-equiv="refresh"/i.test(h));
  assert.ok(h.indexOf('og:image')<h.indexOf('<script>'));
  assert.ok(h.includes('location.href="'+MAP+'"')&&h.includes('<a href="'+MAP+'">'));
});

test('the photo is a 1200x630 JPEG under 300 KB', async ()=>{
  const b=await readFile(new URL('og-godown-2.jpg',root));
  assert.ok(b.length<300*1024,b.length+' bytes');
  let i=2;
  while(!(b[i+1]>=0xC0&&b[i+1]<=0xC2))i+=2+b.readUInt16BE(i+2);
  assert.deepEqual([b.readUInt16BE(i+7),b.readUInt16BE(i+5)],[1200,630]);
});
