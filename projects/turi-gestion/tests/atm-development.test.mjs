import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import worker from '../dist/server/index.js';
import {TestDB} from './support/private-harness.mjs';
import {opaque,digest,unseal} from '../worker/security.js';
import {atmDevelopmentRead} from '../worker/atm-development.js';

// Exclusively synthetic accounts, credentials, vendors and plans. No hosted data.
const vendor='0000070009',credentials=()=>({username:'FICTIONAL_'+opaque(8),password:'FICTIONAL_SECRET'});
function provider(c,{seller,plans,afterPlans,status=200}={}){
 const calls=[],fetchImpl=async(url,o)=>{const u=new URL(url);assert.equal(u.origin,'https://wsatm-dev.atmseguros.com.ar');assert.equal(o.redirect,'manual');calls.push({url:u,path:u.pathname,options:o});
  if(u.pathname==='/api/v1/ws_vendedores'){assert.equal(o.method,'POST');assert.deepEqual(JSON.parse(o.body),{usuario:c.username,password:c.password});return status!==200?new Response('PRIVATE_BODY',{status}):Response.json({error:false,errores:[],vendedores:seller??[{usuario:c.username,prodlargo:vendor,apellido:'Productor exclusivamente ficticio',inspeccion:'S'}]});}
  assert.equal(u.pathname,'/api/v1/get_plans');assert.equal(o.method,'GET');assert.equal(u.searchParams.get('usa'),c.username);assert.equal(u.searchParams.get('vendedor'),vendor);assert.ok(['3','4'].includes(u.searchParams.get('seccion')));assert.ok(!u.href.includes(c.password));afterPlans?.();return Response.json(plans??[{Plan:'02',Descripcion:'Plan de prueba',FormaDePago:'TARJETA',FormaDePagoCodigo:3}]);
 };return {fetchImpl,calls};
}
const noSecrets=(v,c)=>{const s=JSON.stringify(v);for(const secret of [c.username,c.password,'PRIVATE_BODY','PRIVATE_OTHER'])assert.ok(!s.includes(secret));};
async function fixture(){
 const DB=new TestDB(),env={DB,TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,5).toString('base64')},sessions={},c=credentials();
 for(const [id,role,tenant] of [['A-PAS','producer','A-TENANT'],['A-PEER','producer','A-TENANT'],['A-OTHER','producer','OTHER'],['A-ADMIN','superadmin','A-TENANT']]){DB.db.prepare('INSERT INTO pilot_users(id,username,name,role,tenant_id,password_hash,mfa_secret,access_code_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,id,id,role,tenant,'fixture-no-login','','fixture-code',Date.now());const token=opaque(),csrf=opaque();sessions[id]={token,csrf};DB.db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,expires_at,last_seen) VALUES(?,?,?,1,?,?)').run(digest(token),id,csrf,Date.now()+3600000,Date.now());}
 async function call(path,{as='A-PAS',method='POST',data,csrf=true}={}){const s=sessions[as],r=await worker.fetch(new Request('https://turi.test/api/pilot'+path,{method,headers:{Origin:'https://turi.test','Content-Type':'application/json',...(s?{Cookie:'__Host-turi_session='+s.token,'X-Turi-CSRF':csrf?s.csrf:'invalid'}:{}),'CF-Connecting-IP':'192.0.2.90'},body:method==='GET'?undefined:JSON.stringify(data??{})}),env);return {status:r.status,data:await r.json()};}
 const setup={expectedVersion:0,pasCode:'70009',atmVendorCode:vendor,api:c,authorized:true};const result=await call('/company-setup/atm',{data:setup});assert.equal(result.status,201,JSON.stringify(result.data));const id=result.data.record.id;
 const stored=async()=>{const row=DB.db.prepare('SELECT * FROM pilot_connections WHERE id=?').get(id);return {row,data:await unseal(env,row.encrypted_payload,`connection:A-TENANT:A-PAS:atm:${row.version}`)}};
 return {DB,env,c,call,id,path:'/connections/'+id+'/atm-development',stored,verify:{expectedVersion:1,environment:'development',action:'verify',authorized:true,section:3}};
}
test('verifica usuario y vendedor conservando ceros, consulta planes reales de la sección y proyecta sin secretos',async()=>{
 const c=credentials(),p=provider(c),r=await atmDevelopmentRead(c,vendor,{section:4},p);assert.equal(r.vendorVerified,true);assert.equal(r.section,4);assert.equal(r.plans[0].code,'02');assert.equal(r.issuanceEnabled,false);assert.equal(r.automaticQuotes,false);noSecrets(r,c);
 const n=p.calls.length;for(const q of [{section:19},{url:'https://intruso.invalid'},{environment:'production'},{section:0}])await assert.rejects(atmDevelopmentRead(c,vendor,q,p));assert.equal(p.calls.length,n);await assert.rejects(atmDevelopmentRead(c,'70009',{},p));
});
test('rechaza otro vendedor, usuario ajeno y planes inválidos sin mostrar información del proveedor',async()=>{
 const c=credentials();for(const seller of [[{usuario:c.username,prodlargo:'0000070010',apellido:'PRIVATE_OTHER',inspeccion:'S'}],[{usuario:'OTHER_USER',prodlargo:vendor,apellido:'PRIVATE_OTHER',inspeccion:'S'}],[]])await assert.rejects(atmDevelopmentRead(c,vendor,{},provider(c,{seller})),e=>e.code==='ATM_DEVELOPMENT_SCOPE'&&!e.message.includes('PRIVATE_'));
 for(const plans of [{success:false},[{Plan:'bad<code>',Descripcion:'Test',FormaDePago:'EFVO',FormaDePagoCodigo:0}],Array(101).fill({})])await assert.rejects(atmDevelopmentRead(c,vendor,{},provider(c,{plans})),e=>e.code==='ATM_DEVELOPMENT_PLANS');
 assert.equal((await atmDevelopmentRead(c,vendor,{},provider(c,{plans:[]}))).plans.length,0);
});
test('fallas, redirecciones y respuestas excesivas no filtran credenciales ni llaman producción',async()=>{
 const c=credentials();for(const status of [302,401,403,500])await assert.rejects(atmDevelopmentRead(c,vendor,{},provider(c,{status})),e=>!e.message.includes('PRIVATE_BODY'));
 await assert.rejects(atmDevelopmentRead(c,vendor,{},provider(c,{status:500})),e=>e.code==='ATM_DEVELOPMENT_PROVIDER'&&e.message.includes('HTTP 500')&&e.message.includes('verificar el vendedor'));
 await assert.rejects(atmDevelopmentRead(c,vendor,{}, {fetchImpl:async()=>{throw Error(c.password)}}),e=>e.code==='ATM_DEVELOPMENT_UNAVAILABLE'&&!e.message.includes(c.password));
 await assert.rejects(atmDevelopmentRead(c,vendor,{}, {fetchImpl:async()=>new Response('x'.repeat(512*1024+1))}),e=>e.code==='ATM_DEVELOPMENT_RESPONSE');
});
test('sesión, titular, CSRF, versión, entorno y acción se comprueban antes de la llamada externa',async t=>{
 const f=await fixture();let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected')});
 for(const [as,status] of [['',401],['A-PEER',404],['A-OTHER',404],['A-ADMIN',403]])assert.equal((await f.call(f.path,{as,data:f.verify})).status,status);
 assert.equal((await f.call(f.path,{csrf:false,data:f.verify})).status,403);
 for(const [data,status] of [[{...f.verify,expectedVersion:2},409],[{...f.verify,environment:'production'},400],[{...f.verify,action:'emit'},400],[{...f.verify,url:'https://intruso.invalid'},400]])assert.equal((await f.call(f.path,{data})).status,status);
 assert.equal(calls,0);
});
test('guarda la verificación cifrada, preserva el código PAS corto y conserva o invalida la prueba según la configuración',async t=>{
 const f=await fixture(),p=provider(f.c);t.mock.method(globalThis,'fetch',p.fetchImpl);const result=await f.call(f.path,{data:f.verify});assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.connectionVersion,2);noSecrets(result.data,f.c);
 let stored=await f.stored();assert.equal(stored.data.pasCode,'70009');assert.equal(stored.data.atmDevelopment.vendorCode,vendor);assert.ok(!stored.row.encrypted_payload.includes(f.c.password));
 const overview=await f.call('/work/integrations',{method:'GET'});assert.equal(overview.data.integrations[0].atmDevelopment.verified,true);noSecrets(overview.data,f.c);
 const same=await f.call('/company-setup/atm',{data:{expectedVersion:2,api:{username:'',password:''},authorized:true,atmVendorCode:''}});assert.equal(same.data.record.atmDevelopment.verified,true);
 const changed=await f.call('/company-setup/atm',{data:{expectedVersion:3,api:{username:f.c.username,password:'NEW_FICTIONAL_SECRET'},authorized:true}});assert.equal(changed.data.record.atmDevelopment.verified,false);assert.equal(changed.data.record.atmDevelopment.vendorConfigured,true);
 assert.equal((await f.call('/work/overview',{method:'GET'})).data.policies.length,0);
});
test('la supervisión registra al Superadmin y rechaza respuesta tardía tras revocar la sesión',async t=>{
 const f=await fixture(),p=provider(f.c);t.mock.method(globalThis,'fetch',p.fetchImpl);let r=await f.call('/supervision/A-PAS'+f.path,{as:'A-ADMIN',data:f.verify});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(f.DB.db.prepare("SELECT actor_id FROM pilot_audit WHERE action='supervision.connection.atm_development_verified'").get().actor_id,'A-ADMIN');
 const next=provider(f.c,{afterPlans:()=>f.DB.db.prepare("DELETE FROM pilot_sessions WHERE user_id='A-PAS'").run()});t.mock.method(globalThis,'fetch',next.fetchImpl);r=await f.call(f.path,{data:{...f.verify,expectedVersion:2}});assert.equal(r.status,401);assert.equal((await f.stored()).row.version,2);
});
test('ficha ATM guarda, verifica con la nueva versión, muestra planes, limpia claves y escapa respuestas',async()=>{
 const dom=new JSDOM('<main></main>',{url:'https://turi.test',runScripts:'outside-only'}),w=dom.window,calls=[];w.eval(readFileSync('public/company-setup.js','utf8'));
 const ctx={user:{id:'FICTITIOUS',role:'producer'},companies:JSON.parse(readFileSync('worker/company-catalog.json','utf8')),modal(_title,html){w.document.querySelector('main').innerHTML=html;},changed(){},expired(){throw Error('unexpected')},request:async(path,method,data)=>{calls.push({path,method,data});if(!method)return {record:{version:0,apiConfigured:{},atmDevelopment:{}}};if(path==='/company-setup/atm')return {record:{id:'ATM-FICTITIOUS',version:1}};assert.equal(path,'/connections/ATM-FICTITIOUS/atm-development');return {connectionVersion:2,producerName:'<script>bad()</script>',message:'Prueba correcta',inspectionAllowed:true,plans:[{code:'02',description:'<img src=x onerror=bad()>',payment:'TARJETA'}]};}};
 try{w.TuriCompanySetup.configure(ctx);await w.TuriCompanySetup.open('atm');const f=w.document.querySelector('form');f.elements.pasCode.value='70009';f.elements.atmVendorCode.value=vendor;f.elements.api_username.value='FICTIONAL_USER';f.elements.api_password.value='FICTIONAL_SECRET';f.elements.authorized.checked=true;
  f.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:f.querySelector('[value="atm-verify"]')}));for(let i=0;i<100&&f.dataset.busy!=='0';i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(f.dataset.busy,'0');assert.equal(calls[1].data.atmVendorCode,vendor);assert.equal(calls[2].data.expectedVersion,1);assert.equal(calls[2].data.environment,'development');assert.equal(f.dataset.version,'2');assert.equal(f.elements.api_password.value,'');assert.equal(f.elements.api_username.value,'');assert.equal(f.querySelectorAll('#atm-development-result script,#atm-development-result img').length,0);assert.ok(f.textContent.includes('<script>bad()</script>'));assert.equal(w.localStorage.length,0);
 }finally{dom.window.close();}
});
