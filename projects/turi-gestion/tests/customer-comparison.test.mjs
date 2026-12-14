import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {mqFixture,mqProvider,mqRisk} from './support/multiquote-live-fixture.mjs';
import {unseal} from '../worker/security.js';
import {CUSTOMER_QUOTE_TERMS} from '../worker/customer-quote.js';

const credentials={aecUser:'FAKE_AEC',aecPassword:'FAKE_AEC_SECRET',picUser:'FAKE_PIC',picPassword:'FAKE_PIC_SECRET'};
const parameters={schema:'turi-zurich-motor-v1',familyId:'8009',societyId:'700088',sourceName:'Parámetros exclusivamente ficticios',reviewedOn:'2026-12-09',plans:[{id:'971',label:'Plan ficticio',product:'9',segment:'999',policyType:'M',clause:'N',payment:'5',paymentPlan:'91',commissionMin:0,commissionMax:30,packages:[{id:'21',label:'RC FICTICIA'}]}],localities:[{id:'11',province:'2',postal:'1653',label:'FICTICIA BUENOS AIRES'},{id:'2023',province:'4',postal:'5153',label:'EJEMPLO DOCUMENTAL FICTICIO'}]};
const input={requestKey:'PUBLIC_FICTITIOUS_20261214',comparison:true,confirmVehicle:true,consent:true,productType:'auto',product:{...mqRisk,nBrand:'FIA',nModel:'TEST',nVersion:'FAKE',provinceId:'1',nLocality:'16530',nUse:'1',nRC:'1',nAdjust:'10',nValue:'1000000.00',mLocality:'71',zLocality:'2:11:1653',start:'2099-01-01',installments:'4',iibb:'1',infoauto:'9999',birthDate:'1990-01-01',gnc:'no',tracker:'no',accessories:'no',taxCondition:'CF'},contact:{name:'Cliente Ficticio',email:'cliente@example.invalid',phone:'+541111111111'}};
function xml(body){
 const value=k=>body.match(new RegExp('<'+k+'>([^<]*)</'+k+'>'))?.[1];
 const tags=o=>Object.entries(o).map(([k,v])=>'<'+k+'>'+v+'</'+k+'>').join('');
 const head={SociedadID:'700088',FamiliaID:'8009',PlanID:value('PlanID'),IDRiesgo:'9',IDTipoPoliza:'M',IDMoneda:'0',IDViaCobro:'5',IDPlanPago:'591',FechaVigenciaDesde:'2026-12-14T00:00:00-03:00',FechaVigenciaHasta:'2027-01-14T00:00:00-03:00',CantidadDias:'31',CantidadCuotas:'0',Comision:value('Comision'),BonificacionComercial:'0'};
 const item={PaqueteID:'21',CodigoInfoauto:value('CodigoInfoauto'),Anio:value('Anio'),IDLocalidad:value('IDLocalidad'),IDProvincia:value('IDProvincia'),CodigoPostal:value('CodigoPostal'),IDUso:'1',ValorVehiculo:'1000000.00'};
 const offer={PaqueteID:'21',Premio:'123.45',PremioAnual:'1481.40',PrimaVigencia:'100.01',DescripcionLarga:'RC FICTICIA',Franquicia:'0',Comentarios:'Asistencia ficticia',Suscripcion:'false'};
 return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><CotizarAutomovilStructResponse xmlns="http://www.servicioszurich.com.ar/"><CotizarAutomovilStructResult><datosResultado><Orden>'+tags(head)+'<Items><DocCanalOUTCotizacionMotorItem>'+tags(item)+'<Cobertura><DocCanalOUTCotizacionMotorItemCobertura><IDCobertura>205</IDCobertura><NombreCobertura>RC ficticia</NombreCobertura><SA>100000000.00</SA></DocCanalOUTCotizacionMotorItemCobertura></Cobertura></DocCanalOUTCotizacionMotorItem></Items><Desglose><DocCanalOUTCotizacionMotorDesglose>'+tags(offer)+'</DocCanalOUTCotizacionMotorDesglose></Desglose></Orden><RespuestaCanal><Codigo>1</Codigo><Mensaje>Ok</Mensaje></RespuestaCanal></datosResultado><estado>OK</estado><mensajeResultado>Ok</mensajeResultado></CotizarAutomovilStructResult></CotizarAutomovilStructResponse></soap:Body></soap:Envelope>';
}
async function fixture(t){
 const f=await mqFixture();f.env.TURI_MASTURI_OWNER_USERNAME='mauro';f.env.TURI_MASTURI_MERCANTIL_PRODUCER_ID='MQ-PAS';f.env.RESEND_API_KEY='FAKE_MAIL';f.env.TURI_MAIL_FROM='Turi <aviso@example.invalid>';f.env.TURI_PUBLIC_URL='https://turi.test';
 f.DB.db.prepare("UPDATE pilot_users SET username='mauro' WHERE id='MQ-ADMIN'").run();f.DB.db.prepare("UPDATE pilot_users SET email='productor@example.invalid',email_verified=1 WHERE id='MQ-PAS'").run();
 const provider=mqProvider(f),calls=[];let failZurich=false;
 t.mock.method(globalThis,'fetch',async(url,o)=>{const u=new URL(url);calls.push({url:u.href,body:String(o.body||'')});if(u.origin==='https://api.resend.com')return Response.json({id:'FAKE_MAIL_ID'});if(u.hostname==='www.servicioszurich.com.ar'){if(failZurich)throw Error('FAKE_AEC_SECRET');return new Response(xml(o.body),{headers:{'Content-Type':'text/xml'}});}return provider.fetchImpl(url,o);});
 const setup=await f.call('/zurich-motor/setup',{data:{action:'configure',expectedVersion:0,authorized:true,credentials,parameters}});assert.equal(setup.status,200,JSON.stringify(setup));const configured=await f.call('/zurich-motor/setup',{method:'GET'});const verify=await f.call('/zurich-motor/setup',{data:{action:'verify',expectedVersion:configured.data.version,authorized:true,environment:'production'}});assert.equal(verify.status,200,JSON.stringify(verify));
 let visitor=10;const pub=(action,data)=>f.call('/public/masturi/'+action,{as:'',data,rawHeaders:{'CF-Connecting-IP':'192.0.2.'+visitor}});
 const submit=async(extra={})=>{const r=await pub('submit',{...structuredClone(input),...extra});assert.equal(r.status,201,JSON.stringify(r));return r.data;};
 return {...f,pub,submit,calls,provider,newVisitor:()=>{visitor++;},failZurich:()=>{failZurich=true;}};
}
const noSecrets=o=>{const v=JSON.stringify(o);for(const secret of ['FAKE_AEC_SECRET','FAKE_PIC_SECRET','SECRET_KEY_M','SECRET_KEY_N','PRIVATE_AES','PRIVATE_TOKEN_M','PRIVATE_TOKEN_N'])assert.ok(!v.includes(secret),secret);};

