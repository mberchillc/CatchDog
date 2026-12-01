import test from 'node:test';
import assert from 'node:assert/strict';
import {TestDB,TestBucket} from './support/private-harness.mjs';
import worker from '../dist/server/index.js';
import {opaque,digest,seal,unseal} from '../worker/security.js';
const account=700071;
const data={holder_kind:'person',holder_name:'Cliente Ficticio',holder_documentType:'DNI',holder_document:'10000001',holder_tax:'CF',holder_birth:'1990-01-01',holder_civil:'single',holder_email:'ficticio@example.invalid',holder_phone:'+54 11 1111 1111',holder_street:'Calle ficticia 1',holder_locality:'Localidad ficticia',holder_province:'Buenos Aires',holder_postal:'1653',owner_same:'yes',vehicle_brand:'Ficticio',vehicle_model:'Prueba',vehicle_year:'2012',vehicle_version:'LT',vehicle_plate:'ABC123',vehicle_vin:'FICTIONALCHASSIS001',vehicle_engine:'FICTIONALMOTOR001',vehicle_usage:'particular',vehicle_locality:'Localidad ficticia',vehicle_province:'Buenos Aires',vehicle_postal:'1653',vehicle_coverage:'RC',vehicle_gnc:'no',vehicle_tracker:'no',payment_method:'coupon',payment_payer:'Cliente Ficticio',payment_document:'10000001'};
const quoteInput={localidad:{codigo_postal:1653},vehiculo:{infoauto:9999,anio:2012,uso:1,gnc:false,rastreo:0},comision:10,bonificacion:0,periodo:1,cuotas:1,pago:{tipo_pago:'C'},ajuste_suma:0,iva:5};
async function fixture(){
 const DB=new TestDB(),env={DB,BUCKET:new TestBucket(),TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,8).toString('base64')},sessions={},credentials={username:'FICTIONAL_'+opaque(8),password:'FICTIONAL_PASSWORD',subscriptionKey:'FICTIONAL_KEY'};
 for(const [id,role,tenant] of [['ME-PAS','producer','ME-TENANT'],['ME-PEER','producer','ME-TENANT'],['ME-ADMIN','superadmin','ME-TENANT'],['ME-OTHER','producer','ME-OTHER']]){
  DB.db.prepare('INSERT INTO pilot_users(id,username,name,role,tenant_id,password_hash,mfa_secret,access_code_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,id,id,role,tenant,'fixture','','fixture',Date.now());
  const session=opaque(),csrf=opaque();sessions[id]={session,csrf};DB.db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,expires_at,last_seen) VALUES (?,?,?,1,?,?)').run(digest(session),id,csrf,Date.now()+3600000,Date.now());
 }
 async function call(path,{as='ME-PAS',method='POST',data,csrf=true,bytes}={}){
  const s=sessions[as],r=await worker.fetch(new Request('https://turi.test/api/pilot'+path,{method,headers:{Origin:'https://turi.test','Content-Type':bytes?'application/octet-stream':'application/json',...(s?{Cookie:'__Host-turi_session='+s.session,'X-Turi-CSRF':csrf?s.csrf:'invalid'}:{}),'CF-Connecting-IP':'192.0.2.88'},body:method==='GET'?undefined:bytes||JSON.stringify(data||{})}),env);return {status:r.status,data:await r.json()};
 }
 const saved=await call('/company-setup/mercantil',{data:{expectedVersion:0,pasCode:String(account),authorized:true}});assert.equal(saved.status,201);
 const connectionId=saved.data.record.id,payload={pasCode:String(account),qaPreserved:'FICTIONAL_QA',mercantilProduction:{pasCode:String(account),credentials,verifiedPasCode:String(account),verifiedAt:Date.now(),producerName:'Productor ficticio'}};
 DB.db.prepare('UPDATE pilot_connections SET encrypted_payload=? WHERE id=?').run(await seal(env,payload,'connection:ME-TENANT:ME-PAS:mercantil:1'),connectionId);
 const client=await call('/work/clients',{data:{name:'Cliente Ficticio',email:'ficticio@example.invalid',phone:'+541111111111',notes:'',marketingConsent:false}});assert.equal(client.status,201);
 const created=await call('/work/emission',{data:{branch:'Autos',companyId:'mercantil',clientId:client.data.record.id,title:'Expediente ficticio',data}});assert.equal(created.status,201);
 const id=created.data.record.id,path='/work/emission/'+id;
 const record=async()=>{const r=await call(path,{method:'GET'});assert.equal(r.status,200);return r.data.record;};
 const act=async(action,input={},extra={})=>call(path+'/mercantil',{data:{expectedVersion:(await record()).version,environment:'production',authorized:true,action,input,...extra}});
 const approve=async()=>call(path+'/approve',{data:{expectedVersion:(await record()).version,reviewed:true}});
 return {DB,env,call,id,path,record,act,approve,credentials,connectionId};
}
function provider(f,{override,holderStatus='ACTIVO'}={}){
 const calls=[];
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);assert.equal(u.origin,'https://api.mercantilandina.com.ar');assert.equal(options.redirect,'manual');assert.equal(options.headers['Ocp-Apim-Subscription-Key'],f.credentials.subscriptionKey);calls.push({path:u.pathname,method:options.method,body:options.body});
  const custom=await override?.(u,options);if(custom)return custom;
  if(u.pathname==='/credenciales/v2/')return Response.json({access_token:'FICTIONAL_TOKEN',token_type:'Bearer',expires_in:3600});
  assert.equal(options.headers.Authorization,'Bearer FICTIONAL_TOKEN');
  if(u.pathname==='/productores/v1/')return Response.json({datos:[{cuenta:account,nombre:'Productor ficticio'}]});
  if(u.pathname==='/vehiculos/v1/')return Response.json({datos:[{infoauto:9999,nombre:'Ficticio Prueba LT'}],cantidad:1,total:1});
  if(u.pathname.endsWith('/esquemas/auto'))return Response.json({productor:account,datos:[{comision:10,bonificacion:0,descripcion:'Esquema ficticio'}]});
  if(u.pathname==='/cotizaciones/v2/auto')return Response.json({id:910001,productor:{id:account},vehiculo:{nombre:'Ficticio Prueba LT',anio:2012,infoauto:9999},localidad:{id:1,nombre:'Ficticia',codigo_postal:1653,provincia:'Buenos Aires'},suma_asegurada:100000,periodo:1,cuotas:1,resultado:[{codigo_producto:777,producto:'A',texto:'RC',costo:1000,error:'',inspeccion:{opciones:[{id:'AUTOINSPECCION',descripcion:'Bárbara'}]}}]});
  if(u.pathname==='/clientes/v1/personas')return Response.json({id:71,dni:10000001,sexo:'F',nombre:'Cliente',apellido:'Ficticio',estado:holderStatus,iva:{inscripcion:{id:5}},email:'PRIVATE_CONTACT'});
  if(u.pathname.startsWith('/suscripciones/v2/inspecciones/'))return Response.json({url:'https://www.barbara.com.ar/auto?idRepo=90000'});
  if(u.pathname.startsWith('/suscripciones/v2/auto/')){const b=JSON.parse(options.body);assert.equal(b.tomador.dni,10000001);assert.equal(b.vehiculo.dominio,'ABC123');assert.deepEqual(b.pago,{tipoPago:'CONVENIO'});return Response.json({solicitud:910002,poliza:920001,productor:{id:account},estado_solicitud:{codigo:'E',descripcion:'EMISION'}});}
  if(u.pathname==='/polizas/v1/920001/0')return Response.json({poliza:920001,productor:{id:account},tomador:{dni:10000001,sexo:'F'},desde:'2026-12-01',hasta:'2027-12-01',bien:'Ficticio Prueba LT ABC123',cobertura:'RC',pago:'CONVENIO',costo:{moneda:'ARS',premio:1000}});
  if(u.pathname==='/polizas/v1/920001/0/poliza')return Response.json({url:'https://servicios.mercantilandina.com.ar/docs/fictional-policy.pdf'});
  if(u.pathname==='/solicitudes/v1/')return Response.json({items:[]});
  throw Error('Unexpected '+u.pathname);
 };return {calls,fetchImpl};
}
async function prepared(t,options){const f=await fixture(),p=provider(f,options);t.mock.method(globalThis,'fetch',p.fetchImpl);
 for(const [action,input] of [['vehicles',{query:'Ficticio',year:2012}],['schemes',{}],['quote',quoteInput],['existingClient',{dni:10000001,sexo:'F'}]]){const r=await f.act(action,input);assert.equal(r.status,200,JSON.stringify(r.data));}
 return {...f,provider:p};
}
function noSecrets(value,f){const text=JSON.stringify(value);for(const s of [f.credentials.password,f.credentials.subscriptionKey,'FICTIONAL_TOKEN','PRIVATE_CONTACT'])assert.ok(!text.includes(s));}

