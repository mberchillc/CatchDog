import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {harness} from './support/private-harness.mjs';
import {seal,unseal} from '../worker/security.js';
import {CUSTOMER_QUOTE_TERMS} from '../worker/customer-quote.js';
const account=700071;
const input={requestKey:'CUSTOMER_FICTITIOUS_0001',productType:'auto',product:{brand:'Ficticio',model:'Prueba',version:'LT',year:'2012',locality:'Villa Ballester',province:'Buenos Aires',postalCode:'1653',usage:'particular',coverage:'liability',gnc:'no',tracker:'no',taxCondition:'CF',infoauto:'9999'},contact:{name:'Cliente Ficticio',email:'cliente@example.invalid',phone:'+541111111111'},consent:true};
async function fixture(t){const h=await harness();
 h.env.RESEND_API_KEY='FICTIONAL_MAIL';h.env.TURI_MAIL_FROM='Turi <avisos@example.invalid>';h.env.TURI_PUBLIC_URL='https://turi.test';
 h.DB.db.prepare('UPDATE pilot_users SET email=?,email_verified=1 WHERE id=?').run('productor@example.invalid','DOC-DANI');
 const access={pasCode:String(account),mercantilProduction:{pasCode:String(account),credentials:{username:'FICTIONAL_USER',password:'FICTIONAL_PASSWORD',subscriptionKey:'FICTIONAL_KEY'},verifiedPasCode:String(account),verifiedAt:Date.now()}};
 const created=await h.call('/company-setup/mercantil',{as:'dani',method:'POST',data:{expectedVersion:0,pasCode:String(account),authorized:true}});assert.equal(created.status,201);
 h.DB.db.prepare('UPDATE pilot_connections SET encrypted_payload=? WHERE id=?').run(await seal(h.env,access,'connection:TURI:DOC-DANI:mercantil:1'),created.data.record.id);
 const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{const u=new URL(url),b=options.body&&String(options.headers['Content-Type']).includes('json')?JSON.parse(options.body):{};calls.push({url:u.href,method:options.method,body:b,headers:options.headers});
  if(u.origin==='https://api.resend.com')return Response.json({id:'FICTIONAL_MAIL_ID'});
  
  assert.equal(u.origin,'https://api.mercantilandina.com.ar');assert.equal(options.headers['Ocp-Apim-Subscription-Key'],'FICTIONAL_KEY');
  if(u.pathname==='/credenciales/v2/')return Response.json({access_token:'FICTIONAL_TOKEN',token_type:'Bearer',expires_in:3600});
  if(u.pathname==='/productores/v1/')return Response.json({datos:[{cuenta:account,nombre:'Productor Ficticio'}]});
  if(u.pathname==='/vehiculos/v1/')return Response.json({datos:[{infoauto:9999,nombre:'Ficticio Prueba LT'}]});
  if(u.pathname.endsWith('/esquemas/auto'))return Response.json({productor:account,datos:[{comision:10,bonificacion:0,descripcion:'Ficticio'}]});
  if(u.pathname==='/cotizaciones/v2/auto'){assert.equal(b.vehiculo.gnc,false);assert.equal(b.iva,5);return Response.json({id:910001,productor:{id:account},vehiculo:{nombre:'Ficticio Prueba LT',anio:2012,infoauto:9999},periodo:1,cuotas:1,suma_asegurada:100000,resultado:[{codigo_producto:777,texto:'RC ficticia',costo:1000.25,error:'',franquicia:0}]});}
  throw Error('Unexpected network '+u.pathname);
 });
 const pub=(action,data)=>h.call('/public/masturi/'+action,{as:'',method:'POST',data,origin:'https://www.turi.com.ar'});
 const submit=async()=>{const r=await pub('submit',structuredClone(input));assert.equal(r.status,201,JSON.stringify(r.data));return r.data;};return {...h,calls,pub,submit};
}
test('catálogo y cotización real se distinguen de la referencia; dueño, precio e idempotencia se conservan',async t=>{
 const f=await fixture(t),catalog=await f.pub('catalog',{productType:'auto',product:input.product});assert.equal(catalog.status,200);assert.equal(catalog.data.vehicles[0].id,9999);
 const r=await f.submit();assert.equal(r.lead.live.status,'quoted');assert.equal(r.lead.live.options[0].amountCents,100025);assert.equal(r.lead.estimate.insurerQuote,false);assert.ok(!JSON.stringify(r).includes('FICTIONAL_KEY'));
 const same=await f.pub('submit',input);assert.equal(same.status,200);assert.equal(same.data.customerToken,r.customerToken);assert.equal(f.calls.filter(c=>c.url.endsWith('/cotizaciones/v2/auto')).length,1);
 assert.equal((await f.pub('submit',{...input,product:{...input.product,year:'2013'}})).status,409);assert.equal((await f.pub('status',{id:r.lead.id,token:'incorrecto'})).status,403);
 assert.equal(f.DB.db.prepare('SELECT owner_id FROM work_quote_intakes WHERE id=?').get(r.lead.id).owner_id,'DOC-ADMIN');
});
test('aceptación crea un solo trámite de Dani, conserva vendedor y envía aviso con enlace autenticado',async t=>{
 const f=await fixture(t),r=await f.submit(),grant={id:r.lead.id,token:r.customerToken,option:'777',accepted:true};
 assert.equal((await f.pub('accept',{...grant,option:'999'})).status,409);const accepted=await f.pub('accept',grant);assert.equal(accepted.status,200,JSON.stringify(accepted.data));
 const p=accepted.data.proposal;assert.equal(p.reviewerId,'DOC-DANI');assert.equal(p.sellerId,'DOC-ADMIN');assert.match(p.terms,/Esto no es una póliza/);assert.equal(p.status,'pending');
 assert.equal((await f.pub('accept',grant)).status,200);assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_emission_cases').get().n,1);
 const notice=f.calls.find(c=>c.url==='https://api.resend.com/emails');assert.deepEqual(notice.body.to,['productor@example.invalid']);assert.match(notice.body.text,new RegExp('case='+p.caseId));assert.ok(!notice.body.text.includes(r.customerToken));
 const pending=await f.call('/work/emission/notifications');assert.equal(pending.data.unread,1);assert.equal((await f.call('/work/emission/'+p.caseId,{as:'peer'})).status,404);
 const own=await f.call('/work/emission/'+p.caseId);assert.equal(own.data.record.customerProposal.sellerId,'DOC-ADMIN');assert.equal(own.data.record.mercantilProduction,undefined);
});
test('Express calcula 5% de la primera cuota, avisa una vez y no cobra ni crea enlaces ajenos a la compañía',async t=>{
 const f=await fixture(t),r=await f.submit(),grant={id:r.lead.id,token:r.customerToken,option:'777',accepted:true};await f.pub('accept',grant);
 const result=await f.pub('express',grant);assert.equal(result.status,200,JSON.stringify(result.data));const p=result.data.proposal;assert.equal(p.express.active,true);assert.equal(p.express.feeCents,5001);assert.equal(p.totalCents,105026);assert.equal(p.express.paymentStatus,'not_collected');assert.equal(p.express.paymentUrl,null);assert.equal(p.express.hours,'De 9 a 19, hora de Argentina');assert.equal(p.express.feeStatus,'pending_insurer_confirmation');
 assert.ok(!f.calls.some(c=>c.url.startsWith('https://api.mercadopago.com/')));
 const mail=f.calls.filter(c=>c.url==='https://api.resend.com/emails'&&c.body.subject==='Aprobación Express pendiente');assert.equal(mail.length,1);
 await f.pub('express',grant);assert.equal(f.calls.filter(c=>c.url.startsWith('https://api.mercadopago.com/')).length,0);assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_policies').get().n,0);
});
test('Express es una prioridad sin cobro al PAS; la decisión humana queda en el trámite',async t=>{
 const f=await fixture(t),r=await f.submit(),grant={id:r.lead.id,token:r.customerToken,option:'777',accepted:true},a=await f.pub('accept',grant);delete f.env.MERCADOPAGO_ACCESS_TOKEN;
 assert.equal((await f.pub('express',grant)).status,200);const caseId=a.data.proposal.caseId,read=await f.call('/work/emission/'+caseId),decision=await f.call('/work/emission/'+caseId+'/customer-review',{method:'POST',data:{expectedVersion:read.data.record.version,confirmed:true,decision:'denied',reason:'Datos adicionales necesarios'}});assert.equal(decision.status,200,JSON.stringify(decision.data));
 const status=await f.pub('status',grant);assert.equal(status.data.proposal.decision,'denied');assert.equal(status.data.proposal.express.active,true);assert.equal(status.data.proposal.decisionReason,undefined);
 assert.equal((await f.call('/work/emission/'+caseId+'/mercantil',{method:'POST',data:{expectedVersion:decision.data.record.version,environment:'production',authorized:true,action:'subscribe',confirmed:true}})).status,409);
 assert.ok(!f.calls.some(c=>c.body?.to?.includes('cliente@example.invalid')));
});
test('PDF tiene marca de agua, propuesta y total, sin declararse póliza ni recibo',async()=>{
 const dom=new JSDOM('',{url:'https://turi.test',runScripts:'outside-only'}),w=dom.window;w.eval(readFileSync('public/vendor/pdf-lib.min.js','utf8'));w.eval(readFileSync('public/customer-proposal-pdf.js','utf8'));
 const p={caseId:'FICTIONAL_CASE_0001',quoteId:'910001',contact:input.contact,risk:{brand:'Ficticio',model:'Prueba',year:'2012'},company:'Mercantil Andina',option:{label:'Responsabilidad civil · ejemplo ficticio',amountCents:100025},periodMonths:1,installments:1,totalCents:105026,express:{active:true,feeCents:5001,hours:'De 9 a 19, hora de Argentina'},terms:CUSTOMER_QUOTE_TERMS};
 const bytes=await w.TuriCustomerProposalPDF.create(p,{logoBytes:new w.Uint8Array(readFileSync('public/assets/logo.png'))}),pdf=await w.PDFLib.PDFDocument.load(bytes);assert.match(pdf.getTitle(),/Esto no es una póliza/);assert.ok(pdf.getPageCount()>=1);assert.ok(pdf.getPages().every(page=>page.node.Resources().get(w.PDFLib.PDFName.of('XObject'))));
 if(process.env.TURI_PDF_QA_OUT)writeFileSync(process.env.TURI_PDF_QA_OUT,Buffer.from(bytes));dom.window.close();
});