test('public catalogs use fixed adapters, owned configuration and actual catalog IDs',async t=>{
 const f=await fixture(t);for(const [stage,expected] of [['brands','FIA'],['models','TEST'],['versions','FAKE']]){const r=await f.pub('comparison-catalog',{stage,productType:'auto',product:input.product});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.rows[0].id,expected);noSecrets(r.data);}
 const c=await f.pub('comparison-catalog',{stage:'conditions',productType:'auto',product:input.product});assert.equal(c.status,200,JSON.stringify(c));assert.equal(c.data.providers.mercantil.vehicles[0].id,'9999');assert.equal(c.data.providers.zurich.localities[0].id,'2:11:1653');assert.equal(c.data.providers.norte.vehicle.years[0].value,'1000000.00');noSecrets(c.data);
 f.env.TURI_MASTURI_MERCANTIL_PRODUCER_ID='MQ-PEER';assert.equal((await f.pub('comparison-catalog',{stage:'brands',productType:'auto',product:input.product})).status,422);
});
test('three real-provider responses keep differing periods and prices; duplicate submit does not quote twice',async t=>{
 const f=await fixture(t),r=await f.submit(),providers=r.lead.comparison.providers;assert.equal(providers.length,3);assert.deepEqual(providers.map(x=>x.status),['quoted','quoted','quoted'],JSON.stringify(providers));
 const [m,n,z]=providers;assert.equal(m.offers[0].amountCents,100000);assert.equal(m.terms.periodMonths,1);assert.equal(n.offers[0].amountCents,110000);assert.equal(n.offers[0].installmentCents,27500);assert.equal(n.terms.periodMonths,12);assert.equal(n.offers[0].installments,null);assert.equal(z.offers[0].amountCents,12345);assert.equal(z.offers[0].annualCents,148140);assert.equal(z.referenceType,'turi_request');assert.equal(z.terms.installments,null);noSecrets(r);
 const before=f.calls.length,again=await f.pub('submit',input);assert.equal(again.status,200);assert.equal(f.calls.length,before);assert.equal(again.data.customerToken,r.customerToken);
 assert.equal((await f.pub('submit',{...input,confirmVehicle:false})).status,409);assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);
});
test('each company selection creates one owned review case; prices are read from encrypted quote and reviewer is notified',async t=>{
 const f=await fixture(t);
 for(const company of ['mercantil','norte','zurich']){f.newVisitor();
  const r=await f.submit({requestKey:'FICTIONAL-'+company+'-20261214'}),offer=r.lead.comparison.providers.find(x=>x.id===company).offers[0],grant={id:r.lead.id,token:r.customerToken,option:company+':'+offer.id,accepted:true,amountCents:1,reviewerId:'MQ-PEER'};
  assert.equal((await f.pub('accept',{...grant,token:'wrong'})).status,403);assert.equal((await f.pub('accept',{...grant,option:company+':not-an-offer'})).status,409);
  const a=await f.pub('accept',grant);assert.equal(a.status,200,JSON.stringify(a));const p=a.data.proposal;assert.equal(p.companyId,company);assert.equal(p.option.amountCents,offer.amountCents);assert.equal(p.reviewerId,'MQ-PAS');assert.equal(p.sellerId,'MQ-ADMIN');assert.match(p.terms,/hasta 2 días hábiles/);
  const intake=new URL(p.intakeUrl),ik=new URLSearchParams(intake.hash.slice(1)),prepared=await f.call('/public/emission/prepare',{as:'',data:{id:ik.get('case'),token:ik.get('token')}});assert.equal(prepared.status,200,JSON.stringify(prepared));assert.equal(prepared.data.verification,true);assert.equal(prepared.data.selfService,true);assert.equal(prepared.data.prefill.holder_name,input.contact.name);
  const row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(p.caseId);assert.equal(row.company_id,company);assert.equal(row.owner_id,'MQ-PAS');const payload=await unseal(f.env,row.payload,'emission:MQ-TENANT:MQ-PAS:'+row.id);assert.equal(payload.customerComparisonSnapshot.selectedOffer.id,offer.id);assert.equal((await f.pub('accept',grant)).status,200);assert.equal((await f.call('/work/emission/'+row.id,{as:'MQ-PEER',method:'GET'})).status,404);
  const c=await f.call('/work/emission/'+row.id,{method:'GET'});assert.equal(c.status,200);assert.equal((await f.call('/work/emission/'+row.id+'/customer-review',{data:{expectedVersion:c.data.record.version,decision:'denied',confirmed:true,reason:'Prueba técnica'}})).status,200);assert.equal((await f.pub('status',grant)).data.proposal.decision,'denied');assert.equal((await f.call('/public/emission/prepare',{as:'',data:{id:ik.get('case'),token:ik.get('token')}})).status,403);
 }
 assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_emission_cases').get().n,3);assert.equal(f.calls.filter(x=>x.url==='https://api.resend.com/emails').length,3);assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);noSecrets((await f.pub('submit',input)).data);
});
test('one unavailable carrier keeps the other results and cannot be accepted; connection rotation prevents stale acceptance',async t=>{
 const f=await fixture(t);f.failZurich();const r=await f.submit(),providers=r.lead.comparison.providers;assert.equal(providers[0].status,'quoted');assert.equal(providers[1].status,'quoted');assert.equal(providers[2].status,'unconfirmed');noSecrets(r);
 assert.equal((await f.pub('accept',{id:r.lead.id,token:r.customerToken,option:'zurich:971:21',accepted:true})).status,409);
 f.DB.db.prepare("UPDATE pilot_connections SET version=version+1 WHERE company_id='norte'").run();assert.equal((await f.pub('accept',{id:r.lead.id,token:r.customerToken,option:'norte:1',accepted:true})).status,409);
});
test('PDF of any chosen carrier is a watermarked proposal with two-business-day review, never an issued policy',async()=>{
 const dom=new JSDOM('',{url:'https://turi.test/clientes/',runScripts:'outside-only'}),w=dom.window;w.eval(readFileSync('public/vendor/pdf-lib.min.js','utf8'));w.eval(readFileSync('public/customer-proposal-pdf.js','utf8'));
 for(const [i,company] of ['Mercantil Andina','El Norte','Zurich'].entries()){
 const p={caseId:'CASE-FICTITIOUS-'+i,quoteId:'QUOTE-FICTITIOUS-'+i,contact:input.contact,risk:mqRisk,company,option:{label:'Cobertura exclusivamente ficticia',amountCents:12345,amountLabel:'Premio del período',annualCents:i===2?148140:null,insuredCents:100000000,coverages:[]},periodMonths:i===1?12:1,installments:i===2?null:1,totalCents:12345,terms:CUSTOMER_QUOTE_TERMS};
 const bytes=await w.TuriCustomerProposalPDF.create(p,{logoBytes:new w.Uint8Array(readFileSync('public/clientes/assets/img/logo-turi-plus.png'))}),pdf=await w.PDFLib.PDFDocument.load(bytes);assert.match(pdf.getTitle(),/Esto no es una póliza/);assert.ok(pdf.getPageCount()>=1);if(process.env.TURI_PDF_QA_OUT&&i===2)writeFileSync(process.env.TURI_PDF_QA_OUT,Buffer.from(bytes));
 }dom.window.close();
});
test('designer pages are served with restrictive policy and external scripts; client can navigate back and cancel a draft',async t=>{
 const f=await fixture(t),worker=(await import('../dist/server/index.js')).default,r=await worker.fetch(new Request('https://turi.test/clientes/'),f.env);assert.equal(r.status,200);assert.match(r.headers.get('Content-Security-Policy'),/script-src 'self'/);assert.ok(!(await r.text()).includes('<script>'));
 const dom=new JSDOM(readFileSync('public/clientes/auto.html','utf8'),{url:'https://turi.test/clientes/auto.html',runScripts:'outside-only'}),w=dom.window;t.after(()=>dom.window.close());w.fetch=async(url,o)=>{const r=await f.pub(new URL(url).pathname.split('/').at(-1),JSON.parse(o.body));return {ok:r.status<400,json:async()=>r.data};};w.crypto.randomUUID=()=>Math.random().toString(36).repeat(3);w.eval(readFileSync('public/clientes/assets/seguros-data.js','utf8'));w.eval(readFileSync('public/clientes/assets/cotizador.js','utf8'));w.TuriPlusFlow.mount(w.document.querySelector('#cot'));
 const q=s=>w.document.querySelector(s),wait=async fn=>{for(let i=0;i<150&&!fn();i++)await new Promise(r=>setTimeout(r,10));assert.ok(fn(),q('.plus-error').textContent);},set=async(name,v)=>{const el=q('[data-field='+name+']');el.value=v;el.dispatchEvent(new w.Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,30));};
 q('#combo-tog').click();q('[data-product-id=auto]').click();await wait(()=>q('[data-field=nBrand] option[value=FIA]'));await set('nBrand','FIA');await wait(()=>q('[data-field=nModel] option[value=TEST]'));await set('nModel','TEST');await wait(()=>q('[data-field=nVersion] option[value=FAKE]'));await set('nVersion','FAKE');await wait(()=>q('[data-field=year] option[value="2025"]'));await set('year','2025');q('[data-plus=risk]').click();await wait(()=>q('[data-field=postalCode]'));await set('postalCode','1653');await set('provinceId','1');q('[data-plus=back]').click();assert.equal(q('[data-field=year]').value,'2025');q('[data-plus=cancel]').click();assert.equal(q('#combo-q').value,'');assert.equal(q('[data-field=year]'),null);assert.equal(q('.plus-error').textContent,'Cotización cancelada');await new Promise(r=>setTimeout(r,3100));assert.ok(q('.plus-error').hidden);
});

