/* LUXURY WRIST BRAND ERP — one design for every SKU photo (Mohit 10 Dec 2026).
   Like the Limca packshot he sent: product on white on the left, a brand-colour band on the right
   with the brand name (turned up), and a dark box at the bottom with the size ("250 / ml").
   LWBSkuFrame.info(skuName)         -> {brand, color, dark, text, num, unit}
   LWBSkuFrame.make(img, skuName)    -> Promise<canvas> 800 x 800 (img = loaded Image / canvas / null)
   LWBSkuFrame.blob(img, skuName)    -> Promise<Blob> JPEG
   LWBSkuFrame.load(src)             -> Promise<Image> (fetch -> blob, so the canvas stays readable) */
(function(){
  const S=800,BAND=184,BOX=200;
  // Order matters: the first match wins (Diet Coke before Coke, Monster Ultra before Monster ...).
  const RULES=[
    [/CAMPA.*(COLA.*ZERO|ZERO.*COLA)/,'Campa Zero','#151515'],
    [/CAMPA.*COLA/,'Campa Cola','#c8102e'],
    [/CAMPA.*ORANGE/,'Campa Orange','#f47920'],
    [/CAMPA.*LEMON/,'Campa Lemon','#5fae36'],
    [/CAMPA.*POWER/,'Campa Power Up','#1d1d1d','#ffd200'],
    [/CAMPA.*(ENERGY|CITRUS|KICK)/,'Campa Energy','#e5b800'],
    [/CAMPA.*CRICKET/,'Campa Cricket','#0057b8'],
    [/CAMPA.*JEERA/,'Campa Jeera','#8d6e3f'],
    [/CAMPA/,'Campa','#d71920'],
    [/DIET\s*COKE/,'Diet Coke','#3b3f45'],
    [/COKE.*ZERO|ZERO.*COKE/,'Coke Zero','#151515'],
    [/THUMS\s*UP.*ZERO|ZERO.*THUMS/,'Thums Up Zero','#151515'],
    [/SPRITE.*ZERO|ZERO.*SPRITE/,'Sprite Zero','#151515'],
    [/COKE|COCA/,'Coca-Cola','#e41e2b'],
    [/THUMS\s*UP/,'Thums Up','#1c3d8f'],
    [/SPRITE/,'Sprite','#00964b'],
    [/FANTA/,'Fanta','#f47c13'],
    [/LIMCA/,'Limca','#8cc63f'],
    [/PULPY/,'Pulpy Orange','#f7941d'],
    [/MAAZA/,'Maaza','#f2a900'],
    [/SALTY\s*LEMON/,'Salty Lemon','#b3c22e'],
    [/GIN/,'Gin & Tonic','#3e6b8a'],
    [/TONIC/,'Tonic Water','#0e4c8a'],
    [/KINLEY|WATER/,'Kinley','#0a6eb4'],
    [/SODA/,'Kinley Soda','#141414'],
    [/RIMZIM/,'Rimzim','#d52b1e'],
    [/CHARGE.*LIME/,'Charged Lime','#3f9b3a'],
    [/CHARGE.*GOLD/,'Charged Gold','#b8902a'],
    [/CHARGE/,'Charged','#e53935'],
    [/PREDATOR/,'Predator','#c79100'],
    [/MONSTER\s*ULTRA/,'Monster Ultra','#5f6b77'],
    [/MONSTER/,'Monster','#1d1d1d','#8bd12e'],
    [/KHAJOOR/,'Tulsi Khajoor','#6d4c41'],
    [/TULSI/,'Tulsi','#1565c0'],
    [/SENSES/,'Senses','#6a1b9a'],
    [/MEETHA/,'Meetha Paan','#0b6e4f'],
    [/SAFFRON/,'Saffron','#b71c1c'],
    [/RAJNI|TEEN|PAN\s*MASALA|SILVER\s*PEARL/,'Rajnigandha','#0e6b3c']
  ];
  const key=s=>String(s||'').toUpperCase().replace(/\s+/g,' ').trim();
  function shade(hex,k){const n=parseInt(hex.slice(1),16);let r=n>>16,g=n>>8&255,b=n&255;
    r=Math.round(r*k);g=Math.round(g*k);b=Math.round(b*k);return '#'+[r,g,b].map(v=>Math.max(0,Math.min(255,v)).toString(16).padStart(2,'0')).join('');}
  function title(w){return w.toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase());}
  function info(name){
    const n=key(name);let brand='',color='#34495e',text='#ffffff';
    for(const r of RULES)if(r[0].test(n)){brand=r[1];color=r[2];text=r[3]||text;break;}
    if(!brand){const w=n.replace(/\bCAN\b|\bPET\b|\bMRP\b.*$|\(.*$/g,' ').replace(/\d+(\.\d+)?\s*(ML|LTR|L|GM|G|KG)\b/g,' ').split(' ').filter(x=>/^[A-Z][A-Z&-]+$/.test(x));
      brand=title(w.slice(0,2).join(' '))||'Product';}
    const m=n.match(/(\d+(?:\.\d+)?)\s*(ML|LTR|L|GM|G|KG)\b/);
    const unit=m?({ML:'ml',L:'Ltr',LTR:'Ltr',GM:'gm',G:'gm',KG:'kg'})[m[2]]:'';
    return {brand,color,dark:shade(color,.62),text,num:m?m[1]:'',unit};
  }
  // Clean copy of the photo (Mohit 10 Dec 2026):
  //  - a photo that already has a side band (an old design) loses it, so there is only ONE band;
  //  - small loose bits outside the product (stickers, badges, specks) are made white;
  //  - returns the canvas + the box of the product, so it fills the space.
  function clean(img){
    const W=img.naturalWidth||img.width,H=img.naturalHeight||img.height,k=Math.min(1,900/Math.max(W,H));
    const w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k)),c=document.createElement('canvas');c.width=w;c.height=h;
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);
    let id;try{id=g.getImageData(0,0,w,h);}catch(e){return {c,box:[0,0,w,h]};}
    const d=id.data,n=w*h,on=new Uint8Array(n);
    for(let i=0;i<n;i++){const j=i*4;on[i]=(d[j]<246||d[j+1]<246||d[j+2]<246)?1:0;}
    const white=i=>{const j=i*4;d[j]=d[j+1]=d[j+2]=255;on[i]=0;};
    // Old side band: tall solid columns from the right edge, 7% - 45% of the width.
    const col=x=>{let m=0;for(let y=0;y<h;y++)m+=on[y*w+x];return m/h;};
    // Mostly one colour (a printed band), not a product touching the edge. Returns that colour or null.
    const solid=(xa,xb)=>{const px=[];for(let y=0;y<h;y+=3)for(let x=xa;x<=xb;x+=3){const i=y*w+x;if(on[i])px.push(i*4);}
      if(px.length<50)return null;const med=o=>{const v=px.map(j=>d[j+o]).sort((a,b)=>a-b);return v[v.length>>1];},cc=[med(0),med(1),med(2)];
      return px.filter(j=>Math.abs(d[j]-cc[0])+Math.abs(d[j+1]-cc[1])+Math.abs(d[j+2]-cc[2])<70).length/px.length>=0.55?cc:null;};
    const share=(x,cc)=>{let m=0;for(let y=0;y<h;y++){const j=(y*w+x)*4;if(on[y*w+x]&&Math.abs(d[j]-cc[0])+Math.abs(d[j+1]-cc[1])+Math.abs(d[j+2]-cc[2])<70)m++;}return m/h;};
    let xr=w-1;while(xr>w*0.94&&col(xr)<0.5)xr--;
    if(col(xr)>=0.6){let xs=xr;while(xs>0&&col(xs-1)>=0.6)xs--;const cc=xr-xs+1>=w*0.03?solid(xs,xr):null;
      // The brand name / size printed on the band are white: go on left while the band colour still fills 30% of the column.
      if(cc){while(xs>0&&share(xs-1,cc)>=0.3)xs--;
        // ... and on to the white gap before the product (a band with big white text / a light panel).
        let xg=xs;while(xg>0&&col(xg-1)>=0.15)xg--;if(xr-xg+1<=w*0.45)xs=xg;
        const bw=xr-xs+1;
        if(bw>=w*0.07&&bw<=w*0.45){const cut=Math.max(0,xs-Math.round(w*0.015));for(let y=0;y<h;y++)for(let x=cut;x<w;x++)white(y*w+x);}}}
    // Parts: keep the biggest one and everything that sits inside it; loose small bits outside go white.
    const lab=new Int32Array(n).fill(-1),parts=[],st=new Int32Array(n);
    for(let i=0;i<n;i++){if(!on[i]||lab[i]>=0)continue;const id_=parts.length;let top=0,a=0,x0=w,y0=h,x1=-1,y1=-1;st[top++]=i;lab[i]=id_;
      while(top){const p=st[--top],x=p%w,y=(p-x)/w;a++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
        if(x>0&&on[p-1]&&lab[p-1]<0){lab[p-1]=id_;st[top++]=p-1;}if(x<w-1&&on[p+1]&&lab[p+1]<0){lab[p+1]=id_;st[top++]=p+1;}
        if(y>0&&on[p-w]&&lab[p-w]<0){lab[p-w]=id_;st[top++]=p-w;}if(y<h-1&&on[p+w]&&lab[p+w]<0){lab[p+w]=id_;st[top++]=p+w;}}
      parts.push({a,x0,y0,x1,y1});}
    if(!parts.length){g.putImageData(id,0,0);return {c,box:[0,0,w,h]};}
    const big=parts.reduce((m,p)=>p.a>m.a?p:m,parts[0]),mx=w*0.02,my=h*0.02;
    const inside=p=>p.x0>=big.x0-mx&&p.x1<=big.x1+mx&&p.y0>=big.y0-my&&p.y1<=big.y1+my;
    // Only bits fully BESIDE the product (left / right, like a sticker) or tiny specks go; a cap or neck above a label stays.
    const beside=p=>p.x1<big.x0-mx||p.x0>big.x1+mx;
    const drop=parts.map(p=>p!==big&&((p.a<big.a*0.12&&beside(p))||(p.a<n*0.0002&&!inside(p))));
    let bx0=w,by0=h,bx1=-1,by1=-1;
    parts.forEach((p,i)=>{if(drop[i])return;if(p.x0<bx0)bx0=p.x0;if(p.y0<by0)by0=p.y0;if(p.x1>bx1)bx1=p.x1;if(p.y1>by1)by1=p.y1;});
    if(drop.some(Boolean))for(let i=0;i<n;i++){const l=lab[i];if(l>=0&&drop[l]){white(i);
      // soft edge around a removed bit
      const x=i%w;for(const q of [i-1,i+1,i-w,i+w,i-w-1,i-w+1,i+w-1,i+w+1])if(q>=0&&q<n&&Math.abs(q%w-x)<=1&&lab[q]<0){const j=q*4;d[j]=d[j+1]=d[j+2]=255;}}}
    g.putImageData(id,0,0);
    const p=Math.round(Math.max(w,h)*0.006);bx0=Math.max(0,bx0-p);by0=Math.max(0,by0-p);bx1=Math.min(w-1,bx1+p);by1=Math.min(h-1,by1+p);
    return {c,box:[bx0,by0,bx1-bx0+1,by1-by0+1]};
  }
  function fit(g,txt,weight,max,width){let s=max;g.font=weight+' '+s+'px Arial,Helvetica,sans-serif';
    while(s>18&&g.measureText(txt).width>width){s-=2;g.font=weight+' '+s+'px Arial,Helvetica,sans-serif';}return s;}
  async function make(img,name){
    const f=info(name),c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');
    g.fillStyle='#fff';g.fillRect(0,0,S,S);
    if(img){const cl=clean(img),[sx,sy,sw,sh]=cl.box,aw=S-BAND-56,ah=S-56,k=Math.min(aw/sw,ah/sh),dw=sw*k,dh=sh*k;
      g.imageSmoothingQuality='high';g.drawImage(cl.c,sx,sy,sw,sh,28+(aw-dw)/2,28+(ah-dh)/2,dw,dh);}
    const bx=S-BAND;
    g.fillStyle=f.color;g.fillRect(bx,0,BAND,S);
    // Brand name, read from bottom to top.
    g.save();g.translate(bx+BAND/2,(S-BOX)/2);g.rotate(-Math.PI/2);g.fillStyle=f.text;g.textAlign='center';g.textBaseline='middle';
    fit(g,f.brand,'bold',104,S-BOX-60);g.fillText(f.brand,0,4);g.restore();
    // Size box at the bottom.
    g.fillStyle='#fff';g.fillRect(bx,S-BOX,BAND,BOX);g.fillStyle=f.dark;g.fillRect(bx+8,S-BOX+8,BAND-8,BOX-8);
    g.fillStyle='#fff';g.textAlign='center';g.textBaseline='alphabetic';
    const cx=bx+4+BAND/2;
    if(f.num){const ns=fit(g,f.num,'bold',92,BAND-36);g.fillText(f.num,cx,S-BOX+8+(f.unit?100:120));
      if(f.unit){fit(g,f.unit,'bold',70,BAND-40);g.fillText(f.unit,cx,S-24);}void ns;}
    return c;
  }
  function blob(img,name){return make(img,name).then(c=>new Promise((ok,bad)=>c.toBlob(b=>b?ok(b):bad(Error('Photo could not be made')),'image/jpeg',0.88)));}
  async function load(src){
    if(!src)return null;
    const r=await fetch(src,{cache:'no-store'});if(!r.ok)throw Error('Photo could not be loaded');
    const u=URL.createObjectURL(await r.blob());
    return new Promise((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>{URL.revokeObjectURL(u);bad(Error('This file is not a photo'))};i.src=u;});
  }
  window.LWBSkuFrame={info,make,blob,load};
})();
