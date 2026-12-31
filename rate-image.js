/* LUXURY WRIST BRAND ERP: rate images and WhatsApp text for a party. One drawing for the Rate card (New PO) and Party rate (All Listings).
   LWBRateImage.draw({party, brand, date, valid, lines:[{pack, category, rate, gr, land, margin, note}], own}) -> canvas
     own = false: pack and rate only, made for the party.
     own = true : GR, landing, rate and margin, headed "Landing" (Mohit, 31 Dec 2026). Never sent to the party.
   LWBRateImage.text(o) -> the party's list as WhatsApp text (rates only). */
(function(){
  if(window.LWBRateImage)return;
  const nf=v=>Number(v).toLocaleString("en-IN",{maximumFractionDigits:2});
  const f2=v=>Number(v).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const upper=v=>String(v||"").toUpperCase();
  function draw(o){
    const own=!!o.own,sc=2,W=own?680:560,TH=104,CH=32,rowH=44,FH=46,FT=(b,z)=>(b?"600 ":"")+z+'px "Segoe UI",Roboto,Arial,sans-serif';
    const cats=[];o.lines.forEach(l=>{if(!cats.includes(l.category))cats.push(l.category)});
    const grp=cats.length>1||(cats.length===1&&cats[0]);
    const H=TH+36+o.lines.length*rowH+(grp?cats.length*CH:0)+FH;
    const cv=document.createElement("canvas");cv.width=W*sc;cv.height=H*sc;
    const g=cv.getContext("2d");g.scale(sc,sc);g.fillStyle="#fff";g.fillRect(0,0,W,H);
    const txt=(t,x,y,z,c,b,al,mw)=>{g.fillStyle=c;g.textAlign=al||"left";g.textBaseline="middle";let s=z;g.font=FT(b,s);while(mw&&g.measureText(t).width>mw&&s>10){s--;g.font=FT(b,s)}g.fillText(t,x,y)};
    g.fillStyle="#122d4f";g.fillRect(0,0,W,TH);
    g.fillStyle="#ff6a13";g.fillRect(0,TH-4,W,4);
    txt("LUXURY WRIST BRAND",24,24,11.5,"#ff6a13",true);
    txt(own?"LANDING":"RATE CARD",W-24,24,11.5,"#ff6a13",true,"right");
    txt(o.party,24,54,22,"#fff",true,"left",W-48);
    txt([o.brand,"Rate per case",o.valid||"As on "+o.date].filter(Boolean).join("   •   "),24,80,12.5,"#b9c4d1",false,"left",W-48);
    const XG=W-346,XL=W-240,XR=W-134;   // right edges of GR, Landing and Rate in the owner's image
    let y=TH;g.fillStyle="#f5f6f8";g.fillRect(0,y,W,36);
    txt("PACK",24,y+18,11.5,"#6b7280",true);
    if(own){txt("GR (₹)",XG,y+18,11.5,"#6b7280",true,"right");txt("LANDING (₹)",XL,y+18,11.5,"#6b7280",true,"right");txt("RATE (₹)",XR,y+18,11.5,"#6b7280",true,"right");txt("MARGIN (₹)",W-24,y+18,11.5,"#6b7280",true,"right")}
    else txt("RATE (₹)",W-24,y+18,11.5,"#6b7280",true,"right");
    y+=36;
    const line1=yy=>{g.strokeStyle="#eceef2";g.lineWidth=1;g.beginPath();g.moveTo(24,yy-.5);g.lineTo(W-24,yy-.5);g.stroke()};
    (grp?cats:[null]).forEach(c=>{
      if(grp){g.fillStyle="#fff3eb";g.fillRect(0,y,W,CH);g.fillStyle="#ff6a13";g.fillRect(0,y,4,CH);
        txt(upper(c||"Other"),24,y+CH/2,12,"#b84300",true);y+=CH}
      o.lines.filter(l=>!grp||l.category===c).forEach(l=>{
        const m=y+rowH/2;
        if(own){
          txt(upper(l.pack),24,l.note?m-7:m,15.5,"#212121",false,"left",W-436);if(l.note)txt(l.note,24,m+11,11,"#13824a",true,"left",W-436);
          txt(l.gr==null?"—":nf(l.gr),XG,m,15,"#5b6675",false,"right");
          txt(l.land==null?"—":f2(l.land),XL,m,15,"#5b6675",false,"right");txt(nf(l.rate),XR,m,17,"#122d4f",true,"right");
          txt(l.margin==null?"—":(l.margin>0?"+":l.margin<0?"−":"")+f2(Math.abs(l.margin)),W-24,m,17,l.margin==null?"#5b6675":l.margin<0?"#c62828":"#13824a",true,"right");
        }else{
          txt(upper(l.pack),24,m,15.5,"#212121",false,"left",W-190);
          txt("₹ "+nf(l.rate),W-24,m,18,"#122d4f",true,"right");
        }
        y+=rowH;line1(y);
      });
    });
    txt(own?"For Luxury Wrist Brand only. Do not send to the party.":"Rates per case, subject to change.  luxurywristbrand.com",W/2,y+FH/2,own?12:11,own?"#c62828":"#8a909a",own,"center");
    return cv;
  }
  // Party, brand and date, then category blocks of "PACK - ₹rate". Never landing or margin.
  function text(o){
    const out=["*"+o.party+"*",[o.brand,"Rate per case",o.valid||o.date].filter(Boolean).join(" · ")],cats=o.lines.some(x=>x.category);
    let cat=null;
    o.lines.forEach(l=>{
      if(cats&&l.category!==cat){cat=l.category;out.push("","*"+(cat||"OTHER")+"*")}
      else if(!cats&&cat===null){cat="";out.push("")}
      out.push(upper(l.pack)+" - ₹"+nf(l.rate));
    });
    out.push("","- Luxury Wrist Brand");
    return out.join("\n");
  }
  window.LWBRateImage={draw,text};
})();