const selfData={holder_document:'11000003',holder_birth:'1996-03-12',holder_civil:'single',holder_phone:'+541111111111',holder_street:'Calle Ficticia 133',holder_locality:'FICTICIA',holder_province:'Buenos Aires',holder_postal:'1653',vehicle_plate:'ABC123',vehicle_vin:'FICTIONALCHASSIS001',vehicle_engine:'FICTIONALMOTOR001',vehicle_fuel:'nafta'};
const selfExtra={firstName:'Cliente',surname:'Ficticio',sex:'F',cuil:'27110000036',street:'Calle Ficticia',number:'133',holderProvince:'1',holderLocality:'16530',nationality:'1',pep:'NO',obligated:'NO',activityId:'1',iibb:'1'};
async function selfFixture(t,company,{uncertain=false}={}){
 const f=await fixture(t);f.env.TURI_PUBLIC_ISSUANCE_COMPANIES='mercantil,norte';const previous=globalThis.fetch,mails=[],mutations=[];let loaded=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  const u=new URL(url),b=o.body&&String(o.body).startsWith('{')?JSON.parse(o.body):{};
  if(u.origin==='https://api.resend.com'){mails.push(b);return Response.json({id:'FICTIONAL_MAIL'});}
  if(u.hostname==='api.mercantilandina.com.ar'){
   if(u.pathname==='/generales/v1/actividades')return Response.json({datos:[{id:1,nombre:'Actividad exclusivamente ficticia'}]});
   if(u.pathname==='/clientes/v1/personas')return Response.json({id:71,dni:11000003,sexo:'F',nombre:'Cliente',apellido:'Ficticio',estado:'ACTIVO',iva:{inscripcion:{id:5}},privateOtherData:'DO_NOT_DISCLOSE'});
   if(u.pathname.startsWith('/suscripciones/v2/auto/')){mutations.push({path:u.pathname,b});if(uncertain)throw Error('CONNECTION_LOST_AFTER_SEND');return Response.json({solicitud:920001,poliza:930001,productor:{id:f.account},estado_solicitud:{codigo:'E',descripcion:'EMISION'}});}
   if(u.pathname==='/solicitudes/v1/')return Response.json({items:[{referencia:'920001',poliza:'930001',estado:{codigo:'E',descripcion:'EMISION'}}]});
   if(u.pathname==='/polizas/v1/930001/0')return Response.json({poliza:930001,productor:{id:f.account},tomador:{dni:11000003,sexo:'F'},desde:'2026-12-14',hasta:'2027-01-14',bien:'FIAT FICTICIO ABC123',cobertura:'RC ficticia',pago:'CONVENIO',costo:{moneda:'ARS',premio:1000}});
   if(u.pathname==='/polizas/v1/930001/0/poliza')return Response.json({url:'https://servicios.mercantilandina.com.ar/fictional-policy.pdf'});
  }
  if(u.hostname==='api.elnorte.com.ar'){
   if(u.pathname.endsWith('/SubModelos/Get')){const out=await previous(url,o),v=await out.json();v.Patentes=[{Id:'C',Descripcion:'Anterior',Mascara:'aaa999'}];return Response.json(v);}
   if(u.pathname.endsWith('/Confirmar'))return Response.json({Numero:910089,FechaExpiracion:'2099-12-31',PremioContado:'1000.00',PremioFinanciado:'1100.00',Cuotas:{Cantidad:4,Importe:'275.00'}});
   if(u.pathname.endsWith('/Fotos'))return Response.json({Vehiculos:[{Numero:1,Grupos:[{Descripcion:'VEHÍCULO',Obligatorias:true,Fotos:[{Nombre:'Frente',FotoTipoId:'VEHICULO_1_0',Minimo:1,Maximo:1,Cargadas:loaded}]}]}]});
   if(u.pathname.endsWith('/FotoCargar')){assert.ok(b.FotoBase64);loaded++;return Response.json({Ok:true});}
   if(u.pathname.endsWith('/Solicitud')){mutations.push({path:u.pathname,b});assert.equal(b.Tomador.Documento.Numero,'11000003');assert.equal(b.Vehiculos[0].Dominio,'ABC123');return Response.json({Resultado:{SolicitudNumero:920001,CotizacionNumero:910089,Estado:'Ingresada'}});}
   if(u.pathname.endsWith('/Solicitudes/Lista'))return Response.json({Paginado:{PaginasTotales:1},Resultado:[{SolicitudNumero:920001,CotizacionNumero:910089,PolizaNumero:930001,Estado:'EMI'}]});
   if(u.pathname.endsWith('/Consultas/Vigentes'))return Response.json({Paginado:{PaginasTotales:1},Resultado:[{PolizaNumero:930001,OperacionNumero:940001,Productor:{Id:f.account}}]});
   if(u.pathname.endsWith('/Polizas/Get'))return Response.json({Poliza:{Numero:930001,Vendedor:{Numero:f.account},FechaInicio:'2026-12-14',FechaFin:'2027-12-14',EstadoContrato:{Codigo:0},EstadoVigencia:{Codigo:'VIG'}}});
   if(u.pathname.endsWith('/Documentos/Descargar'))return Response.json({Url:'https://api.elnorte.com.ar/fictional-policy.pdf'});
  }
  return previous(url,o);
 });
 const submitted=await f.submit(),offer=submitted.lead.comparison.providers.find(x=>x.id===company).offers[0];
 const accepted=await f.pub('accept',{id:submitted.lead.id,token:submitted.customerToken,option:company+':'+offer.id,accepted:true,selfService:true});assert.equal(accepted.status,200,JSON.stringify(accepted));assert.equal(accepted.data.proposal.selfService,true);
 const worker=(await import('../dist/server/index.js')).default,grant={id:submitted.lead.id,token:submitted.customerToken};let cookie='',latest;
 const call=async(action,data={},options={})=>{
  const response=await worker.fetch(new Request('https://turi.test/api/pilot/public/customer-emission/'+action,{method:'POST',headers:{Origin:'https://turi.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.245',...(cookie&&!options.noCookie?{Cookie:cookie}: {})},body:JSON.stringify({...grant,...data})}),f.env);
  if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];const value=await response.json();if(value.version)latest=value;return {status:response.status,data:value};
 };
 const state=async()=>{const r=await call('prepare');assert.equal(r.status,200,JSON.stringify(r));return r.data;};
 const act=async(action,data={})=>call(action,{expectedVersion:(await state()).version,...data});
 const verify=async()=>{assert.equal((await call('send-code')).status,200);const code=mails.at(-1).text.match(/\b\d{6}\b/)[0];assert.equal((await call('verify-code',{code})).status,200);return state();};
 const row=()=>f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(accepted.data.proposal.caseId);
 const payload=async()=>{const r=row();return unseal(f.env,r.payload,'emission:MQ-TENANT:MQ-PAS:'+r.id);};
 return {...f,platformCall:f.call,company,grant,call,state,act,verify,row,payload,mutations,mails,get cookie(){return cookie;}};
}

