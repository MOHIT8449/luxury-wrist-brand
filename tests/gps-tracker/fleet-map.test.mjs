// Google-only fleet map contract. No live credentials, GPS or Maps calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../../fleet-google.js',import.meta.url),'utf8');
const page=await readFile(new URL('../../vehicle-gps.html',import.meta.url),'utf8');
function setup(){
  const scripts=[],nodes={},window={},document={
    getElementById:id=>nodes[id]??={},createElement:()=>({}),head:{appendChild:s=>scripts.push(s.src)}
  };
  vm.runInNewContext(source,{document,window,setTimeout:()=>0,clearTimeout:()=>{}});
  return {scripts,nodes,window,map:window.LWBFleetMap};
}
test('Only the authenticated Google key starts a map. Failure shows a message and no alternative tiles',()=>{
  const {map,scripts,nodes,window}=setup();
  assert.doesNotMatch(page+source,/cartocdn|openstreetmap|leaflet|mapbox|project-osrm/i);
  map.start(null);
  assert.equal(scripts.length,0);
  assert.equal(nodes.mapNote.hidden,false);
  map.start('test key');
  map.start('test key');
  assert.equal(scripts.length,1);
  const u=new URL(scripts[0]);
  assert.equal(u.origin,'https://maps.googleapis.com');
  assert.equal(u.searchParams.get('key'),'test key');
  window.gm_authFailure();
  assert.equal(map.ready(),false);
  assert.equal(nodes.mapTools.hidden,true);
  assert.equal(scripts.length,1);
});
test('Missing tracker positions are never placed at zero',()=>{
  const {map}=setup();
  for(const p of [null,{}, {lat:null,lng:72},{lat:21,lng:''},{lat:0,lng:0},{lat:91,lng:72},{lat:21,lng:200}])assert.equal(map.valid(p),false);
  assert.equal(map.valid({lat:21.19,lng:72.84}),true);
});
test('A driving estimate is explicit and uses the selected stop and traffic duration',async()=>{
  const {window,map}=setup();
  const requests=[];
  class DirectionsService {
    async route(o){
      requests.push(o);
      return {routes:[{overview_path:[{lat:()=>21,lng:()=>72}],legs:[{distance:{value:5100},duration:{value:600},duration_in_traffic:{value:780}}]}]};
    }
  }
  window.google={maps:{importLibrary:async()=>({DirectionsService}),Map:class{},TrafficLayer:class{},InfoWindow:class{}}};
  await new Promise(resolve=>map.start('sample',resolve));
  assert.equal(requests.length,0);
  await assert.rejects(map.estimate({lat:21,lng:72},null));
  const r=await map.estimate({lat:21,lng:72},{lat:21.1,lng:72.2});
  assert.equal(requests.length,1);
  assert.equal(requests[0].destination.lng,72.2);
  assert.equal(r.km,'5.1');
  assert.equal(r.seconds,780);
});
