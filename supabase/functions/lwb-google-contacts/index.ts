// Dial Book -> Gmail (Google Contacts) auto sync (Mohit, 28 Nov 2026). lwb_gmail_sync_setup.sql.
// Actions (POST JSON):
//   start      Admin JWT          -> {url} Google consent page (redirect back to dial-book.html)
//   callback   Admin JWT + code   -> saves the Google login, then syncs
//   sync       Admin JWT or x-lwb-gsync-secret (nightly cron)
//   disconnect Admin JWT          -> forgets the Google login (contacts already in Gmail stay)
//   start {extra:true} / callback    another Gmail of Admin, only for the duplicate cleaner (lwb_gmail_dedupe_setup.sql)
//   remove_account {email}           forget an extra Gmail
//   dedupe_scan                      every number saved 2+ times in all connected Gmail -> plan (nothing changes)
//   dedupe_apply {run_id, picks}     delete the other copies (Admin pressed "Haan, saaf karo")
//   move_scan / move_apply {run_id}  copy the other Gmail's contacts into the main Gmail once (label "Doosre Gmail se")
//   upper_scan / upper_apply {run_id} every name in the main Gmail in CAPITAL letters (numbers untouched)
//   gmail_list                       main Gmail contacts that are not ERP contacts (Dial Book tab "📇 Gmail")
//   (lwb_gsync_set_team RPC)         make an added Gmail a Team Gmail: every sync pushes the Dial Book contacts
//                                    there too (own sync list lwb_gsync_map2) and puts back once what the
//                                    cleaner took out of it (lwb_gsync_team_setup.sql)
//   adopt {rn}                       after one was saved in the ERP: sync, then delete the old Gmail copy (only when
//                                    every number on it is now an ERP number, so nothing is lost)
// Only contacts in the label "LWB ERP" are created / changed / deleted. Refresh token never leaves the server.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { makePlan, actions, movePlan, upperPlan, restorePlan, mob, mask } from './plan.js';

const ORIGINS=['https://luxurywristbrand.com','https://www.luxurywristbrand.com'];
const REDIRECT='https://luxurywristbrand.com/dial-book.html';
const GROUP='LWB ERP';
const SCOPE='https://www.googleapis.com/auth/contacts https://www.googleapis.com/auth/userinfo.email';
const P='https://people.googleapis.com/v1/';
const db=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});

