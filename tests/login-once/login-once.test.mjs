import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';

// Login page came twice (Mohit, 19 Dec 2026): after login the ERP must REPLACE the login page in the
// back history, a page restored by Back must check the login again, and a saved session shows
// "Opening your ERP..." instead of the login form. Home page premium look: logo ribbon + closing CTA.
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const login=await read('login.html'),home=await read('index.html');
const bev=await readdir(new URL('../../assets/home/bev/',import.meta.url));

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
  assert.match(login,/checkExistingLogin\(\)\.then\(checkDone,/);
  assert.match(login,/setTimeout\(checkDone,15000\)/);
});
test('home page v4 (corporate, like the Flipkart Seller home): banner, tiles, why cards, brands, steps, story, FAQ, footer columns', ()=>{
  for(const c of ['class="hb"','class="tiles"','class="why"','class="lgrid','class="steps"','class="press story"','class="faq rv"','class="cta2"','class="wrap fcols"'])assert.ok(home.includes(c),c);
  assert.equal((home.match(/href="login\.html"/g)||[]).length,3);
  assert.equal((home.match(/<details>/g)||[]).length,5);
  // every bottle picture the page uses is in the repo
  for(const m of home.matchAll(/assets\/home\/bev\/([a-z-]+)\.webp/g))assert.ok(bev.includes(m[1]+'.webp'),m[1]);
});
