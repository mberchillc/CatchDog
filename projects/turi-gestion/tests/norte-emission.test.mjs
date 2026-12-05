import test from 'node:test';
import assert from 'node:assert/strict';
import {TestDB,TestBucket} from './support/private-harness.mjs';
import worker from '../dist/server/index.js';
import {norteCatalogProbe} from '../worker/norte-emission.js';
import {opaque,digest,seal,unseal,sealFile} from '../worker/security.js';
const account=700079;
const data={holder_kind:'person',holder_name:'Cliente Ficticio',holder_documentType:'DNI',holder_document:'11000003',holder_tax:'CF',holder_birth:'1996-03-12',holder_civil:'single',holder_email:'ficticio@example.invalid',holder_phone:'+541111111111',holder_street:'Calle ficticia 133',holder_locality:'Localidad ficticia',holder_province:'Buenos Aires',holder_postal:'1653',owner_same:'yes',vehicle_brand:'FIAT',vehicle_model:'FICTICIO',vehicle_year:'2025',vehicle_version:'PRUEBA',vehicle_plate:'ABC123',vehicle_vin:'FICTIONALCHASSIS001',vehicle_engine:'FICTIONALMOTOR001',vehicle_usage:'particular',vehicle_locality:'Localidad ficticia',vehicle_province:'Buenos Aires',vehicle_postal:'1653',vehicle_coverage:'RC',vehicle_value:'1000000.00',vehicle_gnc:'no',vehicle_tracker:'no',payment_method:'coupon',payment_payer:'Cliente Ficticio',payment_document:'11000003'};
const draft={n_env:'production',n_nationality:'1',n_rama:'4',n_brand:'FIA',n_model:'TEST',n_version:'FAKE',n_use:'1',n_rc:'1',n_adjust:'10',n_province:'1',n_locality:'16530',n_holderProvince:'1',n_holderLocality:'16530',n_start:'2026-12-05',n_installments:'4',n_alternative:'1',n_name:'Cliente',n_surname:'Ficticio',n_sex:'F',n_cuil:'27110000036',n_iibb:'1',n_pep:'NO',n_obligated:'NO',n_street:'Calle ficticia',n_number:'133'};
async function fixture(environment='production'){
 const DB=new TestDB(),BUCKET=new TestBucket(),env={DB,BUCKET,TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,9).toString('base64')},sessions={},credentials={clientId:'FICTIONAL_'+opaque(8),clientSecret:'FICTIONAL_SECRET',apiKey:'FICTIONAL_KEY'};
 for(const [id,role,tenant]of [['NE-PAS','producer','NE-TENANT'],['NE-PEER','producer','NE-TENANT'],['NE-ADMIN','superadmin','NE-TENANT'],['NE-OTHER','producer','NE-OTHER']]){DB.db.prepare('INSERT INTO pilot_users(id,username,name,role,tenant_id,password_hash,mfa_secret,access_code_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,id,id,role,tenant,'fixture','','fixture',Date.now());const token=opaque(),csrf=opaque();sessions[id]={token,csrf};DB.db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,expires_at,last_seen) VALUES(?,?,?,1,?,?)').run(digest(token),id,csrf,Date.now()+3600000,Date.now());}
 const call=async(path,{as='NE-PAS',method='POST',data,csrf=true}={})=>{const s=sessions[as],r=await worker.fetch(new Request('https://turi.test/api/pilot'+path,{method,headers:{Origin:'https://turi.test','Content-Type':'application/json',...(s?{Cookie:'__Host-turi_session='+s.token,'X-Turi-CSRF':csrf?s.csrf:'bad'}:{}),'CF-Connecting-IP':'192.0.2.79'},body:method==='GET'?undefined:JSON.stringify(data||{})}),env);return {status:r.status,data:await r.json()};};
 const saved=await call('/company-setup/norte',{data:{expectedVersion:0,pasCode:String(account),authorized:true,api:credentials}});assert.equal(saved.status,201,JSON.stringify(saved));const connectionId=saved.data.record.id,row=DB.db.prepare('SELECT * FROM pilot_connections WHERE id=?').get(connectionId),p=await unseal(env,row.encrypted_payload,'connection:NE-TENANT:NE-PAS:norte:1');
 const access={...p,norteProduction:{pasCode:String(account),verifiedPasCode:String(account),credentials,credentialHash:digest(JSON.stringify([credentials.clientId,credentials.clientSecret,credentials.apiKey])),verifiedAt:Date.now(),producerName:'Productor ficticio'},norteFlowCheck:{pasCode:String(account),credentialHash:digest(JSON.stringify([credentials.clientId,credentials.clientSecret,credentials.apiKey])),verifiedAt:Date.now(),stages:[1,2,3]}};
 DB.db.prepare('UPDATE pilot_connections SET encrypted_payload=? WHERE id=?').run(await seal(env,access,'connection:NE-TENANT:NE-PAS:norte:1'),connectionId);
 const client=await call('/work/clients',{data:{name:'Cliente Ficticio',email:data.holder_email,phone:data.holder_phone,notes:'',marketingConsent:false}});assert.equal(client.status,201);
 const created=await call('/work/emission',{data:{branch:'Autos',companyId:'norte',clientId:client.data.record.id,title:'Norte ficticio',data,providerDraft:{...draft,n_env:environment}}});assert.equal(created.status,201,JSON.stringify(created));const id=created.data.record.id,path='/work/emission/'+id;
 const record=async()=>{const r=await call(path,{method:'GET'});assert.equal(r.status,200);return r.data.record;};
 const act=async(action,input={},extra={})=>call(path+'/norte',{data:{expectedVersion:(await record()).version,environment,authorized:true,action,input,...extra}});
 const approve=async()=>call(path+'/approve',{data:{expectedVersion:(await record()).version,reviewed:true}});
 const fileId=opaque(16),bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1kAAAAASUVORK5CYII=','base64'),aad='document:NE-TENANT:NE-PAS:'+fileId,objectKey='fictional/'+fileId;
 await BUCKET.put(objectKey,await sealFile(env,bytes,aad));DB.db.prepare("INSERT INTO work_emission_files(id,case_id,tenant_id,owner_id,upload_id,object_key,payload,mime,bytes,fingerprint,state,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'ready','fixture',9999999999999,?)").run(fileId,id,'NE-TENANT','NE-PAS',opaque(16),objectKey,await seal(env,{sha256:digest(bytes),filename:'original.png',photoType:'front'},'meta:'+aad),'image/png',bytes.length,digest(bytes),Date.now());
 return {DB,env,call,id,path,record,act,approve,credentials,connectionId,fileId,sessions};
}
function provider(f,{override}={}){
 const calls=[];let loaded=0;const fetchImpl=async(url,o)=>{const u=new URL(url);assert.equal(u.origin,'https://api.elnorte.com.ar');assert.equal(o.redirect,'manual');const b=o.headers['Content-Type']==='application/x-www-form-urlencoded'?Object.fromEntries(new URLSearchParams(o.body)):JSON.parse(o.body);calls.push({path:u.pathname,body:b});const custom=await override?.(u,b);if(custom)return custom;
 if(u.pathname.endsWith('/access_token'))return Response.json({access_token:'PRIVATE_TOKEN',token_type:'Bearer',expires_in:3600});assert.equal(o.headers.Authorization,'Bearer PRIVATE_TOKEN');
 if(u.pathname.endsWith('/Marcas/Lista'))return Response.json({Resultado:[{Id:'FIA',Nombre:'FIAT'}]});
 if(u.pathname.endsWith('/Modelos/Lista'))return Response.json({Resultado:[{Id:'TEST',Nombre:'FICTICIO'}]});
 if(u.pathname.endsWith('/SubModelos/Lista'))return Response.json({Resultado:[{Id:'FAKE',Nombre:'PRUEBA'}]});
 if(u.pathname.endsWith('/SubModelos/Get'))return Response.json({Marca:{Id:'FIA',Nombre:'FIAT'},Modelo:{Id:'TEST',Nombre:'FICTICIO'},SubModelo:{Id:'FAKE',Nombre:'PRUEBA'},Usos:[{Id:1,Descripcion:'PARTICULAR'}],Valores:[{Anio:2025,Valor:'1000000.00'}],Limites:[{Codigo:1,Importe:'208000000.00'}],AjustesAutomaticos:[{Id:10,Nombre:'10%'}],Patentes:[{Id:'C',Descripcion:'Anterior',Mascara:'aaa999'}]});
 if(u.pathname.endsWith('/Localidades/Lista'))return Response.json({Resultado:[{LocalidadId:16530,Nombre:'Ficticia',NombreCompleto:'(1653) FICTICIA'}]});
 if(u.pathname.endsWith('/Cotizar'))return Response.json({Cotizacion:{Numero:910000,IntNumero:account,Vehiculos:[{Numero:1,Dominio:'ABC123',MarcaId:'FIA',ModeloId:'TEST',SubModeloId:'FAKE',Anio:2025,Alternativas:[{Numero:1,PlanCobertura:{Id:1,Letra:'A',Descripcion:'RC ficticia'},Prima:'800.00',PremioContado:'1000.00',PremioFinanciado:'1100.00',CuotaImporte:'275.00'}]}],AES_Key:'PRIVATE_AES'}});
 if(u.pathname.endsWith('/Confirmar'))return Response.json({Numero:'910000',FechaExpiracion:'2099-12-31',Prima:'800.00',PremioContado:'1000.00',PremioFinanciado:'1100.00',Cuotas:{Cantidad:4,Importe:'275.00'}});
 if(u.pathname.endsWith('/Fotos'))return Response.json({Vehiculos:[{Numero:1,Grupos:[{Descripcion:'VEHÍCULO',Obligatorias:true,Fotos:[{Nombre:'Frente',FotoTipoId:'VEHICULO_1_0',Minimo:1,Maximo:1,Cargadas:loaded}]}]}]});
 if(u.pathname.endsWith('/FotoCargar')){assert.ok(b.FotoBase64);loaded=1;return Response.json({Ok:true,PermiteSolicitar:true});}
 if(u.pathname.endsWith('/FotosBorrar')){loaded=0;return Response.json({Ok:true});}
 if(u.pathname.endsWith('/Cotizaciones/Get'))return Response.json({Resultado:{CotizacionNumero:910000,IntNumero:account,FechaExpiracion:'2099-12-31',PremioContado:'1000.00',PremioFinanciado:'1100.00',Cuotas:{Cantidad:4,Importe:'275.00'},Vehiculos:[{Numero:1,Dominio:'ABC123',MarcaId:'FIA',ModeloId:'TEST',SubModeloId:'FAKE',Anio:2025,Alternativas:[{Numero:1,PlanCobertura:{Id:1,Descripcion:'RC ficticia'},Prima:'800.00',Premio:'1100.00',CuotaImporte:'275.00'}]}]}});
 if(u.pathname.endsWith('/Solicitud')){assert.equal(b.Tomador.Documento.Numero,data.holder_document);assert.equal(b.Vehiculos[0].Dominio,data.vehicle_plate);assert.equal(b.MedioPago.Tipo,'REC');assert.ok(!JSON.stringify(b).includes('TipoPersona'));return Response.json({Ok:true,Resultado:{SolicitudNumero:920000,CotizacionNumero:910000,Estado:'Ingresada'}});}
 if(u.pathname.endsWith('/Solicitudes/Lista'))return Response.json({Paginado:{PaginasTotales:1,RegistrosTotales:1},Resultado:[{SolicitudNumero:920000,CotizacionNumero:910000,PolizaNumero:930000,Estado:'EMI'}]});
 if(u.pathname.endsWith('/Consultas/Vigentes'))return Response.json({Paginado:{PaginasTotales:1,RegistrosTotales:1},Resultado:[{PolizaNumero:930000,OperacionNumero:940000,Productor:{Id:account},PolizaDescripcion:'Ficticia'}]});
 if(u.pathname.endsWith('/Polizas/Get'))return Response.json({Poliza:{Numero:930000,Vendedor:{Numero:account},FechaInicio:'2026-12-05',FechaFin:'2027-12-05',EstadoContrato:{Codigo:0},EstadoVigencia:{Codigo:'VIG'},Informacion:{Descripcion:'Ficticia'}}});
 if(u.pathname.endsWith('/Documentos/Descargar'))return Response.json({Url:'https://api.elnorte.com.ar/docs/fictional-policy.pdf'});
 throw Error('Unexpected '+u.pathname);
 };return {calls,fetchImpl};
}
async function quoted(t,options){const f=await fixture(),p=provider(f,options);t.mock.method(globalThis,'fetch',p.fetchImpl);for(const action of ['brands','models','versions','vehicle','localities','quote','confirm']){const r=await f.act(action,action==='localities'?{target:'vehicle',query:'1653'}:{});assert.equal(r.status,200,action+' '+JSON.stringify(r.data));}return {...f,provider:p};}
async function ready(t,options){const f=await quoted(t,options);for(const [action,input]of [['localities',{target:'holder',query:'1653'}],['photos',{}],['uploadPhoto',{fileId:f.fileId,vehicleNumber:1,photoType:'VEHICULO_1_0'}]]){const r=await f.act(action,input);assert.equal(r.status,200,JSON.stringify(r.data));}assert.equal((await f.approve()).status,200);return f;}
function noSecrets(r){for(const x of ['PRIVATE_TOKEN','PRIVATE_AES','FICTIONAL_SECRET','FICTIONAL_KEY','FotoBase64'])assert.ok(!JSON.stringify(r).includes(x),x);}

