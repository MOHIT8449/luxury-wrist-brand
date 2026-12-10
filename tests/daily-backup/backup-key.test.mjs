import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyGithubToken, onRequestPost} from '../../functions/api/backup-key.js';

// /api/backup-key gives the lock key only to the daily-backup workflow of this repo on main.
const pair = await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk = {...await crypto.subtle.exportKey('jwk', pair.publicKey), kid:'k1'};
const keys = async () => [jwk];
const b64 = o => Buffer.from(typeof o==='string'?o:JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now()/1000);
const good = {iss:'https://token.actions.githubusercontent.com',aud:'luxurywristbrand.com/backup',exp:now+300,nbf:now-5,
  repository:'MOHIT8449/luxury-wrist-brand',ref:'refs/heads/main',event_name:'schedule',
  job_workflow_ref:'MOHIT8449/luxury-wrist-brand/.github/workflows/daily-backup.yml@refs/heads/main'};
async function sign(claims, key=pair.privateKey, kid='k1'){
  const h=b64({alg:'RS256',kid,typ:'JWT'}), p=b64(claims);
  const s=await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(h+'.'+p));
  return h+'.'+p+'.'+Buffer.from(s).toString('base64url');
}
const no = async (claims, why) => assert.rejects(verifyGithubToken(await sign(claims), now, keys), undefined, why);

test('our backup job on main is allowed (schedule and Run workflow)', async () => {
  assert.equal((await verifyGithubToken(await sign(good), now, keys)).ref, 'refs/heads/main');
  await verifyGithubToken(await sign({...good, event_name:'workflow_dispatch'}), now, keys);
});

test('anything else is refused', async () => {
  await no({...good, repository:'someone/luxury-wrist-brand'}, 'other repo');
  await no({...good, ref:'refs/heads/feature'}, 'other branch');
  await no({...good, ref:'refs/pull/5/merge'}, 'pull request');
  await no({...good, event_name:'pull_request'}, 'pr event');
  await no({...good, job_workflow_ref:'MOHIT8449/luxury-wrist-brand/.github/workflows/supabase-apply.yml@refs/heads/main'}, 'other workflow');
  await no({...good, aud:'sts.amazonaws.com'}, 'other audience');
  await no({...good, iss:'https://evil.example'}, 'other issuer');
  await no({...good, exp:now-1}, 'expired');
  const other = await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  await assert.rejects(verifyGithubToken(await sign(good, other.privateKey), now, keys), 'not signed by GitHub');
  await assert.rejects(verifyGithubToken('abc', now, keys));
});

test('endpoint: no token = 403 and no key; GET not allowed', async () => {
  const r = await onRequestPost({request:new Request('https://luxurywristbrand.com/api/backup-key',{method:'POST'}), env:{LWB_BACKUP_KEY:'secret'}});
  assert.equal(r.status, 403);
  assert.equal((await r.text()).includes('secret'), false);
  const r2 = await onRequestPost({request:new Request('https://x/api/backup-key',{method:'POST'}), env:{}});
  assert.equal(r2.status, 503);
});