test('expediente completo: cotiza, vincula tomador, inspecciona, revisa, emite, recupera y registra una única póliza',async t=>{
 const f=await prepared(t),before=f.DB.db.prepare('SELECT encrypted_payload FROM pilot_connections WHERE id=?').get(f.connectionId);
 assert.equal((await f.act('inspection',{codigo_producto:777,opcion:'AUTOINSPECCION',dominio:'ABC123',apellido:'Ficticio',nombre:'Cliente'})).status,200);
 assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,409);
 const a=await f.approve();assert.equal(a.status,200,JSON.stringify(a.data));
 const review=await f.act('review',{codigo_producto:777});assert.equal(review.status,200,JSON.stringify(review.data));assert.equal(review.data.state.review.vehicle.dominio,'ABC123');
 assert.equal((await f.act('subscribe',{}, {confirmed:false})).status,409);
 const issued=await f.act('subscribe',{}, {confirmed:true});assert.equal(issued.status,200,JSON.stringify(issued.data));assert.equal(issued.data.state.subscription.issued,true);noSecrets(issued.data,f);
 for(let i=0;i<2;i++){const doc=await f.act('policyDocument');assert.equal(doc.status,200,JSON.stringify(doc.data));assert.match(doc.data.result.documentUrl,/^https:\/\/servicios\.mercantilandina/);}
 assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_policies').get().n,1);assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,409);assert.equal(f.provider.calls.filter(c=>c.method==='POST'&&c.path.includes('/suscripciones/v2/auto/')).length,1);
 assert.deepEqual(f.DB.db.prepare('SELECT encrypted_payload FROM pilot_connections WHERE id=?').get(f.connectionId),before);
 const row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(f.id);noSecrets(row,f);assert.equal(row.status,'issued');
});
test('sesión, titular, CSRF, entorno, versión y revisión impiden emisión antes de llamar al proveedor',async t=>{
 const f=await fixture();let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('Unexpected')});
 for(const [as,status] of [['',401],['ME-PEER',404],['ME-OTHER',404],['ME-ADMIN',403]])assert.equal((await f.call(f.path+'/mercantil',{as,data:{expectedVersion:1,authorized:true,environment:'production',action:'vehicles',input:{query:'Ficticio',year:2012}}})).status,status);
 for(const change of [{expectedVersion:0},{environment:'qa'},{authorized:false},{action:'subscribe',confirmed:true},{url:'https://intruso.test'}])assert.ok((await f.call(f.path+'/mercantil',{data:{expectedVersion:1,authorized:true,environment:'production',action:'vehicles',input:{query:'Ficticio',year:2012},...change}})).status>=400);
 assert.equal((await f.call(f.path+'/mercantil',{csrf:false,data:{}})).status,403);assert.equal(calls,0);
});
test('editar la planilla invalida la aprobación y la cotización; conserva el intento antes de volver a cotizar',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);const r=await f.record();
 const saved=await f.call(f.path,{data:{expectedVersion:r.version,data:{...r.data,vehicle_postal:'1654'}}});assert.equal(saved.status,200);assert.equal(saved.data.record.finalApproval,undefined);
 assert.equal((await f.act('review',{codigo_producto:777})).status,409);
 assert.equal((await f.act('newQuote')).status,200);const now=await f.record();assert.equal(now.mercantilProduction.quote,undefined);assert.equal(now.mercantilProduction.attempts[0].quote.id,'910001');
});

