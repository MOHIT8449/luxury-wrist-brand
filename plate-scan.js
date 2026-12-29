/* LUXURY WRIST BRAND ERP — scan the company sticker of a plate / pallet (plate-scan.js). Mohit, 29 Dec 2026.
 *
 * The barcode on the Coca-Cola plate sticker holds only the plate number (checked on three stickers), so the printed lines
 * are read too: find() the barcode, cut() the sticker out straight, read each value at its place (printed()), and compare with
 * the letter shapes (values()). The picture stays on the phone; no other company gets it.
 *
 *   LWBPlateScan.open({name})  -> Promise<{text, item, code, batch, bb, made, cases, mrp, plate, blob} | {nosticker:true} | null>
 *        name(read) = our own item name for the sticker, shown instead of the printed one.
 *        Camera with a frame: reads by itself, then OK. No live camera -> the phone's camera opens instead.
 *   LWBPlateScan.parse(text)          -> fields (tested in node)
 *   LWBPlateScan.match(read, skus)    -> our SKU for the sticker, or null when not sure. skus = [{id, n}]
 */
(function(root){
  'use strict';
  const DIR='vendor/sticker-reader-1/',MON='ABCDEFGHIJKL';
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  /* ---------- what the sticker says ---------- */
  const dig=s=>s.replace(/[OQD]/g,'0').replace(/[IL|]/g,'1').replace(/S/g,'5').replace(/B/g,'8').replace(/Z/g,'2');
  const okDate=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):null};
  // Batch 6L03MA1C1B: year 6, month L (A = January … L = December), day 03. O and 0 look the same, so the day is always digits.
  function fixBatch(b){const m=/^([0-9OISB])([A-L1])([0-9OISBZQD]{2})([A-Z0-9]{2,12})$/.exec(b||'');if(!m)return null;
    const y=dig(m[1]),mo=m[2]==='1'?'I':m[2],d=dig(m[3]);if(+d<1||+d>31)return null;
    // 6L26MATETA is 6L26MA1E1A: after the two plant letters it goes digit, letter, digit, letter
    const t=/^([A-Z]{2})([0-9TILO])([A-Z])([0-9TILO])([A-Z])$/.exec(m[4]),n=x=>dig(x.replace('T','1'));return y+mo+d+(t?t[1]+n(t[2])+t[3]+n(t[4])+t[5]:m[4])}
  function madeOn(b,near){const m=/^(\d)([A-L])(\d{2})/.exec(b||'');if(!m)return null;const now=near||new Date(),dec=Math.floor(now.getFullYear()/10)*10;
    let y=dec+ +m[1];if(y>now.getFullYear()+1)y-=10;return okDate(y,MON.indexOf(m[2])+1,+m[3])}
  function parse(text,now){
    const raw=String(text||'').toUpperCase().replace(/[—–]/g,'-'),L=raw.split(/\n+/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean),r={text:raw,item:'',code:'',batch:'',bb:'',made:'',cases:'',mrp:'',plate:''};
    const long=raw.replace(/(\d) (?=\d)/g,'$1').match(/\d{18}/g)||[];r.plate=long.sort((a,b)=>long.filter(x=>x===b).length-long.filter(x=>x===a).length)[0]||'';if(/^0+$|^[1-9]0{8}/.test(r.plate))r.plate='';
    const it=L.find(x=>/\d\s*(ML|L)[A-Z]{2,}.*\d\s?X\s?\d/.test(x))||L.find(x=>/\d\s*(ML|L)\b/.test(x)&&/[A-Z]{4}/.test(x))||'';r.item=it.replace(/^[^0-9A-Z]+|[^0-9A-Z.]+$/g,'').replace(/(\d)\. (?=\d)/g,'$1.');
    // specks before the size and after the price are not part of the name
    {const m=/(?:\d{1,2}[. ])?\d{1,4}\s?(?:ML|L)[A-Z].*/.exec(r.item);if(m)r.item=m[0].replace(/^(\d) (?=\d)/,'$1.').replace(/([.,]\s?00) ?[^0-9]?.{0,2}$/,'$1').replace(/^([\d.]+ ?M?L)P[A-Z0-9]{0,3} ?TN(?=\d ?X)/,'$1PLBTN')}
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
  // The reader: a small text reading model that runs on the phone itself (vendor/sticker-reader-1/README.md), about 16 MB the
  // first time, then kept on the phone. Tesseract, used before, took 1 for T and M for V (29 Dec 2026).
  const CHARS='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,-/:()&+% ';
  let W=null,ready=false,pct=0;
  const js=src=>new Promise((ok,bad)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>bad(Error('The sticker reader could not load. Check the internet.'));document.head.append(s)});
  async function file(u,part){
    let box=null;try{box=await caches.open('lwb-sticker-reader-1');const r=await box.match(u);if(r)return await r.arrayBuffer()}catch(e){}
    const r=await fetch(u).catch(()=>null);if(!r||!r.ok)throw Error('The sticker reader could not load. Check the internet.');
    const total=part.size,l=[];let n=0;const rd=r.body.getReader();for(;;){const x=await rd.read();if(x.done)break;l.push(x.value);n+=x.value.length;part.done=n;pct=Math.min(99,Math.round(100*(parts[0].done+parts[1].done)/(parts[0].size+parts[1].size)))}
    const b=await new Blob(l).arrayBuffer();if(b.byteLength!==total)throw Error('The sticker reader did not load fully. Try again.');
    try{if(box)await box.put(u,new Response(b))}catch(e){}return b;
  }
  const parts=[{size:14848852,done:0},{size:12096752,done:0}];
  function reader(){
    if(!W)W=(async()=>{const at=new URL(DIR,document.baseURI).href;if(!window.ort)await js(at+'ort.wasm.min.js');
      const [wasm,model]=await Promise.all([file(at+'ort-wasm-simd-threaded.wasm',parts[0]),file(at+'letters.onnx',parts[1])]);
      const e=ort.env.wasm;e.numThreads=1;e.proxy=true;e.wasmPaths=at;e.wasmBinary=wasm;const s=await ort.InferenceSession.create(new Uint8Array(model),{executionProviders:['wasm'],graphOptimizationLevel:'all'});ready=true;return s})().catch(e=>{W=null;throw e});
    return W;
  }
  // One printed line -> {t: text, p: how sure of the least sure letter}
  async function line(c,x,y,w,h){
    const s=await reader(),H=48,Wd=Math.max(48,Math.round(w*H/h)),d=document.createElement('canvas');d.width=Wd;d.height=H;const g=d.getContext('2d',{willReadFrequently:true});g.fillStyle='#ddd';g.fillRect(0,0,Wd,H);g.imageSmoothingQuality='high';g.drawImage(c,x,y,w,h,0,0,Wd,H);
    const p=g.getImageData(0,0,Wd,H).data,n=Wd*H,v=new Float32Array(n*3);for(let i=0;i<n;i++)v[i]=v[i+n]=v[i+2*n]=p[i*4]/127.5-1;
    const o=(await s.run({x:new ort.Tensor('float32',v,[1,3,H,Wd])})).fetch_name_0,[,T,K]=o.dims,a=o.data;let t='',q=1,was=0;
    for(let i=0;i<T;i++){let k=0;for(let j=1;j<K;j++)if(a[i*K+j]>a[i*K+k])k=j;if(k&&k!==was){t+=CHARS[k-1];q=Math.min(q,a[i*K+k])}was=k}return {t:t.trim(),p:q};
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
  /* Every sticker has the same layout, so each value has its place, counted from the middle of the barcode in barcode widths. */
  const CELL={code:[-.6,-.525,.5,.12],bb:[.04,-.525,.5,.12],batch:[-.62,-.405,.6,.115],cases:[.04,-.415,.5,.12]},WIDE=1800,BAR=WIDE/1.85;
  // The big letters of one place, one by one (the small labels above and below are left out).
  function glyphs(c,cell){
    const X=Math.round(WIDE*.57+cell[0]*BAR),Y=Math.max(0,Math.round(c.height*.63+cell[1]*BAR)),W=Math.round(cell[2]*BAR),H=Math.round(cell[3]*BAR),p=c.getContext('2d',{willReadFrequently:true}).getImageData(X,Y,W,H).data,n=W*H,g=new Float32Array(n);
    for(let i=0;i<n;i++)g[i]=p[i*4];
    const S=new Float64Array((W+1)*(H+1));for(let y=0;y<H;y++)for(let x=0,r=0;x<W;x++){r+=g[y*W+x];S[(y+1)*(W+1)+x+1]=S[y*(W+1)+x+1]+r}
    const ink=new Uint8Array(n),R=34;let lo=255,hi=0;for(let i=0;i<n;i++){if(g[i]<lo)lo=g[i];if(g[i]>hi)hi=g[i]}
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const a=Math.max(0,x-R),b=Math.min(W,x+R),t=Math.max(0,y-R),d=Math.min(H,y+R),m=(S[d*(W+1)+b]-S[t*(W+1)+b]-S[d*(W+1)+a]+S[t*(W+1)+a])/((b-a)*(d-t));if(g[y*W+x]<m-(hi-lo)*.13)ink[y*W+x]=1}
    const id=new Int32Array(n),all=[];
    for(let s=0;s<n;s++){if(!ink[s]||id[s])continue;const k=all.length+1,q=[s];id[s]=k;let x0=W,x1=0,y0=H,y1=0,m=0;
      while(q.length){const i=q.pop(),x=i%W,y=(i-x)/W;m++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;for(let v=-1;v<2;v++)for(let u=-1;u<2;u++){const a=x+u,b=y+v,j=b*W+a;if(a>=0&&b>=0&&a<W&&b<H&&ink[j]&&!id[j]){id[j]=k;q.push(j)}}}
      all.push({k,x:x0,y:y0,w:x1-x0+1,h:y1-y0+1,m})}
    const big=all.filter(o=>o.h>=36&&o.h<=66&&o.w>=5&&o.w<=70&&o.m>=60);let row=[];
    for(const t of [0,.03,-.03,.06,-.06])for(const o of big){const r=big.filter(q=>Math.abs(q.y+q.h/2-o.y-o.h/2-(q.x-o.x)*t)<(t?7:12)&&Math.abs(q.h-o.h)<11);if(r.length>row.length)row=r}
    row.sort((a,b)=>a.x-b.x);return {W,H,g,id,row,lo,hi};
  }
  // A letter as 10 x 14 grey points, at its own height, in the middle.
  function dots(G,o){
    const N=10,M=14,v=[],h=o.h,w=h*N/M,x0=o.x+o.w/2-w/2;for(let j=0;j<M;j++)for(let i=0;i<N;i++){let s=0,k=0;const xa=x0+i*w/N,xb=x0+(i+1)*w/N,ya=o.y+j*h/M,yb=o.y+(j+1)*h/M;
      for(let y=Math.floor(ya);y<yb;y++)for(let x=Math.floor(xa);x<xb;x++){k++;if(x>=0&&y>=0&&x<G.W&&y<G.H&&G.id[y*G.W+x]===o.k)s++}v.push(k?s/k:0)}return v;
  }
  // How each letter looks on the sticker (10 x 14 points, from two real stickers). SEEN = taken from a sticker; the others
  // are drawn from a common typeface, so a batch with one of them is always shown for checking.
  const LOOK={'0':'02frxwre201jxslmuyk1dxo7129sydqv80000bwpxn100002pxzg000000kzzf000000hzzf000000gzyi000000iyun100001nvlu600008vl8vn5017pv81gwslltwd001dqxxrd10','1':'00006qxd00003huzzj0000jyuvzj0000ei7lzj0000000kzk0000000kzk0000000jzk0000000izj0000000hzj0000000hzj0000000gzj0000000gyk0000000gyk0000000bug00','2':'01anvyvk600auxqpuxn32mxg329qwb2ll3001hyh0320000iyf0000005sv8000001hyk100000ewn300000avo400000dwo400001dws500002hwq600000eyyqkkkig6fwxwwxwvsc','3':'1epwxvpe20dxujgjtyg0mwb0008uu49b10001nx80000004su500003anyi10003oyzs400001dlrwk30000002kyh22000006vqlm300006wrizk2003lyh4oypijsyq403fsyytj50','4':'00001gur6000009uzva10005otyva1002jrfqva101gti5lwa00atk72lxb04rsa11kxb0lwf300jxc0yrd978qyh2zwuuuvzzwroqqpopwzsk233222kyd1000000hxc0000000eu90','5':'bxywvwwwg0gzqkjkjja0fy90000000hy80000000lza5fie400lztvzzzt80kzxkcdnyq3bpc0001kzf00000007xl00000003um7g200009yicyj1003ow72mynggrxf003gqxxqc10','6':'019muxvl6009tvnkqxo43ovc214lxdbxk10005i8jyc27a8300pyknvxwrb0szyrgejwv8rzq3000fylpzf00004uqkyc00002qsdyi00005un5tt8002jxb0fxuliowk102eqxyti30','7':'grsussvyxjfpponorxzo0111016uyf000000ezs4000001nzj1000008wv6000000jzj1000006xs5000001hzh0000006uv6000000hzk1000004tw7000000fyl0000001kv900000','8':'03hsyytk501lzyttyzo2bytb22dvybizd0000jzigzi1004oze5tymegryr40gzzzzzzf04rytorwzp3izl201avzenw50000jzmlw60001kzmezp835hvzd2ozwsvzzo205jswyrg30','9':'06muxxse104ryrjkuxe0hyl5008tu6pv70000fzgru30000aylnya0000gzqeyo401atzr2ixvoqwpwr01alpnc5to00000007xj6b10000eycdwe0007st44qwlgjuwc006lsxxqa00','A':'001fwr5000004szyi10000eyswu60001pxcmyh1009xq29xr401myf02oye05vv700ezp3gzo2006vxbqzshediwzlxzzyyxyzzvzneefffgszt5000000axj00000001o700000000a','B':'qyzyzysj30wzvttuyzp3vv9457hwzews10002mzjxt20003pziyxjdfhpzv7xzzzzzzzj0xyqmoqvzu8xt30015nznxs100009yvyt20000axyyva446bqzsyzvuuuxzxdqxyxyzxqd1','C':'01epwzyqe13lyzxuxzykhzvh859iwyuxc10001gxyo20000017zf00000000ze00000000ze00000000zi00000000zo20000005vxc00000ewgyug969ixy2kyzxwxzzl01dpvyvpf3','D':'zzzzyunc10thhhjpyzt5o000002jzwo0000000lzo00000004zo00000000so00000000no00000000oo00000000uo00000006zo0000000ozo000002lzuthhhioxzs4zzzzzwpd10','E':'ewxursrsm3iztkimllg2hzj2000000gzj1000000gzj1000000ezn3231000fzxssuqog1fzukjmkg90dzn2000000czm20000008yn20000006wp30000006wuhfhgdc34osuwyzxwd','F':'zzzzzzzzzzzuiiiiiiiizp00000000zp00000000zp00000000zp00000000zr77777777zzzzzzzzzyzscccccccczp00000000zp00000000zp00000000zp00000000zp00000000','G':'08luyzxsi3lzyqkjmvzxzt500000gzv30000000fg0000000008000000000400000000040000azzzz900006kkkki000000000x500000000zv8000004nhzzskilrzz05ktyzxsj7','H':'z00000002zz00000002zz00000002zz00000002zz00000002zz43333335zzzzzzzzzzzzggggggghzz00000002zz00000002zz00000002zz00000002zz00000002zz00000002z','I':'0002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz00000002zz0000','J':'0000hzzzz800009iiuz80000000pz80000000pz80000000pz80000000pz80000000pz80000000pz80000000pz80000000pz87qj0000rz63yx5006zw00hzxkkwze000esyyrb00','K':'r000000jzrr00000jzp1r0000lzo10r000mzp100r00mzo1000r0mzl00000snzzd00000zyhwyb0000w508xya000r000ayx700r0000ezv30r00000izs2r000000mzrr0000001qz','L':'ewc0000000hzh0000000gzi1000000ezj1000000dzj1000000dzl1000000czl2000000bym2000000axn2000000axm20000009wo20000008vq41000008uxnkjjif64lvxyzwvsd','M':'h10000004pv4000000czxd000000kwpp100004uldw90000exa3sk0001nq20jw6006wh008xj00ix7001qu33ss1000gycaxl00006usoyb00000mzyt300000cyzk0000003ota000','N':'zm0000000uzza000000usww300000uqfzn00000ur1rza0000ur05xu2000ur00ezl000ur000qza00ur0005yw30ur0000fzo0ur00000rzbsr000005yusr000000ezzr0000000qz','O':'0covyyvob0qzxojjoyzqzn300003ozp00000001q800000000700000000000000000000000000000010000000009000000007r10000001qzp300002nzpzyojjoxzo0bnvyyvna0','P':'zzzzzzxrf1znhhhilvzqzb000001rzzb000000dzzb000000bzzb000000jzzb00004gyxzzzzzzzzu8zmhhhhf910zb00000000zb00000000zb00000000zb00000000zb00000000','Q':'05luyyul509xue88euy9ws200002swz80000007zx00000000wv00000000ux00000000wz70000005zyp000000nyezo7106mze09rzzzyq900002gzc00000001vv932000005qyya','R':'zzzzzzxsh2rhhhhilvzuk0000001qzk0000000azk0000000azk0000000nzoaaaabeqzuzzzzzzzvk3m6666lzk00k00001tz90k000008zv2k000000lzmk0000002vzk0000000az','S':'0aovyzwqf1jzvkffjvzqzu200002rzzj0000005bzt20000000qzwja200002jxzzztk800019hqxzzp0000001atz000000003yn10000000yzm100000iztzvlhgktzt1eqwyzwqf1','T':'zzzzzzzzzziiijzzjiii0001zz10000001zz10000001zz10000001zz10000001zz10000001zz10000001zz10000001zz10000001zz10000001zz10000001zz10000001zz1000','U':'z00000000xz00000000xz00000000xz00000000xz00000000xz00000000xz00000000xz00000000xz00000000xz30000002zzc000000czzv500006vzhzyojjpzyg08nvzyum70','V':'a000000008p00000000nz50000004yzi000000gzzu000000tzoza00008zp8zq0000nza0sz6004yt00ezl00jzf002xy21xx2000jzdczl00005zopz600000oyyp0000008zz9000','W':'0003zz4000000ezze000000pvxp000001ynpy20000bzfgzb0000lz66zm0000wv00uw0007zk00kz700hza009zh00qx1001xq05yo0000oy4kze0000ezjyz300003zyzs000000sz','X':'za000000bzyx400004xydzr0000qzd0lzh00gzl001sy97yt10005xwvy600000dzzg000000qzzu20000izjhzl000azq10pzc04wx4003wx5rzc0000czszm000000mzs10000001t','Y':'u10000001tzj000000izuy800006yv8zu1001sz90kzj00hzl002uz87yv20007ytuy800000gzzh0000000yz00000000yz00000000yz00000000yz00000000yz00000000yz0000','Z':'zzzzzzzzzziiiiiiikzz0000000mzi000000ezo0000009yu2000005xx6000003uzb000001rzf000000kzl000000ezp1000008yv2000000wy80000000zsiiiiiiiizzzzzzzzzz'},SEEN='0123456789ABCELM';
  const flat=v=>{const m=v.reduce((a,b)=>a+b,0)/v.length,z=v.map(x=>x-m),k=Math.sqrt(z.reduce((a,b)=>a+b*b,0))||1;return z.map(x=>x/k)};
  const TPL=Object.entries(LOOK).map(([c,t])=>[c,flat([...t].map(x=>parseInt(x,36)))]);
  const DIG='0123456789',ABC='ABCDEFGHIJKLMNOPQRSTUVWXYZ',MO='ABCDEFGHIJKL';
  function letter(G,o,set){const v=flat(dots(G,o)),l=TPL.filter(t=>set.includes(t[0])).map(([c,t])=>[c,t.reduce((a,x,i)=>a+x*v[i],0)]).sort((a,b)=>b[1]-a[1]);return {c:l[0][0],s:l[0][1],d:l[0][1]-l[1][1]}}
  // Shelf life from the batch day to the best before day: 180 for Sprite, 365 for Kinley. A wrong year, month, day or date does not fit.
  const LIFE=[60,75,90,100,120,135,150,180,210,240,270,300,365,540,730],fitsLife=(made,bb)=>{if(!made||!bb)return false;const n=Math.round((Date.parse(bb)-Date.parse(made))/864e5);return LIFE.some(x=>Math.abs(x-n)<=1)};
  // Batch 6L03MA1C1B is always digit, month letter, 2 digits, 2 letters, digit, letter, digit, letter: a 1 can not become a T.
  const FORM=[DIG,MO,DIG,DIG,ABC,ABC,DIG,ABC,DIG,ABC];
  function values(c){
    const r=parse(''),num=(k,n)=>{const G=glyphs(c,CELL[k]),l=G.row;if(!n.includes(l.length))return '';const a=l.map(o=>letter(G,o,DIG));return a.every(x=>x.s>.62&&x.d>.05)?a.map(x=>x.c).join(''):''};
    r.code=num('code',[6]);r.cases=num('cases',[2,3]);if(r.cases)r.cases=String(+r.cases);const b=num('bb',[6]);if(b)r.bb=okDate(2000+ +b.slice(0,2),+b.slice(2,4),+b.slice(4))||'';
    const G=glyphs(c,CELL.batch);r.found=G.row.length;
    if(G.row.length===10){const a=G.row.map((o,i)=>letter(G,o,FORM[i])),any=G.row.map(o=>letter(G,o,DIG+ABC));
      if(a.every(x=>x.s>.55)&&+(a[2].c+a[3].c)>=1&&+(a[2].c+a[3].c)<=31){r.batch=a.map(x=>x.c).join('');r.made=madeOn(r.batch)||'';r.sharp=a.every((x,i)=>x.s>.68&&x.d>.05&&SEEN.includes(x.c)&&any[i].s-x.s<.12)}}
    return r;
  }
  /* The barcode itself (Code 128): only the plate number is in it, with a check digit, so it is right or not read at all. */
  const FIT=1.045;// find() measures a little wide; the places in CELL are counted in its widths
  const BARS='212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232233111'.slice(0,-1).match(/\d{6}/g);
  function barcode(src,f){
    const n=Math.round(Math.min(2400,Math.max(900,f.w*1.3*1.5))),h=9,c=document.createElement('canvas');c.width=n;c.height=h;const g=c.getContext('2d',{willReadFrequently:true}),s=n/(f.w*1.3);g.fillStyle='#fff';g.imageSmoothingQuality='high';
    const row=(k,turn)=>{g.setTransform(1,0,0,1,0,0);g.fillRect(0,0,n,h);g.translate(n/2,h/2);g.scale(s,s);g.rotate(-f.a+(turn?Math.PI:0));const v=k*f.w*.045;g.translate(-f.x+v*Math.sin(f.a),-f.y-v*Math.cos(f.a));g.drawImage(src,0,0);
      const p=g.getImageData(0,0,n,h).data,l=new Float32Array(n);for(let x=0;x<n;x++){let t=0;for(let y=0;y<h;y++){const i=(y*n+x)*4;t+=p[i]*.3+p[i+1]*.59+p[i+2]*.11}l[x]=t/h}return l};
    const read=l=>{
      const R=Math.round(n/28),sum=new Float64Array(n+1);for(let i=0;i<n;i++)sum[i+1]=sum[i]+l[i];const runs=[];let was=null,at=0;
      for(let x=0;x<n;x++){const a=Math.max(0,x-R),b=Math.min(n,x+R);let lo=255,hi=0;for(let i=a;i<b;i+=2){if(l[i]<lo)lo=l[i];if(l[i]>hi)hi=l[i]}const t=((sum[b]-sum[a])/(b-a)+(lo+hi)/2)/2,k=hi-lo>28&&l[x]<t;
        if(k!==was){if(was!==null){const e=l[x-1]-l[x]||1,z=Math.max(0,Math.min(1,(l[x-1]-t)/e));runs.push([was,x-1+z-at,at]);at=x-1+z}was=k}}
      const sym=i=>{const q=runs.slice(i,i+6);if(q.length<6)return null;const w=q.reduce((a,b)=>a+b[1],0),m=w/11;let best=null;BARS.forEach((b,v)=>{let e=0;for(let j=0;j<6;j++)e+=Math.abs(q[j][1]/m-b[j]);if(!best||e<best.e)best={v,e,w}});return best.e<2.6?best:null};
      for(let i=0;i<runs.length-30;i++){if(!runs[i][0])continue;const a=sym(i);if(!a||a.v<103||a.v>105)continue;const v=[a.v];let w=a.w;
        for(let j=i+6;;j+=6){const b=sym(j);if(!b||Math.abs(b.w/w-1)>.3)break;w=b.w;v.push(b.v);const t=runs.slice(j+6,j+13).map(q=>q[1]/(w/11));
          if(v.length>=4&&t.length===7&&[2,3,3,1,1,1,2].reduce((e,x,q)=>e+Math.abs(x-t[q]),0)<2.8){const d=v.slice(0,-1);if(d.reduce((s,x,q)=>s+x*(q||1),0)%103!==v[v.length-1])continue;
            let set=d[0]===105?'C':d[0]===104?'B':'A',o='';for(const x of d.slice(1)){if(set==='C'){if(x<100)o+=String(x).padStart(2,'0');else if(x===100)set='B';else if(x===101)set='A'}else if(x===99)set='C';else if(x<95)o+=String.fromCharCode(x+32)}const z=runs[j+12];return {o,a:runs[i][2],b:z[2]+z[1]}}}}
      return null};
    for(const k of [0,1,-1,2,-2])for(const t of [0,1]){const r=read(row(k,t));if(!r||!/^\d{12,20}$/.test(r.o))continue;
      // its ends give the exact middle and width, and which side is up
      const m=((r.a+r.b)/2-n/2)/s*(t?-1:1);const q={...f,x:f.x+m*Math.cos(f.a),y:f.y+m*Math.sin(f.a),w:(r.b-r.a)/s*FIT},d=middle(src,q)*q.w;return {plate:r.o,turn:!!t,f:{...q,x:q.x-d*Math.sin(f.a),y:q.y+d*Math.cos(f.a)}}}return null;
  }
  // Top and bottom of the bars, for the exact height of the barcode on the picture.
  function middle(src,f){
    const n=160,m=81,c=document.createElement('canvas');c.width=n;c.height=m;const g=c.getContext('2d',{willReadFrequently:true}),sx=n/(f.w*.9),sy=m/(f.w*.8);g.fillStyle='#fff';g.fillRect(0,0,n,m);g.imageSmoothingQuality='high';
    g.translate(n/2,m/2);g.scale(sx,sy);g.rotate(-f.a);g.translate(-f.x,-f.y);g.drawImage(src,0,0);const p=g.getImageData(0,0,n,m).data;
    const row=y=>flat(Array.from({length:n},(_,x)=>p[(y*n+x)*4+1])),mid=row(40),like=y=>row(y).reduce((a,x,i)=>a+x*mid[i],0)>.5;let a=40,b=40;while(a>0&&like(a-1))a--;while(b<m-1&&like(b+1))b++;
    return ((a+b)/2-40)/m*.8;
  }
  // Each printed value on its own line, at its place. Not the right form = once more a little higher or lower.
  const PLACE={code:[-.6,-.465,.5],bb:[.04,-.465,.5],batch:[-.62,-.348,.6],cases:[.04,-.355,.5],item:[-.74,-.592,1.45]};
  const FORMS={
    code:t=>/^\d{6}$/.test(t=t.replace(/\D/g,''))?t:'',
    bb:t=>/^\d{6}$/.test(t=t.replace(/\D/g,''))&&okDate(2000+ +t.slice(0,2),+t.slice(2,4),+t.slice(4))||'',
    batch:t=>fixBatch(t.toUpperCase().replace(/[^A-Z0-9]/g,''))||'',
    cases:t=>/^\d{2,3}$/.test(t=t.replace(/\s/g,''))&&+t>9?String(+t):'',
    item:t=>{const r=parse(t);return r.item&&/[A-Z]{4}/.test(r.item)?r.item:''}};
  async function printed(c,k,keys){
    const r=parse(''),sure={};
    for(const key of keys){const [x,y,w]=PLACE[key];let b=null;
      for(const o of [[0,.02,-.02],[.01,-.01,.03],[-.012,.02,-.03]][k%3]){const h=.088*BAR,z=await line(c,Math.max(0,WIDE*.57+x*BAR),c.height*.63+(y+o)*BAR-h/2,w*BAR,h),v=FORMS[key](z.t);if(v&&(key!=='cases'||z.p>.8)&&(!b||z.p>b.p))b={v,p:z.p};if(b&&b.p>.8)break}
      if(b){r[key]=b.v;sure[key]=b.p}}
    if(r.item)r.mrp=parse(r.item).mrp;r.made=madeOn(r.batch)||'';r.sharp=!!r.batch&&sure.batch>.8;return r;
  }
  // Counts what every look has read. sure = the batch is read clearly twice (or three times at all), twice as often as any other, and
  // fits the best before date. Else the best one is shown and staff is asked to compare it.
  function voter(){
    let own='';const by=new Map(),clear=new Map(),F={};for(const k of ['item','code','bb','cases','mrp','plate'])F[k]=new Map();
    const list=m=>[...m].sort((a,b)=>b[1]-a[1]),top=m=>(list(m)[0]||[''])[0],inc=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
    const best=()=>{const r=parse('');for(const k in F)r[k]=top(F[k]);if(r.plate&&r.code&&r.plate.includes(r.code))r.code=(list(F.code).find(x=>!r.plate.includes(x[0]))||[''])[0];if(own)r.plate=own;r.batch=top(by);r.made=madeOn(r.batch)||'';r.ok=!!(r.batch&&(r.code||r.item)&&(r.bb||r.plate));return r};
    // the barcode of another sticker: nothing of the last one is kept
    return {best,sticker(p){if(own&&own!==p){by.clear();clear.clear();for(const k in F)F[k].clear()}own=p},add(r,n){if(!r)return;for(const k in F)if(r[k])inc(F[k],r[k],n||1);if(r.batch){inc(by,r.batch,1);if(r.sharp)inc(clear,r.batch,1)}},
      sure(){const l=list(by),r=best();return l[0]&&(clear.get(l[0][0])>=2||l[0][1]>=3)&&l[0][1]>=2*(l[1]?l[1][1]:0)&&r.code&&fitsLife(r.made,r.bb)?{...r,sure:true}:null}};
  }
  // One look at a picture: the sticker is found by its barcode and cut out straight, then every value is read at its place.
  async function look(src,w,h,k,votes){
    const f=find(src,w,h);if(!f)return false;
    const b=barcode(src,f),at=b?b.f:f;if(b){look.turn=b.turn;votes.sticker(b.plate)}
    let a=at,c=cut(src,at,WIDE,look.turn),r=values(c);
    if(!b&&!r.batch&&!r.code){const c2=cut(src,f,WIDE,!look.turn),r2=values(c2);if(r2.batch||r2.code){look.turn=!look.turn;c=c2;r=r2}}
    // seen from the side the words lean differently from the bars: try a little more turn both ways
    const good=x=>(x.sharp?4:x.batch?1:0)+!!x.code+!!x.bb+!!x.cases;
    for(const t of [.045,-.045,.08,-.08]){if(good(r)>=7)break;const c2=cut(src,{...at,a:at.a+t},WIDE,look.turn),r2=values(c2);if(good(r2)>good(r)){r=r2;c=c2}}
    // no reader yet (first time, no internet): the letter shapes alone, always shown for checking
    if(!ready){r.sharp=false;r.plate=b?b.plate:'';votes.add(r);return true}
    const was=votes.best(),p=await printed(c,k,['batch','bb','code','cases'].concat(was.item?[]:['item']));p.plate=b?b.plate:'';
    // both ways of reading give the same batch = counts as two clear readings
    votes.add(p,3);if(p.sharp&&r.batch===p.batch)votes.add({...parse(''),batch:p.batch,sharp:true});
    for(const q of ['code','bb','cases'])if(!p[q]&&r[q])votes.add({...parse(''),[q]:r[q]});
    return true;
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
  function open(O){
    const our=r=>{try{return O&&O.name&&O.name(r)||''}catch(e){return ''}};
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
      const rows=(r,no)=>{$('.ps-r').hidden=false;$('.ps-r').innerHTML=[['Item',our(r)||r.item||no],['Batch',r.batch||(no==='…'?no:'Not read')],['Best before',r.bb?dm(r.bb):no],['Cases',r.cases||no],['Plate no.',r.plate||no]].map(x=>'<span>'+x[0]+'</span><b>'+esc(x[1])+'</b>').join('')};
      function show(r,blob){
        got={...r,blob};$('.ps-f').classList.add('ok');const ok=!!r.batch;
        rows(r,'—');
        say(!ok?'Batch not read':r.sure?'Sticker read':'Check the batch',!ok?'Scan again, or press OK and type the batch.':r.sure?'':'Compare it with the sticker. Wrong? Scan again, or press OK and correct it.');b('ok').hidden=false;b('again').hidden=false;b('none').hidden=true;b('cam').hidden=true;
      }
      // Where the orange frame is, in the pixels of the video (object-fit: cover).
      function crop(){const B=v.getBoundingClientRect(),F=$('.ps-f').getBoundingClientRect(),s=Math.max(B.width/v.videoWidth,B.height/v.videoHeight),ox=(v.videoWidth*s-B.width)/2,oy=(v.videoHeight*s-B.height)/2,p=.1;
        const x=(F.left-B.left+ox-F.width*p)/s,y=(F.top-B.top+oy-F.height*p)/s,w=F.width*(1+2*p)/s,h=F.height*(1+2*p)/s,X=Math.max(0,x),Y=Math.max(0,y);return [X,Y,Math.min(v.videoWidth-X,w),Math.min(v.videoHeight-Y,h)]}
      async function loop(me){
        const wait=setInterval(()=>{if(me===run&&live)say('Getting the reader ready… '+(pct?pct+'%':''),'Only the first time takes longer.')},250);
        try{await reader()}catch(e){}finally{clearInterval(wait)}if(me!==run||!live)return;
        rows(parse(''),'…');let votes=voter(),k=0,lost=0;const t0=Date.now();
        while(live&&me===run){
          const late=Date.now()-t0;say(k&&!lost?'Sticker found, reading…':'Keep the whole sticker inside the frame',late>7000?'Go closer, keep it steady, avoid shine. Or press Scan sticker to use the phone camera.':'It reads by itself.');
          if(late>7000)b('cam').hidden=false;
          if(v.videoWidth){const c=crop(),frame=document.createElement('canvas');frame.width=c[2];frame.height=c[3];frame.getContext('2d').drawImage(v,...c,0,0,c[2],c[3]);
            let seen=false;try{seen=await look(frame,frame.width,frame.height,k++,votes)}catch(e){}
            if(!live||me!==run)return;
            // another sticker may come into view: start counting again
            lost=seen?0:lost+1;if(lost===3)votes=voter();
            let sum=votes.sure();if(sum&&!sum.item&&!our(sum)&&k<6)sum=null;sum=sum||(Date.now()-t0>8000&&k>=4&&votes.best().batch&&votes.best());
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
          const w=im.naturalWidth,h=im.naturalHeight,votes=voter();for(let k=0;k<5;k++){await look(im,w,h,k,votes);if(!live||me!==run)return;const s=votes.sure();if(s&&(s.item||our(s)))break}
          show(votes.sure()||votes.best(),await jpg(im,w,h))}
        catch(e){if(live&&me===run){say(e.message||'Could not read the sticker','Scan again.');b('cam').hidden=false}}
        finally{setTimeout(()=>URL.revokeObjectURL(url),2000)}
      };
      d.addEventListener('cancel',e=>{e.preventDefault();end(null)});
      d.addEventListener('click',e=>{const k=e.target.closest('[data-p]');if(!k)return;const p=k.dataset.p;if(p==='x')end(null);else if(p==='none')end({nosticker:true});else if(p==='ok')end(got);else if(p==='again')camera();else if(p==='cam')file.click()});
      camera();
    });
  }
  root.LWBPlateScan={...api,open,reader,find,look,voter,barcode};
})(typeof window==='undefined'?globalThis:window);
