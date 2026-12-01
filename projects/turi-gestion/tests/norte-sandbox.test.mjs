import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {TestDB} from './support/private-harness.mjs';
import {opaque,digest,unseal} from '../worker/security.js';
import {norteSandboxRead} from '../worker/norte-sandbox.js';

// Synthetic producer, credentials and customers. No network or hosted data.
const pas='700009';
const secrets=()=>({clientId:'FICTIONAL_'+opaque(12),clientSecret:'FICTIONAL_SECRET',apiKey:'FICTIONAL_API_KEY'});
function provider(credentials,{records,total,pages,afterRead,authStatus=200}={}){
 const calls=[];
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);assert.equal(u.origin,'https://api.elnorte.com.ar');assert.equal(options.method,'POST');assert.equal(options.redirect,'manual');calls.push({path:u.pathname,body:options.body});
  if(u.pathname==='/sandbox/oauth/gam/v2.0/access_token'){
   assert.equal(options.headers.Authorization,undefined);const b=new URLSearchParams(options.body);
   assert.deepEqual(Object.fromEntries(b),{client_id:credentials.clientId,client_secret:credentials.clientSecret,grant_type:'password',api_key:credentials.apiKey,authentication_type_name:'b2b'});
   return authStatus===200?Response.json({access_token:'FICTIONAL_TOKEN',token_type:'Bearer',expires_in:3600}):new Response('PRIVATE_ERROR_BODY',{status:authStatus});
  }
  assert.equal(u.pathname,'/sandbox/dev/v1/Emision/Polizas/Consultas/Vigentes');assert.equal(options.headers.Authorization,'Bearer FICTIONAL_TOKEN');
  const b=JSON.parse(options.body);assert.equal(b.IntTipo,4);assert.deepEqual(b.Intermediarios,[Number(pas)]);assert.equal(b.Paginado.RegistrosPorPagina,20);assert.ok([3,4].includes(b.RamaId[0]));
  afterRead?.();return Response.json({Paginado:{RegistrosTotales:total??'1',PaginasTotales:pages??'1'},Resultado:records??[{PolizaNumero:90007,Rama:{Id:4,Nombre:'Autos'},Productor:{Id:pas,Nombre:'Productor ficticio'},Tomador:{Id:'PRIVATE_HOLDER_ID',Nombre:'Cliente ficticio'},FechaInicio:'2026-11-01T00:00:00',FechaFin:'2027-11-01T00:00:00',PolizaDescripcion:'Prueba'}]});
 };return {calls,fetchImpl};
}
function noSecrets(data,c){const s=JSON.stringify(data);for(const v of [...Object.values(c),'FICTIONAL_TOKEN','PRIVATE_HOLDER_ID','PRIVATE_ERROR_BODY'])assert.ok(!s.includes(v));}
async function fixture(){
 const DB=new TestDB(),env={DB,TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,9).toString('base64')},sessions={},credentials=secrets();
 for(const [id,role,tenant] of [['N-PAS','producer','N-TENANT'],['N-PEER','producer','N-TENANT'],['N-OTHER','producer','N-OTHER'],['N-ADMIN','superadmin','N-TENANT']]){
  DB.db.prepare('INSERT INTO pilot_users(id,username,name,role,tenant_id,password_hash,mfa_secret,access_code_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,id,id,role,tenant,'fixture','','fixture',Date.now());
  const session=opaque(),csrf=opaque();sessions[id]={session,csrf};DB.db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,expires_at,last_seen) VALUES (?,?,?,1,?,?)').run(digest(session),id,csrf,Date.now()+3600000,Date.now());
 }
 async function call(path,{as='N-PAS',data,method='POST',csrf=true}={}){
  const s=sessions[as],r=await worker.fetch(new Request('https://turi.test/api/pilot'+path,{method,headers:{Origin:'https://turi.test','Content-Type':'application/json',...(s?{Cookie:'__Host-turi_session='+s.session,'X-Turi-CSRF':csrf?s.csrf:'invalid'}:{}),'CF-Connecting-IP':'192.0.2.44'},body:method==='GET'?undefined:JSON.stringify(data??{})}),env);return {status:r.status,data:await r.json()};
 }
 const config=await call('/company-setup/norte',{data:{expectedVersion:0,pasCode:pas,api:credentials,authorized:true}});assert.equal(config.status,201);
 const id=config.data.record.id,path='/connections/'+id+'/norte-sandbox';
 return {DB,env,credentials,call,id,path,verify:{expectedVersion:1,environment:'sandbox',action:'verify',authorized:true,query:{branch:4,page:1}}};
}