test('customer emission: bearer link alone does not disclose details or authorize insurance; one confirmed Mercantil order creates one real-provider policy',async t=>{
 const f=await selfFixture(t,'mercantil');assert.equal((await f.state()).phase,'verify_email');assert.equal((await f.call('save',{data:selfData,extra:selfExtra,declarations:true})).status,403);
 const before=await f.payload();assert.equal(before.finalApproval,undefined);assert.equal((await f.call('verify-code',{code:'000000'})).status,403);
 await f.verify();assert.equal((await f.call('prepare',{}, {noCookie:true})).data.data,undefined);
 assert.equal((await f.act('save',{data:selfData,extra:selfExtra,declarations:true})).status,200);assert.equal((await f.call('catalogs')).status,200);
 const prepared=await f.call('prepare-order');assert.equal(prepared.status,200,JSON.stringify(prepared));assert.equal(prepared.data.phase,'ready',JSON.stringify(prepared));assert.equal(f.mutations.length,0);noSecrets(prepared);assert.ok(!JSON.stringify(prepared).includes('DO_NOT_DISCLOSE'));
 assert.equal((await f.act('issue',{orderHash:prepared.data.order.hash,confirmed:false,acceptedTerms:true})).status,409);assert.equal(f.mutations.length,0);
 const issued=await f.act('issue',{orderHash:prepared.data.order.hash,confirmed:true,acceptedTerms:true});assert.equal(issued.status,200,JSON.stringify(issued));assert.equal(issued.data.phase,'submitted');assert.equal(f.mutations.length,1);
 assert.equal((await f.act('issue',{orderHash:prepared.data.order.hash,confirmed:true,acceptedTerms:true})).status,200);assert.equal(f.mutations.length,1);
 const status=await f.call('status');assert.equal(status.status,200,JSON.stringify(status));assert.equal(status.data.phase,'issued');assert.equal(status.data.policy.number,'930001');assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,1);
 assert.match((await f.call('document')).data.documentUrl,/mercantilandina/);const after=await f.payload();assert.equal(after.finalApproval,undefined);assert.equal(after.customerDecision,undefined);assert.equal(after.customerSelfService.issuanceConsent.amountCents,100000);
 assert.equal(f.DB.db.prepare("SELECT count(*) n FROM pilot_audit WHERE action LIKE 'customer.emission.%'").get().n>0,true);
});

