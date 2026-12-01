import test from 'node:test';
import assert from 'node:assert/strict';
import {TestDB} from './support/private-harness.mjs';
import worker from '../dist/server/index.js';
import {opaque,digest,seal,unseal} from '../worker/security.js';
import {mercantilProductionRead,mercantilQaRead} from '../worker/mercantil-qa.js';

// Synthetic identities and credentials only. No requests leave this harness.
const account='700007',origin='https://api.mercantilandina.com.ar';
const newCredentials=()=>({username:'FICTIONAL-PROD-'+opaque(8),password:'FICTIONAL_PASSWORD',subscriptionKey:'FICTIONAL_KEY'});
function provider(credentials,{onGet=()=>{},override,expires=3600}={}){
 const calls=[],token='FICTIONAL_TOKEN';
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);calls.push({path:u.pathname,method:options.method});
  assert.equal(u.origin,origin);assert.equal(options.redirect,'manual');assert.equal(options.headers['Ocp-Apim-Subscription-Key'],credentials.subscriptionKey);
  if(u.pathname==='/credenciales/v2/'){
   assert.equal(options.method,'POST');const b=new URLSearchParams(options.body);assert.equal(b.get('username'),credentials.username);assert.equal(b.get('password'),credentials.password);
   return Response.json({access_token:token,token_type:'Bearer',expires_in:expires});
  }
  assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer '+token);onGet(u);
  const custom=override?.(u);if(custom)return custom;
  if(u.pathname==='/productores/v1/')return Response.json({datos:[{cuenta:Number(account),nombre:'Productor ficticio producción'}]});
  assert.equal(u.pathname,'/cartera/v1/operaciones');assert.equal(u.searchParams.get('cuentas'),account);
  return Response.json({datos:[{operacion:{poliza:90001,endoso:0,productor:{id:Number(account)},asegurado:{nombre:'Cliente ficticio',documento:'PRIVATE_DOCUMENT'},fecha_operacion:'2026-11-30',tipo:'Nueva'}}],total_elementos:1,total_paginas:1,pagina_actual:1});
 };
 return {calls,fetchImpl};
}
function noSecrets(value,credentials){const s=JSON.stringify(value);for(const v of [credentials.password,credentials.subscriptionKey,'FICTIONAL_TOKEN','PRIVATE_DOCUMENT'])assert.ok(!s.includes(v));}
async function fixture(){
 const DB=new TestDB(),env={DB,TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,7).toString('base64')},sessions={},credentials=newCredentials();
 for(const [id,role,tenant] of [['MP-PAS','producer','MP-TENANT'],['MP-PEER','producer','MP-TENANT'],['MP-OTHER','producer','MP-OTHER'],['MP-ADMIN','superadmin','MP-TENANT']]){
  DB.db.prepare('INSERT INTO pilot_users(id,username,name,role,tenant_id,password_hash,mfa_secret,access_code_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,id,id,role,tenant,'fixture-no-login','','fixture-code',Date.now());
  const session=opaque(),csrf=opaque();sessions[id]={session,csrf};DB.db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,expires_at,last_seen) VALUES (?,?,?,1,?,?)').run(digest(session),id,csrf,Date.now()+3600000,Date.now());
 }
 async function call(path,{as='MP-PAS',data,method='POST',csrf=true}={}){
  const s=sessions[as],res=await worker.fetch(new Request('https://turi.test/api/pilot'+path,{method,headers:{Origin:'https://turi.test','Content-Type':'application/json',...(s?{Cookie:'__Host-turi_session='+s.session,'X-Turi-CSRF':csrf?s.csrf:'invalid'}:{}),'CF-Connecting-IP':'192.0.2.49'},body:method==='GET'?undefined:JSON.stringify(data??{})}),env);
  return {status:res.status,data:await res.json()};
 }
 const c=await call('/connections',{data:{companyId:'mercantil',pasCode:account,method:'pas_only',authorized:true}});assert.equal(c.status,201);
 const id=c.data.id,scope='connection:MP-TENANT:MP-PAS:mercantil:',before={pasCode:account,companyAccess:{portal:{username:'QA_PORTAL',password:'QA_PORTAL_PASSWORD'},api:{username:'QA_USER',password:'QA_PASSWORD',subscriptionKey:'QA_KEY'}},mercantilAutoQa:{quote:{id:'QA_QUOTE_PRESERVED'}},mercantilAutoQaCases:{other:{quote:{id:'QA_OTHER_PRESERVED'}}}};
 const encrypted=await seal(env,before,scope+1);DB.db.prepare('UPDATE pilot_connections SET encrypted_payload=? WHERE id=?').run(encrypted,id);
 return {DB,env,call,id,scope,before,credentials,path:'/connections/'+id+'/mercantil-production',config:{expectedVersion:1,environment:'production',authorized:true,action:'configure',pasCode:account,credentials}};
}

