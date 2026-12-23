/* LWB new design (v2): small SVG charts for pages (ring, day bars, top list). Pure drawing from numbers
   the page already has; no data reads, no clicks. window.LWBV2.ring / .bars / .top return HTML strings. */
(function(){
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
  const inr=n=>Math.round(+n||0).toLocaleString("en-IN");
  const lakh=n=>{n=+n||0;const a=Math.abs(n);return a>=1e7?"₹"+(n/1e7).toFixed(2)+" Cr":a>=1e5?"₹"+(n/1e5).toFixed(2)+" L":"₹"+inr(n)};
  // Ring: p = 0..100 (or null), big text in the middle.
  function ring(p,big,small,tone){
    const v=p==null?0:Math.max(0,Math.min(100,p)),L=2*Math.PI*52,c=tone||(p==null?"#8e9fb4":p>=100?"#0f7a43":p>=60?"#ff6a13":"#c4231d");
    return '<div class="v2-ring"><svg viewBox="0 0 120 120" width="132" height="132" aria-hidden="true"><circle cx="60" cy="60" r="52" fill="none" stroke="#eef0f2" stroke-width="12"/>'+
      (v?'<circle cx="60" cy="60" r="52" fill="none" stroke="'+c+'" stroke-width="12" stroke-linecap="round" stroke-dasharray="'+(v/100*L).toFixed(1)+' '+L.toFixed(1)+'" transform="rotate(-90 60 60)"/>':"")+'</svg>'+
      '<div class="v2-ring-c"><b>'+esc(big)+'</b><small>'+esc(small||"")+'</small></div></div>';
  }
  // Day bars: items = [[label, value, highlight?]]
  function bars(items,fmt){
    const mx=Math.max(1,...items.map(x=>+x[1]||0));fmt=fmt||lakh;
    return '<div class="v2-bars">'+items.map(x=>'<div class="v2-bar'+(x[2]?" on":"")+'" title="'+esc(x[0]+": "+fmt(x[1]))+'"><i style="height:'+Math.max(2,(+x[1]||0)/mx*100).toFixed(1)+'%"></i><span>'+esc(x[0])+'</span></div>').join("")+'</div>';
  }
  // Top list with bars: items = [[name, value, sub]]
  function top(items,fmt){
    const mx=Math.max(1,...items.map(x=>+x[1]||0));fmt=fmt||lakh;
    return '<div class="v2-top">'+items.map((x,i)=>'<div class="v2-top-r"><div class="v2-top-l"><span>'+esc(x[0])+'</span><b>'+esc(fmt(x[1]))+(x[2]?' <small>'+esc(x[2])+'</small>':"")+'</b></div><div class="v2-top-b"><i style="width:'+((+x[1]||0)/mx*100).toFixed(1)+'%;background:'+(["#1a4170","#ff6a13","#235695","#0f7a43","#a85f00"][i%5])+'"></i></div></div>').join("")+'</div>';
  }
  // Donut: items = [[label, value, colour]]; legend beside it.
  function donut(items,center,sub,fmt){
    const tot=items.reduce((a,x)=>a+(+x[1]||0),0),L=2*Math.PI*48;let at=0;fmt=fmt||inr;
    const arcs=tot?items.filter(x=>+x[1]>0).map(x=>{const len=(+x[1])/tot*L,c='<circle cx="60" cy="60" r="48" fill="none" stroke="'+x[2]+'" stroke-width="16" stroke-dasharray="'+len.toFixed(1)+' '+(L-len).toFixed(1)+'" stroke-dashoffset="'+(-at).toFixed(1)+'" transform="rotate(-90 60 60)"/>';at+=len;return c}).join(""):"";
    return '<div class="v2-donut"><div class="v2-ring"><svg viewBox="0 0 120 120" width="132" height="132" aria-hidden="true"><circle cx="60" cy="60" r="48" fill="none" stroke="#eef0f2" stroke-width="16"/>'+arcs+'</svg><div class="v2-ring-c"><b>'+esc(center)+'</b><small>'+esc(sub||"")+'</small></div></div>'+
      '<ul class="v2-leg">'+items.map(x=>'<li><i style="background:'+x[2]+'"></i><span>'+esc(x[0])+'</span><b>'+esc(fmt(x[1]))+'</b></li>').join("")+'</ul></div>';
  }
  window.LWBV2={ring,bars,top,donut,lakh,inr,esc};
})();
