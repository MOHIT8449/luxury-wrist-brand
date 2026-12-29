/* LUXURY WRIST BRAND ERP — take photos with the camera, not from files (shot.js). Mohit, 29 Dec 2026:
 * "the photo is not uploaded, it is taken right there". One camera for unloading, vehicle check, returns and pallets.
 *   LWBShot.open({title, max})               -> [Blob] (JPG, 1280 px). Empty = nothing taken.
 *   LWBShot.save(client, kind, id, blobs)    -> photos of damaged goods; kind GATE_RETURN or PURCHASE_BILL (lwb_gate_photo_setup.sql)
 *   LWBShot.list(client, kind, ids)          -> Map(id -> [{path, url}])
 *   LWBShot.strip(list, attr)                -> small pictures, each with ✕ (data-<attr>="index")
 * No live camera (not allowed, very old phone): the button opens the phone's own camera app.
 */
(function(){
  'use strict';
  const BUCKET='lwb-documents',CSS=`.sh{width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;margin:0;padding:0;border:0;background:#000;color:#fff;font:15px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif)}.sh[open]{display:flex;flex-direction:column}.sh *{box-sizing:border-box}
.sh-h{display:flex;align-items:center;gap:10px;padding:10px 14px;background:#102947;border-bottom:3px solid #ff6a13}.sh-h b{flex:1;font-size:17px}.sh-h button{min-width:46px;min-height:42px;border:1px solid #5b7391;border-radius:9px;background:none;color:#fff;font-size:17px;cursor:pointer}
.sh-v{position:relative;flex:1;min-height:0;display:grid;place-items:center;overflow:hidden}.sh-v video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}.sh-v p{padding:0 24px;text-align:center;font-size:16px;max-width:460px}.sh-v.f::after{content:"";position:absolute;inset:0;background:#fff;opacity:.7}
.sh-t{display:flex;gap:6px;min-height:66px;padding:6px 12px;overflow-x:auto}
.sh-b{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:8px 14px calc(14px + env(safe-area-inset-bottom));background:#000}
.sh-b .go{width:78px;height:78px;border-radius:50%;border:5px solid #fff;background:#ff6a13;cursor:pointer;box-shadow:0 0 0 3px #ff6a13}.sh-b .go:disabled{opacity:.4}.sh-b span{font-size:14px;color:#c9d5e3}.sh-b .ok{justify-self:end;min-height:54px;padding:0 20px;border:0;border-radius:12px;background:#13824a;color:#fff;font:inherit;font-size:17px;font-weight:800;cursor:pointer}.sh-b .ok:disabled{opacity:.35}
.sh-i{position:relative;flex:none;width:58px;height:58px}.sh-i img{width:58px;height:58px;object-fit:cover;border-radius:8px;border:1px solid #dbe2ea;background:#eef2f7;cursor:zoom-in}.sh-i button{position:absolute;top:-6px;right:-6px;width:26px;height:26px;padding:0;border:2px solid #fff;border-radius:50%;background:#b3261e;color:#fff;font-size:12px;line-height:1;cursor:pointer}
.sh-s{display:flex;flex-wrap:wrap;gap:9px;padding-top:6px}`;
  const css=()=>{if(document.getElementById('shCss'))return;const s=document.createElement('style');s.id='shCss';s.textContent=CSS;document.head.append(s)};
  const jpg=(src,w,h)=>new Promise((ok,bad)=>{const s=Math.min(1,1280/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);c.getContext('2d').drawImage(src,0,0,c.width,c.height);c.toBlob(b=>b?ok(b):bad(Error('Photo could not be read')),'image/jpeg',.8)});
  const file=f=>new Promise((ok,bad)=>{const i=new Image(),u=URL.createObjectURL(f);i.onload=()=>jpg(i,i.width,i.height).then(ok,bad).finally(()=>URL.revokeObjectURL(u));i.onerror=()=>bad(Error('Photo could not be read'));i.src=u});
  const strip=(l,attr)=>{css();return l.length?'<div class="sh-s">'+l.map((x,i)=>'<span class="sh-i"><img alt="Photo '+(i+1)+'" src="'+x.url+'">'+(attr?'<button type="button" data-'+attr+'="'+i+'" aria-label="Remove photo '+(i+1)+'">✕</button>':'')+'</span>').join('')+'</div>':''};

  function open(o){
    css();const max=Math.max(1,o.max||6),got=[],d=document.createElement('dialog');d.className='sh';
    d.innerHTML='<div class="sh-h"><b></b><button type="button" data-s="x" aria-label="Close">✕</button></div><div class="sh-v"><p>Opening the camera…</p><video playsinline muted hidden></video></div><div class="sh-t"></div>'+
      '<div class="sh-b"><span></span><button type="button" class="go" data-s="go" aria-label="Take photo" disabled></button><button type="button" class="ok" data-s="ok" disabled>Done</button></div><input type="file" accept="image/*" capture="environment" hidden>';
    d.querySelector('b').textContent=o.title||'Take a photo';document.body.append(d);d.showModal();
    const $=s=>d.querySelector(s),v=$('video'),go=$('.go'),inp=$('input');let st=null,live=true,own=false;
    const draw=()=>{$('.sh-t').innerHTML=got.map((x,i)=>'<span class="sh-i"><img alt="Photo '+(i+1)+'" src="'+x.url+'"><button type="button" data-rm="'+i+'" aria-label="Remove photo '+(i+1)+'">✕</button></span>').join('');
      $('.ok').disabled=!got.length;$('.ok').textContent='Done'+(got.length?' ('+got.length+')':'');$('.sh-b span').textContent=got.length>=max?'Maximum '+max+' photos':got.length?'Take more or press Done':'Press the round button';go.disabled=!live||got.length>=max||!(own||v.videoWidth)};
    const add=b=>{if(got.length<max)got.push({blob:b,url:URL.createObjectURL(b)});draw()};
    async function start(){
      try{if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw 0;
        const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});if(!live)return s.getTracks().forEach(t=>t.stop());
        st=s;v.srcObject=s;v.hidden=false;$('p').hidden=true;v.onloadeddata=draw;await v.play().catch(()=>{});draw()}
      catch(e){if(!live)return;own=true;$('p').textContent=e&&e.name==='NotAllowedError'?'The camera is blocked for this site. Allow it in the browser settings, or press the round button to open the phone camera.':'Press the round button to open the camera.';draw()}
    }
    return new Promise(done=>{
      const end=l=>{if(!live)return;live=false;if(st)st.getTracks().forEach(t=>t.stop());got.forEach(x=>URL.revokeObjectURL(x.url));d.close();d.remove();done(l)};
      d.addEventListener('cancel',e=>{e.preventDefault();end([])});
      d.addEventListener('click',async e=>{e.stopPropagation();const b=e.target.closest('button');if(!b)return;
        if(b.dataset.rm){URL.revokeObjectURL(got[b.dataset.rm].url);got.splice(b.dataset.rm,1);return draw()}
        const a=b.dataset.s;if(a==='x')return end([]);if(a==='ok')return end(got.map(x=>x.blob));
        if(own)return inp.click();
        go.disabled=true;$('.sh-v').classList.add('f');setTimeout(()=>$('.sh-v').classList.remove('f'),90);try{add(await jpg(v,v.videoWidth,v.videoHeight))}catch(x){draw()}});
      d.addEventListener('change',async e=>{e.stopPropagation();const f=e.target.files&&e.target.files[0];if(f)try{add(await file(f))}catch(x){$('p').textContent=x.message}e.target.value=''});
      draw();start();
    });
  }
  async function save(client,kind,id,blobs){
    const {data:{session:S}}=await client.auth.getSession();if(!S)throw Error('Login again and retry.');
    while(blobs.length){const b=blobs[0],p=kind+'/'+id+'/DAMAGE/'+S.user.id.replace(/-/g,'')+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)+'.jpg';
      const u=await client.storage.from(BUCKET).upload(p,b,{contentType:'image/jpeg',upsert:false});if(u.error)throw Error('A photo did not go: '+u.error.message);
      const r=await client.rpc('lwb_gate_photo_add',{p_kind:kind,p_id:String(id),p_path:p,p_size:b.size||0});if(r.error)throw Error('A photo did not go: '+r.error.message);blobs.shift()}
  }
  async function list(client,kind,ids){
    const m=new Map();if(!ids.length)return m;const r=await client.rpc('lwb_gate_photo_list',{p_kind:kind,p_ids:ids.map(String)});if(r.error||!(r.data||[]).length)return m;
    const s=await client.storage.from(BUCKET).createSignedUrls(r.data.map(x=>x.path),3600),u=new Map((s.data||[]).map(x=>[x.path,x.signedUrl]));
    for(const x of r.data){if(!u.get(x.path))continue;if(!m.has(x.id))m.set(x.id,[]);m.get(x.id).push({path:x.path,url:u.get(x.path)})}return m;
  }
  // A tap on a small picture shows it large.
  document.addEventListener('click',e=>{const i=e.target.closest&&e.target.closest('.sh-s .sh-i img');if(!i)return;e.preventDefault();css();const d=document.createElement('dialog');d.className='sh';d.innerHTML='<div class="sh-h"><b>Photo</b><button type="button" aria-label="Close">✕</button></div><div class="sh-v"><img alt="Photo" style="max-width:100%;max-height:100%"></div>';d.querySelector('.sh-v img').src=i.src;d.onclick=x=>{x.stopPropagation();d.close();d.remove()};document.body.append(d);d.showModal()});
  window.LWBShot={open,save,list,strip};
})();
