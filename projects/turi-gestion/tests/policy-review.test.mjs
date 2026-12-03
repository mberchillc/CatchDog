import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './support/private-harness.mjs';
import {createPolicyReviewSync} from '../public/policy-review-sync.js';
import {unseal} from '../worker/security.js';
import {JSDOM} from 'jsdom';

const field=value=>({value,status:value===null?'no_consta':'extraido',pages:[1],evidence:'Referencia ficticia'});
function sample(ownerId='DOC-DANI'){
 const p={id:'test-policy',documentId:'test-doc',company:field('Aseguradora ficticia'),number:field('000123'),endorsement:field('0000'),section:field('Hogar'),startsOn:field('2026-12-01'),endsOn:field('2027-12-01'),endCondition:field(null),extensionUntil:field(null),issuedOn:field('2026-11-30'),premiumCents:field(2000),totalCents:field(2500),currency:field('ARS'),paymentMethod:field(null),installmentsCount:field(1),paymentPlan:field('Una cuota'),parties:[{role:'tomador',name:field('Persona exclusivamente ficticia'),dni:field(null),cuit:field(null),birthDate:field(null),address:field(null),email:field(null),phone:field(null),note:''}],risks:[],warnings:[],installments:[],rolesNotIdentified:[]};
 return {ownerId,sourceId:'muestra-ficticia-v1',title:'Muestra aislada de prueba',bundle:{documents:[{id:'test-doc',filename:'FICTICIO.pdf',pages:1,sha256:'0'.repeat(64)}],policies:[p]},textPages:{'test-doc':[{page:1,text:'Texto exclusivamente ficticio para búsqueda.'}]}};
}
async function imported(h){const input=sample();const r=await h.call('/work/policy-reviews',{method:'POST',data:input});assert.equal(r.status,201,JSON.stringify(r.data));return {input,batch:r.data.batch,path:'/work/policy-reviews/'+r.data.batch.id};}
const save=(h,path,batch,state=batch.state,as='dani')=>h.call(path,{method:'POST',as,data:{ownerId:'DOC-DANI',expectedVersion:batch.version,state}});