test('Norte: catálogo, cotización, foto original, revisión, solicitud, póliza y PDF con una sola emisión',async t=>{
 const f=await ready(t);assert.equal((await f.act('submit',{}, {confirmed:true})).status,409);const review=await f.act('review');assert.equal(review.status,200,JSON.stringify(review));noSecrets(review.data);
 const sent=await f.act('submit',{}, {confirmed:true});assert.equal(sent.status,200,JSON.stringify(sent));assert.equal(sent.data.state.request.status,'Ingresada');assert.equal(sent.data.state.policy,undefined);
 assert.equal((await f.act('document')).status,409);assert.equal((await f.act('requests')).status,200);assert.equal((await f.act('policy')).status,200);
 for(let i=0;i<2;i++){const pdf=await f.act('document',{component:1});assert.equal(pdf.status,200,JSON.stringify(pdf));assert.match(pdf.data.result.documentUrl,/^https:\/\/api\.elnorte/);}
 assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,1);assert.equal((await f.act('submit',{}, {confirmed:true})).status,409);assert.equal(f.provider.calls.filter(x=>x.path.endsWith('/Solicitud')).length,1);
 const row=f.DB.db.prepare('SELECT * FROM work_emission_cases').get();assert.equal(row.status,'issued');noSecrets(row);assert.ok(!row.payload.includes('Cliente'));noSecrets((await f.act('brands')).data);
});
test('Norte: dueño, entorno, CSRF, versión, revisión y fotos se verifican antes de emitir',async t=>{
 const f=await fixture();let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('Unexpected')});for(const [as,status]of [['',401],['NE-PEER',404],['NE-OTHER',404],['NE-ADMIN',403]])assert.equal((await f.call(f.path+'/norte',{as,data:{expectedVersion:1,authorized:true,environment:'production',action:'brands'}})).status,status);
 for(const changes of [{expectedVersion:0},{environment:'other'},{authorized:false},{url:'https://untrusted.invalid'}])assert.ok((await f.call(f.path+'/norte',{data:{expectedVersion:1,authorized:true,environment:'production',action:'brands',...changes}})).status>=400);assert.equal((await f.call(f.path+'/norte',{csrf:false,data:{}})).status,403);assert.equal(calls,0);
});
test('Norte: fotos incompletas impiden revisión y nunca se envía una solicitud',async t=>{const f=await quoted(t);assert.equal((await f.act('localities',{target:'holder',query:'1653'})).status,200);assert.equal((await f.approve()).status,200);const r=await f.act('review');assert.equal(r.status,409,JSON.stringify(r));assert.match(r.data.message,/fotos/);assert.equal(f.provider.calls.some(x=>x.path.endsWith('/Solicitud')),false);});
test('Norte: la cartera verifica el guardado y recupera una importación interrumpida sin repetir la emisión',async t=>{
 const f=await ready(t);assert.equal((await f.act('review')).status,200);assert.equal((await f.act('submit',{}, {confirmed:true})).status,200);assert.equal((await f.act('requests')).status,200);
 const prepare=f.DB.prepare.bind(f.DB);let revoked=false;t.mock.method(f.DB,'prepare',sql=>{if(!revoked&&sql.startsWith('INSERT OR IGNORE INTO work_policies')){revoked=true;f.DB.db.prepare("UPDATE pilot_sessions SET expires_at=0 WHERE user_id='NE-PAS'").run();}return prepare(sql);});
 const result=await f.act('policy');assert.equal(result.status,409,JSON.stringify(result));assert.equal(result.data.error,'POLICY_SAVE');assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);assert.equal(f.DB.db.prepare('SELECT status FROM work_emission_cases WHERE id=?').get(f.id).status,'issued');
 f.DB.db.prepare("UPDATE pilot_sessions SET expires_at=? WHERE user_id='NE-PAS'").run(Date.now()+3600000);assert.equal((await f.act('policy')).status,200);assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,1);assert.equal(f.provider.calls.filter(x=>x.path.endsWith('/Solicitud')).length,1);
});
test('Norte: una interrupción de emisión no se reintenta y se recupera consultando la compañía',async t=>{
 const f=await ready(t,{override:(u)=>{if(u.pathname.endsWith('/Solicitud'))throw Error('Interrupted')}});assert.equal((await f.act('review')).status,200);const r=await f.act('submit',{}, {confirmed:true});assert.equal(r.status,502);assert.equal(r.data.state.uncertain.action,'submit');assert.equal((await f.act('submit',{}, {confirmed:true})).status,409);assert.equal((await f.act('newQuote')).status,409);assert.equal(f.provider.calls.filter(x=>x.path.endsWith('/Solicitud')).length,1);assert.equal((await f.act('requests')).status,200);assert.equal((await f.record()).norteOperational.uncertain,undefined);
});
test('Norte: editar el riesgo invalida la cotización; volver conserva el intento anterior',async t=>{const f=await quoted(t),r=await f.record();const changed=await f.call(f.path,{data:{expectedVersion:r.version,data:{...r.data,vehicle_value:'1100000'}}});assert.equal(changed.status,200);assert.equal((await f.act('photos')).status,409);assert.equal((await f.act('newQuote')).status,200);const now=await f.record();assert.equal(now.norteOperational.quote,undefined);assert.equal(now.norteOperational.attempts[0].quote.number,910000);});


