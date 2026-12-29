/* LUXURY WRIST BRAND ERP — scan the company sticker of a plate / pallet (plate-scan.js). Mohit, 29 Dec 2026.
 *
 * The barcode on the Coca-Cola plate sticker holds only the plate number, so the printed words are read:
 * item, product code, batch, best before, case quantity and plate number. The reader (vendor/tesseract-7.0.0, about 7 MB)
 * loads from our own site the first time a sticker is scanned. The picture stays on the phone; no other company gets it.
 *
 *   LWBPlateScan.open()  -> Promise<{text, item, code, batch, bb, made, cases, mrp, plate, blob} | {nosticker:true} | null>
 *        Camera with a frame: reads by itself, then OK. No live camera -> the phone's camera opens instead.
 *   LWBPlateScan.parse(text)          -> fields (tested in node)
 *   LWBPlateScan.match(read, skus)    -> our SKU for the sticker, or null when not sure. skus = [{id, n}]
 */
(function(root){
  'use strict';
  const DIR='vendor/tesseract-7.0.0/',MON='ABCDEFGHIJKL';
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  /* ---------- what the sticker says ---------- */
  const dig=s=>s.replace(/[OQD]/g,'0').replace(/[IL|]/g,'1').replace(/S/g,'5').replace(/B/g,'8').replace(/Z/g,'2');
  const okDate=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):null};
  // Batch 6L03MA1C1B: year 6, month L (A = January … L = December), day 03. O and 0 look the same, so the day is always digits.
  function fixBatch(b){const m=/^([0-9OISB])([A-L1])([0-9OISBZQD]{2})([A-Z0-9]{2,12})$/.exec(b||'');if(!m)return null;
    const y=dig(m[1]),mo=m[2]==='1'?'I':m[2],d=dig(m[3]);return +d>=1&&+d<=31?y+mo+d+m[4]:null}
  function madeOn(b,near){const m=/^(\d)([A-L])(\d{2})/.exec(b||'');if(!m)return null;const now=near||new Date(),dec=Math.floor(now.getFullYear()/10)*10;
    let y=dec+ +m[1];if(y>now.getFullYear()+1)y-=10;return okDate(y,MON.indexOf(m[2])+1,+m[3])}
  function parse(text,now){
    const raw=String(text||'').toUpperCase().replace(/[—–]/g,'-'),L=raw.split(/\n+/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean),r={text:raw,item:'',code:'',batch:'',bb:'',made:'',cases:'',mrp:'',plate:''};
    const long=raw.replace(/(\d) (?=\d)/g,'$1').match(/\d{18}/g)||[];r.plate=long.sort((a,b)=>long.filter(x=>x===b).length-long.filter(x=>x===a).length)[0]||'';if(/^0+$/.test(r.plate))r.plate='';
    const it=L.find(x=>/\d\s*(ML|L)[A-Z]{2,}.*\d\s?X\s?\d/.test(x))||L.find(x=>/\d\s*(ML|L)\b/.test(x)&&/[A-Z]{4}/.test(x))||'';r.item=it.replace(/^[^0-9A-Z]+|[^0-9A-Z.]+$/g,'').replace(/(\d)\. (?=\d)/g,'$1.');
    const mr=/(\d{2,3})[.,]\s?00\b/.exec(it);if(mr)r.mrp=String(+mr[1]);
    for(let i=0;i<L.length;i++){
      const six=L[i].match(/\b\d{6}\b/g)||[];
      for(const n of six){const d=okDate(2000+ +n.slice(0,2),+n.slice(2,4),+n.slice(4)),first=six.indexOf(n)===0;
        const soon=d&&+n.slice(0,2)>=20&&+n.slice(0,2)<=39;
        if(soon&&(!first||six.length===1&&/BEST|BEFORE/.test((L[i-1]||'')+L[i]))&&!r.bb)r.bb=d;else if(!r.code)r.code=n}
      // a gap inside the batch (6L03MA1 C1B) is closed
      const ln=L[i].replace(/^(.*?\b\d[A-L][O0-9]{2}[A-Z0-9]{1,5}) (?=[A-Z0-9]*[A-Z][A-Z0-9]*(?: |$))/,'$1');
      if(!r.batch)for(const w of ln.split(' ')){const c=w.replace(/[^A-Z0-9]/g,'');if(c.length>=6&&/\d/.test(c)&&/[A-Z]/.test(c)&&!/ML|BTN|PLB|CAN/.test(c)){const b=fixBatch(c);if(b){r.batch=b;
        const q=/(?:^| )(\d{2,3})$/.exec(ln.slice(ln.indexOf(w)+w.length));if(q)r.cases=String(+q[1]);break}}}
      if(!r.cases&&/CASE|QUANT/.test(L[i])){const q=/(?:^| )(\d{2,3})(?: |$)/.exec(L[i].replace(/.*QUANT\w*/,''))||/(?:^| )(\d{2,3})$/.exec(L[i+1]||'');if(q)r.cases=String(+q[1])}
    }
    r.made=madeOn(r.batch,now)||'';
    r.ok=!!(r.batch&&(r.code||r.item)&&(r.bb||r.plate));
    return r;
  }

  /* ---------- our SKU ---------- */
  const FL=[['THUMS',/THUM/],['SPRITE',/SPRIT/],['FANTA',/FANTA/],['LIMCA',/LIMCA/],['PULPY',/PULPY/],['MAAZA',/MAAZA/],['PREDATOR',/PREDATOR/],['CHARGE GOLD',/CHARGE.*GOLD/],['CHARGE LIME',/CHARGE.*LIME/],
    ['MONSTER ULTRA',/MONSTER.*ULTRA/],['MONSTER',/MONSTER/],['RIMZIM',/RIM ?ZIM/],['SALTY',/SALTY/],['TONIC WATER',/TONIC WATER/],['GIN TONIC',/GIN/],['SODA',/SODA/],['KINLEY',/KINLEY/],['DIET',/DIET/],['COKE',/COKE|COCA/]];
  const flav=s=>{const f=FL.find(x=>x[1].test(s));return f?f[0]:''};
  const ml=s=>{const m=/(\d+(?:\.\d+)?)\s*(ML|L)/.exec(s);return m?Math.round(+m[1]*(m[2]==='L'?1000:1)):0};
  const price=s=>{const m=/MRP\s*[:.]?\s*(\d+)/.exec(s)||/(\d{2,3})[.,]\s?0{1,2}\b/.exec(s)||/\b(\d{2,3})\.?$/.exec(s);return m?+m[1]:0};
  function match(read,skus){
    const s=String(read&&read.item||'').toUpperCase(),f=flav(s),v=ml(s);if(!f||!v)return null;
    const can=/CAN/.test(s),zero=/ZERO|NO SUGAR/.test(s),mrp=+(read.mrp||0)||price(s);
    let l=(skus||[]).map(k=>({k,n:String(k.n).toUpperCase()})).filter(x=>flav(x.n)===f&&ml(x.n)===v&&/\bCAN\b/.test(x.n)===can&&/ZERO/.test(x.n)===zero);
    if(mrp){const p=l.filter(x=>price(x.n)===mrp);if(p.length)l=p;else if(l.length)return null}
    return l.length===1?l[0].k:null;
  }
  const api={parse,match,fixBatch,madeOn};
  if(typeof module!=='undefined'&&module.exports){module.exports=api;return}

  /* ---------- reading ---------- */
  let W=null;
  const js=src=>new Promise((ok,bad)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>bad(Error('The sticker reader could not load. Check the internet.'));document.head.append(s)});
  function reader(){
    if(!W)W=(async()=>{if(!window.Tesseract)await js(DIR+'tesseract.min.js');const at=new URL(DIR,document.baseURI).href;
      const w=await Tesseract.createWorker('eng',1,{workerPath:at+'worker.min.js',corePath:at+'tesseract-core-simd-lstm.wasm.js',langPath:at.replace(/\/$/,''),workerBlobURL:false,gzip:true});
      await w.setParameters({tessedit_pageseg_mode:'4'});return w})().catch(e=>{W=null;throw e});
    return W;
  }
  function grey(src,sw,sh,max,crop){
    const [x,y,w,h]=crop||[0,0,sw,sh],s=Math.min(3,max/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);
    const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(src,x,y,w,h,0,0,c.width,c.height);
    const d=g.getImageData(0,0,c.width,c.height),p=d.data;for(let i=0;i<p.length;i+=4)p[i]=p[i+1]=p[i+2]=(p[i]*77+p[i+1]*150+p[i+2]*29)>>8;g.putImageData(d,0,0);return c;
  }
  const merge=(a,b)=>{if(!a)return b;const r={...a};for(const k of ['item','code','batch','bb','made','cases','mrp','plate'])if(!r[k])r[k]=b[k];r.ok=!!(r.batch&&(r.code||r.item)&&(r.bb||r.plate));return r};
  const read1=async(src,w,h,max)=>parse((await (await reader()).recognize(grey(src,w,h,max))).data.text);
  // One reading can turn 1C1B into T. A batch counts by itself only when the whole sticker is read (item, code, best
  // before, plate number) and two different sizes agree. Else the best one is shown and staff is asked to compare it.
  const SIZES=[1270,1000,1600,1150,1900];
  function voter(){
    const by=new Map(),pl=new Map();let rest=null;
    const plate=()=>([...pl].sort((a,b)=>b[1]-a[1])[0]||[''])[0];
    return {add(r,m){if(!r)return;if(r.plate)pl.set(r.plate,(pl.get(r.plate)||0)+1);if(!r.batch){rest=merge(rest,r);return}const o=by.get(r.batch)||{z:new Set(),n:0,r:null};o.n=o.z.add(m).size;o.r=merge(o.r,r);by.set(r.batch,o)},
      sure(){for(const o of by.values())if(['item','code','bb','plate'].every(k=>o.r[k])&&o.n>=2&&[...by.values()].every(x=>x===o||x.n<o.n))return {...o.r,plate:plate(),sure:true};return null},
      best(){const l=[...by.values()].sort((a,b)=>b.n-a.n||b.r.batch.length-a.r.batch.length);const r=merge(l[0]&&l[0].r,rest)||parse('');return {...r,plate:plate()}}};
  }
  const jpg=(src,w,h,crop)=>new Promise(ok=>{const [x,y,cw,ch]=crop||[0,0,w,h],s=Math.min(1,1280/Math.max(cw,ch)),c=document.createElement('canvas');c.width=Math.round(cw*s);c.height=Math.round(ch*s);c.getContext('2d').drawImage(src,x,y,cw,ch,0,0,c.width,c.height);c.toBlob(b=>ok(b),'image/jpeg',.78)});

  /* ---------- screen ---------- */
  const CSS=`.ps{position:fixed;inset:0;z-index:4900;background:#0b1523;color:#fff;display:flex;flex-direction:column;font:15px/1.4 var(--erp-font,"Segoe UI",Roboto,Arial,sans-serif);padding:0;margin:0;border:0;width:100vw;height:100dvh;max-width:none;max-height:none}
.ps *{box-sizing:border-box}.ps-h{display:flex;align-items:center;gap:10px;padding:10px 12px}.ps-h b{font-size:17px;flex:1}.ps-h button{min-width:44px;min-height:40px;border:1px solid #5b7391;border-radius:9px;background:none;color:#fff;font-size:17px;cursor:pointer}
.ps-v{position:relative;flex:1;min-height:0;overflow:hidden;background:#000;display:grid;place-items:center}.ps-v video,.ps-v img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.ps-v img{object-fit:contain}
.ps-f{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(94%,900px);aspect-ratio:3/2;max-height:90%;border:3px solid #ff6a13;border-radius:14px;box-shadow:0 0 0 2000px rgba(4,12,24,.5);pointer-events:none}.ps-f.ok{border-color:#2fbf6b}
.ps-s{padding:10px 12px 0;text-align:center;font-weight:700;min-height:34px}.ps-s small{display:block;font-weight:500;color:#c9d5e3;font-size:13px}
.ps-r{margin:8px 12px 0;background:#fff;color:#102947;border-radius:11px;padding:8px 12px;display:grid;grid-template-columns:auto 1fr;gap:2px 12px;font-size:14px}.ps-r b{font-size:15.5px;overflow-wrap:anywhere}.ps-r span{color:#54677e}
.ps-b{display:flex;gap:8px;padding:10px 12px calc(12px + env(safe-area-inset-bottom))}.ps-b button{flex:1;min-width:0;min-height:52px;border-radius:12px;border:1px solid #5b7391;background:none;color:#fff;font:inherit;font-weight:800;font-size:16px;cursor:pointer;padding:0 6px}.ps-b .go{background:#ff6a13;border-color:#ff6a13;color:#102947}.ps-b .ok{background:#13824a;border-color:#13824a}.ps [hidden]{display:none!important}`;
  const dm=d=>d?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):'—';
  function open(){
    return new Promise(done=>{
      if(!document.getElementById('psCss')){const s=document.createElement('style');s.id='psCss';s.textContent=CSS;document.head.append(s)}
      const d=document.createElement('dialog');d.className='ps';
      d.innerHTML='<div class="ps-h"><b>Scan sticker</b><button type="button" data-p="x" aria-label="Close">✕</button></div><div class="ps-v"><video playsinline muted hidden></video><img alt="Sticker" hidden><div class="ps-f"></div></div>'+
        '<div class="ps-s" role="status"></div><div class="ps-r" hidden></div><div class="ps-b"><button type="button" data-p="none">No sticker</button><button type="button" data-p="again" hidden>Scan again</button><button type="button" class="go" data-p="cam" hidden>Scan sticker</button><button type="button" class="ok" data-p="ok" hidden>OK</button></div><input type="file" accept="image/*" capture="environment" hidden>';
      document.body.append(d);d.showModal();
      const $=s=>d.querySelector(s),v=$('video'),file=$('input'),b=k=>$('[data-p="'+k+'"]');let st=null,live=true,run=0,got=null;
      const say=(t,s)=>{$('.ps-s').innerHTML=esc(t)+(s?'<small>'+esc(s)+'</small>':'')};
      const stop=()=>{run++;if(st)st.getTracks().forEach(t=>t.stop());st=null};
      const end=r=>{live=false;stop();d.close();d.remove();done(r)};
      function show(r,blob){
        got={...r,blob};$('.ps-f').classList.add('ok');const ok=!!r.batch;
        $('.ps-r').hidden=false;$('.ps-r').innerHTML=[['Item',r.item||'—'],['Batch',r.batch||'Not read'],['Best before',dm(r.bb)],['Cases',r.cases||'—']].map(x=>'<span>'+x[0]+'</span><b>'+esc(x[1])+'</b>').join('');
        say(!ok?'Batch not read':r.sure?'Sticker read':'Check the batch',!ok?'Scan again, or press OK and type the batch.':r.sure?'':'Compare it with the sticker. Wrong? Scan again, or press OK and correct it.');b('ok').hidden=false;b('again').hidden=false;b('none').hidden=true;b('cam').hidden=true;
      }
      // Where the orange frame is, in the pixels of the video (object-fit: cover).
      function crop(){const B=v.getBoundingClientRect(),F=$('.ps-f').getBoundingClientRect(),s=Math.max(B.width/v.videoWidth,B.height/v.videoHeight),ox=(v.videoWidth*s-B.width)/2,oy=(v.videoHeight*s-B.height)/2,p=.03;
        const x=(F.left-B.left+ox-F.width*p)/s,y=(F.top-B.top+oy-F.height*p)/s,w=F.width*(1+2*p)/s,h=F.height*(1+2*p)/s,X=Math.max(0,x),Y=Math.max(0,y);return [X,Y,Math.min(v.videoWidth-X,w),Math.min(v.videoHeight-Y,h)]}
      async function loop(me){
        say('Getting the reader ready…','Only the first time takes longer.');
        try{await reader()}catch(e){if(me===run)say(e.message,'You can press No sticker and type the batch.');return}
        const t0=Date.now(),votes=voter();let k=0;
        while(live&&me===run){
          say('Keep the whole sticker inside the frame',Date.now()-t0>9000?'Go closer, keep it steady, avoid shine. Or press Scan sticker.':'It reads by itself.');
          if(Date.now()-t0>9000)b('cam').hidden=false;
          if(v.videoWidth){const c=crop(),frame=document.createElement('canvas');frame.width=c[2];frame.height=c[3];frame.getContext('2d').drawImage(v,...c,0,0,c[2],c[3]);
            let r=null;try{r=await read1(frame,frame.width,frame.height,SIZES[k%5])}catch(e){}
            if(!live||me!==run)return;
            votes.add(r,SIZES[k++%5]);const sum=votes.sure();if(sum){const blob=await jpg(frame,frame.width,frame.height);v.pause();stop();if(navigator.vibrate)navigator.vibrate(80);return show(sum,blob)}
          }
          await new Promise(r=>setTimeout(r,120));
        }
      }
      async function camera(){
        got=null;$('.ps-r').hidden=true;$('.ps-f').hidden=false;$('.ps-f').classList.remove('ok');$('img').hidden=true;b('ok').hidden=true;b('again').hidden=true;b('none').hidden=false;b('cam').hidden=true;
        const me=++run;say('Opening the camera…');
        try{if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw 0;
          const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});if(!live||me!==run)return s.getTracks().forEach(t=>t.stop());
          st=s;v.srcObject=s;v.hidden=false;await v.play().catch(()=>{});loop(me)}
        catch(e){v.hidden=true;$('.ps-f').hidden=true;b('cam').hidden=false;say('Press Scan sticker','The camera opens. Keep the whole sticker in the picture.');reader().catch(()=>{})}
      }
      file.onchange=async()=>{
        const f=file.files[0];file.value='';if(!f)return;stop();const me=run,url=URL.createObjectURL(f),im=$('img');v.hidden=true;$('.ps-f').hidden=true;im.hidden=false;b('cam').hidden=true;say('Reading the sticker…','A few seconds.');
        try{await new Promise((ok,bad)=>{im.onload=ok;im.onerror=()=>bad(Error('This picture could not be opened.'));im.src=url});
          const w=im.naturalWidth,h=im.naturalHeight,votes=voter();for(const m of [1600,1100,2200,1350]){votes.add(await read1(im,w,h,m),m);if(!live||me!==run)return;if(votes.sure())break}
          show(votes.sure()||votes.best(),await jpg(im,w,h))}
        catch(e){if(live&&me===run){say(e.message||'Could not read the sticker','Scan again.');b('cam').hidden=false}}
        finally{setTimeout(()=>URL.revokeObjectURL(url),2000)}
      };
      d.addEventListener('cancel',e=>{e.preventDefault();end(null)});
      d.addEventListener('click',e=>{const k=e.target.closest('[data-p]');if(!k)return;const p=k.dataset.p;if(p==='x')end(null);else if(p==='none')end({nosticker:true});else if(p==='ok')end(got);else if(p==='again')camera();else if(p==='cam')file.click()});
      camera();
    });
  }
  root.LWBPlateScan={...api,open,reader};
})(typeof window==='undefined'?globalThis:window);