test('sesión, origen, CSRF y aislamiento entre PAS y organizaciones',async()=>{
 const h=await harness(),input=sample();
 for(const [options,status] of [[{as:''},401],[{csrf:false},403],[{origin:'https://other.invalid'},403],[{as:'peer'},403],[{as:'mauro'},403]])assert.equal((await h.call('/work/policy-reviews',{method:'POST',data:input,...options})).status,status);
 const {path}=await imported(h);
 assert.equal((await h.call(path,{as:'peer'})).status,404);assert.equal((await h.call(path,{as:'other'})).status,404);
 assert.deepEqual((await h.call('/work/policy-reviews',{as:'peer'})).data.batches,[]);
});
test('migración aditiva, origen cifrado, reintento sin duplicados y cartera operativa intacta',async()=>{
 const h=await harness();h.DB.db.exec('DROP TABLE work_policy_review_history;DROP TABLE work_policy_reviews;');
 const {input,batch,path}=await imported(h);assert.equal(batch.policyCount,1);
 const again=await h.call('/work/policy-reviews',{method:'POST',data:input});assert.equal(again.data.alreadyImported,true);
 const row=h.DB.db.prepare('SELECT * FROM work_policy_reviews').get();assert.ok(!row.payload.includes('Muestra aislada'));
 const bytes=[...h.BUCKET.objects.values()][0].bytes;assert.ok(!new TextDecoder().decode(bytes).includes('Persona exclusivamente'));
 const loaded=(await h.call(path)).data;assert.equal(loaded.bundle.policies[0].number.value,'000123');assert.equal(h.BUCKET.objects.size,1);
 input.title='Origen modificado';assert.equal((await h.call('/work/policy-reviews',{method:'POST',data:input})).status,409);
 const overview=(await h.call('/work/overview')).data;for(const k of ['policies','clients','quotes','offers'])assert.equal(overview[k].length,0);
});
test('correcciones mantienen evidencia y advertencias del origen; revisión e historial compartidos',async()=>{
 const h=await harness(),{batch,path,input}=await imported(h),p=structuredClone(input.bundle.policies[0]);
 p.paymentPlan.value='Dos cuotas para revisar';p.paymentPlan.evidence='No debe reemplazar evidencia';p.company.status='corregido_por_pas';
 const state={...batch.state,edits:{[p.id]:p},notes:{[p.id]:'Revisado en prueba'},statuses:{[p.id]:'reviewed'},presentation:{status:'approved',note:'Presentación válida'}};
 const r=await save(h,path,batch,state);assert.equal(r.status,200,JSON.stringify(r.data));
 const loaded=(await h.call(path)).data;assert.equal(loaded.version,2);assert.equal(loaded.state.edits[p.id].paymentPlan.evidence,'Referencia ficticia');assert.equal(loaded.state.edits[p.id].paymentPlan.original.value,'Una cuota');assert.equal(loaded.state.edits[p.id].company.status,'extraido');
 assert.equal(loaded.state.statuses[p.id],'reviewed');assert.equal(h.DB.db.prepare('SELECT count(*) n FROM work_policy_review_history').get().n,1);
 const history=h.DB.db.prepare('SELECT * FROM work_policy_review_history').get();const old=await unseal(h.env,history.payload,`policy-review:TURI:DOC-DANI:${batch.id}:state:1`);assert.deepEqual(old.state.edits,{});
});
test('dos revisores no se sobreescriben y Superadmin conserva identidad real',async()=>{
 const h=await harness(),{batch,path}=await imported(h),delegated='/supervision/DOC-DANI'+path;
 const a=await save(h,delegated,batch,{...batch.state,notes:{'test-policy':'Nota del Superadmin'}},'mauro');assert.equal(a.status,200,JSON.stringify(a.data));
 const stale=await save(h,path,batch,{...batch.state,notes:{'test-policy':'Borrador desactualizado'}});assert.equal(stale.status,409);assert.equal(stale.data.error,'REVIEW_VERSION');
 const loaded=(await h.call(path)).data;assert.equal(loaded.actorId,'DOC-ADMIN');assert.equal(loaded.state.notes['test-policy'],'Nota del Superadmin');
 assert.equal(h.DB.db.prepare("SELECT actor_id FROM pilot_audit WHERE action='supervision.work.policy_review.saved'").get().actor_id,'DOC-ADMIN');
});
test('valida correcciones, no permite confirmar conflictos ni colar datos de otro lote',async()=>{
 const h=await harness(),{batch,path,input}=await imported(h),p=structuredClone(input.bundle.policies[0]);p.endsOn.value=null;
 let r=await save(h,path,batch,{...batch.state,edits:{[p.id]:p},statuses:{[p.id]:'reviewed'}});assert.equal(r.data.error,'REVIEW_INCOMPLETE');
 p.endsOn.value='2027-02-31';assert.equal((await save(h,path,batch,{...batch.state,edits:{[p.id]:p}})).data.error,'REVIEW_DATE');
 p.endsOn.value='2027-12-01';p.totalCents.value=-1;assert.equal((await save(h,path,batch,{...batch.state,edits:{[p.id]:p}})).data.error,'REVIEW_AMOUNT');
 assert.equal((await save(h,path,batch,{...batch.state,notes:{'another-policy':'Datos ajenos'}})).data.error,'REVIEW_POLICY');
 const bad=sample();bad.bundle.documents[0].path='C:/privado';assert.equal((await h.call('/work/policy-reviews',{method:'POST',data:bad})).data.error,'REVIEW_FIELD');
});
test('sesión revocada durante un guardado no puede modificar la muestra',async()=>{
 const h=await harness(),{batch,path}=await imported(h);h.DB.db.prepare('DELETE FROM pilot_sessions WHERE id=?').run(h.DB.db.prepare("SELECT id FROM pilot_sessions WHERE user_id='DOC-DANI'").get().id);
 assert.equal((await save(h,path,batch)).status,401);assert.equal(h.DB.db.prepare('SELECT version FROM work_policy_reviews').get().version,1);
});
test('cliente serializa cambios en vuelo y utiliza la última versión confirmada',async()=>{
 const calls=[];let release;const gate=new Promise(r=>release=r);
 const sync=createPolicyReviewSync({ownerId:'test',batchId:'batch',version:3,delay:10000,request:async(path,method,data)=>{calls.push(data);if(calls.length===1)await gate;return {version:data.expectedVersion+1,actorName:'Prueba'};}});
 const first=sync.flush({notes:{p:'Primera'}});sync.schedule({notes:{p:'Segunda'}});release();await first;
 assert.deepEqual(calls.map(c=>c.expectedVersion),[3,4]);assert.equal(calls[1].state.notes.p,'Segunda');assert.equal(sync.state().dirty,false);sync.dispose();
});
test('un conflicto conserva el borrador y bloquea reintentos automáticos',async()=>{
 let calls=0;const conflict=Object.assign(Error('Otra versión'),{status:409});const sync=createPolicyReviewSync({ownerId:'test',batchId:'batch',version:1,delay:10000,request:async()=>{calls++;throw conflict;}});
 await assert.rejects(()=>sync.flush({notes:{p:'Conservar'}}),e=>e===conflict);sync.schedule({notes:{p:'Conservar también'}});await assert.rejects(()=>sync.flush(),e=>e===conflict);assert.equal(calls,1);assert.equal(sync.state().dirty,true);sync.dispose();
});
test('la interfaz pública carece de cartera, scripts inline y almacenamiento local sensible',()=>{
 const html=readFileSync('public/policy-review.html','utf8'),app=readFileSync('public/policy-review-app.js','utf8');assert.doesNotMatch(html,/<script(?![^>]*\bsrc=)/);assert.doesNotMatch(app,/localStorage|sessionStorage|muestra-extraida|LOPEZ ARMAS|MEDINA VICTOR/);assert.match(readFileSync('public/workspace.js','utf8'),/Revisar pólizas PDF/);
});

test('editar, cerrar la ficha y guardar desde la grilla conserva sólo notas de pólizas válidas',()=>{
 const dom=new JSDOM(readFileSync('public/policy-review.html','utf8'),{url:'https://turi.test/revision-polizas/',runScripts:'outside-only'}),w=dom.window;
 let saved=null;w.TuriPolicyReviewBoot={bundle:sample().bundle,textPages:{},savedReview:null};w.TuriPolicyReviewBridge={scheduleSave:()=>{},save:s=>saved=JSON.parse(JSON.stringify(s)),exportCopy:()=>{}};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 try{w.eval(readFileSync('public/policy-review-app.js','utf8'));const d=w.document;
  d.querySelector('[data-action="open"]').click();d.querySelector('[data-action="edit-policy"]').click();
  d.querySelector('[name="paymentPlan"]').value='Dos cuotas de prueba';d.querySelector('#edit-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  d.querySelector('[data-action="close-drawer"]').click();d.querySelector('[data-action="download"]').click();
  assert.equal(saved.edits['test-policy'].paymentPlan.value,'Dos cuotas de prueba');assert.deepEqual(saved.notes,{});
 }finally{dom.window.close();}
});
