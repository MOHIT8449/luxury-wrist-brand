/* LUXURY WRIST BRAND ERP — display helpers shared by the office driver pages (20 Dec 2026).
   Used by driver-collections.html and driver-returns.html only. Load it with a plain <script> (not defer)
   after erp-date.js and before the page's own script:
     <script src="driver-office-ui.js?v=20261220a"></script>
   Display only: no money math, no rounding of saved values, no role checks, no database calls.
   Each page keeps its own actions, RPC calls and role rules.
     LWBDriverUI.fmt(n)            -> "₹5,900.00"  (en-IN, always two decimals; null / text -> ₹0.00)
     LWBDriverUI.when(v)           -> "19/12/2026, 12:00 PM" (LWBDate.dt, India time); empty -> "—"
     LWBDriverUI.node(tag,text,cls)-> new element; text goes in as textContent (party / driver names are never HTML)
     LWBDriverUI.message(text,type)-> the page's #message line; type "error" / "success" / ""; empty text hides it
   If this file does not load, each page shows a reload message and does not start (see the page's first lines). */
(function(){
  "use strict";
  const fmt=n=>"₹"+Number(n||0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  function when(v){return LWBDate.dt(v,"—")}
  function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n}
  function message(text,type){const m=document.getElementById("message");m.textContent=text;m.className=type||"";m.hidden=!text}
  window.LWBDriverUI=Object.freeze({fmt,when,node,message});
})();
