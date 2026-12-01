import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const catalog=JSON.parse(readFileSync('worker/company-catalog.json','utf8'));
const wait=async fn=>{for(let i=0;i<100&&!fn();i++)await new Promise(r=>setTimeout(r,5));assert.ok(fn());};
async function ui({reject=false,delay}={}){
 const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://turi.test'}),w=dom.window,calls=[];
 w.eval(readFileSync('public/company-setup.js','utf8'));const ctx={user:{id:'FICTIONAL_PAS',role:'producer'},companies:catalog,modal(_title,html){w.document.querySelector('main').innerHTML=html;},expired(){throw Error('unexpected')},changed(){},request:async(path,method,data)=>{
  calls.push({path,method,data});
  if(method!=='POST')return {record:{id:null,version:0,taxId:'',apiConfigured:{}}};
  if(path==='/company-setup/norte')return {record:{id:'FICTIONAL_CONNECTION',version:1}};
  assert.equal(path,'/connections/FICTIONAL_CONNECTION/norte-sandbox');if(delay)await delay();if(reject)throw Error('El Norte rechazó el acceso de Sandbox.');
  return {connectionVersion:2,environment:'sandbox',pasAttributionVerified:true,producerName:'<img src=x onerror=bad()>',message:'Consulta completada',totalRecords:1,totalPages:1,page:1,records:[{policy:'90001',branch:'Autos',insured:'<script>bad()</script>',from:'2026-01-01',to:'2027-01-01',detail:'Prueba'}]};
 }};w.TuriCompanySetup.configure(ctx);await w.TuriCompanySetup.open('norte');const f=w.document.querySelector('form');
 f.elements.pasCode.value='700009';f.elements.api_clientId.value='FICTIONAL_ID';f.elements.api_clientSecret.value='FICTIONAL_SECRET';f.elements.api_apiKey.value='FICTIONAL_KEY';f.elements.authorized.checked=true;
 const submit=()=>f.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:f.querySelector('[value="norte"]')}));
 return {dom,w,f,calls,submit};
}
test('El Norte guarda, usa nueva versión, consulta Sandbox, limpia claves y escapa datos externos',async()=>{
 const u=await ui();assert.equal(u.f.elements.api_clientSecret.type,'password');assert.ok(u.f.textContent.includes('Credenciales API de Sandbox'));u.submit();await wait(()=>u.f.dataset.busy==='0');
 const sent=u.calls.filter(c=>c.method==='POST');assert.equal(sent.length,2);assert.equal(sent[1].data.expectedVersion,1);assert.equal(sent[1].data.environment,'sandbox');assert.equal(sent[1].data.action,'verify');assert.equal(sent[1].data.query.branch,4);assert.equal(sent[1].data.credentials,undefined);assert.equal(u.f.dataset.version,'2');
 for(const n of ['api_clientId','api_clientSecret','api_apiKey'])assert.equal(u.f.elements[n].value,'');assert.equal(u.f.querySelectorAll('#norte-result img,#norte-result script').length,0);assert.ok(u.f.textContent.includes('<script>bad()</script>'));assert.equal(u.w.localStorage.length,0);u.dom.window.close();
});
test('rechazo informa configuración guardada, conserva versión para reintentar y limpia claves',async()=>{
 const u=await ui({reject:true});u.submit();await wait(()=>u.f.dataset.busy==='0');assert.equal(u.f.dataset.version,'1');assert.ok(u.f.querySelector('#dialog-error').textContent.includes('La configuración quedó guardada.'));assert.equal(u.f.elements.api_apiKey.value,'');assert.equal(u.f.querySelector('[value="norte"]').disabled,false);u.dom.window.close();
});
test('respuesta tardía de El Norte no aparece en otro formulario después de salir',async()=>{
 let release;const pending=new Promise(r=>release=r),u=await ui({delay:()=>pending});u.submit();await wait(()=>u.calls.some(c=>c.path.includes('/norte-sandbox')));u.w.TuriCompanySetup.reset();u.w.document.querySelector('main').innerHTML='<p id="new-view">Otra vista</p>';release();await new Promise(r=>setTimeout(r,10));assert.equal(u.w.document.querySelector('#norte-result'),null);assert.equal(u.w.document.querySelector('#new-view').textContent,'Otra vista');u.dom.window.close();
});