test('customer El Norte requires an explicit current offer, real uploaded inspection photo and a final confirmed order; no PAS approval is fabricated',async t=>{
 const f=await selfFixture(t,'norte');await f.verify();assert.equal((await f.act('save',{data:selfData,extra:selfExtra,declarations:true})).status,200);const catalogs=await f.call('catalogs');assert.equal(catalogs.status,200,JSON.stringify(catalogs));
 const quoted=await f.call('prepare-order');assert.equal(quoted.status,200,JSON.stringify(quoted));assert.equal(quoted.data.phase,'choose_coverage',JSON.stringify(quoted));
 assert.equal((await f.act('confirm-coverage',{option:'1',quoteHash:'forged',accepted:true})).status,409);
 const confirmed=await f.act('confirm-coverage',{option:'1',quoteHash:quoted.data.quoteHash,accepted:true});assert.equal(confirmed.status,200,JSON.stringify(confirmed));assert.equal(confirmed.data.phase,'inspection');assert.equal(f.mutations.length,0);
 assert.equal((await f.call('prepare-order')).data.order,null);
 const {id,token}=confirmed.data.intakeGrant,bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1kAAAAASUVORK5CYII=','base64'),{digest}=await import('../worker/security.js'),meta=Buffer.from(JSON.stringify({id,token,filename:'frente-ficticio.png',bytes:bytes.length,sha256:digest(bytes),uploadId:'00000000-0000-4000-8000-000000000001',photoType:'front'})),packet=Buffer.alloc(4+meta.length+bytes.length);packet.writeUInt32BE(meta.length);meta.copy(packet,4);bytes.copy(packet,4+meta.length);
 const worker=(await import('../dist/server/index.js')).default,upload=await worker.fetch(new Request('https://turi.test/api/pilot/public/emission/upload',{method:'POST',headers:{Origin:'https://turi.test','Content-Type':'application/octet-stream','CF-Connecting-IP':'192.0.2.246',Cookie:f.cookie},body:packet}),f.env),uploaded=await upload.json();assert.equal(upload.status,201,JSON.stringify(uploaded));
 const linked=await f.call('upload-photo',{fileId:uploaded.id,photoType:'VEHICULO_1_0'});assert.equal(linked.status,200,JSON.stringify(linked));
 const reviewed=await f.call('prepare-order');assert.equal(reviewed.status,200,JSON.stringify(reviewed));assert.equal(reviewed.data.phase,'ready',JSON.stringify(reviewed));
 const issued=await f.act('issue',{orderHash:reviewed.data.order.hash,confirmed:true,acceptedTerms:true});assert.equal(issued.status,200,JSON.stringify(issued));assert.equal(f.mutations.length,1);const status=await f.call('status');assert.equal(status.status,200,JSON.stringify(status));assert.equal(status.data.phase,'issued');assert.equal(status.data.policy.number,'930001');assert.equal((await f.payload()).finalApproval,undefined);
});

