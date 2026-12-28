// Dashboard strip for the head of all sales (Mohit, 28 Dec 2026): parties still to answer today -> sales-head.html.
// Asks the database who is logged in (lwb_payment_head_me), so the other Sales Heads see nothing. The flag puts the page in the menu from the next page.
window.LWBHeadSales=(()=>{
  const KEY="lwbHeadSales";
  async function mount(box,db,uid){
    try{
      const w=await db.rpc("lwb_payment_head_me");if(w.error)return;
      if(w.data!=="HEAD"){localStorage.removeItem(KEY);box.hidden=true;return}
      localStorage.setItem(KEY,uid);
      const r=await db.rpc("lwb_payment_head_board");if(r.error||!r.data)return;
      const s=r.data.sum,n=Number(s.todo)||0,sent=r.data.report&&!r.data.report.by_itself;
      box.innerHTML='<a href="sales-head.html" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 12px;padding:12px 14px;border:1px solid '+(n?"#e3a08f":"#b9dcc6")+
        ';border-radius:12px;background:#fff;color:#142841;text-decoration:none"><span style="min-width:0"><b style="display:block;font-size:15px">My responsibility: payment follow-up</b><span style="color:#58708b;font-size:13px">₹'+
        (Number(s.due)/1e5).toFixed(2)+" L due from "+Number(s.parties)+" parties"+(sent?" · Report sent":" · Report due by 8 PM")+'</span></span><b style="flex:none;font-size:14px;padding:6px 12px;border-radius:14px;background:'+
        (n?"#fde4e1;color:#961c12":"#dcf3e4;color:#11643c")+'">'+(n?n+" to answer":"All answered")+"</b></a>";
      box.hidden=false;
    }catch(e){}
  }
  return {mount};
})();
