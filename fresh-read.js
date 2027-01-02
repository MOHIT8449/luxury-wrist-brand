/* Data is always asked from the server, never taken from the copy the browser kept (Mohit, 2 Jan 2027).
   On the phone's Back button Chrome answers a page's calls from its own store without asking the server. New PO and the
   Dashboard ask for the same profile at the same address but in two shapes (list / single), so after Back the Dashboard got
   the list, read it as "account not active" and logged the salesman out: password and OTP again. Old numbers could show too.
   Load it right after vendor/supabase-js, before createClient: the client keeps the fetch it finds when it is made. */
(function(){
  if(!window.fetch||window.__lwbFreshRead)return;window.__lwbFreshRead=1;
  const f=window.fetch;
  window.fetch=function(input,init){
    const u=typeof input==="string"?input:input instanceof URL?input.href:"",m=String((init&&init.method)||"GET").toUpperCase();
    if((m==="GET"||m==="HEAD")&&/\/(rest|auth)\/v1\//.test(u)&&!(init&&init.cache))return f.call(this,input,Object.assign({},init,{cache:"no-store"}));
    return f.apply(this,arguments);
  };
})();