test('Norte: cambiar datos suplementarios después de revisar exige una orden nueva',async t=>{
 const f=await ready(t);assert.equal((await f.act('review')).status,200);const r=await f.record();const saved=await f.call(f.path,{data:{expectedVersion:r.version,data:r.data,providerDraft:{...r.providerDraft,n_name:'Corregido'}}});assert.equal(saved.status,200);assert.equal((await f.act('submit',{}, {confirmed:true})).status,409);assert.equal(f.provider.calls.some(x=>x.path.endsWith('/Solicitud')),false);
});

test('Norte: una foto añadida entre la lectura y la reserva impide enviar la emisión',async t=>{
 const f=await ready(t);assert.equal((await f.act('review')).status,200);let inserted=false;const original=f.DB.prepare.bind(f.DB);
 t.mock.method(f.DB,'prepare',sql=>{if(!inserted&&sql.includes("status='insurer_pending'")&&sql.includes('work_emission_files')){inserted=true;const row=f.DB.db.prepare('SELECT * FROM work_emission_files WHERE id=?').get(f.fileId),keys=Object.keys(row);row.id=opaque(16);row.upload_id=opaque(16);f.DB.db.prepare('INSERT INTO work_emission_files('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...keys.map(k=>row[k]));}return original(sql);});
 const r=await f.act('submit',{}, {confirmed:true});assert.equal(r.status,409,JSON.stringify(r));assert.equal(f.provider.calls.some(x=>x.path.endsWith('/Solicitud')),false);
});

