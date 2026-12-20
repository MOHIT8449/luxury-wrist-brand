/* LUXURY WRIST BRAND ERP — display helpers shared by the office driver pages (20 Dec 2026).
   Used by driver-collections.html and driver-returns.html only. Load it with a plain <script> (not defer)
   after erp-date.js and before the page's own script:
     <script src="driver-office-ui.js?v=20261220b"></script>
   Display only: no money math, no rounding of saved values, no role checks, no database calls.
   Each page keeps its own actions, RPC calls and role rules.
     LWBDriverUI.fmt(n)            -> "₹5,900.00"  (en-IN, always two decimals; null / text -> ₹0.00)
     LWBDriverUI.when(v)           -> "19/12/2026, 12:00 PM" (LWBDate.dt, India time); empty -> "—"
     LWBDriverUI.node(tag,text,cls)-> new element; text goes in as textContent (party / driver names are never HTML)
     LWBDriverUI.message(text,type)-> the page's #message line; type "error" / "success" / ""; empty text hides it
   If this file does not load, each page shows a reload message and does not start (see the page's first lines). */
(function(){
  "use strict";
  const money=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmt=n=>"₹"+money.format(Number(n||0));
  function when(v){return LWBDate.dt(v,"—")}
  function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n}
  function message(text,type){const m=document.getElementById("message");m.textContent=text;m.className=type||"";m.hidden=!text}
  // Search always runs over all loaded records. Build only the first screenful of cards up front.
  const batch=24;
  function cards(list,rows,makeCard){
    let at=0;
    const more=node("button",null,"refresh");
    more.type="button";
    function append(){
      const part=document.createDocumentFragment(), end=Math.min(at+batch,rows.length);
      for(;at<end;at++)part.append(makeCard(rows[at]));
      const first=part.firstElementChild;
      const keyboard=document.activeElement===more;
      list.insertBefore(part,more.parentElement===list?more:null);
      if(at<rows.length){
        more.textContent="Show more · "+at+" of "+rows.length;
        if(!more.parentElement)list.append(more);
      }else more.remove();
      if(keyboard&&first){first.tabIndex=-1;first.focus()}
    }
    more.onclick=append;
    append();
  }
  function search(input,list,render){
    let timer;
    function cancel(){
      clearTimeout(timer);
      list.removeAttribute("inert");
    }
    input.addEventListener("input",()=>{
      cancel();
      if(!input.value||list.childElementCount<batch){render();return}
      list.setAttribute("inert","");
      timer=setTimeout(()=>{cancel();render()},90);
    });
    return cancel;
  }
  window.LWBDriverUI=Object.freeze({fmt,when,node,message,cards,search});
})();
