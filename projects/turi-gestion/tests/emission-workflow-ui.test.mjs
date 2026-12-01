import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const schema=JSON.parse(readFileSync('public/intake-schema.json','utf8'));
const wait=async fn=>{for(let n=0;n<160&&!fn();n++)await new Promise(r=>setTimeout(r,5));assert.ok(fn());};
async function ui(){
 const id='FICTIONAL_CASE_0001',dom=new JSDOM('<main id="w-body"><div class="ei"></div></main>',{url:'https://turi.test/privado/#view=emission&case='+id,runScripts:'outside-only'}),w=dom.window,calls=[];
 w.HTMLElement.prototype.scrollIntoView=function(){};
 let record={id,owner_id:'FICTIONAL_PAS',client_id:'FICTIONAL_CLIENT',company_id:'mercantil',branch:'Autos',status:'draft',version:1,title:'Caso ficticio',data:{holder_kind:'person',holder_name:'Persona Ficticia',holder_documentType:'DNI',holder_document:'10000001',holder_tax:'CF',holder_birth:'1990-01-01',holder_email:'person@example.invalid',holder_phone:'+541111111111',owner_same:'yes',vehicle_year:'2012',vehicle_plate:'ABC123',vehicle_vin:'FICTIONALCHASSIS',vehicle_engine:'FICTIONALMOTOR',vehicle_gnc:'no',vehicle_tracker:'no',vehicle_postal:'1653',payment_method:'coupon'},notes:'',proposal:'',files:[],missing:[],providerDraft:{},mercantilProduction:{quote:{id:'90001',resultado:[{codigo_producto:777,producto:'RC',texto:'RC ficticia',costo:1000,error:''}]}},response:{data:{holder_street:'Dirección original'},missing:[],fileIds:[]}};
 const context={user:{id:'FICTIONAL_PAS',role:'producer'},companies:[{id:'mercantil',name:'Mercantil',api:{label:'API'}}],clients:[{id:'FICTIONAL_CLIENT',owner_id:'FICTIONAL_PAS',name:'Persona Ficticia',version:1}],changed:async()=>{},request:async(path,method='GET',body)=>{
  calls.push({path,method,body});
  if(path==='/work/emission'&&method==='GET')return {cases:[],schema};
  if(path==='/work/emission/'+id&&method==='GET')return {record:structuredClone(record),history:[{version:record.version,created_at:Date.now()}],collections:[],schema};
  if(path==='/work/emission/'+id&&method==='POST'){assert.equal(body.expectedVersion,record.version);record={...record,...body,company_id:body.companyId,client_id:body.clientId,version:record.version+1};return {record:structuredClone(record)};}
  if(path.endsWith('/approve')){assert.equal(body.reviewed,true);record={...record,version:record.version+1,finalApproval:{dataHash:'FICTIONAL'},status:'approved'};return {record:structuredClone(record)};}
  if(path.endsWith('/share')){assert.equal(body.verification,true);record={...record,version:record.version+1};return {record:structuredClone(record),url:'https://turi.test/formularios/emision/#case='+id+'&token=FICTIONAL_TOKEN'};}
  if(path.endsWith('/mercantil')){
   if(body.action==='review'){record={...record,version:record.version+2,mercantilProduction:{...record.mercantilProduction,review:{product:'RC',amount:1000,quoteId:'90001',holder:'Persona Ficticia',vehicle:{dominio:'ABC123',chasis:'FICTIONALCHASSIS',motor:'FICTIONALMOTOR'}}}};return {caseVersion:record.version};}
   if(body.action==='subscribe'){assert.equal(body.confirmed,true);record={...record,version:record.version+2,mercantilProduction:{...record.mercantilProduction,subscription:{issued:true,poliza:'99001',solicitud:'90002',estado_solicitud:'EMISION'}}};return {caseVersion:record.version};}
   if(body.action==='policyDocument')return {caseVersion:record.version,result:{documentUrl:'https://servicios.mercantilandina.com.ar/fictional.pdf'}};
   throw Error('Unexpected provider action '+body.action);
  }
  throw Error('Unexpected '+path);
 }};
 for(const file of ['intake-fields.js','emission-workflow.js','emission.js'])w.eval(readFileSync('public/'+file,'utf8'));
 w.TuriEmission.configure(context);await w.TuriEmission.load();w.document.querySelector('#w-body').innerHTML=w.TuriEmission.render();
 const click=selector=>w.document.querySelector(selector).click();
 const step=n=>click(`[data-emission="workflow-step"][data-step="${n}"]`);
 return {dom,w,calls,click,step,get record(){return record}};
}
test('once pasos cortos conservan campos al volver; cada pantalla tiene Guardar, Editar, Atrás y Adelante',async()=>{
 const f=await ui();assert.equal(f.w.document.querySelectorAll('[data-emission="workflow-step"]').length,11);
 f.step(1);const name=f.w.document.querySelector('[name="data.holder_name"]');name.value='Nombre corregido';name.dispatchEvent(new f.w.Event('input',{bubbles:true}));
 f.step(2);f.w.document.querySelector('[name="data.holder_email"]').value='corregido@example.invalid';f.w.document.querySelector('[name="data.holder_email"]').dispatchEvent(new f.w.Event('input',{bubbles:true}));
 for(let i=0;i<11;i++){f.step(i);for(const selector of ['[data-emission="workflow-back"]','[data-emission="workflow-next"]','[data-emission="workflow-edit"]','button[form="emission-record"]'])assert.ok(f.w.document.querySelector(selector));}
 f.step(1);assert.equal(f.w.document.querySelector('[name="data.holder_name"]').value,'Nombre corregido');assert.equal(f.w.document.querySelector('[name="data.holder_email"]').value,'corregido@example.invalid');
 f.w.document.querySelector('#emission-record').dispatchEvent(new f.w.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>f.calls.some(c=>c.method==='POST'&&c.path.endsWith('FICTIONAL_CASE_0001')));await wait(()=>f.w.document.body.textContent.includes('Borrador guardado'));
 const saved=f.calls.find(c=>c.method==='POST').body;assert.equal(saved.data.holder_name,'Nombre corregido');assert.equal(saved.data.holder_email,'corregido@example.invalid');assert.equal(saved.workflowStep,1);f.dom.window.close();
});
test('reenvío de la planilla prepara verificación y canales personales sin enviar mensajes',async()=>{
 const f=await ui();f.click('[data-emission="share-verify"]');await wait(()=>f.calls.some(c=>c.path.endsWith('/share')));await wait(()=>f.w.document.body.textContent.includes('Planilla actualizada preparada'));
 const share=f.calls.find(c=>c.path.endsWith('/share'));assert.equal(share.body.verification,true);const links=[...f.w.document.querySelectorAll('a')];assert.ok(links.some(a=>a.href.startsWith('https://wa.me/541111111111?text=')));assert.ok(links.some(a=>a.href.startsWith('mailto:person%40example.invalid')));assert.ok(!f.calls.some(c=>/send|mail|whatsapp/.test(c.path)));f.dom.window.close();
});
test('aprobación y orden real conservan las casillas marcadas antes de volver a dibujar la pantalla',async()=>{
 const f=await ui();f.step(8);f.w.document.querySelector('#emission-final-reviewed').checked=true;f.click('[data-emission="approve"]');await wait(()=>f.record.finalApproval);await wait(()=>!f.w.document.querySelector('[data-emission="workflow-step"]').disabled);
 f.step(9);let action=f.w.document.querySelector('[data-mercantil-field="action"]');action.value='review';action.dispatchEvent(new f.w.Event('change',{bubbles:true}));f.click('[data-emission="mercantil-run"]');await wait(()=>f.w.document.querySelector('#mercantil-order-confirm'));
 f.w.document.querySelector('#mercantil-order-confirm').checked=true;f.click('[data-emission="mercantil-run"]');await wait(()=>f.record.mercantilProduction.subscription?.issued);assert.equal(f.calls.find(c=>c.path.endsWith('/mercantil')&&c.body.action==='subscribe').body.confirmed,true);
 await wait(()=>f.w.document.body.textContent.includes('Póliza emitida por Mercantil'));f.step(10);f.click('[data-emission="mercantil-document"]');await wait(()=>f.w.document.querySelector('a[href="https://servicios.mercantilandina.com.ar/fictional.pdf"]'));assert.ok(f.w.document.body.textContent.includes('Compartir por WhatsApp'));f.dom.window.close();
});
