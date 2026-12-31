/* LUXURY WRIST BRAND ERP: rate images and WhatsApp text for a party.
   LWBRateImage.draw({party, brand, date, lines:[{pack, category, rate}]}) -> canvas: Rate card of New PO, category wise.
   LWBRateImage.label({party, date, valid, lines:[{pack, rate, gr, land, margin, note}], own}) -> canvas of Party rate in All Listings, on a
   label size (Mohit, 31 Dec 2026), 300 dots to the inch. Every pack stays on the one label: the rows get lower when there are many.
     own = false: 3 x 5 inch, pack and rate only, made for the party.
     own = true : 4 x 6 inch, GR, landing, rate and margin, headed "Landing", with a small grey note under the pack. Never sent to the party.
   LWBRateImage.text(o) -> the party's list as WhatsApp text (rates only). */
(function(){
  if(window.LWBRateImage)return;
  const nf=v=>Number(v).toLocaleString("en-IN",{maximumFractionDigits:2});
  const f2=v=>Number(v).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const upper=v=>String(v||"").toUpperCase();
  const FT=(b,z)=>(b?"600 ":"")+z+'px "Segoe UI",Roboto,Arial,sans-serif';
  function sheet(W,H,sc){
    const cv=document.createElement("canvas");cv.width=W*sc;cv.height=H*sc;
    const g=cv.getContext("2d");g.scale(sc,sc);g.fillStyle="#fff";g.fillRect(0,0,W,H);
    const txt=(t,x,y,z,c,b,al,mw,min)=>{g.fillStyle=c;g.textAlign=al||"left";g.textBaseline="middle";let s=z;g.font=FT(b,s);while(mw&&g.measureText(t).width>mw&&s>(min||10)){s-=.5;g.font=FT(b,s)}g.fillText(t,x,y)};
    const line=(y,x)=>{g.strokeStyle="#e3e7ed";g.lineWidth=1;g.beginPath();g.moveTo(x,y-.5);g.lineTo(W-x,y-.5);g.stroke()};
    return {cv,g,txt,line};
  }
  function label(o){
    const own=!!o.own,W=own?480:360,H=own?720:600,P=14,HD=66,TH=24,FH=24,{cv,g,txt,line}=sheet(W,H,2.5);   // 120 units = 1 inch
    g.fillStyle="#122d4f";g.fillRect(0,0,W,HD);g.fillStyle="#ff6a13";g.fillRect(0,HD-3,W,3);
    txt("LUXURY WRIST BRAND",P,14,9.5,"#ff6a13",true);txt(own?"LANDING":"RATE CARD",W-P,14,9.5,"#ff6a13",true,"right");
    txt(o.party,P,33,17,"#fff",true,"left",W-2*P,7);
    txt("Rate per case   •   "+(o.valid||"As on "+o.date),P,51,10.5,"#c5cfda",false,"left",W-2*P);
    const XG=258,XL=334,XR=398,XM=W-P,hy=HD+TH/2,hd=(t,x,a)=>txt(t,x,hy,10,"#5b6675",true,a);
    g.fillStyle="#f5f6f8";g.fillRect(0,HD,W,TH);hd("PACK",P);
    if(own){hd("GR",XG,"right");hd("LANDING",XL,"right");hd("RATE",XR,"right");hd("MARGIN",XM,"right")}else hd("RATE (₹)",XM,"right");
    const h=Math.min(own?38:40,(H-HD-TH-FH)/Math.max(1,o.lines.length)),z=Math.max(own?6:7,Math.min(own?13:15,h*(own?.46:.58))),big=z+(h<22?.5:2);
    let y=HD+TH;
    o.lines.forEach(l=>{const m=y+h/2;
      if(own){
        const k=Math.max(6,Math.min(9.5,h*.3)),nw=XG-P-46;
        txt(upper(l.pack),P,l.note?m-k*.6:m,z,"#212121",true,"left",nw,6);if(l.note)txt(l.note,P,m+z*.6,k,"#8a94a3",false,"left",nw,5);
        txt(l.gr==null?"—":nf(l.gr),XG,m,z,"#5b6675",false,"right");txt(l.land==null?"—":f2(l.land),XL,m,z,"#5b6675",false,"right");
        txt(nf(l.rate),XR,m,big,"#122d4f",true,"right");
        txt(l.margin==null?"—":(l.margin>0?"+":l.margin<0?"−":"")+f2(Math.abs(l.margin)),XM,m,z+.5,l.margin==null?"#5b6675":l.margin<0?"#c62828":"#13824a",true,"right");
      }else{
        txt(upper(l.pack),P,m,z,"#212121",true,"left",W-2*P-96,6);txt("₹ "+nf(l.rate),XM,m,big,"#122d4f",true,"right");
      }
      y+=h;line(y,P);
    });
    txt(own?"For Luxury Wrist Brand only. Do not send to the party.":"Rates subject to change.  luxurywristbrand.com",W/2,H-FH/2,own?10.5:9.5,own?"#c62828":"#7b8490",own,"center");
    g.strokeStyle="#cfd6df";g.lineWidth=1;g.strokeRect(.5,.5,W-1,H-1);
    return cv;
  }
  // 18 Dec 2026 (Mohit): professional party image: header with orange line, category bands, clean rows.
  function draw(o){
    const W=560,TH=104,CH=32,rowH=44,FH=46,cats=[];o.lines.forEach(l=>{if(!cats.includes(l.category))cats.push(l.category)});
    const grp=cats.length>1||(cats.length===1&&cats[0]),{cv,g,txt,line}=sheet(W,TH+36+o.lines.length*rowH+(grp?cats.length*CH:0)+FH,2);
    g.fillStyle="#122d4f";g.fillRect(0,0,W,TH);g.fillStyle="#ff6a13";g.fillRect(0,TH-4,W,4);
    txt("LUXURY WRIST BRAND",24,24,11.5,"#ff6a13",true);txt("RATE CARD",W-24,24,11.5,"#ff6a13",true,"right");
    txt(o.party,24,54,22,"#fff",true,"left",W-48);
    txt([o.brand,"Rate per case","As on "+o.date].filter(Boolean).join("   •   "),24,80,12.5,"#b9c4d1",false,"left",W-48);
    let y=TH;g.fillStyle="#f5f6f8";g.fillRect(0,y,W,36);
    txt("PACK",24,y+18,11.5,"#6b7280",true);txt("RATE (₹)",W-24,y+18,11.5,"#6b7280",true,"right");y+=36;
    (grp?cats:[null]).forEach(c=>{
      if(grp){g.fillStyle="#fff3eb";g.fillRect(0,y,W,CH);g.fillStyle="#ff6a13";g.fillRect(0,y,4,CH);
        txt(upper(c||"Other"),24,y+CH/2,12,"#b84300",true);y+=CH}
      o.lines.filter(l=>!grp||l.category===c).forEach(l=>{
        txt(upper(l.pack),24,y+rowH/2,15.5,"#212121",false,"left",W-190);
        txt("₹ "+nf(l.rate),W-24,y+rowH/2,18,"#122d4f",true,"right");y+=rowH;line(y,24)});
    });
    txt("Rates per case, subject to change.  luxurywristbrand.com",W/2,y+FH/2,11,"#8a909a",false,"center");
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
  window.LWBRateImage={draw,label,text};
})();
