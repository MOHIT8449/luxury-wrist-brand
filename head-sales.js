// Dashboard, head of all sales only (Mohit, 28 Dec 2026): 4 icons Outstanding, Sales, Vehicle, Driver -> sales-head.html?p=...
// Asks the database who is logged in (lwb_payment_head_me), so the other Sales Heads see nothing. The flag puts the page in the menu from the next page.
window.LWBHeadSales=(()=>{
  const KEY="lwbHeadSales",big=n=>(n=Number(n)||0)>=1e5?"₹"+(n/1e5).toFixed(2)+" L":"₹"+Math.round(n).toLocaleString("en-IN"),t=kg=>((Number(kg)||0)/1000).toFixed(1)+" T";
  const ICON={outstanding:["#b3261e",'<path d="M6 4h12M6 9h12M6 4c8 0 8 9 0 9l9 7"/>'],sales:["#11643c",'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'],
    vehicle:["#235695",'<path d="M2 6h12v11H2zM14 10h4l4 4v3h-8z"/><circle cx="6.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>'],driver:["#c2570c",'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.5-7 8-7s8 2 8 7"/>']};
  const CSS="#headSales{margin:0 0 12px}#headSales .hs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}#headSales a{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid #dde5f0;border-radius:14px;background:#fff;color:#142841;text-decoration:none;min-width:0}"+
    "#headSales i{flex:none;display:grid;place-items:center;width:46px;height:46px;border-radius:13px;color:#fff}#headSales svg{width:24px;height:24px}#headSales em{display:block;font-style:normal;font-weight:700;font-size:14px}#headSales b{display:block;font-size:18px}#headSales small{display:block;font-size:12.5px;color:#58708b}#headSales small.r{color:#a32020;font-weight:700}"+
    "@media(max-width:860px){#headSales .hs{grid-template-columns:repeat(2,minmax(0,1fr))}}";
  async function mount(box,db,uid){
    try{
      const w=await db.rpc("lwb_payment_head_me");if(w.error)return;
      if(w.data!=="HEAD"){localStorage.removeItem(KEY);box.hidden=true;return}
      localStorage.setItem(KEY,uid);
      const r=await db.rpc("lwb_payment_head_home");if(r.error||!r.data||!r.data.sum)return;
      const s=r.data.sum,a=r.data.sales||{},m=r.data.move||{},idle=m.own-m.own_worked;
      const V=[["outstanding","Outstanding",big(s.due),s.todo?s.todo+" to answer":s.parties+" parties",s.todo],["sales","Sales",big(a.amount),a.orders+" orders today",0],
        ["vehicle","Vehicle",t(m.load_kg)+" loaded",idle?idle+" of "+m.own+" not used":"All "+m.own+" used",idle],["driver","Driver",m.drivers_worked+" of "+m.drivers+" worked",m.absent?m.absent+" absent":"None absent",m.absent]];
      box.innerHTML="<style>"+CSS+'</style><div class="hs">'+V.map(([k,n,b,x,red])=>'<a href="sales-head.html?p='+k+'"><i style="background:'+ICON[k][0]+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+ICON[k][1]+"</svg></i><span><em>"+n+"</em><b>"+b+'</b><small class="'+(red?"r":"")+'">'+x+"</small></span></a>").join("")+"</div>";
      box.hidden=false;
    }catch(e){}
  }
  return {mount};
})();