test('customer transport failure does not replay an issuance; disabling the feature and PAS denial revoke self service',async t=>{
 const f=await selfFixture(t,'mercantil',{uncertain:true});await f.verify();await f.act('save',{data:selfData,extra:selfExtra,declarations:true});await f.call('catalogs');const ready=await f.call('prepare-order');
 const a=await f.act('issue',{orderHash:ready.data.order.hash,confirmed:true,acceptedTerms:true});assert.equal(a.status,200);assert.equal(a.data.phase,'uncertain');await f.act('issue',{orderHash:ready.data.order.hash,confirmed:true,acceptedTerms:true});assert.equal(f.mutations.length,1);assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);
 f.env.TURI_PUBLIC_ISSUANCE_COMPANIES='';assert.equal((await f.call('prepare-order')).status,409);f.DB.db.prepare("UPDATE work_emission_cases SET status='customer_denied' WHERE id=?").run(f.row().id);assert.equal((await f.state().catch(e=>({phase:'blocked'}))).phase,'blocked');
});

test('customer frontend saves partial steps, preserves Back, confirms email and never issues before its final checkbox',async t=>{
 const f=await selfFixture(t,'mercantil'),dom=new JSDOM(readFileSync('public/clientes/solicitud.html','utf8'),{url:'https://turi.test/clientes/solicitud.html#id='+f.grant.id+'&token='+f.grant.token,runScripts:'outside-only'}),w=dom.window;t.after(()=>dom.window.close());
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.fetch=async(url,o)=>{const action=new URL(url,'https://turi.test').pathname.split('/').at(-1),r=await f.call(action,JSON.parse(o.body));return {ok:r.status<400,json:async()=>r.data};};w.eval(readFileSync('public/clientes/assets/solicitud.js','utf8'));
 const q=s=>w.document.querySelector(s),wait=async fn=>{for(let i=0;i<300&&!fn();i++)await new Promise(r=>setTimeout(r,10));assert.ok(fn(),q('#solicitud').textContent);},click=async action=>{q('[data-action='+action+']').click();await new Promise(r=>setTimeout(r,40));await wait(()=>!q('#solicitud [data-action]:disabled'));},fill=(key,value)=>{const el=q('[data-key="'+key+'"]');assert.ok(el,key);el.value=value;};
 await wait(()=>q('[data-action=send-code]'));await click('send-code');q('[data-code]').value=f.mails.at(-1).text.match(/\b\d{6}\b/)[0];await click('verify-code');await wait(()=>q('[data-key="extra.firstName"]'));
 for(const key of ['firstName','surname','sex','cuil','street','number','holderProvince'])fill('extra.'+key,selfExtra[key]);for(const key of ['holder_document','holder_birth','holder_civil','holder_phone','holder_postal'])fill(key,selfData[key]);await click('details-next');await wait(()=>q('[data-key=vehicle_plate]'));assert.equal((await f.payload()).customerSelfService.detailsComplete,false);
 q('[data-action=back]').click();assert.equal(q('[data-key="holder_document"]').value,'11000003');await click('details-next');for(const key of ['vehicle_plate','vehicle_vin','vehicle_engine','vehicle_fuel'])fill(key,selfData[key]);for(const key of ['nationality','iibb','pep','obligated'])fill('extra.'+key,selfExtra[key]);q('[data-declarations]').checked=true;await click('save-full');await wait(()=>q('[data-key="extra.activityId"]'));fill('extra.activityId','1');await click('prepare-order');await wait(()=>q('[data-final-consent]'));
 await click('issue');assert.equal(f.mutations.length,0);assert.match(q('[role=alert]').textContent,/Confirmá la orden/);q('[data-final-consent]').checked=true;await click('issue');assert.equal(f.mutations.length,1);await wait(()=>q('[data-action=status]'));await click('status');assert.match(q('#solicitud').textContent,/Póliza confirmada por la compañía/);assert.equal(f.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,1);
});