test('corregir contacto conserva la cotización y exige aprobar otra vez la planilla completa',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);
 const r=await f.record(),saved=await f.call(f.path,{data:{expectedVersion:r.version,data:{...r.data,holder_phone:'+54 11 2222 2222'}}});assert.equal(saved.status,200);assert.equal(saved.data.record.finalApproval,undefined);
 assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,409);assert.equal((await f.act('review',{codigo_producto:777})).status,409);
 assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);assert.equal((await f.record()).mercantilProduction.quote.id,'910001');
 assert.equal(f.provider.calls.filter(x=>x.method==='POST'&&x.path==='/cotizaciones/v2/auto').length,1);
});

test('respuesta sin productor queda pendiente de revisión y no permite repetir una cotización',async t=>{
 const f=await fixture(),p=provider(f,{override:u=>u.pathname==='/cotizaciones/v2/auto'?Response.json({id:910001,resultado:[]}):undefined});t.mock.method(globalThis,'fetch',p.fetchImpl);
 assert.equal((await f.act('vehicles',{query:'Ficticio',year:2012})).status,200);assert.equal((await f.act('schemes')).status,200);
 const r=await f.act('quote',quoteInput);assert.equal(r.status,502);assert.ok(r.data.state.unresolved);assert.equal((await f.act('quote',quoteInput)).status,409);
});

