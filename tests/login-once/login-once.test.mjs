import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Login page came twice (Mohit, 19 Dec 2026): after login the ERP must REPLACE the login page in the
// back history, a page restored by Back must check the login again, and a saved session shows
// "Opening your ERP..." instead of the login form. Home page premium look: logo ribbon + closing CTA.
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const login=await read('login.html'),home=await read('index.html');

test('login opens the ERP with location.replace, never assign', ()=>{
  const go=login.slice(login.indexOf('async function goToErp'),login.indexOf('// ---- Quick unlock'));
  assert.match(go,/window\.location\.replace\(back\)/);
  assert.doesNotMatch(login,/location\.assign\(/);
});
test('page from the back / forward memory checks the login again', ()=>{
  assert.match(login,/addEventListener\("pageshow",e=>\{if\(e\.persisted\)location\.reload\(\)\}\)/);
});
test('saved session: "Opening your ERP" in place of the form, form back when the check ends', ()=>{
  assert.match(login,/localStorage\.getItem\("sb-qstgwhbgbznxemajtave-auth-token"\)\)document\.documentElement\.classList\.add\("lwb-checking"\)/);
  assert.match(login,/id="checkBox"/);
  assert.match(login,/html\.lwb-checking #loginForm/);
  assert.match(login,/return await checkExistingLogin\(\)/);assert.match(login,/\}\)\(\)\.then\(checkDone,/);
  assert.match(login,/setTimeout\(checkDone,15000\)/);
});
test('home page v4 (corporate, like the Flipkart Seller home): banner, tiles, why cards, brands, steps, story, FAQ, footer columns', ()=>{
  for(const c of ['class="hb"','class="tiles"','class="why"','class="lgrid','class="steps"','class="press story"','class="faq rv"','class="cta2"','class="wrap fcols"'])assert.ok(home.includes(c),c);
  assert.equal((home.match(/href="login\.html"/g)||[]).length,3);
  assert.equal((home.match(/<details>/g)||[]).length,5);
  // banner slides like coca-cola.com/in, no bottle cut-outs (Mohit did not like them)
  assert.equal((home.match(/class="bs-slide/g)||[]).length,4);
  assert.doesNotMatch(home,/assets\/home\/bev\//);
});

test('careers page (like vtcgroup.in/careers): departments, why work with us, apply steps, linked from the home page', async ()=>{
  const c=await read('careers.html');
  assert.equal((c.match(/class="dcard rv"/g)||[]).length,6);
  for(const s of ['id="teams"','class="perks"','class="steps"','class="cta2"','class="wrap fcols"'])assert.ok(c.includes(s),s);
  assert.match(c,/wa\.me\/919274128015\?text=[^"]*apply%20for%20a%20job/);
  assert.equal((home.match(/href="careers\.html"/g)||[]).length,3);
  assert.match(await read('_headers'),/\/careers\.html\n  ! X-Robots-Tag/);
  assert.doesNotMatch(c,/pages\.dev/);
});

test('no blurry images: big photos get the full-size file, no low-quality logos left', async ()=>{
  const {readFileSync,statSync}=await import('node:fs');
  // hero / careers photos offer the 1800 px original next to the 720 px thumb
  assert.match(home,/srcset="assets\/gallery\/thumbs\/21-fleet-trucks\.jpg 720w, assets\/gallery\/21-fleet-trucks\.jpg 1800w"/);
  const c=await read('careers.html');
  assert.equal((c.match(/ 1800w"/g)||[]).length,8); // hero preload + hero + 6 department photos
  // logos are re-made at 600 x 500 from the brands' official files; Georgia / Honest Tea (no sharp logo) removed
  for(const f of (home.match(/assets\/brands\/[a-z-]+\.webp(?=\?v=2")/g)||[])){
    const b=readFileSync(new URL('../../'+f,import.meta.url));
    assert.equal(b.toString('ascii',12,16),'VP8 ',f); // lossy webp: width at bytes 26-27
    assert.equal(b.readUInt16LE(26)&0x3fff,600,f);
  }
  assert.equal((home.match(/assets\/brands\/[a-z-]+\.webp\?v=2"/g)||[]).length,28); // 18 tiles + 10 on the banners // ?v=2 makes browsers drop the old blurry copies
  assert.doesNotMatch(home,/georgia\.webp|honest-tea\.webp/);
});