test('El Norte consulta sólo Sandbox, impone productor y proyecta sin tokens ni documentos; reutiliza token vigente',async()=>{
 const c=secrets(),p=provider(c),r=await norteSandboxRead(c,pas,{},p);assert.equal(r.pasAttributionVerified,true);assert.equal(r.totalRecords,1);assert.equal(r.records[0].policy,'90007');assert.equal(r.records[0].from,'2026-11-01');noSecrets(r,c);
 await norteSandboxRead(c,pas,{branch:3,page:2},p);assert.equal(p.calls.filter(c=>c.path.includes('access_token')).length,1);
 const count=p.calls.length;for(const q of [{branch:5},{page:0},{page:1.2},{Intermediarios:[1]},{url:'https://intruso.test'}])await assert.rejects(norteSandboxRead(c,pas,q,p));assert.equal(p.calls.length,count);
});
test('cualquier productor ajeno, paginación inválida o respuesta excesiva se rechaza completa, sin datos del proveedor',async()=>{
 for(const options of [{records:[{Productor:{Id:700010},Tomador:{Nombre:'PRIVATE_OTHER'}}]},{records:[{Productor:{}}]},{records:Array(21).fill({Productor:{Id:pas}})},{total:'not-a-number'},{pages:-1}]){
  const c=secrets();await assert.rejects(norteSandboxRead(c,pas,{},provider(c,options)),e=>e.status===502&&!e.message.includes('PRIVATE_OTHER'));
 }
 const c=secrets(),r=await norteSandboxRead(c,pas,{},provider(c,{records:[],total:'0',pages:'0'}));assert.equal(r.authenticated,true);assert.equal(r.pasAttributionVerified,false);
});
test('falla segura ante red, redirección o credenciales rechazadas; nunca devuelve la respuesta cruda',async()=>{
 for(const mode of ['network','redirect','forbidden']){
  const c=secrets(),fetchImpl=mode==='network'?async()=>{throw Error('PRIVATE_SECRET')}:mode==='redirect'?async()=>new Response('PRIVATE_SECRET',{status:302}):provider(c,{authStatus:403}).fetchImpl;
  await assert.rejects(norteSandboxRead(c,pas,{}, {fetchImpl}),e=>e.status===(mode==='forbidden'?422:502)&&!e.message.includes('PRIVATE_'));
 }
});
test('token revocado se renueva una sola vez para la consulta de lectura',async()=>{
 const c=secrets(),p=provider(c);let count=0;
 await assert.rejects(norteSandboxRead(c,pas,{}, {fetchImpl:(url,opts)=>url.includes('/Polizas/')?(count++,new Response('PRIVATE_BODY',{status:401})):p.fetchImpl(url,opts)}));
 assert.equal(count,2);assert.equal(p.calls.length,2);
});
test('la ruta exige titular, sesión, CSRF, versión, entorno y acción antes de llamar al proveedor',async t=>{
 const f=await fixture();let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected')});
 for(const [as,status] of [['',401],['N-PEER',404],['N-OTHER',404],['N-ADMIN',403]])assert.equal((await f.call(f.path,{as,data:f.verify})).status,status);
 assert.equal((await f.call(f.path,{csrf:false,data:f.verify})).status,403);
 for(const change of [{expectedVersion:0},{authorized:false},{environment:'production'},{action:'emit'},{pasCode:'other'}])assert.ok((await f.call(f.path,{data:{...f.verify,...change}})).status>=400);
 assert.equal(calls,0);
});
test('verificación cifrada conserva ámbitos, no importa cartera, y cambios de claves o PAS invalidan evidencia',async t=>{
 const f=await fixture();t.mock.method(globalThis,'fetch',provider(f.credentials).fetchImpl);
 const r=await f.call(f.path,{data:f.verify});assert.equal(r.status,200);assert.equal(r.data.sandbox.verified,true);assert.equal(r.data.connectionVersion,2);noSecrets(r.data,f.credentials);
 const row=f.DB.db.prepare('SELECT * FROM pilot_connections WHERE id=?').get(f.id);noSecrets(row,f.credentials);assert.equal(row.status,'sandbox_verified');
 const data=await unseal(f.env,row.encrypted_payload,'connection:N-TENANT:N-PAS:norte:2');assert.equal(data.companyAccess.api.clientSecret,f.credentials.clientSecret);
 const work=await f.call('/work/integrations',{method:'GET'});assert.equal(work.data.integrations[0].norteSandbox.verified,true);noSecrets(work.data,f.credentials);
 for(const table of ['work_clients','work_policies'])assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
 const kept=await f.call('/company-setup/norte',{data:{expectedVersion:2,authorized:true,portalUser:'FICTIONAL_PORTAL',portalPassword:'FICTIONAL_PORTAL_SECRET'}});assert.equal(kept.data.record.norteSandbox.verified,true);
 const changed=await f.call('/company-setup/norte',{data:{expectedVersion:3,authorized:true,api:{apiKey:'FICTIONAL_REPLACEMENT'}}});assert.equal(changed.data.record.norteSandbox.verified,false);
});
test('vacío confirma autenticación sin inventar atribución; sólo Superadmin puede delegar con autoría propia',async t=>{
 const f=await fixture();t.mock.method(globalThis,'fetch',provider(f.credentials,{records:[],total:0,pages:0}).fetchImpl);
 const r=await f.call('/supervision/N-PAS'+f.path,{as:'N-ADMIN',data:f.verify});assert.equal(r.status,200);assert.equal(r.data.sandbox.authenticated,true);assert.equal(r.data.sandbox.verified,false);
 const audit=await f.call('/audit',{method:'GET',as:'N-ADMIN'});assert.ok(audit.data.events.some(e=>e.actor_id==='N-ADMIN'&&e.action==='supervision.connection.norte_sandbox_verified'));
});
test('revocación de sesión o cambio concurrente impide guardar y revelar resultados del proveedor',async t=>{
 for(const change of ['session','version']){
  const f=await fixture(),before=f.DB.db.prepare('SELECT encrypted_payload FROM pilot_connections').get();
  t.mock.method(globalThis,'fetch',provider(f.credentials,{afterRead:()=>change==='session'?f.DB.db.prepare('DELETE FROM pilot_sessions WHERE user_id=?').run('N-PAS'):f.DB.db.prepare('UPDATE pilot_connections SET version=2 WHERE id=?').run(f.id)}).fetchImpl);
  const r=await f.call(f.path,{data:f.verify});assert.equal(r.status,change==='session'?401:409);assert.ok(!JSON.stringify(r.data).includes('Cliente ficticio'));assert.deepEqual(f.DB.db.prepare('SELECT encrypted_payload FROM pilot_connections').get(),before);t.mock.restoreAll();
 }
});
