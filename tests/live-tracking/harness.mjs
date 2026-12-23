// The real page in Chromium with a stand-in database, GPS and key (no live data). Used by page.test.mjs and shots.mjs.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export const ROOT=fileURLToPath(new URL('../../',import.meta.url));
export const {chromium}=createRequire(import.meta.url)('playwright');
const TYPE={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
export async function serve(){
  const s=createServer(async(q,r)=>{const f=path.join(ROOT,decodeURIComponent(new URL(q.url,'http://x').pathname));
    try{const b=await readFile(f);r.writeHead(200,{'content-type':TYPE[path.extname(f)]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end()}});
  await new Promise(ok=>s.listen(0,ok));return {base:'http://localhost:'+s.address().port,close:()=>s.close()};
}
const ago=m=>new Date(Date.now()-m*6e4).toISOString();
export const day=b=>new Date(Date.now()+198e5-b*864e5).toISOString().slice(0,10);
export function fixture(){
  const P=(id,name,role,o={})=>({user_id:id,name,role,mobile:'98765000'+id.slice(1).padStart(2,'0'),lat:null,lng:null,status:null,updated_at:null,agreed_at:null,...o});
  const on=(lat,lng,speed,m=1)=>({lat,lng,speed,accuracy:12,status:'ON',updated_at:ago(m)});
  const people=[P('d1','RAMESH DRIVER','driver',on(21.196,72.842,32)),P('d2','SURESH DRIVER','driver',on(21.232,72.866,0,2)),
    P('d3','MAHESH DRIVER','driver',{lat:21.21,lng:72.79,status:'OFF',updated_at:ago(4000)}),P('d4','NEW DRIVER','driver'),
    P('s1','SALES PERSON','sales',{lat:22.12,lng:71.01,status:'ON',updated_at:ago(43000)}),P('w1','GODOWN PERSON','warehouse')];
  const T=(n,party,who,v,o={})=>({order_id:'o'+n,order_no:'LXY-0'+n,party_name:party,party_city:'SURAT',party_lat:null,party_lng:null,vehicle_no:v,driver_name:who,driver_mobile:'9000000000',driver_user_id:null,events:{},report_status:null,...o});
  const trips=[T(1401,'SAMPLE STORES','RAMESH DRIVER','GJ05AA1111',{driver_user_id:'d1',party_lat:21.185,party_lng:72.815,events:{LEFT_GODOWN:ago(40)}}),
    T(1402,'DEMO TRADERS','SURESH DRIVER','GJ05AA2222',{driver_user_id:'d2',party_lat:21.24,party_lng:72.885,events:{LEFT_GODOWN:ago(60)}}),
    T(1403,'TEST SALES','DINESH (NO LOGIN)','GJ05AA3333',{party_lat:21.17,party_lng:72.86}),T(1404,'EXAMPLE MART','OUTSIDE DRIVER','GJ05ZZ9999')];
  const live={can_edit:true,now:ago(0),settings:{tracked_roles:['driver'],work_start:'08:00',work_end:'21:00',godown_lat:21.2103,godown_lng:72.899,godown_radius_m:50,avg_speed_kmph:25},people,trips,back_godown:{}};
  const at=(d,h,m=0)=>new Date(d+'T'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':00+05:30').toISOString();
  const R=(d,id,name,state,o={})=>({day:d,person_key:id,user_id:state==='NO_LOGIN'?null:id,name,mobile:'9876500001',vehicles:'GJ05AA1111',orders:2,state,first_at:null,last_at:null,on_min:0,off_min:0,breaks:[],...o});
  const rows=[];
  for(let b=0;b<7;b++){const d=day(b);
    rows.push(R(d,'d1','RAMESH DRIVER','ON',{first_at:at(d,8,1),last_at:at(d,20,59),on_min:780}),
      b%3===1?R(d,'d2','SURESH DRIVER','ON',{first_at:at(d,8,3),last_at:at(d,20,58),on_min:778}):R(d,'d2','SURESH DRIVER','PART',{first_at:at(d,8,40),last_at:at(d,19,10),on_min:535,off_min:245,vehicles:'GJ05AA2222',breaks:[{from:at(d,8),to:at(d,8,40),min:40,off:false},{from:at(d,13),to:at(d,14,35),min:95,off:true},{from:at(d,19,10),to:at(d,21),min:110,off:false}]}),
      R(d,'d3','MAHESH DRIVER',b<4?'NONE':'PART',b<4?{off_min:780,orders:0,vehicles:null,breaks:[{from:at(d,8),to:at(d,21),min:780,off:b===0}]}:{first_at:at(d,8,20),last_at:at(d,14,29),on_min:350,off_min:430,breaks:[{from:at(d,14,29),to:at(d,21),min:391,off:true}]}),
      R(d,'m:9000000000','DINESH (NO LOGIN)','NO_LOGIN',{vehicles:'GJ05AA3333'}));}
  return {live,rows,today:{d1:{first:at(day(0),8,1)},d2:{first:at(day(0),8,40)}},vehicles:[{name:'BOLERO GJ05AA3333',lat:21.178,lng:72.852,speed:24,at:ago(1)},{name:'GJ05AA2222',lat:21.232,lng:72.866,speed:0,at:ago(1)}]};
}
// key: false = no Google key. google: 'stub' = a tiny stand-in, 'real' = Google without a key (screenshots only).
export async function open(b,base,{width=1366,height=850,scale=1,key=true,google='stub',mobile=false,url='live-tracking.html'}={}){
  const fx=fixture(),c=await b.newContext({viewport:{width,height},deviceScaleFactor:scale,isMobile:mobile,hasTouch:mobile}),p=await c.newPage(),errors=[],hits=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(u=>!u.href.startsWith(base),r=>{const u=r.request().url();hits.push(u);
    if(google==='real'&&/googleapis\.com|gstatic\.com/.test(u))return r.continue();
    if(u.includes('maps.googleapis.com/maps/api/js'))return r.fulfill({contentType:'text/javascript',body:'window.google={maps:{}};setTimeout(()=>window.__ltG(),20)'});
    return r.abort()});
  await p.route('**/api/maps-key',r=>r.fulfill({json:{maps_key:key?'TEST':null}}));
  await p.route('**/api/gps',r=>r.fulfill({json:{vehicles:fx.vehicles}}));
  if(google==='stub')await p.route('**/Leaflet.GoogleMutant.js',r=>r.fulfill({contentType:'text/javascript',
    body:`L.gridLayer.googleMutant=o=>{const g=L.gridLayer(o);window.__type=o.type;g.addGoogleLayer=n=>window.__traffic=n;g.removeGoogleLayer=()=>window.__traffic=null;g.createTile=()=>{const d=document.createElement('div');d.className='gtile';return d};return g}`}));
  else await p.route('**/api/js?key=TEST**',r=>r.continue({url:r.request().url().replace('key=TEST&','')}));
  await p.addInitScript(fx=>{
    window.__rpc=[];
    const rpc=async(n,a)=>{window.__rpc.push([n,a]);
      if(n==='lwb_live_map')return {data:fx.live};if(n==='lwb_staff_today')return {data:fx.today};
      if(n==='lwb_location_trail')return {data:{points:a.p_user_id==='d1'?[[21.2103,72.899,new Date(Date.now()-3e6)],[21.204,72.87,new Date(Date.now()-2e6)],[21.196,72.842,new Date()]]:[],events:[]}};
      if(n==='lwb_location_record')return {data:{today:fx.rows[0].day,rows:fx.rows.filter(r=>r.day>=a.p_from&&r.day<=a.p_to)}};
      return {data:null}};
    let S;Object.defineProperty(window,'LWBSales',{get:()=>S,set(v){S={...v,start:async()=>{ERPShell.mount({role:'admin',name:'Sample Admin',onLogout(){}});return {role:'admin',realRole:'admin'}},
      client:{rpc,auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}}}}});
  },fx);
  await p.goto(base+'/'+url);await p.waitForSelector('.lt-card, .lt-rr',{timeout:15000});await p.waitForTimeout(500);
  return {p,errors,hits};
}