test('Norte: una emisión confirmada se conserva aunque venza la sesión antes de mostrar el resultado',async t=>{
 let f;f=await ready(t,{override:(u)=>{if(u.pathname.endsWith('/Solicitud')){f.DB.db.prepare("DELETE FROM pilot_sessions WHERE user_id='NE-PAS'").run();return Response.json({Ok:true,Resultado:{SolicitudNumero:920000,CotizacionNumero:910000,Estado:'Ingresada'}});}}});assert.equal((await f.act('review')).status,200);const sent=await f.act('submit',{}, {confirmed:true});assert.ok([401,403].includes(sent.status));const row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(f.id),payload=await unseal(f.env,row.payload,'emission:NE-TENANT:NE-PAS:'+f.id);assert.equal(payload.norteOperational.request.number,920000);assert.equal(row.status,'insurer_requested');assert.equal(f.provider.calls.filter(x=>x.path.endsWith('/Solicitud')).length,1);noSecrets(sent);
});

test('Norte: Sandbox usa el escenario independiente 1010 y no puede convertirse en una póliza real',async t=>{
 const f=await fixture('sandbox'),p=provider(f,{override:(u,b)=>{
  if(u.pathname.endsWith('/Cotizar'))return Response.json({Cotizacion:{Numero:1000,IntNumero:1250,Vehiculos:[{Numero:1,Anio:2025,Alternativas:[{Numero:1,PlanCobertura:{Id:1,Descripcion:'Simulada'},Prima:'800.00',PremioContado:'1000.00',PremioFinanciado:'1100.00',CuotaImporte:'275.00'}]}]}});
  if(u.pathname.endsWith('/Confirmar'))return Response.json({Numero:1000,FechaExpiracion:'2099-12-31',PremioContado:'1000.00',PremioFinanciado:'1100.00',Cuotas:{Cantidad:4,Importe:'275.00'}});
  if(u.pathname.endsWith('/Solicitud')){assert.equal(b.CotizacionNumero,1010);assert.equal(b.Tomador.Id,3);assert.equal(b.Tomador.DatosPersonales.Nombre,'Lucía');assert.ok(u.pathname.startsWith('/sandbox/'));return Response.json({Ok:true,Resultado:{SolicitudNumero:3000,CotizacionNumero:1010,Estado:'Ingresada'}});}
 }});t.mock.method(globalThis,'fetch',p.fetchImpl);
 for(const a of ['brands','models','versions','vehicle','localities','quote','confirm'])assert.equal((await f.act(a,a==='localities'?{target:'vehicle',query:'1653'}:{})).status,200,a);
 assert.equal((await f.act('localities',{target:'holder',query:'1653'})).status,200);assert.equal((await f.approve()).status,200);assert.equal((await f.act('review')).status,200);const simulated=await f.act('submit',{}, {confirmed:true});assert.equal(simulated.status,200,JSON.stringify(simulated));assert.equal(simulated.data.state.request.simulated,true);assert.equal((await f.act('policy')).status,409);assert.equal((await f.act('document')).status,409);const r=await f.record();assert.equal((await f.call(f.path+'/norte',{data:{expectedVersion:r.version,environment:'production',authorized:true,action:'brands'}})).status,409);assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);
});


