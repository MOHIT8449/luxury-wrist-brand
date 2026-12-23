/* LUXURY WRIST BRAND ERP — document scanner on the phone / computer (erp-scan.js). Mohit, 19 Dec 2026.
 *
 * Staff had to scan a bill on a scanner first and then upload it. Now: 📄 Scan in a document box
 * (erp-docs.js loads this file only when Scan is tapped).
 *   1. Take a photo of the page (phone camera) or choose one.
 *   2. The page edges are found by themselves; drag the 4 round corners if needed. ⟳ turns the page.
 *   3. Look: "Document" (clean white paper, dark text, smallest file), "Colour" or "Original".
 *   4. + Page for the next page. Save: 1 page = one JPG, 2 or more pages = one PDF.
 * No outside library and nothing leaves the phone until the record's normal upload.
 *
 *   ERPScan.open({title}) -> Promise<File|null>
 *   ERPScan.findEdges / warp / clean / pdf are exposed for the tests (tests/scan).
 * A browser can not start a printer's scanner; this is the phone-camera way.
 */
(function(){
  'use strict';
  const MAX_SRC=3000,OUT_LONG=2000,JPG_Q=0.72;
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  /* ---------- maths (no DOM, tested in node) ---------- */
  // Page corners in a small grey picture: Otsu threshold, biggest bright blob, its 4 extreme points.
  // gray: Uint8Array w*h. Returns [[x,y] x4] top-left, top-right, bottom-right, bottom-left (in w,h units) or null.
  function findEdges(gray,w,h){
    const hist=new Array(256).fill(0);for(let i=0;i<gray.length;i++)hist[gray[i]]++;
    let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
    let sB=0,wB=0,best=0,th=128;const n=gray.length;
    for(let t=0;t<256;t++){wB+=hist[t];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=t*hist[t];
      const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;th=t}}
    const lab=new Int32Array(n),stack=new Int32Array(n);let bestLab=0,bestN=0,cur=0;
    for(let s=0;s<n;s++){
      if(lab[s]||gray[s]<=th)continue;cur++;let sp=0,cnt=0;stack[sp++]=s;lab[s]=cur;
      while(sp){const p=stack[--sp];cnt++;const x=p%w,y=(p-x)/w;
        if(x>0){const q=p-1;if(!lab[q]&&gray[q]>th){lab[q]=cur;stack[sp++]=q}}
        if(x<w-1){const q=p+1;if(!lab[q]&&gray[q]>th){lab[q]=cur;stack[sp++]=q}}
        if(y>0){const q=p-w;if(!lab[q]&&gray[q]>th){lab[q]=cur;stack[sp++]=q}}
        if(y<h-1){const q=p+w;if(!lab[q]&&gray[q]>th){lab[q]=cur;stack[sp++]=q}}}
      if(cnt>bestN){bestN=cnt;bestLab=cur}
    }
    if(bestN<n*0.15)return null; // no clear page: the caller uses the full picture
    let tl=[0,0,Infinity],tr=[0,0,-Infinity],br=[0,0,-Infinity],bl=[0,0,Infinity];
    for(let p=0;p<n;p++){if(lab[p]!==bestLab)continue;const x=p%w,y=(p-x)/w,a=x+y,b=x-y;
      if(a<tl[2])tl=[x,y,a];if(a>br[2])br=[x,y,a];if(b>tr[2])tr=[x,y,b];if(b<bl[2])bl=[x,y,b]}
    const q=[tl,tr,br,bl].map(c=>[c[0],c[1]]);
    // A blob touching only one corner area (e.g. a light table) is not a page.
    const area=Math.abs(polyArea(q));return area<n*0.12?null:q;
  }
  function polyArea(q){let a=0;for(let i=0;i<4;i++){const [x1,y1]=q[i],[x2,y2]=q[(i+1)%4];a+=x1*y2-x2*y1}return a/2}
  // Homography that maps the unit square corners (0,0)(1,0)(1,1)(0,1) to quad q.
  function squareToQuad(q){
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q,dx1=x1-x2,dx2=x3-x2,dy1=y1-y2,dy2=y3-y2,sx=x0-x1+x2-x3,sy=y0-y1+y2-y3;
    let g=0,h=0;
    if(Math.abs(sx)>1e-9||Math.abs(sy)>1e-9){const d=dx1*dy2-dx2*dy1;g=(sx*dy2-dx2*sy)/d;h=(dx1*sy-sx*dy1)/d}
    return [x1-x0+g*x1,x3-x0+h*x3,x0,y1-y0+g*y1,y3-y0+h*y3,y0,g,h];
  }
  // Output size for a quad: page width / height from its sides, long side = OUT_LONG at most.
  function outSize(q,maxLong){
    const d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    let W=Math.max(d(q[0],q[1]),d(q[3],q[2])),H=Math.max(d(q[0],q[3]),d(q[1],q[2]));
    const s=Math.min(1,(maxLong||OUT_LONG)/Math.max(W,H));return [Math.max(8,Math.round(W*s)),Math.max(8,Math.round(H*s))];
  }
  // Straighten: src RGBA (sw x sh), quad in src pixels -> new RGBA W x H (bilinear).
  function warp(src,sw,sh,q,W,H){
    const m=squareToQuad(q),out=new Uint8ClampedArray(W*H*4);
    for(let y=0;y<H;y++){const v=(y+0.5)/H;
      for(let x=0;x<W;x++){const u=(x+0.5)/W,z=m[6]*u+m[7]*v+1;
        let X=(m[0]*u+m[1]*v+m[2])/z-0.5,Y=(m[3]*u+m[4]*v+m[5])/z-0.5;
        if(X<0)X=0;if(Y<0)Y=0;if(X>sw-1)X=sw-1;if(Y>sh-1)Y=sh-1;
        const x0=X|0,y0=Y|0,x1=Math.min(x0+1,sw-1),y1=Math.min(y0+1,sh-1),fx=X-x0,fy=Y-y0,o=(y*W+x)*4;
        const a=(y0*sw+x0)*4,b=(y0*sw+x1)*4,c=(y1*sw+x0)*4,e=(y1*sw+x1)*4;
        for(let k=0;k<3;k++){out[o+k]=(src[a+k]*(1-fx)+src[b+k]*fx)*(1-fy)+(src[c+k]*(1-fx)+src[e+k]*fx)*fy}
        out[o+3]=255}}
    return out;
  }
  // Look of the page. mode: 'doc' (grey, white paper), 'color' (white paper, colours kept), 'orig'.
  // Paper brightness is measured on a coarse grid (brightest point of each cell, so text does not count),
  // smoothed and divided out: shadows and grey light go, paper becomes white.
  function paper(g,W,H){
    const c=Math.max(4,Math.ceil(Math.max(W,H)/160)),bw=Math.ceil(W/c),bh=Math.ceil(H/c),m=new Float32Array(bw*bh);
    for(let y=0;y<H;y++){const by=(y/c)|0;for(let x=0;x<W;x++){const k=by*bw+((x/c)|0),v=g[y*W+x];if(v>m[k])m[k]=v}}
    const pass=(a,f)=>{const o=new Float32Array(bw*bh);for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){let r=f==='max'?0:0,n=0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=bw||Y>=bh)continue;const v=a[Y*bw+X];if(f==='max'){if(v>r)r=v}else{r+=v;n++}}
      o[y*bw+x]=f==='max'?r:r/n}return o};
    let b=pass(m,'max');b=pass(b,'avg');b=pass(b,'avg');
    const bg=new Float32Array(W*H);
    for(let y=0;y<H;y++){const fy=Math.min(bh-1,Math.max(0,(y+0.5)/c-0.5)),y0=fy|0,y1=Math.min(bh-1,y0+1),ty=fy-y0;
      for(let x=0;x<W;x++){const fx=Math.min(bw-1,Math.max(0,(x+0.5)/c-0.5)),x0=fx|0,x1=Math.min(bw-1,x0+1),tx=fx-x0;
        bg[y*W+x]=Math.max(40,(b[y0*bw+x0]*(1-tx)+b[y0*bw+x1]*tx)*(1-ty)+(b[y1*bw+x0]*(1-tx)+b[y1*bw+x1]*tx)*ty)}}
    return bg;
  }
  function clean(px,W,H,mode){
    if(mode==='orig')return px;
    const n=W*H,g=new Float32Array(n);
    for(let i=0;i<n;i++)g[i]=0.299*px[i*4]+0.587*px[i*4+1]+0.114*px[i*4+2];
    const bg=paper(g,W,H),out=new Uint8ClampedArray(n*4);
    for(let i=0;i<n;i++){const o=i*4;
      if(mode==='doc'){let v=g[i]/bg[i]*255;v=(v-95)*255/(235-95);out[o]=out[o+1]=out[o+2]=v}
      else{const k=255/bg[i];for(let c=0;c<3;c++){out[o+c]=(px[o+c]*k-20)*255/(242-20)}}
      out[o+3]=255}
    return out;
  }
  // PDF of JPEG pages. pages: [{jpg: Uint8Array, w, h}] (w,h = picture pixels). A4 width (595 pt), height by the page.
  function pdf(pages){
    const enc=new TextEncoder(),parts=[],offs=[];let len=0;
    const put=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);len+=b.length};
    const obj=(i,body)=>{offs[i]=len;put(i+' 0 obj\n');if(Array.isArray(body))body.forEach(put);else put(body);put('\nendobj\n')};
    put('%PDF-1.4\n%LWB scan\n');
    const N=pages.length,kids=pages.map((_,k)=>(3+k*3)+' 0 R').join(' ');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Kids ['+kids+'] /Count '+N+' >>');
    pages.forEach((p,k)=>{
      const pi=3+k*3,ii=pi+1,ci=pi+2,PW=595.28,PH=Math.round(PW*p.h/p.w*100)/100;
      const cs='q '+PW+' 0 0 '+PH+' 0 0 cm /Im0 Do Q';
      obj(pi,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+PW+' '+PH+'] /Resources << /XObject << /Im0 '+ii+' 0 R >> >> /Contents '+ci+' 0 R >>');
      obj(ii,['<< /Type /XObject /Subtype /Image /Width '+p.w+' /Height '+p.h+' /ColorSpace /'+(p.gray?'DeviceGray':'DeviceRGB')+' /BitsPerComponent 8 /Filter /DCTDecode /Length '+p.jpg.length+' >>\nstream\n',p.jpg,'\nendstream']);
      obj(ci,'<< /Length '+cs.length+' >>\nstream\n'+cs+'\nendstream');
    });
    const n=3+N*3,x=len;let t='xref\n0 '+n+'\n0000000000 65535 f \n';
    for(let i=1;i<n;i++)t+=String(offs[i]).padStart(10,'0')+' 00000 n \n';
    put(t+'trailer\n<< /Size '+n+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n');
    const out=new Uint8Array(len);let o=0;for(const b of parts){out.set(b,o);o+=b.length}return out;
  }

  /* ---------- screen ---------- */
  function css(){
    if(document.getElementById('erp-scan-css'))return;
    const s=document.createElement('style');s.id='erp-scan-css';
    s.textContent=`
.sc-back{position:fixed;inset:0;z-index:5200;background:#0b1220;color:#fff;display:flex;flex-direction:column;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.sc-top{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08)}
.sc-top h3{margin:0;font-size:16px;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sc-top .pg{font-size:12px;font-weight:700;background:rgba(255,255,255,.12);border-radius:999px;padding:3px 9px}
.sc-b{height:38px;padding:0 12px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:inherit;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.sc-b:disabled{opacity:.4;cursor:not-allowed}.sc-b.go{background:#235695;border-color:#235695}.sc-b.ok{background:#16a34a;border-color:#16a34a}
.sc-stage{flex:1;min-height:0;position:relative;display:grid;place-items:center;padding:12px;overflow:hidden}
.sc-stage canvas{max-width:100%;max-height:100%;touch-action:none;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.5);background:#fff}
.sc-empty{text-align:center;max-width:360px}.sc-empty .ic{font-size:54px;line-height:1}.sc-empty p{color:#a9b4c4;margin:10px 0 18px}
.sc-empty .row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}.sc-empty .sc-b{height:46px;padding:0 18px;font-size:15px}
.sc-bar{display:flex;gap:8px;align-items:center;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08);overflow-x:auto}
.sc-bar .sp{flex:1}
.sc-chips{display:flex;gap:6px}.sc-chip{height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:none;color:#cbd5e1;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.sc-chip.on{background:#fff;color:#0b1220;border-color:#fff}
.sc-strip{display:flex;gap:8px;padding:8px 12px 0;overflow-x:auto}.sc-strip:empty{display:none}
.sc-th{position:relative;flex:0 0 auto;width:46px;height:60px;border-radius:5px;overflow:hidden;border:2px solid rgba(255,255,255,.25);background:#fff}
.sc-th img{width:100%;height:100%;object-fit:cover}.sc-th b{position:absolute;left:3px;bottom:2px;font-size:10px;background:rgba(0,0,0,.6);border-radius:4px;padding:0 4px}
.sc-th button{position:absolute;top:1px;right:1px;width:18px;height:18px;border-radius:50%;border:0;background:rgba(0,0,0,.65);color:#fff;font-size:11px;line-height:18px;padding:0;cursor:pointer}
.sc-hint{font-size:12px;color:#a9b4c4;padding:0 12px 6px;text-align:center}
.sc-busy{position:absolute;inset:0;display:grid;place-items:center;background:rgba(11,18,32,.6);font-weight:700}
.sc-back [hidden]{display:none!important}
@media(max-width:560px){.sc-bar .lbl{display:none}.sc-bar{flex-wrap:wrap;row-gap:8px}.sc-chips{order:-1;width:100%;justify-content:center}}`;
    document.head.append(s);
  }
  const loadImg=file=>new Promise((ok,bad)=>{const u=URL.createObjectURL(file),i=new Image();i.onload=()=>{ok(i)};i.onerror=()=>{URL.revokeObjectURL(u);bad(Error('This photo could not be read. Choose a JPG / PNG photo.'))};i.src=u});
  const toBlob=(c,type,q)=>new Promise((ok,bad)=>c.toBlob(b=>b?ok(b):bad(Error('Page could not be made')),type,q));
  const tick=()=>new Promise(r=>setTimeout(r,30));

  function open(o={}){
    css();
    return new Promise(done=>{
      const back=document.createElement('div');back.className='sc-back';back.setAttribute('role','dialog');back.setAttribute('aria-modal','true');
      back.innerHTML='<div class="sc-top"><button type="button" class="sc-b" data-a="close" aria-label="Close">✕</button><h3>'+esc(o.title||'Scan document')+'</h3><span class="pg" hidden></span>'+
        '<button type="button" class="sc-b ok" data-a="save" hidden>✓ Save</button></div><div class="sc-stage"></div><div class="sc-strip"></div><div class="sc-hint"></div><div class="sc-bar"></div>';
      document.body.append(back);
      const $=s=>back.querySelector(s),stage=$('.sc-stage'),bar=$('.sc-bar'),hint=$('.sc-hint'),strip=$('.sc-strip');
      const cam=document.createElement('input');cam.type='file';cam.accept='image/*';cam.setAttribute('capture','environment');cam.hidden=true;
      const gal=document.createElement('input');gal.type='file';gal.accept='image/*';gal.multiple=true;gal.hidden=true;back.append(cam,gal);
      let pages=[],src=null,quad=null,mode='doc',step='empty',busy=false;
      // src = {c: canvas of the photo (≤ MAX_SRC), w, h}; quad in src pixels.

      let finish=f=>{back.remove();pages.forEach(p=>URL.revokeObjectURL(p.url));done(f||null)};
      function setTop(){const pg=$('.pg');pg.hidden=!pages.length;pg.textContent=pages.length+' page'+(pages.length>1?'s':'');
        const sv=$('[data-a="save"]');sv.hidden=!pages.length||step==='crop';sv.textContent='✓ Save'+(pages.length>1?' PDF':'');}
      function thumbs(){strip.innerHTML=pages.map((p,i)=>'<div class="sc-th"><img alt="" src="'+p.url+'"><b>'+(i+1)+'</b><button type="button" data-del="'+i+'" aria-label="Remove page '+(i+1)+'">✕</button></div>').join('')}
      function empty(){
        step='empty';src=null;quad=null;
        stage.innerHTML='<div class="sc-empty"><div class="ic">📄</div><p>'+(pages.length?'Page '+(pages.length+1)+': take a photo of the next page.':'Keep the page flat on a darker table, in good light. The edges are found by themselves.')+'</p>'+
          '<div class="row"><button type="button" class="sc-b go" data-a="cam">📷 Take photo</button><button type="button" class="sc-b" data-a="gal">🖼 Choose photo</button></div></div>';
        bar.innerHTML='';hint.textContent=pages.length?'Tap ✓ Save when all pages are done.':'';setTop();thumbs();
      }
      async function take(files){
        if(!files.length)return;busy=true;stage.insertAdjacentHTML('beforeend','<div class="sc-busy">Reading photo…</div>');await tick();
        try{
          const list=[...files];
          for(let i=0;i<list.length;i++){
            const img=await loadImg(list[i]),s=Math.min(1,MAX_SRC/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
            c.width=Math.round(img.naturalWidth*s);c.height=Math.round(img.naturalHeight*s);c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(img.src);
            src={c,w:c.width,h:c.height};quad=detect();
            // Several photos chosen at once: each is cropped by itself; the last one stays open for a check.
            if(i<list.length-1){await keep()}
          }
          crop();
        }catch(e){alert(e.message||e);empty()}finally{busy=false}
      }
      function detect(){
        const s=Math.min(1,320/Math.max(src.w,src.h)),w=Math.max(8,Math.round(src.w*s)),h=Math.max(8,Math.round(src.h*s)),c=document.createElement('canvas');
        c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(src.c,0,0,w,h);const d=g.getImageData(0,0,w,h).data,gr=new Uint8Array(w*h);
        for(let i=0;i<w*h;i++)gr[i]=(d[i*4]*299+d[i*4+1]*587+d[i*4+2]*114)/1000;
        const q=findEdges(gr,w,h);
        if(!q){const mx=src.w*0.03,my=src.h*0.03;return [[mx,my],[src.w-mx,my],[src.w-mx,src.h-my],[mx,src.h-my]]}
        return q.map(([x,y])=>[(x+0.5)/s,(y+0.5)/s]);
      }
      function rotate(){
        const c=document.createElement('canvas');c.width=src.h;c.height=src.w;const g=c.getContext('2d');g.translate(src.h,0);g.rotate(Math.PI/2);g.drawImage(src.c,0,0);
        quad=quad.map(([x,y])=>[src.h-y,x]);quad=[quad[3],quad[0],quad[1],quad[2]];src={c,w:c.width,h:c.height};
      }
      function crop(){
        step='crop';setTop();thumbs();
        const cv=document.createElement('canvas');stage.replaceChildren(cv);
        hint.textContent='Drag the round corners to the page edges.';
        bar.innerHTML='<button type="button" class="sc-b" data-a="retake">↺ <span class="lbl">Retake</span></button><button type="button" class="sc-b" data-a="rot">⟳ <span class="lbl">Turn</span></button>'+
          '<button type="button" class="sc-b" data-a="full">⬚ <span class="lbl">Full photo</span></button><span class="sp"></span><button type="button" class="sc-b go" data-a="next">Next ›</button>';
        const fit=()=>{const r=stage.getBoundingClientRect(),k=Math.min((r.width-24)/src.w,(r.height-24)/src.h,1);cv.width=Math.round(src.w*k*devicePixelRatio);cv.height=Math.round(src.h*k*devicePixelRatio);
          cv.style.width=Math.round(src.w*k)+'px';cv.style.height=Math.round(src.h*k)+'px';draw()};
        const draw=()=>{const g=cv.getContext('2d'),k=cv.width/src.w;g.drawImage(src.c,0,0,cv.width,cv.height);
          g.save();g.fillStyle='rgba(11,18,32,.55)';g.beginPath();g.rect(0,0,cv.width,cv.height);g.moveTo(quad[0][0]*k,quad[0][1]*k);
          for(let i=3;i>=0;i--)g.lineTo(quad[i][0]*k,quad[i][1]*k);g.closePath();g.fill('evenodd');
          g.strokeStyle='#235695';g.lineWidth=2.5*devicePixelRatio;g.beginPath();quad.forEach(([x,y],i)=>i?g.lineTo(x*k,y*k):g.moveTo(x*k,y*k));g.closePath();g.stroke();
          for(const [x,y] of quad){g.beginPath();g.arc(x*k,y*k,11*devicePixelRatio,0,7);g.fillStyle='rgba(255,255,255,.95)';g.fill();g.lineWidth=3*devicePixelRatio;g.stroke()}g.restore()};
        let drag=-1;
        const pt=e=>{const r=cv.getBoundingClientRect();return [(e.clientX-r.left)/r.width*src.w,(e.clientY-r.top)/r.height*src.h]};
        cv.onpointerdown=e=>{const [x,y]=pt(e),r=cv.getBoundingClientRect(),tol=34*src.w/r.width;let bi=-1,bd=Infinity;
          quad.forEach(([qx,qy],i)=>{const d=Math.hypot(qx-x,qy-y);if(d<bd){bd=d;bi=i}});if(bd<=tol*1.6){drag=bi;cv.setPointerCapture(e.pointerId);e.preventDefault()}};
        cv.onpointermove=e=>{if(drag<0)return;const [x,y]=pt(e);quad[drag]=[Math.max(0,Math.min(src.w,x)),Math.max(0,Math.min(src.h,y))];draw()};
        cv.onpointerup=cv.onpointercancel=()=>{drag=-1};
        fit();crop.fit=fit;
      }
      async function render(q,m){
        const [W,H]=outSize(q,OUT_LONG),d=src.c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,src.w,src.h).data;
        const px=clean(warp(d,src.w,src.h,q,W,H),W,H,m),c=document.createElement('canvas');c.width=W;c.height=H;
        c.getContext('2d').putImageData(new ImageData(px,W,H),0,0);return c;
      }
      async function keep(){
        const c=await render(quad,mode),blob=await toBlob(c,'image/jpeg',JPG_Q);
        pages.push({blob,w:c.width,h:c.height,gray:mode==='doc',url:URL.createObjectURL(blob)});
      }
      async function look(){
        step='look';setTop();thumbs();stage.innerHTML='<div class="sc-busy">Making the page…</div>';await tick();
        const c=await render(quad,mode);stage.replaceChildren(c);
        const fit=()=>{const r=stage.getBoundingClientRect(),k=Math.min((r.width-24)/c.width,(r.height-24)/c.height,1);c.style.width=Math.round(c.width*k)+'px';c.style.height=Math.round(c.height*k)+'px'};fit();look.fit=fit;
        hint.textContent=mode==='doc'?'Document: clean white paper, smallest file. Best for bills.':mode==='color'?'Colour: keeps stamps and colour, white paper.':'Original photo, only straightened.';
        bar.innerHTML='<button type="button" class="sc-b" data-a="back">‹ <span class="lbl">Corners</span></button><div class="sc-chips">'+
          [['doc','Document'],['color','Colour'],['orig','Original']].map(([k,l])=>'<button type="button" class="sc-chip'+(k===mode?' on':'')+'" data-mode="'+k+'">'+l+'</button>').join('')+'</div><span class="sp"></span>'+
          '<button type="button" class="sc-b" data-a="more">+ <span class="lbl">Page</span></button><button type="button" class="sc-b ok" data-a="done">✓ <span class="lbl">Save</span></button>';
      }
      async function save(){
        if(!pages.length){finish(null);return}
        const day=new Date(),stamp=day.getFullYear()+String(day.getMonth()+1).padStart(2,'0')+String(day.getDate()).padStart(2,'0')+'-'+String(day.getHours()).padStart(2,'0')+String(day.getMinutes()).padStart(2,'0');
        if(pages.length===1){const f=new File([pages[0].blob],'Scan-'+stamp+'.jpg',{type:'image/jpeg'});f.scanned=true;finish(f);return}
        const parts=await Promise.all(pages.map(async p=>({jpg:new Uint8Array(await p.blob.arrayBuffer()),w:p.w,h:p.h,gray:p.gray})));
        const f=new File([pdf(parts)],'Scan-'+stamp+'-'+pages.length+'pages.pdf',{type:'application/pdf'});f.scanned=true;finish(f);
      }
      back.addEventListener('click',async e=>{
        const b=e.target.closest('button');if(!b||busy)return;const a=b.dataset.a;
        if(b.dataset.del!=null){const i=+b.dataset.del;URL.revokeObjectURL(pages[i].url);pages.splice(i,1);setTop();thumbs();return}
        if(b.dataset.mode){mode=b.dataset.mode;await look();return}
        if(a==='close'){if(pages.length&&!confirm('Close the scanner? The '+pages.length+' scanned page(s) will not be saved.'))return;finish(null);return}
        if(a==='cam'){cam.click();return}if(a==='gal'){gal.click();return}
        if(a==='retake'){empty();return}
        if(a==='rot'){rotate();crop();return}
        if(a==='full'){quad=[[0,0],[src.w,0],[src.w,src.h],[0,src.h]];crop.fit();return}
        if(a==='next'){busy=true;try{await look()}finally{busy=false}return}
        if(a==='back'){crop();return}
        if(a==='more'||a==='done'){busy=true;try{await keep();if(a==='more')empty();else await save()}finally{busy=false}return}
        if(a==='save'){busy=true;try{if(step==='look')await keep();await save()}finally{busy=false}return}
      });
      cam.onchange=()=>{const f=[...cam.files];cam.value='';take(f)};
      gal.onchange=()=>{const f=[...gal.files];gal.value='';take(f)};
      const onResize=()=>{if(step==='crop'&&crop.fit)crop.fit();if(step==='look'&&look.fit)look.fit()};addEventListener('resize',onResize);
      const _finish=finish;finish=f=>{removeEventListener('resize',onResize);_finish(f)};
      empty();
    });
  }
  const api={open,findEdges,squareToQuad,outSize,warp,clean,pdf};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.ERPScan=api;
})();