test('configurar producción exige sesión, CSRF, titular, versión y autorización antes de contactar al proveedor',async t=>{
 const f=await fixture();let count=0;t.mock.method(globalThis,'fetch',async()=>{count++;throw Error('unexpected provider call')});
 for(const [as,status] of [['',401],['MP-PEER',404],['MP-OTHER',404],['MP-ADMIN',403]])assert.equal((await f.call(f.path,{as,data:f.config})).status,status);
 assert.equal((await f.call(f.path,{csrf:false,data:f.config})).status,403);
 for(const extra of [{expectedVersion:0},{authorized:false},{environment:'qa'},{action:'subscribe'},{pasCode:'700007&cuentas=1'},{credentials:{username:'partial'}}])assert.ok((await f.call(f.path,{data:{...f.config,...extra}})).status>=400);
 assert.equal(count,0);
});

test('guarda producción cifrada sin reemplazar QA y sólo después de verificar el productor',async t=>{
 const f=await fixture(),p=provider(f.credentials);t.mock.method(globalThis,'fetch',p.fetchImpl);
 const r=await f.call(f.path,{data:f.config});assert.equal(r.status,200);assert.equal(r.data.production.verified,true);assert.equal(r.data.environment,'production');assert.equal(r.data.readOnly,true);assert.equal(r.data.issuanceEnabled,false);assert.equal(r.data.connectionVersion,2);noSecrets(r.data,f.credentials);
 const row=f.DB.db.prepare('SELECT * FROM pilot_connections WHERE id=?').get(f.id);noSecrets(row,f.credentials);
 const stored=await unseal(f.env,row.encrypted_payload,f.scope+row.version);
 assert.deepEqual(stored.companyAccess,f.before.companyAccess);assert.deepEqual(stored.mercantilAutoQa,f.before.mercantilAutoQa);assert.deepEqual(stored.mercantilAutoQaCases,f.before.mercantilAutoQaCases);assert.equal(stored.mercantilProduction.credentials.password,f.credentials.password);assert.equal(stored.mercantilProduction.pasCode,account);
 const view=await f.call('/company-setup/mercantil',{method:'GET'});assert.equal(view.data.record.production.verified,true);noSecrets(view.data,f.credentials);
 assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_policies').get().n,0);assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_clients').get().n,0);
 assert.deepEqual(p.calls.map(c=>c.path),['/credenciales/v2/','/productores/v1/']);
});

test('una cuenta ausente o duplicada no guarda acceso ni revela otras cuentas',async t=>{
 for(const datos of [[],[{cuenta:700008,nombre:'PRIVATE_OTHER_PRODUCER'}],[{cuenta:700007},{cuenta:700007}]]){
  const f=await fixture(),before=f.DB.db.prepare('SELECT * FROM pilot_connections').all(),p=provider(f.credentials,{override:()=>Response.json({datos})});t.mock.method(globalThis,'fetch',p.fetchImpl);
  const r=await f.call(f.path,{data:f.config});assert.equal(r.status,409);assert.ok(!JSON.stringify(r.data).includes('PRIVATE_OTHER_PRODUCER'));assert.deepEqual(f.DB.db.prepare('SELECT * FROM pilot_connections').all(),before);t.mock.restoreAll();
 }
});

test('revocar sesión o cambiar versión durante la validación impide guardar producción',async t=>{
 for(const change of ['session','version']){
  const f=await fixture(),before=f.DB.db.prepare('SELECT encrypted_payload FROM pilot_connections').get();
  const p=provider(f.credentials,{onGet:()=>change==='session'?f.DB.db.prepare('DELETE FROM pilot_sessions WHERE user_id=?').run('MP-PAS'):f.DB.db.prepare('UPDATE pilot_connections SET version=2 WHERE id=?').run(f.id)});t.mock.method(globalThis,'fetch',p.fetchImpl);
  assert.equal((await f.call(f.path,{data:f.config})).status,change==='session'?401:409);assert.deepEqual(f.DB.db.prepare('SELECT encrypted_payload FROM pilot_connections').get(),before);t.mock.restoreAll();
 }
});