test('documento oficial requiere póliza del mismo productor y tomador, y un enlace de Mercantil',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,200);
 let foreign=true;const p=provider(f,{override:u=>u.pathname==='/polizas/v1/920001/0'&&foreign?Response.json({poliza:920001,productor:{id:700072},tomador:{dni:10000001,sexo:'F'}}):u.pathname.endsWith('/poliza')?Response.json({url:'https://foreign.example/secret.pdf'}):undefined});t.mock.method(globalThis,'fetch',p.fetchImpl);
 assert.equal((await f.act('policyDocument')).status,502);assert.equal(p.calls.some(x=>x.path.endsWith('/poliza')),false);foreign=false;
 assert.equal((await f.act('policyDocument')).status,502);assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_policies').get().n,0);
});
test('resultado incierto no se reenvía; el intento y sus datos quedan cifrados para recuperar',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);
 let sends=0;const p=provider(f,{override:u=>u.pathname.startsWith('/suscripciones/v2/auto/')?(sends++,new Response('{}',{status:503})):undefined});t.mock.method(globalThis,'fetch',p.fetchImpl);
 const r=await f.act('subscribe',{}, {confirmed:true});assert.equal(r.status,422);assert.ok(r.data.state.unresolved);
 assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,409);assert.equal((await f.act('newQuote')).status,409);assert.equal(sends,1);
 assert.equal((await f.act('requests')).status,200);assert.ok((await f.record()).mercantilProduction.unresolved);
});
test('se guarda una respuesta del proveedor aunque venza la sesión, pero no se entrega sin autenticación',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);
 const p=provider(f,{override:u=>{if(u.pathname.startsWith('/suscripciones/v2/auto/'))f.DB.db.prepare('DELETE FROM pilot_sessions WHERE user_id=?').run('ME-PAS');}});t.mock.method(globalThis,'fetch',p.fetchImpl);
 assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,401);
 const row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(f.id),payload=await unseal(f.env,row.payload,'emission:ME-TENANT:ME-PAS:'+f.id);assert.equal(payload.mercantilProduction.subscription.issued,true);assert.equal(payload.mercantilProduction.operation.status,'completed');
});
test('Superadmin usa el mismo expediente y registra su autoría al revisar desde la vista PAS',async t=>{
 const f=await prepared(t);const r=await f.record();const a=await f.call('/supervision/ME-PAS'+f.path+'/approve',{as:'ME-ADMIN',data:{expectedVersion:r.version,reviewed:true}});assert.equal(a.status,200);
 const reviewed=await f.call('/supervision/ME-PAS'+f.path+'/mercantil',{as:'ME-ADMIN',data:{expectedVersion:a.data.record.version,environment:'production',authorized:true,action:'review',input:{codigo_producto:777}}});assert.equal(reviewed.status,200,JSON.stringify(reviewed.data));const state=await f.record();assert.equal(state.mercantilProduction.operation.actorId,'ME-ADMIN');assert.equal(state.owner_id,'ME-PAS');
});
test('Productor corrige y reenvía para verificar: conserva la respuesta original y revoca el enlace anterior',async()=>{
 const f=await fixture();let r=await f.record();const initial=await f.call(f.path+'/share',{data:{expectedVersion:r.version}});assert.equal(initial.status,200);
 const grant={id:f.id,...Object.fromEntries(new URLSearchParams(new URL(initial.data.url).hash.slice(1)))};
 const first=await f.call('/public/emission/submit',{as:'',data:{...grant,data:{...r.data,holder_street:'Domicilio incorrecto'},consent:true,fileIds:[]}});assert.equal(first.status,201);
 r=await f.record();const corrected=await f.call(f.path,{data:{expectedVersion:r.version,data:{...r.data,holder_street:'Domicilio corregido por Productor'}}});assert.equal(corrected.status,200);
 const resend=await f.call(f.path+'/share',{data:{expectedVersion:corrected.data.record.version,verification:true}});assert.equal(resend.status,200);
 const nextGrant={id:f.id,...Object.fromEntries(new URLSearchParams(new URL(resend.data.url).hash.slice(1)))};
 assert.equal((await f.call('/public/emission/prepare',{as:'',data:grant})).status,403);
 const pre=await f.call('/public/emission/prepare',{as:'',data:nextGrant});assert.equal(pre.status,200);assert.equal(pre.data.verification,true);assert.equal(pre.data.prefill.holder_street,'Domicilio corregido por Productor');assert.ok(pre.data.changedFields.some(x=>x.key==='holder_street'));assert.equal(pre.data.notes,undefined);
 assert.equal((await f.call('/public/emission/submit',{as:'',data:{...nextGrant,data:pre.data.prefill,consent:true,fileIds:[]}})).status,400);
 const final=await f.call('/public/emission/submit',{as:'',data:{...nextGrant,data:pre.data.prefill,consent:true,finalVerification:true,fileIds:[]}});assert.equal(final.status,201);
 r=await f.record();assert.equal(r.response.confirmedProducerData,true);assert.equal(r.clientResponses[0].data.holder_street,'Domicilio incorrecto');assert.notEqual(r.response_id,r.clientResponses[0].responseId);
 const notifications=await f.call('/work/emission/notifications',{method:'GET'});assert.equal(notifications.data.unread,1);
});
test('cliente puede corregir la verificación; la respuesta queda para nueva revisión del Productor',async()=>{
 const f=await fixture(),r=await f.record(),resend=await f.call(f.path+'/share',{data:{expectedVersion:r.version,verification:true}}),grant={id:f.id,...Object.fromEntries(new URLSearchParams(new URL(resend.data.url).hash.slice(1)))};
 const result=await f.call('/public/emission/submit',{as:'',data:{...grant,data:{...r.data,holder_phone:'+54 11 2222 2222'},consent:true,finalVerification:true,fileIds:[]}});assert.equal(result.status,201);
 const now=await f.record();assert.equal(now.response.confirmedProducerData,false);assert.equal(now.response.data.holder_phone,'+54 11 2222 2222');assert.equal(now.data.holder_phone,data.holder_phone);
});
async function upload(f,{as='ME-PAS',caseId=f.id,uploadId=crypto.randomUUID()}={}){
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'),meta=Buffer.from(JSON.stringify({caseId,filename:'original-ficticio.png',bytes:bytes.length,sha256:digest(bytes),uploadId,photoType:'registration_front'})),body=Buffer.alloc(4+meta.length+bytes.length);body.writeUInt32BE(meta.length);meta.copy(body,4);bytes.copy(body,4+meta.length);
 return f.call(f.path+'/upload',{as,bytes:body});
}
test('PAS agrega documentos al caso, aislados y cifrados; incorpora originales al cliente sin perder los anteriores',async()=>{
 const f=await fixture();assert.equal((await upload(f,{as:'ME-PEER'})).status,404);assert.equal((await upload(f,{caseId:'otra-cosa'})).status,403);
 const a=await upload(f);assert.equal(a.status,201,JSON.stringify(a.data));let r=await f.record();assert.equal(r.files.length,1);assert.equal(r.files[0].uploadedByProducer,'ME-PAS');
 const client=f.DB.db.prepare('SELECT version FROM work_clients WHERE id=?').get(r.client_id);
 const incorporated=await f.call(f.path+'/incorporate',{data:{expectedVersion:r.version,expectedClientVersion:client.version,clientId:r.client_id,data:r.data,reviewed:true}});assert.equal(incorporated.status,200,JSON.stringify(incorporated.data));assert.equal(incorporated.data.filesImported,1);assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_documents').get().n,1);
 const b=await upload(f);assert.equal(b.status,201);r=await f.record();assert.equal(r.files.length,2);assert.equal(r.files.filter(x=>x.imported).length,1);
});
test('agregar documentación después de revisar obliga a aprobar de nuevo antes de emitir',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);assert.equal((await upload(f)).status,201);
 const before=f.provider.calls.length;assert.equal((await f.act('subscribe',{}, {confirmed:true})).status,409);assert.equal(f.provider.calls.length,before);
});
test('mientras se procesa la orden, volver a guardar o reenviar no pisa el resultado',async t=>{
 const f=await prepared(t);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review',{codigo_producto:777})).status,200);
 let entered,release;const started=new Promise(r=>entered=r),pending=new Promise(r=>release=r),p=provider(f,{override:async u=>{if(u.pathname.startsWith('/suscripciones/v2/auto/')){entered();await pending;}}});t.mock.method(globalThis,'fetch',p.fetchImpl);
 const emission=f.act('subscribe',{}, {confirmed:true});await started;const r=await f.record();assert.equal(r.status,'insurer_pending');
 assert.equal((await f.call(f.path,{data:{expectedVersion:r.version,data:r.data}})).status,409);assert.equal((await f.call(f.path+'/share',{data:{expectedVersion:r.version,verification:true}})).status,409);
 release();assert.equal((await emission).status,200);assert.equal((await f.record()).mercantilProduction.subscription.issued,true);
});
