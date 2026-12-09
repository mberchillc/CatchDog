import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {harness} from './support/private-harness.mjs';
import {UPLOAD_COMPANIES,readPolicyPdf,pdfReviewPacket,policyFromPdf} from '../public/policy-pdf-reader.js';
import {mountPolicyCompanyUpload} from '../public/policy-company-upload.js';
const company=UPLOAD_COMPANIES[0];
const pageText='Mercantil Andina\nPOLIZA NRO: 100003\nENDOSO: 0\nSECCION: HOGAR\nINICIO DE VIGENCIA: 01/12/2026\nFIN DE VIGENCIA: 01/12/2027\nFECHA DE EMISION: 30/11/2026\nTexto exclusivamente ficticio.';
function entry(i=1){const sha256=i.toString(16).padStart(8,'0').repeat(8),document={id:'DOC-'+sha256.slice(-32),filename:'FICTICIO-'+i+'.pdf',sha256,pages:8},pages=[{page:1,text:pageText}];return {document,pages,policy:policyFromPdf(document,pages,company)};}
const input=async(entries=[entry()])=>pdfReviewPacket(entries,'DOC-DANI',company);
async function imported(h,entries=[entry()]){const data=await input(entries),r=await h.call('/work/policy-reviews',{method:'POST',data});assert.equal(r.status,201,JSON.stringify(r.data));return {batch:r.data.batch,data,path:'/work/policy-reviews/'+r.data.batch.id};}
test('lector limita a cinco páginas, cierra recursos y conserva candidatos sin inventar importes o roles',async()=>{
 const requested=[];let destroyed=0;const library={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.resolve({numPages:8,getPage:async n=>{requested.push(n);return {getTextContent:async()=>({items:[{str:n===1?pageText:'Texto de página '+n,hasEOL:true}]}),cleanup(){}};}}),destroy:async()=>destroyed++})};
 const file=new File(['%PDF-1.7\nfixture'], 'FICTICIO.pdf',{type:'application/pdf'}),out=await readPolicyPdf(file,company,{library});
 assert.deepEqual(requested,[1,2,3,4,5]);assert.equal(destroyed,1);assert.equal(out.document.pages,8);assert.equal(out.pages.length,5);assert.equal(out.policy.number.value,'100003');assert.equal(out.policy.number.status,'por_revisar');assert.equal(out.policy.startsOn.value,'2026-12-01');assert.equal(out.policy.premiumCents.value,null);assert.equal(out.policy.parties[0].name.value,null);
});
test('PDF inválido, protegido, escaneado o de otra compañía no crea una ficha ficticia',async()=>{
 const file=new File(['%PDF-1.7\nfixture'], 'FICTICIO.pdf',{type:'application/pdf'});
 await assert.rejects(()=>readPolicyPdf(new File(['invalid'],'x.pdf'),company),/PDF/);
 for(const [text,pattern]of [['','Sin texto'],['Zurich Argentina. Texto de una póliza exclusivamente ficticia.','Zurich']]){
 const library={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>({getTextContent:async()=>({items:[{str:text}]})})}),destroy:async()=>{}})};await assert.rejects(()=>readPolicyPdf(file,company,{library}),new RegExp(pattern));
 }
 const library={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.reject(Object.assign(Error('private'),{name:'PasswordException'})),destroy:async()=>{}})};await assert.rejects(()=>readPolicyPdf(file,company,{library}),/protegido/);
});
test('cien PDF en una carga guardan sólo texto cifrado, sin clientes ni pólizas operativas',async()=>{
 const h=await harness(),entries=Array.from({length:100},(_,i)=>entry(i+1)),{batch,data,path}=await imported(h,entries);assert.equal(batch.documentCount,100);assert.equal(batch.policyCount,100);
 const saved=(await h.call(path)).data;assert.equal(saved.bundle.documents.length,100);assert.equal(saved.bundle.ingestion.maxPages,5);assert.equal(saved.textPages[entries[0].document.id][0].text,pageText);assert.equal(h.DB.db.prepare('SELECT count(*) n FROM work_policy_review_document_index').get().n,100);assert.equal(h.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);assert.equal(h.DB.db.prepare('SELECT count(*) n FROM work_clients').get().n,0);assert.equal(h.BUCKET.objects.size,1);
 const object=[...h.BUCKET.objects.values()][0];assert.ok(!new TextDecoder().decode(object.bytes).includes(pageText));assert.equal(data.bundle.documents[0].bytes,undefined);
 const portfolio=(await h.call('/work/overview')).data.portfolio;assert.equal(portfolio.policies.length,0);assert.equal(portfolio.pendingReviewDocuments,100);
});
test('índice detecta repetidos por contenido dentro de lotes diferentes; reintentar mismo lote es idempotente',async()=>{
 const h=await harness(),one=await imported(h,[entry(1),entry(2)]),same=await h.call('/work/policy-reviews',{method:'POST',data:one.data});assert.equal(same.data.alreadyImported,true);
 const overlap=await h.call('/work/policy-reviews',{method:'POST',data:await input([entry(2),entry(3)])});assert.equal(overlap.status,409);assert.equal(overlap.data.error,'REVIEW_DUPLICATE');assert.equal(h.DB.db.prepare('SELECT count(*) n FROM work_policy_reviews').get().n,1);assert.equal(h.BUCKET.objects.size,1);
 const manifest=await h.call('/work/policy-reviews/documents');assert.equal(manifest.data.documents.length,2);assert.ok(manifest.data.documents.every(x=>x.batchId===one.batch.id));
});
test('recupera índice de lotes previos sin modificar sus revisiones',async()=>{const h=await harness(),data=await input();delete data.bundle.ingestion;data.bundle.method='muestra_preparada';const r=await h.call('/work/policy-reviews',{method:'POST',data});assert.equal(r.status,201);h.DB.db.prepare('DELETE FROM work_policy_review_document_index').run();const manifest=await h.call('/work/policy-reviews/documents');assert.equal(manifest.data.documents.length,1);assert.equal((await h.call('/work/policy-reviews/'+r.data.batch.id)).data.version,1);});
test('compañía, cinco páginas, texto, sesión y propiedad se controlan en servidor',async()=>{
 const h=await harness();for(const [mutate,error]of [[x=>x.bundle.policies[0].company.value='Zurich Argentina','REVIEW_PDF_SOURCE'],[x=>x.textPages[x.bundle.documents[0].id][0].page=6,'REVIEW_PDF_SOURCE'],[x=>x.textPages[x.bundle.documents[0].id]=[],'REVIEW_PDF_TEXT']]){const data=await input();mutate(data);assert.equal((await h.call('/work/policy-reviews',{method:'POST',data})).data.error,error);}
 const {path}=await imported(h);assert.equal((await h.call(path,{as:'peer'})).status,404);assert.deepEqual((await h.call('/work/policy-reviews/documents',{as:'peer'})).data.documents,[]);assert.deepEqual((await h.call('/work/policy-reviews/documents',{as:'other'})).data.documents,[]);assert.equal((await h.call('/work/policy-reviews/documents',{as:'mauro'})).status,403);assert.equal((await h.call('/work/policy-reviews',{method:'POST',csrf:false,data:await input([entry(2)])})).status,403);
});
test('sólo la revisión explícita incorpora la nueva fuente a la cartera',async()=>{
 const h=await harness(),{batch,path}=await imported(h);assert.equal((await h.call('/work/overview')).data.portfolio.policies.length,0);
 const loaded=(await h.call(path)).data,p=loaded.bundle.policies[0];assert.equal(p.startsOn.value,'2026-12-01');
 p.parties[0].name.value='Tomador ficticio';const r=await h.call(path,{method:'POST',data:{ownerId:'DOC-DANI',expectedVersion:batch.version,state:{...batch.state,edits:{[p.id]:p},statuses:{[p.id]:'reviewed'}}}});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal((await h.call('/work/overview')).data.portfolio.policies.length,1);
});
test('interfaz por compañía: cien seleccionados, validación de límite y texto seguro',async()=>{
 const dom=new JSDOM('<section id="u"></section>',{url:'https://turi.test/revision-polizas/'}),old=globalThis.window;globalThis.window=dom.window;
 try{const host=dom.window.document.querySelector('section'),upload=mountPolicyCompanyUpload({host,ownerId:'DOC-DANI',request:async()=>({documents:[]}),onClose:()=>{}});upload.open();assert.equal(host.querySelectorAll('[data-pu-company]').length,10);
 const field=host.querySelector('[data-pu-input=mercantil]');Object.defineProperty(field,'files',{value:Array.from({length:100},(_,i)=>new File(['%PDF-1.7\nfixture'+i],i===0?'<img src=x onerror=bad()>.pdf':'FICTICIO-'+i+'.pdf'))});field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));assert.equal(upload.state().entries.length,100);assert.equal(host.querySelector('img'),null);
 const field2=host.querySelector('[data-pu-input=zurich]');Object.defineProperty(field2,'files',{value:[new File(['%PDF-1.7\nfixture'],'x.pdf')]});field2.dispatchEvent(new dom.window.Event('change',{bubbles:true}));assert.equal(upload.state().entries.length,100);assert.match(host.textContent,/100 PDF en total/);
 }finally{globalThis.window=old;dom.window.close();}
});
test('interfaz completa lee, guarda y muestra enlace a revisión sin subir originales',async()=>{
 const h=await harness(),dom=new JSDOM('<section id="u"></section>',{url:'https://turi.test/revision-polizas/'}),old=globalThis.window;globalThis.window=dom.window;
 try{const host=dom.window.document.querySelector('section'),request=async(path,method='GET',data)=>{const r=await h.call(path,{method,data});if(r.status>=400)throw Error(r.data.message);return r.data;},upload=mountPolicyCompanyUpload({host,ownerId:'DOC-DANI',request,onClose:()=>{},reader:async()=>entry()});upload.open();
 const field=host.querySelector('[data-pu-input=mercantil]');Object.defineProperty(field,'files',{value:[new File(['%PDF-1.7\nfixture'],'FICTICIO.pdf')]});field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
 const click=async action=>{host.querySelector('[data-pu="'+action+'"]').click();for(let n=0;n<200&&upload.state().busy;n++)await new Promise(r=>setTimeout(r,5));};await click('read');assert.equal(upload.state().entries[0].status,'ready');await click('save');assert.equal(upload.state().entries[0].status,'saved');assert.equal(host.querySelectorAll('a[href*="batch="]').length,1);assert.equal(h.DB.db.prepare('SELECT count(*) n FROM work_policies').get().n,0);
 }finally{globalThis.window=old;dom.window.close();}
});
