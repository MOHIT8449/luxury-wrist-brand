/* LUXURY WRIST BRAND ERP — open a page's own edit popup on top of another page (Mohit, 17 Dec 2026).
   All Listings (listings.html) opens e.g. sku-master.html?edit=<sku>&embed=1 in a
   see-through frame: only that page's popup shows, over the listing, and it saves with the page's own code.
   LWBEmbed.on            -> true inside such a frame
   LWBEmbed.watch(sel)    -> after a popup matching sel has shown, its close (no save) tells the parent "closed"
   The parent is told "open" when the popup shows, so its "Opening..." box stays until then.
   LWBEmbed.fail(text)    -> the popup can not open: the parent closes the frame and shows the text
   LWBEmbed.saving()      -> call before a save starts (so the close is not counted as "closed")
   LWBEmbed.touched()     -> something was saved while the popup stays open: its close then tells "saved" (the list reloads)
   LWBEmbed.done(ok)      -> after the save: "saved" (ok true) or back to normal (ok false) */
(function(){
  if(window.LWBEmbed)return;
  const p=new URLSearchParams(location.search);
  let on=false;try{on=p.get("embed")==="1"&&window.parent!==window&&window.parent.location.origin===location.origin}catch(e){on=false}
  const send=(what,text)=>{try{window.parent.postMessage({lwbEmbed:what,text,page:location.pathname.split("/").pop()},location.origin)}catch(e){}};
  let busy=false,seen=false,sent=false,touch=false;
  if(on){
    document.documentElement.classList.add("lwb-embed");
    const st=document.createElement("style");
    st.textContent="html.lwb-embed,html.lwb-embed body{background:transparent!important;overflow:hidden!important}"+
      "html.lwb-embed body>*{visibility:hidden!important}"+
      "html.lwb-embed .rt-back,html.lwb-embed .mp-modal,html.lwb-embed .ph-modal,html.lwb-embed .erp-dlg-host,html.lwb-embed .erp-dlg-back,html.lwb-embed .erp-toasts,html.lwb-embed .sku-zoom,html.lwb-embed .lsc-panel,html.lwb-embed .lsc-back{visibility:visible!important}"+
      "html.lwb-embed .mp-modal{overflow:auto}";
    (document.head||document.documentElement).appendChild(st);
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!document.querySelector(".rt-back,.mp-modal:not([hidden]),.erp-dlg-back,.lsc-panel,.lsc-back"))send(touch?"saved":"closed")});
  }
  function watch(sel){
    if(!on)return;
    const shown=()=>[...document.querySelectorAll(sel)].some(x=>!x.hidden&&x.isConnected);
    const mo=new MutationObserver(()=>{
      if(shown()){if(!seen){seen=true;send("open")}return}
      if(seen&&!busy&&!sent){sent=true;mo.disconnect();send(touch?"saved":"closed")}
    });
    mo.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden"]});
  }
  window.LWBEmbed={on,param:k=>p.get(k),watch,saving(){busy=true},touched(){touch=true},done(ok){busy=false;if(on&&ok&&!sent){sent=true;send("saved")}},fail(text){if(on&&!sent){sent=true;send("failed",text)}},close(){if(on&&!sent){sent=true;send(touch?"saved":"closed")}}};
})();