test('editing a customer draft conserves the old attempt, refreshes the quote and invalidates the previous final order',async t=>{
 const f=await selfFixture(t,'mercantil');await f.verify();await f.act('save',{data:selfData,extra:selfExtra,declarations:true});await f.call('catalogs');const ready=await f.call('prepare-order');assert.equal(ready.data.phase,'ready');const oldOrder=ready.data.order.hash;
 const edit=await f.act('edit');assert.equal(edit.status,200,JSON.stringify(edit));assert.equal(edit.data.phase,'details');assert.equal((await f.payload()).mercantilProduction.attempts.length,1);
 const revised={...selfData,holder_phone:'+541122222222'};assert.equal((await f.act('save',{data:revised,extra:selfExtra,declarations:true})).status,200);assert.equal((await f.call('catalogs')).status,200);const second=await f.call('prepare-order');assert.equal(second.status,200,JSON.stringify(second));assert.equal(second.data.phase,'ready',JSON.stringify(second));assert.notEqual(second.data.order.hash,oldOrder);assert.equal((await f.act('issue',{orderHash:oldOrder,confirmed:true,acceptedTerms:true})).status,409);assert.equal(f.mutations.length,0);
 const r=f.row(),client=f.DB.db.prepare('SELECT * FROM work_clients WHERE id=?').get(r.client_id),value=await unseal(f.env,client.payload,'work:'+r.tenant_id+':'+r.owner_id+':clients:'+client.id);assert.equal(value.phone,revised.holder_phone);
});

test('PAS changes to the linked client stop self service; intake tokens cannot bypass the verified browser',async t=>{
 const f=await selfFixture(t,'mercantil'),initial=await f.payload();assert.equal((await f.platformCall('/public/emission/prepare',{as:'',data:{id:f.row().id,token:initial.customerSelfService.intakeToken}})).status,403);
 await f.verify();await f.act('save',{data:selfData,extra:selfExtra,declarations:true});await f.call('catalogs');const ready=await f.call('prepare-order');assert.equal(ready.data.phase,'ready');f.DB.db.prepare('UPDATE work_clients SET version=version+1 WHERE id=?').run(f.row().client_id);
 const blocked=await f.act('issue',{orderHash:ready.data.order.hash,confirmed:true,acceptedTerms:true});assert.equal(blocked.status,409);assert.equal(blocked.data.error,'CUSTOMER_CLIENT');assert.equal(f.mutations.length,0);assert.equal((await f.call('prepare-order')).status,409);
});
