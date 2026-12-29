/* Fake Supabase client for the driver office page tests. NEVER talks to a real server.
   The test serves this file in place of vendor/supabase-js-2.119.0.js. Fixtures come from window.__FX:
     user      : {id} or null (logged out)
     tables    : {table: rows[]}   (user_profiles is answered with FX.profile)
     profile   : {role, active}
     rpc       : {name: result | {by:"param", map:{value: result}}}   result = {data, error}
   Every rpc / from call is logged in window.__CALLS so the tests can compare names, parameters and counts. */
(function(){
  const FX=window.__FX||{};
  const CALLS=window.__CALLS=[];
  const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
  function rpcResult(name,params){
    let r=(FX.rpc||{})[name];
    if(r&&r.by){r=r.map[String((params||{})[r.by])]}
    if(r===undefined)return {data:null,error:null};
    return {data:clone(r.data===undefined?null:r.data),error:r.error?{message:r.error}:null};
  }
  function query(table){
    const log={type:"from",table,chain:[]};CALLS.push(log);
    const rows=()=>table==="user_profiles"?[FX.profile||{}]:clone((FX.tables||{})[table]||[]);
    let single=false;
    const done=()=>Promise.resolve({data:single?(rows()[0]||null):rows(),error:null});
    const q=new Proxy({}, {get(_,k){
      if(k==="then")return (a,b)=>done().then(a,b);
      if(k==="single"||k==="maybeSingle")return (...a)=>{log.chain.push(k);single=true;return q};
      return (...a)=>{log.chain.push(k);return q};
    }});
    return q;
  }
  const client={
    auth:{
      getUser:async()=>({data:{user:FX.user||null},error:FX.user?null:{message:"no session"}}),
      getSession:async()=>({data:{session:FX.user?{user:FX.user,access_token:"fake",expires_at:4e9}:null},error:null}),
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
      signOut:async()=>({error:null}),refreshSession:async()=>({data:{},error:null})
    },
    from:query,
    rpc:(name,params)=>{CALLS.push({type:"rpc",name,params:clone(params)});
      const r=rpcResult(name,params);const p=Promise.resolve(r);
      // supabase-js rpc() returns a builder; the pages only await it
      return Object.assign(p,{single:()=>p,select:()=>p});},
    storage:{from:bucket=>({
      upload:async()=>({data:{},error:null}),
      createSignedUrls:async paths=>{CALLS.push({type:"storage",bucket,paths:clone(paths)});
        return {data:paths.map(p=>({path:p,signedUrl:"data:image/gif;base64,R0lGODlhAQABAAAAACw="})),error:null}},
      createSignedUrl:async p=>({data:{signedUrl:"data:image/gif;base64,R0lGODlhAQABAAAAACw="},error:null})})},
    channel:()=>{const c={on:()=>c,subscribe:()=>c,unsubscribe:()=>{}};return c},
    removeChannel:()=>{},removeAllChannels:()=>{},
    functions:{invoke:async()=>({data:null,error:null})}
  };
  window.supabase={createClient:()=>client};
})();
