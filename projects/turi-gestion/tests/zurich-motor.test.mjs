
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {zurichMotorParameters,zurichMotorEnvelope,zurichMotorNormalize,zurichMotorParseXML,zurichMotorQuote,zurichMotorView} from '../worker/zurich-motor.js';
import {mqFixture,mqRisk,mqDetails} from './support/multiquote-live-fixture.mjs';
import {unseal} from '../worker/security.js';
const credentials={aecUser:'FAKE_AEC',aecPassword:'FAKE_AEC_SECRET',picUser:'FAKE_PIC',picPassword:'FAKE_PIC_SECRET'};
const parameters=()=>({schema:'turi-zurich-motor-v1',familyId:'8009',societyId:'700088',sourceName:'Parámetros exclusivamente ficticios',reviewedOn:'2026-12-09',plans:[{id:'971',label:'Ficticio',product:'9',segment:'999',policyType:'M',clause:'N',payment:'5',paymentPlan:'91',commissionMin:0,commissionMax:30,packages:[{id:'21',label:'RC FICTICIA'}]}],localities:[{id:'11',province:'2',postal:'1653',label:'FICTICIA BUENOS AIRES'},{id:'11',province:'4',postal:'5153',label:'FICTICIA CORDOBA'},{id:'2023',province:'4',postal:'5153',label:'EJEMPLO DOCUMENTAL'}]});
const input={plan:'971',infoauto:'120344',year:2010,locality:'2:11:1653',postal:'1653',birth:'1990-01-01',commission:'15'};
const tag=(k,v)=>'<'+k+'>'+String(v)+'</'+k+'>',tags=o=>Object.entries(o).map(([k,v])=>tag(k,v)).join('');
function response(v={},opts={}){
 const o={SociedadID:'700088',FamiliaID:'8009',PlanID:'971',IDRiesgo:'9',IDTipoPoliza:'M',IDMoneda:'0',IDViaCobro:'5',IDPlanPago:'591',FechaVigenciaDesde:'2026-12-09T00:00:00-03:00',FechaVigenciaHasta:'2027-01-09T00:00:00-03:00',CantidadDias:'31',CantidadCuotas:'0',Comision:'15',BonificacionComercial:'0',...v};
 const item={PaqueteID:'21',CodigoInfoauto:opts.infoauto||'120344',Anio:opts.year||'2010',IDLocalidad:opts.locality||'11',IDProvincia:opts.province||'2',CodigoPostal:opts.postal||'1653',IDUso:'1',ValorVehiculo:'1000000.00'};
 const offer={PaqueteID:'21',Premio:'123.45',PremioAnual:'1481.40',PrimaVigencia:'100.01',DescripcionLarga:'RC FICTICIA',Franquicia:'0',Comentarios:'Asistencia ficticia',Suscripcion:'false'};
 return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><CotizarAutomovilStructResponse xmlns="http://www.servicioszurich.com.ar/"><CotizarAutomovilStructResult><datosResultado><Orden>'+tags(o)+'<Items><DocCanalOUTCotizacionMotorItem>'+tags(item)+'<Cobertura><DocCanalOUTCotizacionMotorItemCobertura><IDCobertura>205</IDCobertura><NombreCobertura>RC ficticia</NombreCobertura><SA>100000000.00</SA></DocCanalOUTCotizacionMotorItemCobertura></Cobertura></DocCanalOUTCotizacionMotorItem></Items><Desglose><DocCanalOUTCotizacionMotorDesglose>'+tags(offer)+'</DocCanalOUTCotizacionMotorDesglose></Desglose></Orden><RespuestaCanal><Codigo>1</Codigo><Mensaje>Ok</Mensaje></RespuestaCanal></datosResultado><estado>OK</estado><mensajeResultado>Ok</mensajeResultado></CotizarAutomovilStructResult></CotizarAutomovilStructResponse></soap:Body></soap:Envelope>';
}
const noSecrets=o=>{const s=JSON.stringify(o);for(const v of Object.values(credentials))assert.ok(!s.includes(v));};
function provider({authFail=false,override,after}={}){
 const calls=[];return {calls,fetchImpl:async(url,o)=>{
  assert.equal(new URL(url).protocol,'https:');assert.ok(['www.servicioszurich.com.ar','serviciostest.zurich.com.ar'].includes(new URL(url).hostname));assert.equal(o.method,'POST');assert.equal(o.redirect,'manual');assert.match(o.headers.SOAPAction,/CotizarAutomovilStruct/);assert.ok(!o.body.includes('EmisionOrden'));calls.push({url,body:o.body});
  const get=k=>o.body.match(new RegExp('<'+k+'>([^<]*)</'+k+'>'))?.[1],data=override||response({}, {infoauto:get('CodigoInfoauto'),year:get('Anio'),locality:get('IDLocalidad'),province:get('IDProvincia'),postal:get('CodigoPostal')});after?.();
  return new Response(authFail?'<Envelope><Body><CotizarAutomovilStructResponse><CotizarAutomovilStructResult><estado>Warning</estado><mensajeResultado>Verifique los datos de autenticacion ingresados.</mensajeResultado></CotizarAutomovilStructResult></CotizarAutomovilStructResponse></Body></Envelope>':data,{headers:{'Content-Type':'text/xml'}});
 }};
}
async function fixture(t){
 const f=await mqFixture();const p=provider();t.mock.method(globalThis,'fetch',p.fetchImpl);const setup=await f.call('/zurich-motor/setup',{data:{action:'configure',expectedVersion:0,authorized:true,credentials,parameters:parameters()}});assert.equal(setup.status,200,JSON.stringify(setup));const connectionId=setup.data.id;
 const config=async(data,as='MQ-PAS')=>{const g=await f.call('/zurich-motor/setup',{method:'GET',as});return f.call('/zurich-motor/setup',{as,data:{expectedVersion:g.data.version,authorized:true,...data}});};
 const stored=async()=>{const row=f.DB.db.prepare('SELECT * FROM pilot_connections WHERE id=?').get(connectionId);return {row,payload:await unseal(f.env,row.encrypted_payload,'connection:MQ-TENANT:MQ-PAS:zurich:'+row.version)}};
 const verify=await config({action:'verify',environment:'production'});assert.equal(verify.status,200,JSON.stringify(verify));
 const act=async(action,extra={})=>f.call('/work/multiquote/zurich/'+f.id,{data:{action,expectedVersion:(await f.record()).version,draft:{zPlan:'971',zLocality:'2:11:1653',zInfoauto:'120344',zBirth:'1990-01-01',zCommission:'15'},confirmed:true,...extra}});
 return {...f,provider:p,config,stored,act,connectionId};
}
test('parámetros privados distinguen provincia y CP; no admiten planes ajenos ni IDs ambiguos',()=>{
 const p=zurichMotorParameters(parameters());assert.notEqual(p.localities[0].key,p.localities[1].key);assert.equal(zurichMotorEnvelope(credentials,p,input,'TURI-FAKE').includes('<SociedadID>700088</SociedadID>'),true);
 for(const mutate of [p=>p.plans[0].id='425',p=>p.plans[0].commissionMax=35,p=>p.localities.push(p.localities[0])]){const p=parameters();mutate(p);assert.throws(()=>zurichMotorParameters(p));}
 assert.throws(()=>zurichMotorEnvelope(credentials,p,{...input,locality:'4:11:5153'},'TURI-FAKE'));
 assert.throws(()=>zurichMotorEnvelope(credentials,p,{...input,commission:'31'},'TURI-FAKE'));
});
test('normaliza premio de vigencia y anual distintos; no inventa cuotas, presupuesto ni póliza',()=>{
 const p=zurichMotorParameters(parameters()),r=zurichMotorNormalize(response(),p,input,'production','TURI-FAKE',credentials);assert.equal(r.offers[0].amountCents,12345);assert.equal(r.offers[0].annualCents,148140);assert.equal(r.offers[0].premiumCents,10001);assert.equal(r.offers[0].installments,null);assert.equal(r.terms.periodDays,31);assert.equal(r.referenceType,'turi_request');assert.equal(r.offers[0].coverages[0].insuredCents,10000000000);noSecrets(r);
 for(const bad of [response({SociedadID:'1'}),response({PlanID:'425'}),response({}, {infoauto:'9999'}),response({}, {province:'4'}),response().replace('<Premio>123.45</Premio>','<Premio>-1</Premio>')])assert.throws(()=>zurichMotorNormalize(bad,p,input,'production','FAKE',credentials));
});
test('lector XML limita entidades, tamaño, profundidad y duplicados; no filtra errores con accesos',async()=>{
 for(const xml of ['<!DOCTYPE x [<!ENTITY a SYSTEM "file://secret">]><x/>','<x><y></x>','<x>&unknown;</x>','<x>'+'<a>'.repeat(60)])assert.throws(()=>zurichMotorParseXML(xml));
 const bad=response().replace('<estado>OK</estado>','<estado>ERROR</estado>').replace('<mensajeResultado>Ok</mensajeResultado>','<mensajeResultado>'+credentials.picPassword+'</mensajeResultado>');
 assert.throws(()=>zurichMotorNormalize(bad,zurichMotorParameters(parameters()),input,'production','FAKE',credentials),e=>!e.message.includes(credentials.picPassword));
 for(const fetchImpl of [async()=>new Response('secret',{status:302}),async()=>new Response('x'.repeat(2*1024*1024+1)),async()=>{throw Error(credentials.aecPassword)}])await assert.rejects(zurichMotorQuote(credentials,zurichMotorParameters(parameters()),input,'production','FAKE',{fetchImpl}),e=>!e.message.includes('FAKE_AEC_SECRET'));
});
test('guarda cifrados parámetros y accesos; verifica sólo esa sociedad sin habilitar emisión ni otros PAS',async t=>{
 const f=await fixture(t),stored=await f.stored();assert.equal(zurichMotorView(stored.payload).productionVerified,true);assert.equal(zurichMotorView(stored.payload).testVerified,false);assert.equal(zurichMotorView(stored.payload).issuanceEnabled,false);assert.ok(!stored.row.encrypted_payload.includes(credentials.picPassword));const blob=f.env.BUCKET.objects.get(stored.payload.zurichMotor.parameters.key);assert.ok(!new TextDecoder().decode(blob.bytes).includes('FICTICIA'));
 const list=await f.call('/work/multiquote/live/connections',{method:'GET'});assert.equal(list.data.providers.find(x=>x.id==='zurich').connected,true);noSecrets(list.data);
 const peer=await f.call('/work/multiquote/live/connections',{method:'GET',as:'MQ-PEER'});assert.equal(peer.data.providers.find(x=>x.id==='zurich').connected,false);
 const overview=await f.call('/work/integrations',{method:'GET'});assert.equal(overview.data.integrations.find(x=>x.company_id==='zurich').zurichMotor.productionVerified,true);noSecrets(overview.data);
 const p=provider({authFail:true});t.mock.method(globalThis,'fetch',p.fetchImpl);const failed=await f.config({action:'verify',environment:'test'});assert.equal(failed.status,422);assert.equal((await f.stored()).row.version,stored.row.version);assert.equal(zurichMotorView((await f.stored()).payload).productionVerified,true);
 const changed=await f.config({action:'configure',credentials:{picUser:credentials.picUser,picPassword:'NEW_FAKE_SECRET'}});assert.equal(changed.data.zurichMotor.productionVerified,false);
});
test('catálogo, guardar y cotizar conservan pedido y resultados, precios reales, permisos y antecedente',async t=>{
 const f=await fixture(t),r0=await f.record();assert.equal((await f.act('catalogs')).status,200);let r=await f.record();assert.equal(r.comparison.zurich.localities[0].key,'2:11:1653');assert.equal(r.comparison.zurich.sourceType,'insurer_parameters_file');
 assert.equal((await f.act('save')).status,200);const q=await f.act('quote');assert.equal(q.status,200,JSON.stringify(q));assert.equal(q.data.record.comparison.results.zurich.status,'quoted');assert.equal(q.data.record.comparison.results.zurich.offers[0].amountCents,12345);noSecrets(q.data);
 assert.equal(f.provider.calls.filter(x=>x.body.includes('<pIdTransaccionExterno>TURI-VERIFY')).length,1);assert.equal(f.provider.calls.length,2);assert.equal((await f.act('quote')).status,409);
 assert.equal((await f.call('/work/multiquote/zurich/'+f.id,{as:'MQ-PEER',data:{action:'catalogs',expectedVersion:1}})).status,404);
 assert.equal((await f.call('/work/multiquote/zurich/'+f.id,{csrf:false,data:{action:'catalogs',expectedVersion:r0.version}})).status,403);
 const archived=await f.call('/work/multiquote/request',{data:{id:f.id,expectedVersion:q.data.record.version,risk:{...mqRisk,model:'NUEVO FICTICIO'},details:mqDetails,requestKey:'REQUEST-FAKE-SECOND'}});assert.equal(archived.status,200,JSON.stringify(archived));assert.equal(archived.data.record.comparisonHistory[0].results.zurich.offers[0].amountCents,12345);
 assert.equal((await f.call('/work/overview',{method:'GET'})).data.policies.length,0);
});
test('respuesta ambigua queda bloqueada; reconexión exige nuevos parámetros; credenciales nunca se envían a otro host',async t=>{
 const f=await fixture(t);await f.act('catalogs');t.mock.method(globalThis,'fetch',async()=>{throw Error(credentials.picPassword)});const r=await f.act('quote');assert.equal(r.data.record.comparison.results.zurich.status,'unknown');noSecrets(r.data);assert.equal((await f.act('quote')).status,409);
});
test('supersadmin se atribuye al actor y no comparte cartera; respuesta tardía respeta sesión revocada',async t=>{
 const f=await fixture(t);const before=(await f.stored()).row.version;
 const r=await f.call('/supervision/MQ-PAS/zurich-motor/setup',{as:'MQ-ADMIN',data:{action:'verify',environment:'production',expectedVersion:before,authorized:true}});assert.equal(r.status,200,JSON.stringify(r));assert.ok(f.DB.db.prepare("SELECT * FROM pilot_audit WHERE action='supervision.connection.zurich_production_verified' AND actor_id='MQ-ADMIN'").get());
 t.mock.method(globalThis,'fetch',provider({after:()=>f.DB.db.prepare("DELETE FROM pilot_sessions WHERE user_id='MQ-PAS'").run()}).fetchImpl);const late=await f.config({action:'verify',environment:'production'});assert.equal(late.status,401);
});
test('UI de Zurich escapa texto, distingue cuotas de premio y conserva Atrás y Guardar',()=>{
 const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window;w.eval(readFileSync('public/zurich-motor.js','utf8'));w.eval(readFileSync('public/multiquote-live.js','utf8'));
 const state={record:{risk:{brand:'Ficticio',model:'Ficticio',year:'2010',postalCode:'1653'},comparison:{zurich:{sourceName:'<script>bad()</script>',reviewedOn:'2026-12-09',plans:parameters().plans,localities:zurichMotorParameters(parameters()).localities}}},connections:{providers:[{id:'zurich',connected:true}]}};
 w.document.querySelector('main').innerHTML=w.TuriZurichMotor.render(state,'producer');assert.equal(w.document.querySelectorAll('script').length,0);assert.ok(w.document.body.textContent.includes('<script>bad()</script>'));assert.ok(w.document.querySelector('[data-zm-action=save]'));assert.ok(w.document.body.textContent.includes('Atrás'));
 const result=zurichMotorNormalize(response(),zurichMotorParameters(parameters()),input,'production','TURI-FAKE',credentials);w.document.querySelector('main').innerHTML=w.TuriLiveCompare.offers(result);assert.ok(w.document.body.textContent.includes('Premio de la vigencia'));assert.ok(!w.document.body.textContent.includes('null cuota'));assert.ok(w.document.body.textContent.includes('Premio anual informado'));dom.window.close();
});


