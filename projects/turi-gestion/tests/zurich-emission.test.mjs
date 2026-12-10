import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {mqFixture} from './support/multiquote-live-fixture.mjs';
import {seal,unseal,digest} from '../worker/security.js';
import {zurichEmissionOrder,zurichEmissionEnvelope,zurichEmissionNormalize,zurichEmissionSend} from '../worker/zurich-emission.js';
const credentials={aecUser:'ZE_FAKE_AEC',aecPassword:'ZE_FAKE_PASSWORD_AEC',picUser:'ZE_FAKE_PIC',picPassword:'ZE_FAKE_PASSWORD_PIC'};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const params={schema:'turi-zurich-motor-v1',familyId:'8009',societyId:'700088',sourceName:'Exclusivamente ficticio',reviewedOn:'2026-12-10',plans:[{id:'971',label:'Plan ficticio',segment:'999',product:'9',policyType:'M',clause:'N',payment:'5',paymentPlan:'91',commissionMin:0,commissionMax:30,packages:[{id:'22',label:'Paquete ficticio'}]}],localities:[{id:'11',province:'2',postal:'1653',label:'Localidad ficticia'},{id:'2023',province:'4',postal:'5153',label:'Ejemplo documental'}]};
const data={holder_kind:'person',holder_name:'Cliente Ficticio',holder_documentType:'DNI',holder_document:'11000003',holder_tax:'CF',holder_birth:'1996-03-12',holder_civil:'single',holder_email:'ficticio@example.invalid',holder_phone:'+541111111111',holder_street:'Calle ficticia 133',holder_locality:'Localidad ficticia',holder_province:'Buenos Aires',holder_postal:'1653',owner_same:'yes',vehicle_brand:'FIAT',vehicle_model:'FICTICIO',vehicle_year:'2025',vehicle_version:'PRUEBA',vehicle_plate:'ABC123',vehicle_vin:'FICTIONALCHASSIS001',vehicle_engine:'FICTIONALMOTOR001',vehicle_usage:'particular',vehicle_locality:'Localidad ficticia',vehicle_province:'Buenos Aires',vehicle_postal:'1653',vehicle_coverage:'RC',vehicle_value:'1000000.00',vehicle_gnc:'no',vehicle_tracker:'no',vehicle_fuel:'nafta',payment_method:'coupon',payment_payer:'Cliente Ficticio',payment_document:'11000003'};
const draft={z_env:'test',z_plan:'971',z_locality:'2:11:1653',z_infoauto:'99999',z_commission:'15',z_package:'22',z_holderLocality:'2:11:1653',z_name:'Cliente',z_surname:'Ficticio',z_sex:'F',z_street:'Calle ficticia',z_number:'133',z_pep:'N',z_obligated:'false',z_laundering:'false',z_over40:'false',z_fuel:'N',z_nationality:'1',z_iva:'1'};
const tags=o=>Object.entries(o).map(([k,v])=>'<'+k+'>'+v+'</'+k+'>').join('');
function quoteResponse(){
 const end=new Date(today()+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+31);
 return '<Envelope><Body><CotizarAutomovilStructResponse><CotizarAutomovilStructResult><datosResultado><Orden>'+tags({FamiliaID:'8009',SociedadID:'700088',PlanID:'971',IDRiesgo:'9',IDTipoPoliza:'M',IDMoneda:'0',IDViaCobro:'5',IDPlanPago:'591',Comision:15,BonificacionComercial:0,FechaVigenciaDesde:today(),FechaVigenciaHasta:end.toISOString().slice(0,10),CantidadDias:31})+'<Items><DocCanalOUTCotizacionMotorItem>'+tags({PaqueteID:22,CodigoInfoauto:99999,Anio:2025,IDLocalidad:11,IDProvincia:2,CodigoPostal:1653,IDUso:1,ValorVehiculo:'1000000.00',AsistenciaID:'S'})+'</DocCanalOUTCotizacionMotorItem></Items><Desglose><DocCanalOUTCotizacionMotorDesglose>'+tags({PaqueteID:22,Premio:'1000.00',PremioAnual:'12000.00',PrimaVigencia:'800.00',DescripcionLarga:'Cobertura ficticia',Suscripcion:'false'})+'</DocCanalOUTCotizacionMotorDesglose></Desglose></Orden><RespuestaCanal><Codigo>1</Codigo></RespuestaCanal></datosResultado><estado>OK</estado><mensajeResultado>Ok</mensajeResultado></CotizarAutomovilStructResult></CotizarAutomovilStructResponse></Body></Envelope>';
}
function emissionResponse({mismatch=false,inspection=false}={}){return '<Envelope><Body><EmisionOrdenStructResponse><EmisionOrdenStructResult><datosResultado><Orden>'+tags({FamiliaID:8009,SociedadID:mismatch?999:700088,PlanID:971,IDRiesgo:9,IDTipoPoliza:'M',Propuesta:700001,PolizaUnificada:700002,RequiereInspeccion:inspection})+'<Items><EmisionMotorsSalidaItem>'+tags({Patente:'ABC123',CodigoInfoauto:99999,Anio:2025,PaqueteID:22})+'</EmisionMotorsSalidaItem></Items></Orden><RespuestaCanal><Codigo>1</Codigo></RespuestaCanal><documentacion><DatosDocumentacion><DocLink>https://evil.invalid/untrusted</DocLink></DatosDocumentacion></documentacion></datosResultado><estado>OK</estado><mensajeResultado>Ok</mensajeResultado></EmisionOrdenStructResult></EmisionOrdenStructResponse></Body></Envelope>';}
async function fixture(t,{environment='test',submitFetch}={}){
 const f=await mqFixture(),calls=[];t.mock.method(globalThis,'fetch',async(url,o)=>{calls.push({url,body:o.body});if(o.body.includes('EmisionOrdenStruct')){assert.ok(url.includes('serviciostest'));return submitFetch?submitFetch(url,o):new Response(emissionResponse());}let xml=quoteResponse();if(o.body.includes('TURI-VERIFY'))xml=xml.replaceAll('<CodigoInfoauto>99999</CodigoInfoauto>','<CodigoInfoauto>120344</CodigoInfoauto>').replaceAll('<Anio>2025</Anio>','<Anio>2010</Anio>').replaceAll('<IDLocalidad>11</IDLocalidad>','<IDLocalidad>2023</IDLocalidad>').replaceAll('<IDProvincia>2</IDProvincia>','<IDProvincia>4</IDProvincia>').replaceAll('<CodigoPostal>1653</CodigoPostal>','<CodigoPostal>5153</CodigoPostal>');return new Response(xml);});
 const setup=await f.call('/zurich-motor/setup',{data:{action:'configure',expectedVersion:0,authorized:true,credentials,parameters:params}});assert.equal(setup.status,200,JSON.stringify(setup));
 const g=await f.call('/zurich-motor/setup',{method:'GET'}),verify=await f.call('/zurich-motor/setup',{data:{action:'verify',expectedVersion:g.data.version,authorized:true,environment}});assert.equal(verify.status,200,JSON.stringify(verify));
 const client=await f.call('/work/clients',{data:{name:data.holder_name,email:data.holder_email,phone:data.holder_phone,notes:'',marketingConsent:false}});assert.equal(client.status,201);
 const create=await f.call('/work/emission',{data:{branch:'Autos',companyId:'zurich',title:'TEST exclusivamente ficticio',data,providerDraft:{...draft,z_env:environment},clientId:client.data.record.id}});assert.equal(create.status,201,JSON.stringify(create));
 const id=create.data.record.id,path='/work/emission/'+id,record=async()=>(await f.call(path,{method:'GET'})).data.record;
 const act=async(action,extra={})=>f.call(path+'/zurich',{data:{action,environment,authorized:true,expectedVersion:(await record()).version,...extra}});
 const save=async(changes={})=>{const r=await record();return f.call(path,{data:{data:r.data,companyId:'zurich',providerDraft:r.providerDraft,expectedVersion:r.version,...changes}});};
 const approve=async()=>f.call(path+'/approve',{data:{expectedVersion:(await record()).version,reviewed:true}});
 return {...f,id,path,record,act,save,approve,calls};
}
async function prepared(t,opts){const f=await fixture(t,opts);for(const action of ['catalogs','quote'])assert.equal((await f.act(action)).status,200);assert.equal((await f.approve()).status,200);const review=await f.act('review');assert.equal(review.status,200,JSON.stringify(review));return f;}
const clean=x=>{const text=JSON.stringify(x);for(const s of Object.values(credentials))assert.ok(!text.includes(s));assert.ok(!text.includes('evil.invalid'));assert.ok(!text.includes('connectionVersion'));};
test('flujo TEST conserva borrador y alternativa, aprueba, envía una vez sin crear póliza real',async t=>{
 const f=await prepared(t);assert.equal((await f.act('submit',{confirmed:false})).status,409);
 const sent=await f.act('submit',{confirmed:true});assert.equal(sent.status,200,JSON.stringify(sent));assert.equal(sent.data.state.receipt.coverageConfirmed,false);assert.equal(sent.data.state.receipt.policyReference,'700002');clean(sent.data);
 assert.equal((await f.act('submit',{confirmed:true})).status,409);assert.equal(f.calls.filter(x=>x.body.includes('EmisionOrdenStruct')).length,1);
 assert.equal(f.DB.db.prepare("SELECT count(*) n FROM work_policies WHERE company_id='zurich'").get().n,0);
 assert.equal((await f.save({data:{...data,vehicle_plate:'ABD124'}})).status,409);
 assert.equal((await f.save({notes:'Seguimiento sin alterar la orden'})).status,200);
});
test('producción permite preparar pero bloquea emisión antes de todo contacto de red',async t=>{
 const f=await prepared(t,{environment:'production'}),before=f.calls.length;
 const result=await f.act('submit',{confirmed:true});assert.equal(result.status,409);assert.equal(f.calls.length,before);assert.equal((await f.record()).zurichOperational.review.environment,'production');
 await assert.rejects(zurichEmissionSend(credentials,{},'FAKE',{environment:'production',fetchImpl:()=>{throw Error('must not call')}}),/emisión real/);
});
test('editar invalida revisión, cotización conserva historial y sólo el PAS titular accede',async t=>{
 const f=await prepared(t);const saved=await f.save({data:{...data,vehicle_plate:'ABD124'}});assert.equal(saved.status,200);assert.equal((await f.record()).zurichOperational.review,null);
 assert.equal((await f.act('submit',{confirmed:true})).status,409);
 const peer=await f.call(f.path+'/zurich',{as:'MQ-PEER',method:'GET'});assert.equal(peer.status,404);
 assert.equal((await f.call(f.path+'/zurich',{csrf:false,data:{}})).status,403);
 assert.equal((await f.act('newQuote')).status,200);assert.equal((await f.record()).zurichOperational.attempts.length,1);
 assert.equal((await f.act('quote')).status,200);
});
test('timeout o respuesta de otra sociedad conserva intento, evita duplicado y nunca confirma cobertura',async t=>{
 const f=await prepared(t,{submitFetch:async()=>{throw Error(credentials.aecPassword)}}),r=await f.act('submit',{confirmed:true});assert.equal(r.status,503);assert.ok((await f.record()).zurichOperational.uncertain.transaction);assert.equal((await f.act('submit',{confirmed:true})).status,409);clean(r.data);
 const body=f.calls.find(x=>x.body.includes('EmisionOrdenStruct')).body;assert.match(body,/<IDPlanPago>591<\/IDPlanPago>/);assert.match(body,/<RecibePolizaElectronica>false/);assert.match(body,/xmlns="http:\/\/tempuri.org\/DocCanalINEmisionMotor.xsd"/);
});
test('reserva protege concurrencia, archivos y permisos durante la orden',async t=>{
 let enter,release;const entered=new Promise(r=>enter=r),held=new Promise(r=>release=r);
 const f=await prepared(t,{submitFetch:async()=>{enter();await held;return new Response(emissionResponse());}});
 const first=f.act('submit',{confirmed:true});await entered;
 const duplicate=await f.act('submit',{confirmed:true});assert.equal(duplicate.status,409);
 assert.equal((await f.save({notes:'No se modifica durante emisión'})).status,409);release();assert.equal((await first).status,200);
});
test('rechazo explícito es visible, no filtra accesos, no crea póliza y permite nueva revisión',async t=>{
 const f=await prepared(t,{submitFetch:async()=>new Response('<Envelope><Body><EmisionOrdenStructResponse><EmisionOrdenStructResult><estado>Warning</estado><mensajeResultado>'+credentials.picPassword+' dato no aceptado</mensajeResultado></EmisionOrdenStructResult></EmisionOrdenStructResponse></Body></Envelope>')});
 const r=await f.act('submit',{confirmed:true});assert.equal(r.status,422);assert.equal((await f.record()).zurichOperational.uncertain,undefined);clean(r.data);assert.equal((await f.act('review')).status,200);
});
test('normalización vincula sociedad y riesgo, diferencia inspección y no expone links del proveedor',async t=>{
 const f=await prepared(t),row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(f.id),p=await unseal(f.env,row.payload,'emission:MQ-TENANT:MQ-PAS:'+f.id),order=zurichEmissionOrder({...params,localities:params.localities.map(x=>({...x,key:'2:11:1653'}))},row,p,p.zurichOperational);
 const normalized=zurichEmissionNormalize(emissionResponse({inspection:true}),order,'TX',credentials);assert.equal(normalized.status,'inspection_required');assert.equal(normalized.coverageConfirmed,false);clean(normalized);
 assert.throws(()=>zurichEmissionNormalize(emissionResponse({mismatch:true}),order,'TX',credentials));
 const xml=zurichEmissionEnvelope(credentials,{...order,person:{...order.person,Nombre:'Cliente & <ficticio>'}},'TX');assert.match(xml,/Cliente &amp; &lt;ficticio&gt;/);
});
test('interfaz conserva edición y navegación, producción no presenta envío habilitado',()=>{
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'});dom.window.eval(readFileSync('public/zurich-emission-ui.js','utf8'));
 const state={record:{id:'FAKE',zurichOperational:{environment:'production',catalog:{},review:{holder:'Cliente <ficticio>',plate:'ABC123',coverage:'RC',amountCents:1000}}},providerDraft:{z_action:'submit'},data};
 const host=dom.window.document.createElement('div');host.innerHTML=dom.window.TuriZurichEmission.render(state);assert.ok(host.querySelector('[data-emission="zurich-run"]').disabled);assert.ok(host.textContent.includes('Cliente <ficticio>'));assert.equal(host.querySelector('ficticio'),null);
 assert.ok(dom.window.TuriZurichEmission.delivery(state).includes('preemisión'));
});