function headers(origin){return {'Access-Control-Allow-Origin':ORIGINS.includes(origin)?origin:ORIGINS[0],'Access-Control-Allow-Headers':'authorization,apikey,x-client-info,content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};}
function sameSecret(a,b){if(!a||!b||a.length!==b.length)return false;let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function cfg(){const r=await db.from('lwb_gsync_config').select('*').eq('id',1).single();if(r.error||!r.data)throw Error('Gmail sync is not set up (lwb_gmail_sync_setup.sql)');return r.data;}
async function setCfg(v){const r=await db.from('lwb_gsync_config').update({...v,updated_at:new Date().toISOString()}).eq('id',1);if(r.error)throw Error('Cannot save Gmail sync settings');}

async function token(c,extra){
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({client_id:c.client_id,client_secret:c.client_secret,refresh_token:extra?extra.refresh_token:c.refresh_token,grant_type:'refresh_token'})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){if(j.error==='invalid_grant'){
      if(extra){await db.from('lwb_gsync_accounts').delete().eq('email',extra.email);throw Error(extra.email+': Google login expired or was removed. Add this Gmail again.');}
      await setCfg({refresh_token:null});throw Error('Google login expired or was removed. Press Connect Gmail again.');}
    throw Error('Google token error: '+(j.error_description||j.error||r.status));}
  return j.access_token;
}
// People API call with retry on 429 / 5xx (Google asks for sequential writes for one account).
async function g(at,method,path,body){
  for(let i=0;i<5;i++){
    const r=await fetch(P+path,{method,headers:{Authorization:'Bearer '+at,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    if(r.status===429||r.status>=500){await sleep(1500*(i+1)*(i+1));continue;}
    const t=await r.text();const j=t?JSON.parse(t):{};
    if(!r.ok){const e=Error('Google '+r.status+': '+(j.error?.message||t).slice(0,200));e.status=r.status;throw e;}
    return j;
  }
  throw Error('Google is busy, try again later');
}
function person(x,grp){
  const nums=(x.numbers||[]).map((n,i)=>({value:'+91'+n.mobile,type:i===0?'mobile':'other'}));
  const nm=String(x.name||'').toUpperCase();
  return {names:[{unstructuredName:nm,givenName:nm}],phoneNumbers:nums,...(x.email?{emailAddresses:[{value:x.email,type:'work'}]}:{}),
    biographies:x.sub?[{value:'LWB ERP · '+x.sub,contentType:'TEXT_PLAIN'}]:[{value:'LWB ERP',contentType:'TEXT_PLAIN'}],
    memberships:[{contactGroupMembership:{contactGroupResourceName:grp}}]};
}
async function groupOf(at,c){
  if(c.group_rn){try{await g(at,'GET',c.group_rn+'?maxMembers=0');return c.group_rn;}catch(e){if(e.status!==404)throw e;}}
  let page='';
  do{const j=await g(at,'GET','contactGroups?pageSize=200'+(page?'&pageToken='+page:''));
    const f=(j.contactGroups||[]).find(x=>x.groupType==='USER_CONTACT_GROUP'&&x.name===GROUP);
    if(f){await setCfg({group_rn:f.resourceName});return f.resourceName;}page=j.nextPageToken||'';}while(page);
  const n=await g(at,'POST','contactGroups',{contactGroup:{name:GROUP}});await setCfg({group_rn:n.resourceName});return n.resourceName;
}
async function delMany(at,rns){
  for(let i=0;i<rns.length;i+=200){const part=rns.slice(i,i+200);
    try{await g(at,'POST','people:batchDeleteContacts',{resourceNames:part});}
    catch(e){ // one contact deleted by hand in Gmail fails the batch: delete one by one, missing ones are fine
      for(const rn of part){try{await g(at,'DELETE',rn+':deleteContact');}catch(x){if(x.status!==404&&x.status!==400)throw x;}}}
  }
}
async function sync(c,by){
  const until=c.running_until?Date.parse(c.running_until):0;
  if(until>Date.now())return {status:'running'};
  await setCfg({running_until:new Date(Date.now()+4*60e3).toISOString()});
  const out={by,at:new Date().toISOString(),added:0,updated:0,removed:0,total:0};
  try{
    const at=await token(c),grp=await groupOf(at,c);
    const list=await db.rpc('lwb_gsync_contacts');if(list.error)throw Error(list.error.message);
    const m=await db.from('lwb_gsync_map').select('*');if(m.error)throw Error('Cannot read sync list');
    Object.assign(out,await pushAll(at,grp,list.data||[],m.data||[],
      async keys=>{const d=await db.from('lwb_gsync_map').delete().in('key',keys);if(d.error)throw Error('Cannot update sync list');},
      async rows=>{const u=await db.from('lwb_gsync_map').upsert(rows,{onConflict:'key'});if(u.error)throw Error('Cannot save sync list');}));
    try{out.team=await syncTeam(c,list.data||[]);}catch(e){out.team={ok:false,error:String(e.message||e).slice(0,200)};}
    out.ok=true;
  }catch(e){out.ok=false;out.error=String(e.message||e).slice(0,300);}
  await setCfg({last_sync_at:new Date().toISOString(),last_result:out,running_until:null});
  if(out.team?.more)await setCfg({dirty_at:new Date(Date.now()+1000).toISOString()}); // finish in the next 10-minute check
  return out;
}
// Same Dial Book list -> one Gmail. have: [{key,resource_name,hash}]
async function pushAll(at,grp,data,haveRows,delKeys,save){
  const want=new Map(data.map(x=>[x.key,x])),have=new Map(haveRows.map(x=>[x.key,x]));
  const gone=[...have.values()].filter(x=>!want.has(x.key));
  const changed=[...want.values()].filter(x=>have.has(x.key)&&have.get(x.key).hash!==x.hash);
  const fresh=[...want.values()].filter(x=>!have.has(x.key));
  // removed + changed: delete in Gmail (changed ones are created again below with the new name / numbers)
  const del=gone.concat(changed.map(x=>have.get(x.key)));
  if(del.length){await delMany(at,del.map(x=>x.resource_name));await delKeys(del.map(x=>x.key));}
  const make=changed.concat(fresh);
  for(let i=0;i<make.length;i+=200){const part=make.slice(i,i+200);
    const j=await g(at,'POST','people:batchCreateContacts',{contacts:part.map(x=>({contactPerson:person(x,grp)})),readMask:'names'});
    const made=(j.createdPeople||[]).map((r,k)=>({key:part[k].key,resource_name:r.person?.resourceName,hash:part[k].hash,synced_at:new Date().toISOString()})).filter(r=>r.resource_name);
    if(made.length)await save(made);
    if(i+200<make.length)await sleep(1200);
  }
  return {total:want.size,added:fresh.length,updated:changed.length,removed:gone.length};
}

// ---- Team Gmail (Mohit, 30 Nov 2026) ----
async function teamGroup(at,a){
  if(a.group_rn){try{await g(at,'GET',a.group_rn+'?maxMembers=0');return a.group_rn;}catch(e){if(e.status!==404)throw e;}}
  let page='',rn='';
  do{const j=await g(at,'GET','contactGroups?pageSize=200'+(page?'&pageToken='+page:''));
    const f=(j.contactGroups||[]).find(x=>x.groupType==='USER_CONTACT_GROUP'&&x.name===GROUP);if(f){rn=f.resourceName;break;}page=j.nextPageToken||'';}while(page);
  if(!rn)rn=(await g(at,'POST','contactGroups',{contactGroup:{name:GROUP}})).resourceName;
  await db.from('lwb_gsync_accounts').update({group_rn:rn}).eq('email',a.email);return rn;
}
async function syncTeam(c,data){
  const ts=await db.from('lwb_gsync_accounts').select('*').eq('mirror',true).order('connected_at');
  if(ts.error||!ts.data?.length)return null;
  const res=[];let more=false;
  for(const a of ts.data){
    const r={email:a.email,at:new Date().toISOString()};
    try{
      const at=await token(c,a),grp=await teamGroup(at,a);
      const m=await db.from('lwb_gsync_map2').select('key,resource_name,hash').eq('email',a.email);if(m.error)throw Error('Cannot read Team sync list');
      Object.assign(r,await pushAll(at,grp,data,m.data||[],
        async keys=>{const d=await db.from('lwb_gsync_map2').delete().eq('email',a.email).in('key',keys);if(d.error)throw Error('Cannot update Team sync list');},
        async rows=>{const u=await db.from('lwb_gsync_map2').upsert(rows.map(x=>({...x,email:a.email})),{onConflict:'email,key'});if(u.error)throw Error('Cannot save Team sync list');}));
      if(!a.restore_done_at){const x=await restoreTeam(at,a,data);r.restore=x;if(x.left)more=true;}
      r.ok=true;
    }catch(e){r.ok=false;r.error=String(e.message||e).slice(0,200);}
    const keep=a.team_result?.restore&&!r.restore?{restore:a.team_result.restore}:{};
    await db.from('lwb_gsync_accounts').update({team_result:{...keep,...r},...(r.restore&&!r.restore.left&&!r.restore.errors?.length?{restore_done_at:new Date().toISOString()}:{})}).eq('email',a.email);
    res.push({email:a.email,ok:r.ok,added:r.added,removed:r.removed,updated:r.updated,restore:r.restore,error:r.error});
  }
  return {ok:res.every(x=>x.ok),list:res,more};
}
// Put back once what the duplicate cleaner took out of this Gmail (not ERP numbers, not numbers it has now).
async function restoreTeam(at,a,data){
  const t0=Date.now(),out={put_back:0,made:0,left:0,errors:[]};
  const rs=await db.from('lwb_gdedupe_runs').select('plan').not('applied_at','is',null).order('id');if(rs.error)throw Error('Cannot read cleaner history');
  const runs=(rs.data||[]).map(x=>x.plan).filter(p=>p&&!p.kind&&(p.accounts||[]).includes(a.email));
  if(!runs.length)return out;
  const erp=new Set();for(const x of data)for(const n of x.numbers||[])erp.add(n.mobile);
  const cur=(await listAll(at,'names,phoneNumbers')).map(p=>({rn:p.resourceName,etag:p.etag,name:(p.names||[])[0]?.displayName||'',
    phones:(p.phoneNumbers||[]).map(x=>x.value||x.canonicalForm||'').filter(Boolean),raw:p.phoneNumbers||[]}));
  const raw=new Map(cur.map(x=>[x.rn,x.raw]));
  const {upd,create}=restorePlan(runs,a.email,cur,erp);
  for(let i=0;i<upd.length;i+=100){
    if(Date.now()-t0>60e3){out.left+=upd.length-i;break;}
    const part=upd.slice(i,i+100),contacts={};
    for(const x of part)contacts[x.rn]={etag:x.etag,phoneNumbers:(raw.get(x.rn)||[]).map(n=>({value:n.value,type:n.type})).concat(x.add.map(v=>({value:v,type:'mobile'})))};
    try{await g(at,'POST','people:batchUpdateContacts',{contacts,updateMask:'phoneNumbers',readMask:'names'});out.put_back+=part.length;}
    catch(e){out.errors.push(String(e.message||e).slice(0,160));if(out.errors.length>2){out.left+=upd.length-i-part.length;break;}}
    await sleep(1200);
  }
  for(let i=0;i<create.length;i+=200){
    if(Date.now()-t0>80e3){out.left+=create.length-i;break;}
    const part=create.slice(i,i+200);
    try{await g(at,'POST','people:batchCreateContacts',{contacts:part.map(x=>({contactPerson:{names:[{unstructuredName:x.name,givenName:x.name}],phoneNumbers:x.add.map(v=>({value:v,type:'mobile'}))}})),readMask:'names'});out.made+=part.length;}
    catch(e){out.errors.push(String(e.message||e).slice(0,160));break;}
    await sleep(1200);
  }
  out.errors=out.errors.slice(0,3);return out;
}

// ---- Duplicate number cleaner (Mohit, 28 Nov 2026; lwb_gmail_dedupe_setup.sql, plan.js) ----
async function accountsOf(c){
  const ex=await db.from('lwb_gsync_accounts').select('email,refresh_token').eq('mirror',false).order('connected_at');
  if(ex.error)throw Error('Run lwb_gmail_dedupe_setup.sql first');
  return [{email:c.google_email||'Main Gmail',main:true},...(ex.data||[]).map(x=>({email:x.email,extra:x}))];
}
async function listAll(at,fields){
  const out=[];let page='';
  do{const j=await g(at,'GET','people/me/connections?personFields='+(fields||'names,phoneNumbers,memberships')+'&pageSize=1000'+(page?'&pageToken='+page:''));
    out.push(...(j.connections||[]));page=j.nextPageToken||'';}while(page&&out.length<30000);
  return out;
}
async function scan(c,uid){
  const accs=await accountsOf(c),contacts=[],ats=[];
  const m=await db.from('lwb_gsync_map').select('resource_name');const mine=new Set((m.data||[]).map(x=>x.resource_name));
  for(let a=0;a<accs.length;a++){
    const at=await token(c,accs[a].extra);ats.push(at);
    for(const p of await listAll(at)){
      const phones=(p.phoneNumbers||[]).map(x=>x.value||x.canonicalForm||'').filter(Boolean);
      if(!phones.some(mob))continue;
      const erp=accs[a].main&&(mine.has(p.resourceName)||(p.memberships||[]).some(x=>c.group_rn&&x.contactGroupMembership?.contactGroupResourceName===c.group_rn));
      contacts.push({acc:a,rn:p.resourceName,name:(p.names||[])[0]?.displayName||'',phones,erp});
    }
  }
  const erpNames=new Map();
  if(c.refresh_token){const l=await db.rpc('lwb_gsync_contacts');if(!l.error)for(const x of l.data||[])for(const n of x.numbers||[])if(!erpNames.has(n.mobile))erpNames.set(n.mobile,x.name);}
  const groups=makePlan(contacts,erpNames);
  const ins=await db.from('lwb_gdedupe_runs').insert({by_user:uid,plan:{accounts:accs.map(x=>x.email),contacts,groups}}).select('id').single();
  if(ins.error)throw Error('Cannot save the scan');
  return {run_id:ins.data.id,accounts:accs.map(x=>x.email),contacts:contacts.length,
    groups:groups.map(gr=>({m:gr.m,masked:mask(gr.m),erp_name:gr.erp_name,fixed:gr.fixed,keep:gr.keep,
      items:gr.ids.map(i=>({i,acc:contacts[i].acc,name:contacts[i].name||'(no name)',erp:contacts[i].erp,more:contacts[i].phones.length>1}))})),
    backup:contacts.map(x=>[accs[x.acc].email,x.name,x.phones.join(' / '),x.erp?'LWB ERP':''])};
}
async function apply(c,uid,runId,picks){
  const r=await db.from('lwb_gdedupe_runs').select('*').eq('id',runId).maybeSingle();
  if(r.error||!r.data)throw Error('Scan not found. Press Scan again.');
  if(r.data.applied_at)throw Error('This scan is already done. Press Scan again.');
  if(Date.now()-Date.parse(r.data.created_at)>60*60e3)throw Error('This scan is old. Press Scan again.');
  const {contacts,groups,accounts}=r.data.plan,act=actions(contacts,groups,picks||{});
  const accs=await accountsOf(c);
  if(accs.map(x=>x.email).join('|')!==accounts.join('|'))throw Error('Gmail list changed. Press Scan again.');
  const out={deleted:0,changed:0,left:0,errors:[]},t0=Date.now();
  await db.from('lwb_gdedupe_runs').update({applied_at:new Date().toISOString(),result:{running:true}}).eq('id',runId);
  for(let a=0;a<accs.length;a++){
    const d=act.del.filter(x=>x.acc===a),u=act.upd.filter(x=>x.acc===a);if(!d.length&&!u.length)continue;
    const at=await token(c,accs[a].extra);
    for(let i=0;i<d.length;i+=200){if(Date.now()-t0>110e3){out.left+=d.length-i;break;}await delMany(at,d.slice(i,i+200).map(x=>x.rn));out.deleted+=Math.min(200,d.length-i);}
    for(const x of u){
      if(Date.now()-t0>110e3){out.left++;continue;}
      try{const p=await g(at,'GET',x.rn+'?personFields=phoneNumbers');const drop=new Set(x.drop);
        const keep=(p.phoneNumbers||[]).filter(n=>!drop.has(mob(n.value||n.canonicalForm)));
        if(keep.length===(p.phoneNumbers||[]).length)continue;
        if(!keep.length){await g(at,'DELETE',x.rn+':deleteContact');out.deleted++;continue;}
        await g(at,'PATCH',x.rn+':updateContact?updatePersonFields=phoneNumbers',{etag:p.etag,phoneNumbers:keep.map(n=>({value:n.value,type:n.type}))});out.changed++;
      }catch(e){if(e.status!==404)out.errors.push(String(e.message||e).slice(0,120));}
    }
  }
  out.numbers=groups.length;out.ok=!out.errors.length;out.errors=out.errors.slice(0,5);
  await db.from('lwb_gdedupe_runs').update({result:out}).eq('id',runId);
  return out;
}

const MOVED='Doosre Gmail se';
const MF='names,phoneNumbers,emailAddresses,organizations,addresses,biographies,birthdays,urls,nicknames';
async function moveScan(c,uid){
  const accs=await accountsOf(c);if(accs.length<2)throw Error('Pehle doosra Gmail jodiye');
  const contacts=[];
  for(let a=0;a<accs.length;a++){const at=await token(c,accs[a].extra);
    for(const p of await listAll(at,MF))contacts.push({acc:a,rn:p.resourceName,name:(p.names||[])[0]?.displayName||'',
      phones:(p.phoneNumbers||[]).map(x=>x.value||'').filter(Boolean),emails:(p.emailAddresses||[]).map(x=>x.value||'').filter(Boolean),person:a>0?p:null});}
  const {copy,skip}=movePlan(contacts);
  const ins=await db.from('lwb_gdedupe_runs').insert({by_user:uid,plan:{kind:'move',accounts:accs.map(x=>x.email),copy:copy.map(x=>({acc:x.acc,name:x.name,body:x.body}))}}).select('id').single();
  if(ins.error)throw Error('Cannot save the scan');
  const per=accs.map((x,a)=>({email:x.email,total:contacts.filter(y=>y.acc===a).length,copy:copy.filter(y=>y.acc===a).length,skip:skip.filter(i=>contacts[i].acc===a).length}));
  return {run_id:ins.data.id,kind:'move',accounts:per,copy:copy.length,skip:skip.length,
    sample:copy.slice(0,40).map(x=>({acc:x.acc,name:x.name||'(no name)',nums:(x.body.phoneNumbers||[]).map(n=>mask(mob(n.value))||'☎').join(', ')})),
    backup:contacts.map(x=>[accs[x.acc].email,x.name,x.phones.join(' / '),x.emails.join(' / ')])};
}
async function moveApply(c,runId){
  const r=await db.from('lwb_gdedupe_runs').select('*').eq('id',runId).maybeSingle();
  if(r.error||!r.data||r.data.plan?.kind!=='move')throw Error('Scan not found. Press again.');
  if(r.data.applied_at)throw Error('This is already done. Press again for a new check.');
  if(Date.now()-Date.parse(r.data.created_at)>60*60e3)throw Error('This check is old. Press again.');
  await db.from('lwb_gdedupe_runs').update({applied_at:new Date().toISOString(),result:{running:true}}).eq('id',runId);
  const at=await token(c),list=r.data.plan.copy||[],out={kind:'move',copied:0,left:0,errors:[]},t0=Date.now();
  let grp='';
  { let page='';do{const j=await g(at,'GET','contactGroups?pageSize=200'+(page?'&pageToken='+page:''));const f=(j.contactGroups||[]).find(x=>x.groupType==='USER_CONTACT_GROUP'&&x.name===MOVED);
      if(f){grp=f.resourceName;break;}page=j.nextPageToken||'';}while(page);
    if(!grp)grp=(await g(at,'POST','contactGroups',{contactGroup:{name:MOVED}})).resourceName; }
  for(let i=0;i<list.length;i+=200){
    if(Date.now()-t0>110e3){out.left=list.length-i;break;}
    const part=list.slice(i,i+200);
    try{const j=await g(at,'POST','people:batchCreateContacts',{contacts:part.map(x=>({contactPerson:{...x.body,memberships:[{contactGroupMembership:{contactGroupResourceName:grp}}]}})),readMask:'names'});
      out.copied+=(j.createdPeople||[]).filter(p=>p.person).length;}
    catch(e){out.errors.push(String(e.message||e).slice(0,160));if(out.errors.length>2){out.left=list.length-i-200;break;}}
    if(i+200<list.length)await sleep(1200);
  }
  out.left=Math.max(0,out.left);out.ok=!out.errors.length&&!out.left;out.errors=out.errors.slice(0,3);
  await db.from('lwb_gdedupe_runs').update({result:out}).eq('id',runId);
  return out;
}

// ---- All names in CAPITAL letters, main Gmail only (Mohit, 28 Nov 2026) ----
async function upperScan(c,uid){
  const at=await token(c),list=upperPlan(await listAll(at,'names'));
  const ins=await db.from('lwb_gdedupe_runs').insert({by_user:uid,plan:{kind:'upper',list}}).select('id').single();
  if(ins.error)throw Error('Cannot save the scan');
  return {run_id:ins.data.id,kind:'upper',count:list.length,sample:list.slice(0,40).map(x=>({from:x.from,to:x.to})),backup:list.map(x=>[x.from,x.to])};
}
async function upperApply(c,runId){
  const r=await db.from('lwb_gdedupe_runs').select('*').eq('id',runId).maybeSingle();
  if(r.error||!r.data||r.data.plan?.kind!=='upper')throw Error('Scan not found. Press again.');
  if(r.data.applied_at)throw Error('This is already done. Press again for a new check.');
  if(Date.now()-Date.parse(r.data.created_at)>60*60e3)throw Error('This check is old. Press again.');
  await db.from('lwb_gdedupe_runs').update({applied_at:new Date().toISOString(),result:{running:true}}).eq('id',runId);
  const at=await token(c),list=r.data.plan.list||[],out={kind:'upper',changed:0,left:0,errors:[]},t0=Date.now();
  for(let i=0;i<list.length;i+=200){
    if(Date.now()-t0>110e3){out.left=list.length-i;break;}
    const part=list.slice(i,i+200),contacts={};for(const x of part)contacts[x.rn]={etag:x.etag,names:x.names};
    try{const j=await g(at,'POST','people:batchUpdateContacts',{contacts,updateMask:'names',readMask:'names'});out.changed+=Object.keys(j.updateResult||{}).length;}
    catch(e){out.errors.push(String(e.message||e).slice(0,160));if(out.errors.length>2){out.left=list.length-i-200;break;}}
    if(i+200<list.length)await sleep(1200);
  }
  out.left=Math.max(0,out.left);out.ok=!out.errors.length&&!out.left;out.errors=out.errors.slice(0,3);
  await db.from('lwb_gdedupe_runs').update({result:out}).eq('id',runId);
  return out;
}

// ---- Gmail contacts tab (Mohit, 28 Nov 2026; lwb_dial_email_setup.sql) ----
async function erpNumbers(){
  const l=await db.rpc('lwb_gsync_contacts');if(l.error)throw Error(l.error.message);
  const m=new Map();for(const x of l.data||[])for(const n of x.numbers||[])if(!m.has(n.mobile))m.set(n.mobile,x.name);return m;
}
async function gmailList(c){
  const at=await token(c),erp=await erpNumbers();
  const m=await db.from('lwb_gsync_map').select('resource_name');const mine=new Set((m.data||[]).map(x=>x.resource_name));
  const list=[];
  for(const p of await listAll(at,'names,phoneNumbers,emailAddresses,memberships')){
    if(mine.has(p.resourceName)||(p.memberships||[]).some(x=>c.group_rn&&x.contactGroupMembership?.contactGroupResourceName===c.group_rn))continue;
    const phones=[...new Set((p.phoneNumbers||[]).map(x=>mob(x.value||x.canonicalForm)).filter(Boolean))];
    if(!phones.length)continue;
    const n=(p.names||[])[0]||{};
    list.push({rn:p.resourceName,name:n.displayName||n.unstructuredName||'',phones,emails:(p.emailAddresses||[]).map(x=>x.value).filter(Boolean).slice(0,3),
      erp:phones.map(x=>erp.get(x)||null)});
  }
  list.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return {email:c.google_email,count:list.length,list};
}
async function adopt(c,rn){
  if(!/^people\/c?\d+$/.test(rn))throw Error('Bad contact');
  const at=await token(c);
  const p=await g(at,'GET',rn+'?personFields=phoneNumbers,memberships');
  if((p.memberships||[]).some(x=>c.group_rn&&x.contactGroupMembership?.contactGroupResourceName===c.group_rn))return {kept:true,why:'erp'};
  const r=await sync(c,'Dial Book');
  if(!r.ok)return {kept:true,why:r.status==='running'?'running':'sync',error:r.error||null};
  const erp=await erpNumbers(),phones=(p.phoneNumbers||[]).map(x=>x.value||x.canonicalForm||'').filter(Boolean);
  if(!phones.length||phones.some(x=>!mob(x)||!erp.has(mob(x))))return {kept:true,why:'other_numbers',synced:true};
  try{await g(at,'DELETE',rn+':deleteContact');}catch(e){if(e.status!==404)throw e;}
  return {kept:false,synced:true};
}

Deno.serve(async req=>{
  const h=headers(req.headers.get('origin')||'');const reply=(s,v)=>new Response(JSON.stringify(v),{status:s,headers:h});
  if(req.method==='OPTIONS')return new Response('ok',{headers:h});
  if(req.method!=='POST')return reply(405,{error:'POST only'});
  let body={};try{body=await req.json();}catch(_){return reply(400,{error:'Bad request'});}
  try{
    const c=await cfg();
    if(body.action==='sync'&&req.headers.get('x-lwb-gsync-secret')){
      if(!sameSecret(req.headers.get('x-lwb-gsync-secret')||'',c.webhook_secret))return reply(401,{error:'Unauthorized'});
      if(!c.refresh_token)return reply(200,{status:'not_connected'});
      return reply(200,await sync(c,'nightly'));
    }
    const jwt=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
    const au=await db.auth.getUser(jwt);if(au.error||!au.data.user)return reply(401,{error:'Login required'});
    const uid=au.data.user.id,pr=await db.from('user_profiles').select('active,role,full_name').eq('id',uid).maybeSingle();
    if(pr.error||!pr.data?.active||String(pr.data.role).trim().toLowerCase()!=='admin')return reply(403,{error:'Only Admin can use Gmail sync'});
    if(body.action==='start'){
      if(!c.client_id||!c.client_secret)return reply(400,{error:'Save the Google Client ID and Secret first'});
      const state=crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,'');
      if(body.extra&&!c.refresh_token)return reply(400,{error:'Connect the main Gmail first'});
      await setCfg({oauth_state:state,oauth_state_by:uid,oauth_state_at:new Date().toISOString(),oauth_extra:!!body.extra});
      const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
      u.search=new URLSearchParams({client_id:c.client_id,redirect_uri:REDIRECT,response_type:'code',scope:SCOPE,access_type:'offline',prompt:'select_account consent',include_granted_scopes:'true',state}).toString();
      return reply(200,{url:u.toString()});
    }
    if(body.action==='callback'){
      const code=String(body.code||''),state=String(body.state||'');
      if(!code||!c.oauth_state||!sameSecret(state,c.oauth_state)||c.oauth_state_by!==uid||Date.now()-Date.parse(c.oauth_state_at)>20*60e3)
        return reply(400,{error:'This Google login link is old. Press Connect Gmail again.'});
      await setCfg({oauth_state:null});
      const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({code,client_id:c.client_id,client_secret:c.client_secret,redirect_uri:REDIRECT,grant_type:'authorization_code'})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok||!j.refresh_token)return reply(400,{error:'Google did not give the login: '+(j.error_description||j.error||'no refresh token, try again')});
      if(!String(j.scope||'').includes('auth/contacts'))return reply(400,{error:'Please tick "See, edit, download and delete your contacts" on the Google page.'});
      let email=null;try{const ui=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+j.access_token}});email=(await ui.json()).email||null;}catch(_){}
      if(c.oauth_extra){ // another Gmail, only for the duplicate cleaner: ERP contacts are not synced to it
        await setCfg({oauth_extra:false});
        if(!email)return reply(400,{error:'Google did not tell the Gmail address. Try again.'});
        if(email===c.google_email)return reply(400,{error:email+' is already the main Gmail. Choose your other Gmail.'});
        const u=await db.from('lwb_gsync_accounts').upsert({email,refresh_token:j.refresh_token,connected_by:uid,connected_at:new Date().toISOString()},{onConflict:'email'});
        if(u.error)throw Error('Run lwb_gmail_dedupe_setup.sql first');
        return reply(200,{connected:true,extra:true,email});
      }
      const changedAcc=c.google_email&&email&&c.google_email!==email;
      if(changedAcc){const d=await db.from('lwb_gsync_map').delete().neq('key','');if(d.error)throw Error('Cannot reset sync list');}
      await setCfg({refresh_token:j.refresh_token,google_email:email,connected_by:uid,connected_at:new Date().toISOString(),group_rn:changedAcc?null:c.group_rn});
      const res=await sync(await cfg(),'connect');
      return reply(200,{connected:true,email,result:res});
    }
    if(body.action==='sync'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await sync(c,pr.data.full_name||'Admin'));}
    if(body.action==='remove_account'){
      const a=await db.from('lwb_gsync_accounts').select('refresh_token').eq('email',String(body.email||'')).maybeSingle();
      if(a.data?.refresh_token)try{await fetch('https://oauth2.googleapis.com/revoke?token='+encodeURIComponent(a.data.refresh_token),{method:'POST'});}catch(_){}
      await db.from('lwb_gsync_map2').delete().eq('email',String(body.email||''));
      await db.from('lwb_gsync_accounts').delete().eq('email',String(body.email||''));return reply(200,{removed:true});
    }
    if(body.action==='dedupe_scan'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await scan(c,uid));}
    if(body.action==='dedupe_apply'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});
      return reply(200,await apply(c,uid,Number(body.run_id),body.picks&&typeof body.picks==='object'?body.picks:{}));}
    if(body.action==='move_scan'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await moveScan(c,uid));}
    if(body.action==='move_apply'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await moveApply(c,Number(body.run_id)));}
    if(body.action==='upper_scan'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await upperScan(c,uid));}
    if(body.action==='upper_apply'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await upperApply(c,Number(body.run_id)));}
    if(body.action==='gmail_list'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await gmailList(c));}
    if(body.action==='adopt'){if(!c.refresh_token)return reply(400,{error:'Connect Gmail first'});return reply(200,await adopt(c,String(body.rn||'')));}
    if(body.action==='disconnect'){
      if(c.refresh_token)try{await fetch('https://oauth2.googleapis.com/revoke?token='+encodeURIComponent(c.refresh_token),{method:'POST'});}catch(_){}
      await setCfg({refresh_token:null});return reply(200,{connected:false});
    }
    return reply(400,{error:'Unknown action'});
  }catch(e){return reply(500,{error:String(e.message||e).slice(0,300)});}
});
