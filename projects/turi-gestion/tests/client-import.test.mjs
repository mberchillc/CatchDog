import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {seal,unseal,opaque,NOW} from '../worker/security.js';
import {clientImportApi} from '../worker/client-import.js';
import {harness} from './support/private-harness.mjs';
import {JSDOM} from 'jsdom';
import {openClientImport} from '../public/client-import.js';

function setup(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+f,'utf8'));
 const u={id:'IMPORT-TEST-PAS',tenant_id:'IMPORT-TEST-TENANT',role:'producer',name:'Productor ficticio',session_id:'session-test'};
 const env={TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,7).toString('base64')};const stamp=NOW();
 db.prepare('INSERT INTO pilot_users(id,tenant_id,username,name,role,password_hash,mfa_secret,created_at) VALUES (?,?,?,?,?,?,?,?)').run(u.id,u.tenant_id,'import-test','Productor ficticio','producer','ficticia','ficticia',stamp);
 db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,last_seen,expires_at) VALUES (?,?,?,?,?,?)').run(u.session_id,u.id,'test',1,stamp,stamp+3600000);
 const helpers={json:data=>data,fail:(status,code,message)=>{throw Object.assign(Error(message),{status,code})},body:async req=>JSON.parse(await req.text()),all:async(e,s,...v)=>db.prepare(s).all(...v),first:async(e,s,...v)=>db.prepare(s).get(...v),run:async(e,s,...v)=>({meta:{changes:Number(db.prepare(s).run(...v).changes)}}),rate:async()=>{},audit:async(e,actor,action,id)=>audits.push({actor:actor.delegation?.actorId||actor.id,action,id})};
 const audits=[];
 const call=(data,as=u)=>clientImportApi(new Request('https://turi.test/api/pilot/work/clients/import',{method:'POST',body:JSON.stringify(data)}),env,as,helpers);
 const source={ownerId:u.id,sourceId:'sheet-ficticia',sourceLabel:'Planilla de prueba',sourceUrl:'https://example.invalid/source',clients:[{externalKey:'one',name:'Persona de Prueba',email:'',phone:'',notes:'Antecedente de planilla'}]};
 const read=async id=>{const r=db.prepare('SELECT * FROM work_clients WHERE id=?').get(id);return {...r,...await unseal(env,r.payload,`work:${u.tenant_id}:${u.id}:clients:${id}`)}};
 return {db,u,env,audits,call,source,read};
}
test('importa cifrado, atribuye al PAS, no presume consentimiento y reintenta sin duplicar',async()=>{
 const {db,u,audits,call,source,read}=setup();const preview=await call({...source,mode:'preview'});assert.equal(preview.counts.create,1);
 const request={...source,mode:'commit',confirmed:true,expected:preview.entries};const first=await call(request);assert.equal(first.results[0].status,'create');
 const saved=await read(first.results[0].id);assert.equal(saved.owner_id,u.id);assert.equal(saved.name,'Persona de Prueba');assert.equal(saved.marketingConsent,false);assert.ok(!saved.payload.includes(saved.name));
 const again=await call(request);assert.equal(again.results[0].status,'skip');assert.equal(db.prepare('SELECT count(*) AS n FROM work_clients').get().n,1);assert.equal(audits.length,1);
});
test('conserva contacto, identidad, notas, consentimiento y vínculos de una ficha existente',async()=>{
 const {db,u,env,call,source,read}=setup();const old={name:'Prueba Persona de',email:'existente@example.invalid',phone:'+54 11 4444-2222',identity:{documentNumber:'TEST-RESERVADO'},notes:'Notas previas',source:'Referido',marketingConsent:true};
 const payload=await seal(env,old,`work:${u.tenant_id}:${u.id}:clients:existing`);db.prepare('INSERT INTO work_clients(id,tenant_id,owner_id,payload,version,created_at,updated_at,archived) VALUES (?,?,?,?,1,?,?,0)').run('existing',u.tenant_id,u.id,payload,NOW(),NOW());
 const preview=await call({...source,mode:'preview'});assert.equal(preview.counts.append,1);const result=await call({...source,mode:'commit',confirmed:true,expected:preview.entries});assert.equal(result.results[0].id,'existing');
 const saved=await read('existing');for(const key of ['name','email','phone','source','marketingConsent'])assert.deepEqual(saved[key],old[key]);assert.deepEqual(saved.identity,old.identity);assert.equal(saved.notes,'Notas previas\n\nAntecedente de planilla');assert.equal(saved.version,2);
});
test('bloquea cambios después de la vista previa, otra cuenta, archivo alterado e Históricos',async()=>{
 const {db,u,call,source}=setup();const preview=await call({...source,mode:'preview'});
 await assert.rejects(()=>call({...source,ownerId:'OTHER',mode:'preview'}),e=>e.code==='IMPORT_OWNER');
 await assert.rejects(()=>call({...source,mode:'commit',confirmed:true,expected:preview.entries,clients:[{...source.clients[0],notes:'Cambiada'}]}),e=>e.code==='IMPORT_PREVIEW');
 await assert.rejects(()=>call({...source,mode:'preview'},{...u,role:'superadmin'}),e=>e.code==='IMPORT_PAS');
 await call({...source,mode:'commit',confirmed:true,expected:preview.entries});const updated={...source,sourceId:'segunda-fuente'};const p=await call({...updated,mode:'preview'});db.prepare('UPDATE work_clients SET version=version+1').run();
 await assert.rejects(()=>call({...updated,mode:'commit',confirmed:true,expected:p.entries}),e=>e.code==='IMPORT_CHANGED');
 db.prepare('UPDATE work_clients SET archived=1').run();assert.equal((await call({...updated,mode:'preview'})).counts.review,1);
});
test('una sesión revocada no puede confirmar el lote y el archivo no admite nombres duplicados',async()=>{
 const {db,call,source}=setup();await assert.rejects(()=>call({...source,mode:'preview',clients:[source.clients[0],{...source.clients[0],externalKey:'two'}]}),e=>e.code==='IMPORT_DUPLICATE');
 const p=await call({...source,mode:'preview'});db.prepare('DELETE FROM pilot_sessions').run();const r=await call({...source,mode:'commit',confirmed:true,expected:p.entries});assert.equal(r.complete,false);assert.equal(db.prepare('SELECT count(*) AS n FROM work_clients').get().n,0);
});
test('ruta publicada exige sesión, CSRF y coincidencia de productor; confirma una tanda desde la vista previa',async()=>{
 const {call}=await harness();const data={ownerId:'DOC-DANI',sourceId:'fixture-route',sourceLabel:'Fuente ficticia',clients:[{externalKey:'route-one',name:'Cliente ficticio para importación',notes:'Sólo prueba'}],mode:'preview'};
 assert.equal((await call('/work/clients/import',{method:'POST',as:'',data})).status,401);
 assert.equal((await call('/work/clients/import',{method:'POST',csrf:false,data})).status,403);
 assert.equal((await call('/work/clients/import',{method:'POST',as:'peer',data})).status,403);
 const p=await call('/work/clients/import',{method:'POST',data});assert.equal(p.status,200);assert.equal(p.data.counts.create,1);
 const saved=await call('/work/clients/import',{method:'POST',data:{...data,mode:'commit',confirmed:true,expected:p.data.entries}});assert.equal(saved.status,200);assert.equal(saved.data.complete,true);
 assert.equal((await call('/work/overview')).data.clients.length,1);assert.equal((await call('/work/overview',{as:'peer'})).data.clients.length,0);
});
test('interfaz carga archivo, muestra coincidencias, importa y permite cancelar un reintento sin duplicar',async()=>{
 const h=await harness();await h.create('clients',{name:'Existente Persona',email:'preservar@example.invalid',notes:'Nota anterior',marketingConsent:true});
 const dom=new JSDOM('<body></body>',{url:'https://turi.test/privado/'}),w=dom.window;globalThis.document=w.document;
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 const wait=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}assert.fail(w.document.body.textContent);};
 const ctx={user:{id:'DOC-DANI',name:'Productor ficticio'},request:async(path,method,data)=>{const r=await h.call(path,{method,data});if(r.status>=400)throw Error(r.data.message);return r.data;}};
 const file={ownerId:'DOC-DANI',sourceId:'fixture-ui',sourceLabel:'Archivo ficticio',clients:[{externalKey:'old',name:'Persona Existente',notes:'Dato adicional'},{externalKey:'new',name:'Nueva Persona Ficticia',notes:'Dato de prueba'}]};
 try{
  const done=openClientImport(ctx);const input=w.document.querySelector('input[type=file]');Object.defineProperty(input,'files',{value:[{size:100,text:async()=>JSON.stringify(file)}],configurable:true});input.dispatchEvent(new w.Event('change'));
  await wait(()=>!w.document.querySelector('#client-import-start').disabled);assert.match(w.document.querySelector('#client-import-status').textContent,/1 nuevos.*1 fichas/);w.document.querySelector('#client-import-start').click();const result=await done;assert.deepEqual(result,{create:1,append:1,skip:0});
  const rows=(await h.call('/work/overview')).data.clients;assert.equal(rows.length,2);const old=rows.find(c=>c.email==='preservar@example.invalid');assert.equal(old.notes,'Nota anterior\n\nDato adicional');assert.equal(old.marketingConsent,true);
  const retry=openClientImport(ctx);const next=w.document.querySelector('input[type=file]');Object.defineProperty(next,'files',{value:[{size:100,text:async()=>JSON.stringify(file)}]});next.dispatchEvent(new w.Event('change'));await wait(()=>w.document.querySelector('#client-import-status').textContent.includes('2 ya importados'));assert.equal(w.document.querySelector('#client-import-start').disabled,true);w.document.querySelector('#client-import-cancel').click();assert.equal(await retry,null);
  assert.equal((await h.call('/work/overview')).data.clients.length,2);
 }finally{dom.window.close();delete globalThis.document;}
});
