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
    const long=raw.replace(/(\d) (?=\d)/g,'$1').match(/\d{18}/g)||[];r.plate=long.sort((a,b)=>long.filter(x=>x===b).length-long.filter(x=>x===a).length)[0]||'';if(/^0+$|^[1-9]0{8}/.test(r.plate))r.plate='';
    const it=L.find(x=>/\d\s*(ML|L)[A-Z]{2,}.*\d\s?X\s?\d/.test(x))||L.find(x=>/\d\s*(ML|L)\b/.test(x)&&/[A-Z]{4}/.test(x))||'';r.item=it.replace(/^[^0-9A-Z]+|[^0-9A-Z.]+$/g,'').replace(/(\d)\. (?=\d)/g,'$1.');
    // specks before the size and after the price are not part of the name
    {const m=/(?:\d{1,2}[. ])?\d{1,4}\s?(?:ML|L)[A-Z].*/.exec(r.item);if(m)r.item=m[0].replace(/^(\d) (?=\d)/,'$1.').replace(/([.,]\s?00) .{1,3}$/,'$1')}
    const mr=/(\d{2,3})[.,]\s?00\b/.exec(it);if(mr)r.mrp=String(+mr[1]);
    for(let i=0;i<L.length;i++){
      const six=!/0{5}/.test(L[i])&&L[i].match(/\b\d{6}\b/g)||[];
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
  const FL=[['THUMS',/THUM/],['SPRITE',/SPR?IT/],['FANTA',/FANTA/],['LIMCA',/LIMCA/],['PULPY',/PULPY/],['MAAZA',/MAAZA/],['PREDATOR',/PREDATOR/],['CHARGE GOLD',/CHARGE.*GOLD/],['CHARGE LIME',/CHARGE.*LIME/],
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
  // Older phones and tablets have no fast (SIMD) arithmetic: they get the plain reader.
  const simd=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))}catch(e){return false}};
  const js=src=>new Promise((ok,bad)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>bad(Error('The sticker reader could not load. Check the internet.'));document.head.append(s)});
  function reader(){
    if(!W)W=(async()=>{if(!window.Tesseract)await js(DIR+'tesseract.min.js');const at=new URL(DIR,document.baseURI).href;
      const w=await Tesseract.createWorker('eng',1,{workerPath:at+'worker.min.js',corePath:at+(simd()?'tesseract-core-simd-lstm.wasm.js':'tesseract-core-lstm.wasm.js'),langPath:at.replace(/\/$/,''),workerBlobURL:false,gzip:true});
      await w.setParameters({tessedit_pageseg_mode:'4'});return w})().catch(e=>{W=null;throw e});
    return W;
  }
  // Find the barcode of the sticker in the picture: its bars tell how far the sticker is turned and how big it is, so the
  // sticker is cut out straight and at one size before the words are read. A sticker held 3-4 degrees off was not read (29 Dec 2026).
  // Returns {x, y, w, a}: middle and width of the barcode in picture pixels, a = turn in radians. null = no barcode seen.
  function locate(g,W,H){
    const C=8,cw=Math.floor(W/C),ch=Math.floor(H/C),n=cw*ch,xx=new Float32Array(n),yy=new Float32Array(n),xy=new Float32Array(n);
    for(let y=1;y<ch*C-1;y++)for(let x=1;x<cw*C-1;x++){const i=y*W+x,a=g[i+1]-g[i-1],b=g[i+W]-g[i-W],k=(y>>3)*cw+(x>>3);xx[k]+=a*a;yy[k]+=b*b;xy[k]+=a*b}
    const E=new Float32Array(n),T=new Float32Array(n),K=new Float32Array(n);let top=0;
    for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){let a=0,b=0,c=0;for(let j=Math.max(0,y-1);j<=Math.min(ch-1,y+1);j++)for(let i=Math.max(0,x-1);i<=Math.min(cw-1,x+1);i++){const k=j*cw+i;a+=xx[k];b+=yy[k];c+=xy[k]}
      const k=y*cw+x;E[k]=a+b;K[k]=Math.hypot(a-b,2*c)/(a+b+1);T[k]=.5*Math.atan2(2*c,a-b);if(K[k]>.75&&E[k]>top)top=E[k]}
    const seen=new Uint8Array(n),near=(a,b)=>{let d=Math.abs(a-b)%Math.PI;return Math.min(d,Math.PI-d)<.2},parts=[];
    const at=(x,y)=>{x=Math.round(x);y=Math.round(y);return x<0||y<0||x>=W||y>=H?-1:g[y*W+x]};
    for(let s=0;s<n;s++){if(seen[s]||K[s]<.75||E[s]<top*.12)continue;const st=[s],m=[];seen[s]=1;
      while(st.length){const k=st.pop();m.push(k);const x=k%cw,y=(k-x)/cw;for(const [i,j] of [[1,0],[-1,0],[0,1],[0,-1]]){const X=x+i,Y=y+j,q=Y*cw+X;if(X<0||Y<0||X>=cw||Y>=ch||seen[q]||K[q]<.75||E[q]<top*.12||!near(T[q],T[k]))continue;seen[q]=1;st.push(q)}}
      if(m.length>=12)parts.push(m)}
    let best=null;
    for(const m of parts.sort((a,b)=>b.length-a.length).slice(0,8)){
      let c2=0,s2=0,mx=0,my=0;for(const k of m){c2+=E[k]*Math.cos(2*T[k]);s2+=E[k]*Math.sin(2*T[k]);mx+=(k%cw+.5)*C;my+=(Math.floor(k/cw)+.5)*C}
      const a=.5*Math.atan2(s2,c2),ca=Math.cos(a),sa=Math.sin(a);mx/=m.length;my/=m.length;
      const u=[],v=[];for(const k of m){const x=(k%cw+.5)*C-mx,y=(Math.floor(k/cw)+.5)*C-my;u.push(x*ca+y*sa);v.push(-x*sa+y*ca)}
      u.sort((p,q)=>p-q);v.sort((p,q)=>p-q);const pc=(l,f)=>l[Math.round((l.length-1)*f)],u0=pc(u,.03)-C,u1=pc(u,.97)+C,vm=(pc(v,.05)+pc(v,.95))/2,vh=pc(v,.95)-pc(v,.05);if(u1-u0<W*.1||u1-u0<vh*1.3)continue;
      const rows=[-.25,0,.25].map(f=>{const r=[];for(let t=u0;t<=u1;t++)r.push(at(mx+t*ca-(vm+f*vh)*sa,my+t*sa+(vm+f*vh)*ca));return r});
      const cor=(p,q)=>{const n=p.length,a=p.reduce((s,x)=>s+x,0)/n,b=q.reduce((s,x)=>s+x,0)/n;let c=0,d=0,e=0;for(let i=0;i<n;i++){c+=(p[i]-a)*(q[i]-b);d+=(p[i]-a)**2;e+=(q[i]-b)**2}return {c:c/Math.sqrt(d*e+1),sd:Math.sqrt(d/n)}};
      const z=cor(rows[0],rows[1]),y=cor(rows[1],rows[2]);let turns=0;{const r=rows[1],w=12;let was=0;for(let i=0;i<r.length;i++){let s=0,k=0;for(let j=Math.max(0,i-w);j<=Math.min(r.length-1,i+w);j++){s+=r[j];k++}const q=r[i]-s/k,now=q>z.sd*.25?1:q<-z.sd*.25?-1:was;if(now&&was&&now!==was)turns++;if(now)was=now}}
      const score=Math.max(0,(z.c+y.c)/2)*z.sd*Math.min(turns,50);if(turns>=20&&(!best||score>best.score))best={score,x:mx+((u0+u1)/2)*ca-vm*sa,y:my+((u0+u1)/2)*sa+vm*ca,w:u1-u0,a};
    }
    return best;
  }
  function find(src,w,h){
    const s=Math.min(1,900/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);
    const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(src,0,0,c.width,c.height);const p=x.getImageData(0,0,c.width,c.height).data,g=new Float32Array(c.width*c.height);
    for(let i=0,j=0;j<g.length;i+=4,j++)g[j]=(p[i]*77+p[i+1]*150+p[i+2]*29)/256;
    const f=locate(g,c.width,c.height);return f?{x:f.x/s,y:f.y/s,w:f.w/s,a:f.a}:null;
  }
  // The sticker alone, straight. Around the barcode: words above it, left edge further out than the right one.
  function cut(src,f,width,turn){
    const s=width/(f.w*1.85),c=document.createElement('canvas');c.width=width;c.height=Math.round(width*.66);const g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='#ddd';g.fillRect(0,0,c.width,c.height);
    g.imageSmoothingQuality='high';g.translate(c.width*.57,c.height*.63);g.scale(s,s);g.rotate(-f.a+(turn?Math.PI:0));g.translate(-f.x,-f.y);g.drawImage(src,0,0);
    g.setTransform(1,0,0,1,0,0);return grey(c,c.width,c.height,Math.max(c.width,c.height));
  }
  function grey(src,sw,sh,max,crop){
    const [x,y,w,h]=crop||[0,0,sw,sh],s=Math.min(3,max/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);
    const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(src,x,y,w,h,0,0,c.width,c.height);
    const d=g.getImageData(0,0,c.width,c.height),p=d.data;const n=new Uint32Array(256);for(let i=0;i<p.length;i+=4)n[p[i]=(p[i]*77+p[i+1]*150+p[i+2]*29)>>8]++;
    // a dark picture is made as clear as a bright one
    let lo=0,hi=255;for(let k=0;lo<255&&(k+=n[lo])<p.length/400;)lo++;for(let k=0;hi>lo&&(k+=n[hi])<p.length/400;)hi--;const f=255/Math.max(40,hi-lo);
    for(let i=0;i<p.length;i+=4)p[i]=p[i+1]=p[i+2]=Math.max(0,Math.min(255,(p[i]-lo)*f));g.putImageData(d,0,0);return c;
  }
  const words=async(c,set)=>{const w=await reader();if(w.set!==set){await w.setParameters(set?{tessedit_pageseg_mode:'6',tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'}:{tessedit_pageseg_mode:'4',tessedit_char_whitelist:''});w.set=set}return (await w.recognize(c)).data.text};
  // The batch line alone, read a second time in capitals and digits only.
  async function batchLine(c,k){
    const W=c.width,X=W*.22,Y=W*.17,w=W*.4,h=W*.085,s=k*1800/W,d=document.createElement('canvas');d.width=Math.round(w*s)+40;d.height=Math.round(h*s)+40;const g=d.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,d.width,d.height);g.imageSmoothingQuality='high';g.drawImage(c,X,Y,w,h,20,20,w*s,h*s);
    return parse((await words(d,true)).replace(/ /g,'')).batch;
  }
  // One reading can turn 1C1B into T. A batch counts by itself only when item, code and best before or plate number are read
  // too and three readings agree, twice as many as any other. Else the best one is shown and staff is asked to compare it.
  const SIZES=[1400,1200,1300,1000],OLD=[1270,1600,1000,1900],ZOOM=[.7,.55,.85];
  function voter(){
    const by=new Map(),F={};for(const k of ['item','code','bb','cases','mrp','plate'])F[k]=new Map();
    const list=m=>[...m].sort((a,b)=>b[1]-a[1]),top=m=>(list(m)[0]||[''])[0];
    const best=()=>{const r=parse('');for(const k in F)r[k]=top(F[k]);if(r.plate&&r.plate.includes(r.code))r.code=(list(F.code).find(x=>!r.plate.includes(x[0]))||[''])[0];r.batch=top(by);r.made=madeOn(r.batch)||'';r.ok=!!(r.batch&&(r.code||r.item)&&(r.bb||r.plate));return r};
    return {best,add(r){if(!r)return;for(const k in F)if(r[k])F[k].set(r[k],(F[k].get(r[k])||0)+1);if(r.batch)by.set(r.batch,(by.get(r.batch)||0)+1)},
      sure(){const l=list(by),r=best();return l[0]&&l[0][1]>=3&&l[0][1]>=2*(l[1]?l[1][1]:0)&&r.item&&r.code&&(r.bb||r.plate)?{...r,sure:true}:null}};
  }
  // One look at a picture: the sticker is found by its barcode, cut out straight and read; no barcode seen = the whole picture is read.
  async function look(src,w,h,k,votes){
    const f=find(src,w,h);if(!f){votes.add(parse(await words(grey(src,w,h,OLD[k%4]),false)));return false}
    let c=cut(src,f,SIZES[k%4],look.turn),r=parse(await words(c,false));
    // upside down: nothing is read, so the next look turns it
    if(!r.item&&!r.code&&!r.batch&&!r.bb){look.turn=!look.turn;return true}
    votes.add(r);const b=await batchLine(c,ZOOM[k%3]);if(b)votes.add({...parse(''),batch:b,made:madeOn(b)||''});return true;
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
      const rows=(r,no)=>{$('.ps-r').hidden=false;$('.ps-r').innerHTML=[['Item',r.item||no],['Batch',r.batch||(no==='…'?no:'Not read')],['Best before',r.bb?dm(r.bb):no],['Cases',r.cases||no]].map(x=>'<span>'+x[0]+'</span><b>'+esc(x[1])+'</b>').join('')};
      function show(r,blob){
        got={...r,blob};$('.ps-f').classList.add('ok');const ok=!!r.batch;
        rows(r,'—');
        say(!ok?'Batch not read':r.sure?'Sticker read':'Check the batch',!ok?'Scan again, or press OK and type the batch.':r.sure?'':'Compare it with the sticker. Wrong? Scan again, or press OK and correct it.');b('ok').hidden=false;b('again').hidden=false;b('none').hidden=true;b('cam').hidden=true;
      }
      // Where the orange frame is, in the pixels of the video (object-fit: cover).
      function crop(){const B=v.getBoundingClientRect(),F=$('.ps-f').getBoundingClientRect(),s=Math.max(B.width/v.videoWidth,B.height/v.videoHeight),ox=(v.videoWidth*s-B.width)/2,oy=(v.videoHeight*s-B.height)/2,p=.1;
        const x=(F.left-B.left+ox-F.width*p)/s,y=(F.top-B.top+oy-F.height*p)/s,w=F.width*(1+2*p)/s,h=F.height*(1+2*p)/s,X=Math.max(0,x),Y=Math.max(0,y);return [X,Y,Math.min(v.videoWidth-X,w),Math.min(v.videoHeight-Y,h)]}
      async function loop(me){
        say('Getting the reader ready…','Only the first time takes longer.');
        try{await reader()}catch(e){if(me===run)say(e.message,'You can press No sticker and type the batch.');return}
        rows(parse(''),'…');let votes=voter(),k=0,lost=0;const t0=Date.now();
        while(live&&me===run){
          const late=Date.now()-t0;say(k&&!lost?'Sticker found, reading…':'Keep the whole sticker inside the frame',late>7000?'Go closer, keep it steady, avoid shine. Or press Scan sticker to use the phone camera.':'It reads by itself.');
          if(late>7000)b('cam').hidden=false;
          if(v.videoWidth){const c=crop(),frame=document.createElement('canvas');frame.width=c[2];frame.height=c[3];frame.getContext('2d').drawImage(v,...c,0,0,c[2],c[3]);
            let seen=false;try{seen=await look(frame,frame.width,frame.height,k++,votes)}catch(e){}
            if(!live||me!==run)return;
            // another sticker may come into view: start counting again
            lost=seen?0:lost+1;if(lost===3)votes=voter();
            const sum=votes.sure()||(Date.now()-t0>8000&&k>=4&&votes.best().batch&&votes.best());
            if(sum){const blob=await jpg(frame,frame.width,frame.height);v.pause();stop();if(navigator.vibrate)navigator.vibrate(80);return show(sum,blob)}
            const now=votes.best();if(now.item||now.code||now.batch)rows(now,'…');
          }
          await new Promise(r=>setTimeout(r,120));
        }
      }
      async function camera(){
        got=null;$('.ps-r').hidden=true;$('.ps-f').hidden=false;$('.ps-f').classList.remove('ok');$('img').hidden=true;b('ok').hidden=true;b('again').hidden=true;b('none').hidden=false;b('cam').hidden=true;
        const me=++run;say('Opening the camera…');
        try{if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw 0;
          const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});if(!live||me!==run)return s.getTracks().forEach(t=>t.stop());
          st=s;const tr=s.getVideoTracks()[0];if(tr&&tr.applyConstraints)tr.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});v.srcObject=s;v.hidden=false;await v.play().catch(()=>{});loop(me)}
        catch(e){v.hidden=true;$('.ps-f').hidden=true;b('cam').hidden=false;say('Press Scan sticker','The camera opens. Keep the whole sticker in the picture.');reader().catch(()=>{})}
      }
      file.onchange=async()=>{
        const f=file.files[0];file.value='';if(!f)return;stop();const me=run,url=URL.createObjectURL(f),im=$('img');v.hidden=true;$('.ps-f').hidden=true;im.hidden=false;b('cam').hidden=true;say('Reading the sticker…','A few seconds.');
        try{await new Promise((ok,bad)=>{im.onload=ok;im.onerror=()=>bad(Error('This picture could not be opened.'));im.src=url});
          const w=im.naturalWidth,h=im.naturalHeight,votes=voter();for(let k=0;k<5;k++){await look(im,w,h,k,votes);if(!live||me!==run)return;if(votes.sure())break}
          show(votes.sure()||votes.best(),await jpg(im,w,h))}
        catch(e){if(live&&me===run){say(e.message||'Could not read the sticker','Scan again.');b('cam').hidden=false}}
        finally{setTimeout(()=>URL.revokeObjectURL(url),2000)}
      };
      d.addEventListener('cancel',e=>{e.preventDefault();end(null)});
      d.addEventListener('click',e=>{const k=e.target.closest('[data-p]');if(!k)return;const p=k.dataset.p;if(p==='x')end(null);else if(p==='none')end({nosticker:true});else if(p==='ok')end(got);else if(p==='again')camera();else if(p==='cam')file.click()});
      camera();
    });
  }
  root.LWBPlateScan={...api,open,reader,find,look,voter};
})(typeof window==='undefined'?globalThis:window);
