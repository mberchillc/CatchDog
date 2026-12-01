import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const source=readFileSync('public/mercantil-production-form.js','utf8');
const wait=async condition=>{for(let n=0;n<100&&!condition();n++)await new Promise(r=>setTimeout(r,5));assert.ok(condition());};
function setup(request){
 const dom=new JSDOM('<form id="company-access-form" data-version="3"><label><input name="authorized" type="checkbox" checked>Autorización</label><p id="company-access-progress" hidden></p><div id="dialog-error"></div><button type="submit">Guardar TEST</button></form>',{runScripts:'outside-only',url:'https://turi.test'});
 dom.window.eval(source);const form=dom.window.document.querySelector('form'),calls=[];
 dom.window.TuriMercantilProduction.mount(form,{request:async(...args)=>{calls.push(args);return request(...args);},expired(){throw Error('unexpected expiry')}},{id:'FICTIONAL-CONNECTION',production:{}},()=>true);
 return {dom,form,calls,root:form.querySelector('#mercantil-production')};
}
function fill(f){for(const [name,value] of Object.entries({mp_pas:'700007',mp_username:'FICTIONAL_USER',mp_password:'FICTIONAL_PASSWORD',mp_subscriptionKey:'FICTIONAL_KEY'}))f.form.elements[name].value=value;}
const approved={connectionVersion:4,environment:'production',producerName:'<img src=x onerror=alert(1)>',message:'Consulta habilitada',production:{verified:true,configured:true,producerName:'Productor ficticio',pasHint:'••••0007'}};

test('producción envía un formulario separado, actualiza versión, limpia claves y escapa el contenido del proveedor',async()=>{
 const f=setup(async()=>approved);fill(f);f.root.querySelector('[data-mp-action="configure"]').click();await wait(()=>f.form.dataset.busy==='0');
 const [path,method,data]=f.calls[0];assert.equal(path,'/connections/FICTIONAL-CONNECTION/mercantil-production');assert.equal(method,'POST');assert.equal(data.environment,'production');assert.equal(data.action,'configure');assert.equal(data.expectedVersion,3);assert.equal(data.pasCode,'700007');assert.equal(data.credentials.password,'FICTIONAL_PASSWORD');assert.equal(f.form.dataset.version,'4');
 for(const n of ['mp_pas','mp_username','mp_password','mp_subscriptionKey'])assert.equal(f.form.elements[n].value,'');
 assert.equal(f.root.querySelectorAll('img,script,pre,textarea').length,0);assert.ok(f.root.textContent.includes('<img src=x'));assert.equal(f.root.querySelector('[data-mp-action="read"]').disabled,false);assert.equal(f.dom.window.localStorage?.length||0,0);
 f.dom.window.document.querySelector('button[type="submit"]').disabled=false;f.dom.window.close();
});

test('consultar usa únicamente las credenciales guardadas y muestra pólizas sin interpretar HTML',async()=>{
 const f=setup(async(_path,_method,data)=>data.action==='configure'?approved:{connectionVersion:4,producerName:'Productor ficticio',message:'Consulta completada',records:[{policy:'90001',insured:'<script>bad()</script>',date:'2026-11-30',amount:20,currency:'ARS'}],page:1,totalPages:1,totalRecords:1});
 fill(f);f.root.querySelector('[data-mp-action="configure"]').click();await wait(()=>f.form.dataset.busy==='0');
 f.form.elements.mp_service.value='operaciones';f.root.querySelector('[data-mp-action="read"]').click();await wait(()=>f.calls.length===2&&f.form.dataset.busy==='0');
 const data=f.calls[1][2];assert.equal(data.action,'read');assert.equal(data.credentials,undefined);assert.equal(data.pasCode,undefined);assert.equal(data.query.service,'operaciones');assert.equal(data.expectedVersion,4);assert.equal(f.root.querySelectorAll('script').length,0);assert.ok(f.root.textContent.includes('<script>bad()</script>'));assert.ok(f.root.textContent.includes('90001'));f.dom.window.close();
});

test('sin autorización no hay llamadas; un rechazo o resultado tardío no conserva claves ni altera otro formulario',async()=>{
 let resolve;const pending=new Promise(r=>resolve=r),f=setup(()=>pending);fill(f);f.form.elements.authorized.checked=false;
 f.root.querySelector('[data-mp-action="configure"]').click();assert.equal(f.calls.length,0);assert.ok(f.form.querySelector('#dialog-error').textContent.includes('autorización'));
 f.form.elements.authorized.checked=true;f.root.querySelector('[data-mp-action="configure"]').click();await wait(()=>f.calls.length===1);
 f.form.remove();const replacement=f.dom.window.document.createElement('form');replacement.id='company-access-form';replacement.textContent='Otra compañía';f.dom.window.document.body.append(replacement);resolve(approved);await wait(()=>f.form.dataset.busy==='0');
 assert.equal(replacement.textContent,'Otra compañía');assert.equal(f.form.elements.mp_password.value,'');f.dom.window.close();
 const rejected=setup(async()=>{throw {status:422,message:'Mercantil no aceptó el acceso'};});fill(rejected);rejected.root.querySelector('[data-mp-action="configure"]').click();await wait(()=>rejected.form.dataset.busy==='0');assert.equal(rejected.form.elements.mp_password.value,'');assert.ok(rejected.form.querySelector('#dialog-error').textContent.includes('no aceptó'));rejected.dom.window.close();
});