test('Norte: recuperar una cotización interrumpida verifica Productor, patente y riesgo original',async t=>{
 const f=await fixture(),p=provider(f,{override:u=>{if(u.pathname.endsWith('/Cotizar'))throw Error('Interrupted')}});t.mock.method(globalThis,'fetch',p.fetchImpl);
 for(const a of ['brands','models','versions','vehicle','localities'])assert.equal((await f.act(a,a==='localities'?{target:'vehicle',query:'1653'}:{})).status,200);
 assert.equal((await f.act('quote')).status,502);let r=await f.record();assert.equal(r.norteOperational.uncertain.action,'quote');assert.equal((await f.call(f.path,{data:{expectedVersion:r.version,data:r.data,providerDraft:{...r.providerDraft,n_recover:'910000'}}})).status,200);
 const recovered=await f.act('recover');assert.equal(recovered.status,200,JSON.stringify(recovered));assert.equal(recovered.data.state.uncertain,undefined);assert.equal(recovered.data.state.quote.number,910000);assert.equal(p.calls.filter(x=>x.path.endsWith('/Cotizar')).length,1);
});

test('Norte: una reserva abandonada permite sólo navegación y recuperación, nunca editar el riesgo',async t=>{
 const f=await quoted(t),row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(f.id),p=await unseal(f.env,row.payload,'emission:NE-TENANT:NE-PAS:'+f.id);delete p.norteOperational.confirmation;p.norteOperational.operation={action:'confirm',status:'pending',startedAt:Date.now()-4*60000,intent:{alternative:1}};
 f.DB.db.prepare("UPDATE work_emission_cases SET payload=?,status='insurer_pending' WHERE id=?").run(await seal(f.env,p,'emission:NE-TENANT:NE-PAS:'+f.id),f.id);
 const blocked=await f.call(f.path,{data:{expectedVersion:row.version,data:{...p.data,vehicle_year:'2024'},providerDraft:p.providerDraft}});assert.equal(blocked.status,409);
 const navigation=await f.call(f.path,{data:{expectedVersion:row.version,data:p.data,providerDraft:{...p.providerDraft,n_action:'photos'}}});assert.equal(navigation.status,200,JSON.stringify(navigation));
 const recovered=await f.act('photos');assert.equal(recovered.status,200,JSON.stringify(recovered));assert.equal(recovered.data.state.uncertain,undefined);assert.equal(recovered.data.state.confirmation.alternative.number,1);
});