test('lee producción con credenciales guardadas y bloquea acciones de emisión y registros de otro productor',async t=>{
 const f=await fixture(),p=provider(f.credentials);t.mock.method(globalThis,'fetch',p.fetchImpl);assert.equal((await f.call(f.path,{data:f.config})).status,200);
 const before=f.DB.db.prepare('SELECT * FROM pilot_connections').all(),read={expectedVersion:2,environment:'production',authorized:true,action:'read',query:{service:'operaciones',from:'2026-11-24',to:'2026-11-30',page:1}};
 const r=await f.call(f.path,{data:read});assert.equal(r.status,200);assert.equal(r.data.records[0].policy,'90001');assert.equal(r.data.imported,false);noSecrets(r.data,f.credentials);assert.deepEqual(f.DB.db.prepare('SELECT * FROM pilot_connections').all(),before);
 assert.equal(p.calls.filter(c=>c.path==='/credenciales/v2/').length,1);
 for(const extra of [{action:'subscribe'},{pasCode:'700008'},{credentials:f.credentials},{query:{service:'emision'}}])assert.ok((await f.call(f.path,{data:{...read,...extra}})).status>=400);
 assert.ok(p.calls.every(c=>c.method==='GET'||c.path==='/credenciales/v2/'));
 t.mock.method(globalThis,'fetch',provider(f.credentials,{override:u=>u.pathname.startsWith('/cartera/')?Response.json({datos:[{operacion:{productor:{id:700008},asegurado:{nombre:'PRIVATE_OTHER_INSURED'}}}],total_elementos:1,total_paginas:1,pagina_actual:1}):undefined}).fetchImpl);
 const denied=await f.call(f.path,{data:read});assert.equal(denied.status,502);assert.ok(!JSON.stringify(denied.data).includes('PRIVATE_OTHER_INSURED'));
});

test('Superadmin conserva el ámbito del PAS y su autoría en la configuración de producción',async t=>{
 const f=await fixture();t.mock.method(globalThis,'fetch',provider(f.credentials).fetchImpl);
 const r=await f.call('/supervision/MP-PAS'+f.path,{as:'MP-ADMIN',data:f.config});assert.equal(r.status,200);noSecrets(r.data,f.credentials);
 const events=await f.call('/audit',{as:'MP-ADMIN',method:'GET'});assert.ok(events.data.events.some(e=>e.action==='supervision.connection.mercantil_production_configured'&&e.actor_id==='MP-ADMIN'));
});

test('el token de producción se reutiliza por credencial, se renueva al vencer y no comparte el host de TEST',async t=>{
 const c=newCredentials(),p=provider(c);let now=Date.now();t.mock.method(Date,'now',()=>now);
 await Promise.all([mercantilProductionRead(c,account,{},p),mercantilProductionRead(c,account,{},p)]);assert.equal(p.calls.filter(c=>c.path==='/credenciales/v2/').length,1);
 now+=3500*1000;await mercantilProductionRead(c,account,{},p);assert.equal(p.calls.filter(c=>c.path==='/credenciales/v2/').length,1);
 now+=101*1000;await mercantilProductionRead(c,account,{},p);assert.equal(p.calls.filter(c=>c.path==='/credenciales/v2/').length,2);
 const changed={...c,subscriptionKey:'FICTIONAL_REPLACEMENT_KEY'},other=provider(changed);await mercantilProductionRead(changed,account,{},other);assert.equal(other.calls[0].path,'/credenciales/v2/');
 const hosts=[];await mercantilQaRead(c,account,{}, {environment:'production',baseUrl:'https://evil.test',fetchImpl:async url=>{hosts.push(new URL(url).origin);return url.endsWith('/credenciales/v2/')?Response.json({access_token:'QA_ONLY_TOKEN'}):Response.json({datos:[{cuenta:700007}]});}});assert.deepEqual([...new Set(hosts)],['https://apidev.mercantilandina.com.ar']);
});

test('un 401 de un token de producción provoca una sola renovación y no un bucle',async()=>{
 const c=newCredentials(),p=provider(c);let attempts=0;
 await assert.rejects(mercantilProductionRead(c,account,{}, {fetchImpl:async(url,options)=>url.endsWith('/productores/v1/')?(attempts++,new Response('PRIVATE_BODY',{status:401})):p.fetchImpl(url,options)}),e=>e.code==='MERCANTIL_QA_TOKEN'&&!e.message.includes('PRIVATE_BODY'));
 assert.equal(attempts,2);assert.equal(p.calls.filter(c=>c.path==='/credenciales/v2/').length,2);
});