test('cliente completa el formulario, elige cotización y activa Express sin emitir ni marcar pago',async t=>{
 const f=await fixture(t),dom=new JSDOM(readFileSync('public/masturi/index.html','utf8'),{url:'https://turi.test/masturi/',runScripts:'outside-only'}),w=dom.window;t.after(()=>dom.window.close());w.HTMLElement.prototype.scrollIntoView=function(){};
 w.fetch=async(url,options)=>{const action=new URL(url).pathname.split('/').at(-1),r=await f.pub(action,JSON.parse(options.body));return {ok:r.status<400,json:async()=>r.data};};
 w.eval(readFileSync('public/customer-quote.js','utf8'));w.eval(readFileSync('public/masturi/masturi.js','utf8'));const q=s=>w.document.querySelector(s),wait=async fn=>{for(let i=0;i<200&&!fn();i++)await new Promise(r=>setTimeout(r,10));assert.ok(fn(),w.document.body.textContent.slice(-3000));};
 q('[data-product=auto]').click();for(const [key,value] of Object.entries(input.product)){const el=q('[name="'+key+'"]');if(el)el.value=value;}
 q('[data-customer=catalog]').click();await wait(()=>q('[name=infoauto] option[value="9999"]'));q('[name=infoauto]').value='9999';q('[data-step="2"] [data-next]').click();q('[name=contactName]').value=input.contact.name;q('[name=contactEmail]').value=input.contact.email;q('[name=consent]').checked=true;
 q('#quote-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>q('[name=customer-option]'));assert.match(q('#customer-live').textContent,/Cotización devuelta por Mercantil/);
 q('[name=customer-option]').checked=true;q('#customer-accept').checked=true;q('[data-customer=accept]').click();await wait(()=>q('[data-customer=pdf]'));assert.match(q('#customer-live').textContent,/Esto no es una póliza/);
 q('[data-customer=express]').click();await wait(()=>q('#customer-live').textContent.includes('Express activada'));assert.match(q('#customer-live').textContent,/1.050,26/);assert.equal(f.DB.db.prepare('SELECT count(*) AS n FROM work_policies').get().n,0);
});

test('Productor aprueba propuesta y recupera su cotización sin duplicarla; cambios del riesgo obligan a recotizar',async t=>{
 const f=await fixture(t),r=await f.submit(),a=await f.pub('accept',{id:r.lead.id,token:r.customerToken,option:'777',accepted:true}),id=a.data.proposal.caseId,path='/work/emission/'+id;
 let record=(await f.call(path)).data.record;const approved=await f.call(path+'/customer-review',{method:'POST',data:{expectedVersion:record.version,decision:'approved',confirmed:true}});assert.equal(approved.status,200);record=approved.data.record;
 const reuse=await f.call(path+'/reuse-customer-quote',{method:'POST',data:{expectedVersion:record.version,confirmed:true}});assert.equal(reuse.status,200,JSON.stringify(reuse.data));assert.equal(reuse.data.record.mercantilProduction.quote.id,'910001');assert.equal(f.calls.filter(c=>c.url.endsWith('/cotizaciones/v2/auto')).length,1);
 const grant={id:r.lead.id,token:r.customerToken};assert.equal((await f.pub('status',grant)).data.proposal.payment,null);
 const row=f.DB.db.prepare('SELECT * FROM work_emission_cases WHERE id=?').get(id),aad='emission:TURI:DOC-DANI:'+id,p=await unseal(f.env,row.payload,aad);p.mercantilProduction.subscription={issued:true,poliza:'920001',solicitud:'910002'};f.DB.db.prepare('UPDATE work_emission_cases SET payload=? WHERE id=?').run(await seal(f.env,p,aad),id);
 const issuedStatus=await f.pub('status',grant);assert.equal(issuedStatus.data.proposal.payment.url,'https://pagos.mercantilandina.com.ar/');assert.equal(issuedStatus.data.proposal.payment.status,'pending_confirmation');
 assert.equal((await f.call('/work/multiquote/request',{as:'mauro',method:'POST',data:{id:r.lead.id,expectedVersion:2,risk:r.lead.risk}})).status,409);
});
