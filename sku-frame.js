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
    [/SODA/,'Kinley Soda','#0097d7'],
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
  // Area of the photo that is not white, so the product fills the space.
  function crop(img){
    const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
    try{const k=Math.min(1,300/Math.max(w,h)),cw=Math.max(1,Math.round(w*k)),ch=Math.max(1,Math.round(h*k));
      const c=document.createElement('canvas');c.width=cw;c.height=ch;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,cw,ch);g.drawImage(img,0,0,cw,ch);
      const d=g.getImageData(0,0,cw,ch).data;let x0=cw,y0=ch,x1=-1,y1=-1;
      for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const i=(y*cw+x)*4;if(d[i]<235||d[i+1]<235||d[i+2]<235){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}
      if(x1<0)return [0,0,w,h];
      const p=2;x0=Math.max(0,x0-p);y0=Math.max(0,y0-p);x1=Math.min(cw-1,x1+p);y1=Math.min(ch-1,y1+p);
      return [x0/k,y0/k,(x1-x0+1)/k,(y1-y0+1)/k];
    }catch(e){return [0,0,w,h];}
  }
  function fit(g,txt,weight,max,width){let s=max;g.font=weight+' '+s+'px Arial,Helvetica,sans-serif';
    while(s>18&&g.measureText(txt).width>width){s-=2;g.font=weight+' '+s+'px Arial,Helvetica,sans-serif';}return s;}
  async function make(img,name){
    const f=info(name),c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');
    g.fillStyle='#fff';g.fillRect(0,0,S,S);
    if(img){const [sx,sy,sw,sh]=crop(img),aw=S-BAND-56,ah=S-56,k=Math.min(aw/sw,ah/sh),dw=sw*k,dh=sh*k;
      g.imageSmoothingQuality='high';g.drawImage(img,sx,sy,sw,sh,28+(aw-dw)/2,28+(ah-dh)/2,dw,dh);}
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