test('Norte: el catálogo de control de producción consulta referencias sin generar cotizaciones',async t=>{
 const f=await fixture(),p=provider(f);t.mock.method(globalThis,'fetch',p.fetchImpl);const r=await f.call('/connections/'+f.connectionId+'/norte-production',{data:{expectedVersion:1,authorized:true,environment:'production',action:'catalog'}});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.catalogAvailable,true);assert.equal(r.data.quotationEnabled,false);assert.equal(r.data.issuanceEnabled,false);assert.equal(p.calls.some(x=>/Cotizar|Solicitud|Confirmar/.test(x.path)),false);noSecrets(r);
});

test('Norte: el código 808 de un listado mantiene la solicitud pendiente sin habilitar reenvío',async t=>{
 const f=await ready(t,{override:u=>u.pathname.endsWith('/Solicitudes/Lista')?Response.json({error:{code:808,message:'PRIVATE_BODY'}},{status:500}):null});assert.equal((await f.act('review')).status,200);assert.equal((await f.act('submit',{}, {confirmed:true})).status,200);const r=await f.act('requests');assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.state.request.number,920000);assert.equal(r.data.state.requestStatus.found,false);assert.ok(!JSON.stringify(r).includes('PRIVATE_BODY'));assert.equal((await f.act('submit',{}, {confirmed:true})).status,409);assert.equal(f.provider.calls.filter(x=>x.path.endsWith('/Solicitud')).length,1);
});