test('la ficha conserva parámetros sin recargar JSON e ignora el autocompletado al verificar accesos guardados',async()=>{
 const dom=new JSDOM('<main></main>',{url:'https://turi.test',runScripts:'outside-only'}),w=dom.window,calls=[];
 w.eval(readFileSync('public/zurich-motor.js','utf8'));
 const view={configured:true,societyId:'700088',familyId:'8009',sourceName:'Archivo ficticio guardado',productionVerified:false,testVerified:false};
 const ctx={user:{role:'producer'},modal(_title,html){w.document.querySelector('main').innerHTML=html;},changed(){},request:async(path,method,body)=>{calls.push({path,method,body});return {id:'FAKE',version:method?5:4,zurichMotor:method?{...view,productionVerified:true}:view,message:'Prueba confirmada'};}};
 await w.TuriZurichSetup.open(ctx);const f=w.document.querySelector('form');
 for(const k of ['aecUser','aecPassword','picUser','picPassword']){assert.equal(f.elements[k].disabled,true);assert.equal(f.elements[k].autocomplete,'new-password');f.elements[k].value='AUTOFILL_FICTICIO';}
 f.elements.authorized.checked=true;
 f.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:f.querySelector('[value="production"]')}));
 for(let i=0;i<60&&f.dataset.busy==='1';i++)await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{action:'verify',expectedVersion:4,authorized:true,environment:'production'});assert.ok(f.querySelector('#zurich-param-status').textContent.includes('Producción: verificada'));
 f.elements.replaceAccess.checked=true;f.elements.replaceAccess.dispatchEvent(new w.Event('change'));assert.equal(f.elements.aecUser.disabled,false);assert.equal(f.elements.aecUser.value,'');dom.window.close();
});
test('reemplazar accesos conserva la referencia y los bytes cifrados de parámetros ya guardados',async t=>{
 const f=await fixture(t),before=await f.stored(),ref=before.payload.zurichMotor.parameters;
 const bytes=new Uint8Array(f.env.BUCKET.objects.get(ref.key).bytes);
 const r=await f.config({action:'configure',credentials:{aecUser:credentials.aecUser,aecPassword:'NEW_FAKE_AEC_SECRET'}});assert.equal(r.status,200);
 const after=await f.stored();assert.deepEqual(after.payload.zurichMotor.parameters,ref);assert.deepEqual(f.env.BUCKET.objects.get(ref.key).bytes,bytes);assert.equal(after.payload.zurichMotor.verification.production,undefined);
});

test('abrir la ficha vuelve a leer los parámetros cifrados y confirma los planes sin solicitar archivo',async t=>{
 const f=await fixture(t),before=(await f.stored()).row.version;
 const opened=await f.call('/zurich-motor/setup',{method:'GET'});assert.equal(opened.data.zurichMotor.parametersStored,true);assert.equal(opened.data.zurichMotor.localityCount,3);assert.deepEqual(opened.data.zurichMotor.planIds,['971']);assert.equal((await f.stored()).row.version,before);noSecrets(opened.data);
 const ref=(await f.stored()).payload.zurichMotor.parameters;f.env.BUCKET.objects.delete(ref.key);
 const missing=await f.call('/zurich-motor/setup',{method:'GET'});assert.equal(missing.data.zurichMotor.parametersStored,false);assert.match(missing.data.zurichMotor.parametersError,/no pudimos comprobar/);
});