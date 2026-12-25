/* LUXURY WRIST BRAND ERP — service worker.
   Lets phones install the ERP as an app. Pages and every Supabase call always go to the network, so
   each merge is live at once. Only when the phone has no internet does a page open show offline.html.
   no-cache on a page open (23 Dec 2026): Back, or the app opened again by Android, may ask for the copy kept by the
   browser; that old page called a closed function (Gate Pass). Now the server is always asked first.
   Speed (17 Dec 2026): code files that carry a version (erp-shell.js?v=..., vendor/...) are kept on the
   phone and opened from there at once, while a fresh copy is fetched in the background for next time.
   A merge that changes a file's ?v= is live at once (new address); a file changed without a new ?v= is
   live from the next page open. Files without a version, pages and data are never kept. */
const OFFLINE="offline.html";
self.addEventListener("install",e=>{
  e.waitUntil(caches.open("lwb-offline-navy-1").then(c=>c.add(OFFLINE)).then(()=>self.skipWaiting()));
});
const CODE="lwb-code-navy-1";
self.addEventListener("activate",e=>{e.waitUntil(Promise.all([self.clients.claim(),caches.delete("lwb-offline-v1"),caches.delete("lwb-code-v1"),caches.delete("lwb-offline-white-1"),caches.delete("lwb-code-white-1"),caches.delete("lwb-offline-neon-1"),caches.delete("lwb-code-neon-1")]))});
// Our own .js / .css with ?v=..., or anything in /vendor/ (names carry the version, e.g. supabase-js-2.119.0.js).
function keptCode(req){
  if(req.method!=="GET")return false;
  let u;try{u=new URL(req.url)}catch(e){return false}
  if(u.origin!==self.location.origin||!/\.(js|css)$/.test(u.pathname))return false;
  return u.pathname.startsWith("/vendor/")||/^v=[A-Za-z0-9._-]{1,40}$/.test(u.search.slice(1));
}
async function fresh(req,cache){
  const res=await fetch(req,{cache:"no-cache"});
  if(res.ok&&res.status===200&&res.type==="basic"){
    await cache.put(req,res.clone());
    // Drop older versions of the same file, so the phone keeps one copy of each.
    const path=new URL(req.url).pathname;
    for(const k of await cache.keys()){const ku=new URL(k.url);if(ku.pathname===path&&k.url!==req.url)await cache.delete(k)}
  }
  return res;
}
self.addEventListener("fetch",e=>{
  if(e.request.mode==="navigate"){e.respondWith(fetch(e.request,{cache:"no-cache"}).catch(()=>caches.match(OFFLINE,{cacheName:"lwb-offline-navy-1"})));return}
  if(!keptCode(e.request))return;
  e.respondWith((async()=>{
    const cache=await caches.open(CODE);
    const hit=await cache.match(e.request);
    if(hit){e.waitUntil(fresh(e.request,cache).catch(()=>{}));return hit}
    return fresh(e.request,cache);
  })());
});


// Only the active login receives private banner text on a shared phone.
function pushStore(action,value){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('lwb-phone-push',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('state');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result,tx=db.transaction('state',action==='get'?'readonly':'readwrite'),store=tx.objectStore('state');
   const req=action==='get'?store.get('device'):action==='clear'?store.delete('device'):store.put(value,'device');
   let result;req.onsuccess=()=>{result=req.result};tx.oncomplete=()=>{db.close();resolve(result)};tx.onerror=()=>{db.close();reject(tx.error)};
  };
 });
}
const routeAllowed=value=>{
 try{const u=new URL(value,self.location.origin);return u.origin===self.location.origin&&/^\/[a-z0-9-]+\.html$/.test(u.pathname)?u.pathname+u.search:'/dashboard.html'}catch(e){return '/dashboard.html'}
};
self.addEventListener('message',event=>{
 event.waitUntil((async()=>{
  const m=event.data||{};let reply=null;
  if(m.type==='LWB_PUSH_CLEAR')await pushStore('clear');
  if(m.type==='LWB_PUSH_USER'&&typeof m.user_id==='string'){
   const old=await pushStore('get');await pushStore('set',{user_id:m.user_id,pending:old?.user_id===m.user_id?old.pending:null});
  }
  if(m.type==='LWB_PUSH_OPEN'){
   const old=await pushStore('get');if(old?.user_id===m.user_id&&old.pending){reply={url:routeAllowed(old.pending)};await pushStore('set',{user_id:old.user_id,pending:null})}
  }
  event.ports?.[0]?.postMessage(reply);
 })());
});
self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let p;try{p=event.data?.json()}catch(e){return}
  const device=await pushStore('get');
  if(!p||!device?.user_id||p.user_id!==device.user_id)return;
  const siren=p.siren===true;
  // 🚨 Urgent task siren: an open ERP window rings the siren + full-screen alarm at once (task-siren.js).
  const wins=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  if(siren)wins.forEach(w=>{try{w.postMessage({type:'LWB_SIREN',url:routeAllowed(p.url)})}catch(e){}});
  // ERP open on screen (an ERP page with the bell): it shows its own popup + type sound (erp-notify-popup.js),
  // so no second phone banner / default sound. Closed app or another screen: the normal banner below.
  const onScreen=!siren&&wins.find(w=>w.focused&&w.visibilityState==='visible'&&!/^\/(login|index|offline|privacy|terms|share)?(\.html)?$/.test(new URL(w.url).pathname));
  if(onScreen){try{onScreen.postMessage({type:'LWB_PUSH_IN'})}catch(e){}return}
  await self.registration.showNotification(String(p.title||'Luxury Wrist Brand').slice(0,120),{
   body:String(p.body||'Open the ERP app to view this update.').slice(0,260),
   icon:'/app-icon-192.png',badge:'/app-icon-192.png',tag:String(p.tag||'lwb-update'),
   // Siren: strong SOS-style buzz (~12 s), stays on screen until tapped, buzzes again for every ring.
   vibrate:siren?[1000,200,1000,200,1000,200,300,150,300,150,300,600,1000,200,1000,200,1000,200,300,150,300,150,300]:[200,100,200],
   requireInteraction:siren,silent:false,
   data:{url:routeAllowed(p.url),user_id:p.user_id},renotify:siren
  });
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const data=event.notification.data||{},device=await pushStore('get');
  const route=device?.user_id===data.user_id?routeAllowed(data.url):'/dashboard.html';
  if(device?.user_id===data.user_id)await pushStore('set',{user_id:device.user_id,pending:route});
  const url=new URL(route,self.location.origin).href;
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const current=windows.find(w=>new URL(w.url).origin===self.location.origin);
  if(current){await current.navigate(url);await current.focus();}else await self.clients.openWindow(url);
 })());
});
