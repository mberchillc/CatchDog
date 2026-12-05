import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const schema=JSON.parse(readFileSync('public/intake-schema.json','utf8'));
const wait=async fn=>{for(let i=0;i<120&&!fn();i++)await new Promise(r=>setTimeout(r,5));assert.ok(fn());};
async function ui(){
 const id='NORTE_FICTIONAL_CASE',dom=new JSDOM('<main id="w-body"></main>',{url:'https://turi.test/privado/#view=emission&case='+id,runScripts:'outside-only'}),w=dom.window,calls=[];w.HTMLElement.prototype.scrollIntoView=function(){};
 let record={id,owner_id:'NORTE_FICTIONAL_PAS',client_id:'NORTE_FICTIONAL_CLIENT',company_id:'norte',branch:'Autos',status:'approved',version:1,title:'Caso Norte ficticio',data:{holder_kind:'person',holder_name:'Cliente Ficticio',holder_documentType:'DNI',holder_document:'11000003',holder_birth:'1996-03-12',holder_civil:'single',holder_tax:'CF',holder_email:'fake@example.invalid',holder_phone:'+541111111111',owner_same:'yes',vehicle_plate:'ABC123',vehicle_year:'2025',vehicle_gnc:'no',vehicle_usage:'particular',payment_method:'coupon'},notes:'',proposal:'',files:[],missing:[],providerDraft:{n_env:'production',n_action:'review',n_name:'Cliente',n_surname:'Ficticio'},norteOperational:{environment:'production',quote:{number:910000,vehicles:[{number:1,alternatives:[{number:1,plan:'RC ficticia',deductible:'',cash:'1000.00',financed:'1100.00',installment:'275.00',extras:[],accessories:[]}]}]}},finalApproval:{dataHash:'FICTIONAL'}};
 const context={user:{id:record.owner_id,role:'producer'},companies:[{id:'norte',name:'El Norte',api:{label:'API'}}],clients:[{id:record.client_id,owner_id:record.owner_id,name:'Cliente Ficticio',version:1}],changed:async()=>{},request:async(path,method='GET',body)=>{
  calls.push({path,method,body});
  if(path==='/work/emission'&&method==='GET')return {cases:[],schema};
  if(path==='/work/emission/'+id&&method==='GET')return {record:structuredClone(record),schema,history:[{version:record.version,created_at:Date.now()}],collections:[]};
  if(path==='/work/emission/'+id&&method==='POST'){assert.equal(body.expectedVersion,record.version);record={...record,...body,company_id:body.companyId,client_id:body.clientId,version:record.version+1};return {record:structuredClone(record)};}
  if(path.endsWith('/norte')){
   assert.equal(body.environment,'production');assert.equal(body.authorized,true);assert.equal(body.expectedVersion,record.version);
   if(body.action==='review'){record={...record,version:record.version+2,norteOperational:{...record.norteOperational,review:{holder:'Cliente Ficticio',coverage:'RC ficticia',amount:'1100.00',vehicle:{plate:'ABC123',chassis:'FICTIONALCHASSIS',engine:'FICTIONALMOTOR'}}}};return {caseVersion:record.version};}
   if(body.action==='submit'){assert.equal(body.confirmed,true);record={...record,version:record.version+2,norteOperational:{...record.norteOperational,request:{number:920000,status:'Ingresada',simulated:false}}};delete record.norteOperational.review;return {caseVersion:record.version};}
   if(body.action==='requests'){record={...record,version:record.version+2,norteOperational:{...record.norteOperational,request:{number:920000,policy:930000,status:'EMI'},policy:{number:'930000',operation:940000,from:'2026-12-05',to:'2027-12-05'}}};return {caseVersion:record.version};}
   if(body.action==='document')return {caseVersion:record.version,result:{documentUrl:'https://api.elnorte.com.ar/docs/fictional.pdf'}};
   return {caseVersion:record.version};
  }
  throw Error('Unexpected '+path);
 }};
 for(const file of ['amounts.js','intake-fields.js','norte-emission-ui.js','emission-workflow.js','emission.js'])w.eval(readFileSync('public/'+file,'utf8'));
 w.TuriEmission.configure(context);await w.TuriEmission.load();w.document.querySelector('#w-body').innerHTML=w.TuriEmission.render();
 const click=s=>w.document.querySelector(s).click(),step=n=>click(`[data-emission="workflow-step"][data-step="${n}"]`),action=value=>{const e=w.document.querySelector('[data-norte-field="n_action"]');e.value=value;e.dispatchEvent(new w.Event('change',{bubbles:true}));};
 return {dom,w,calls,click,step,action,get record(){return record}};
}
test('Norte conserva los datos suplementarios al volver, con Guardar, Editar, Atrás y Adelante',async()=>{
 const f=await ui();f.step(9);const e=f.w.document.querySelector('[data-norte-field="n_name"]');e.value='Nombre corregido';e.dispatchEvent(new f.w.Event('input',{bubbles:true}));f.step(2);f.step(9);assert.equal(f.w.document.querySelector('[data-norte-field="n_name"]').value,'Nombre corregido');
 for(const s of ['[data-emission="workflow-back"]','[data-emission="workflow-next"]','[data-emission="workflow-edit"]','button[form="emission-record"]'])assert.ok(f.w.document.querySelector(s));
 f.w.document.querySelector('#emission-record').dispatchEvent(new f.w.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>f.calls.some(x=>x.method==='POST'));assert.equal(f.calls.find(x=>x.method==='POST').body.providerDraft.n_name,'Nombre corregido');f.dom.window.close();
});
test('Norte captura la confirmación antes de repintar y no llama al conector de Mercantil',async()=>{
 const f=await ui();f.step(9);f.click('[data-emission="norte-run"]');await wait(()=>f.w.document.querySelector('#norte-order-confirm'));f.w.document.querySelector('#norte-order-confirm').checked=true;f.click('[data-emission="norte-run"]');await wait(()=>f.record.norteOperational.request);await wait(()=>f.w.document.body.textContent.includes('Solicitud recibida por El Norte'));assert.equal(f.calls.find(x=>x.path.endsWith('/norte')&&x.body.action==='submit').body.confirmed,true);assert.equal(f.calls.some(x=>x.path.endsWith('/mercantil')),false);assert.equal(f.w.document.body.textContent.includes('Póliza emitida'),false);
 f.action('requests');f.click('[data-emission="norte-run"]');await wait(()=>f.record.norteOperational.policy);await wait(()=>f.w.document.body.textContent.includes('Póliza emitida'));f.step(10);f.click('[data-emission="norte-document"]');await wait(()=>f.w.document.querySelector('a[href="https://api.elnorte.com.ar/docs/fictional.pdf"]'));assert.ok(f.w.document.body.textContent.includes('vence a las dos horas'));assert.ok([...f.w.document.querySelectorAll('a')].some(a=>a.href.startsWith('mailto:fake%40example.invalid')));f.dom.window.close();
});
test('Norte escapa las descripciones y diferencia el ensayo de una emisión real',()=>{
 const dom=new JSDOM('',{runScripts:'outside-only'}),w=dom.window;w.eval(readFileSync('public/norte-emission-ui.js','utf8'));const html=w.TuriNorteEmission.render({record:{id:'FICTIONAL',files:[],norteOperational:{environment:'sandbox',lastError:{message:'<script>bad()</script>'},request:{number:3000,status:'Ingresada',simulated:true}}},data:{},providerDraft:{}});w.document.body.innerHTML=html;assert.equal(w.document.querySelectorAll('script').length,0);assert.match(w.document.body.textContent,/Solicitud simulada/);assert.match(w.document.body.textContent,/precios fijos/);assert.equal(w.document.body.textContent.includes('Póliza emitida'),false);dom.window.close();
});
