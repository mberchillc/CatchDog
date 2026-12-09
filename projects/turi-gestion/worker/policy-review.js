import {seal,unseal,sealFile,unsealFile,digest,NOW,opaque} from './security.js';
import {companySessionGuard} from './company-setup.js';

// Review batches never create clients, policies, payments, or insurer operations.
const PR_SCHEMA=[
 `CREATE TABLE IF NOT EXISTS work_policy_reviews (id TEXT PRIMARY KEY NOT NULL,tenant_id TEXT NOT NULL,owner_id TEXT NOT NULL REFERENCES pilot_users(id),source_id TEXT NOT NULL,source_hash TEXT NOT NULL,object_key TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(tenant_id,owner_id,source_id))`,
 `CREATE TABLE IF NOT EXISTS work_policy_review_history (batch_id TEXT NOT NULL REFERENCES work_policy_reviews(id),version INTEGER NOT NULL,payload TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES pilot_users(id),created_at INTEGER NOT NULL,PRIMARY KEY(batch_id,version))`
];
const prUploadCompanies={mercantil:'Mercantil Andina',zurich:'Zurich Argentina',segunda:'La Segunda',federacion:'Federación Patronal',sancor:'Sancor Seguros',atm:'ATM',rus:'Río Uruguay Seguros',woranz:'Woranz',norte:'El Norte',sancristobal:'San Cristóbal'};
const prIndexed=new WeakMap();
PR_SCHEMA.push("CREATE TABLE IF NOT EXISTS work_policy_review_document_index (tenant_id TEXT NOT NULL,owner_id TEXT NOT NULL,batch_id TEXT NOT NULL REFERENCES work_policy_reviews(id),sha256 TEXT NOT NULL,PRIMARY KEY(tenant_id,owner_id,sha256))");
const prReady=new WeakSet();
async function prSchema(env,run){if(!prReady.has(env.DB)){for(const sql of PR_SCHEMA)await run(env,sql);prReady.add(env.DB);}}
const prEmpty=()=>({version:1,edits:{},statuses:{},notes:{},resolved:{},columns:null,widths:{},presentation:{status:'pending',note:''},savedAt:0});
const prObject=x=>x&&typeof x==='object'&&!Array.isArray(x);
const prValue=x=>x?.value??null;
export function policyReviewBlockers(p){
 const missing=['company','number','section','startsOn','issuedOn'].some(k=>!prValue(p[k])||p[k]?.status==='contradictorio');
 return missing||!prValue(p.endsOn)&&!prValue(p.endCondition)||p.endsOn?.status==='contradictorio'||prValue(p.endsOn)&&prValue(p.startsOn)>prValue(p.endsOn)||(prValue(p.premiumCents)!==null||prValue(p.totalCents)!==null)&&!prValue(p.currency);
}
function prText(value,max,fail,required=false){if(value==null&&!required)return '';if(typeof value!=='string'||value.length>max||required&&!value.trim())fail(400,'REVIEW_FIELD','Revisá los datos y su extensión.');return value.trim();}
function prSafeTree(value,fail,depth=0,budget={n:0}){if(++budget.n>120000||depth>22)fail(400,'REVIEW_LIMIT','La muestra tiene demasiados datos.');if(value===null||['string','boolean'].includes(typeof value))return;if(typeof value==='number'&&Number.isFinite(value))return;if(Array.isArray(value)){for(const item of value)prSafeTree(item,fail,depth+1,budget);return;}if(prObject(value)){for(const [key,v] of Object.entries(value)){if(['__proto__','prototype','constructor','path'].includes(key))fail(400,'REVIEW_FIELD','El archivo contiene datos no permitidos.');prSafeTree(v,fail,depth+1,budget);}return;}fail(400,'REVIEW_FIELD','El archivo contiene un valor no válido.');}
function prSource(b,u,fail){
 if(b.ownerId!==u.id)fail(403,'REVIEW_OWNER','La muestra no corresponde al productor seleccionado.');
 const sourceId=prText(b.sourceId,100,fail,true);if(!/^[a-zA-Z0-9_.:-]+$/.test(sourceId))fail(400,'REVIEW_SOURCE','Revisá el origen de la muestra.');
 const title=prText(b.title,160,fail,true),bundle=b.bundle,textPages=b.textPages||{};
 prSafeTree({bundle,textPages},fail);
 if(!prObject(bundle)||!Array.isArray(bundle.policies)||!bundle.policies.length||bundle.policies.length>100||!Array.isArray(bundle.documents)||!bundle.documents.length||bundle.documents.length>100||!prObject(textPages))fail(400,'REVIEW_COUNT','Usá una muestra preparada con hasta 100 documentos y pólizas.');
 const documentIds=new Set(),policyIds=new Set();
 for(const d of bundle.documents){if(typeof d.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(d.id)||documentIds.has(d.id)||typeof d.filename!=='string'||d.filename.length>300||!Number.isInteger(d.pages)||d.pages<1||d.pages>1000||!/^[a-f0-9]{64}$/.test(d.sha256))fail(400,'REVIEW_DOCUMENT','Revisá las referencias de los documentos.');documentIds.add(d.id);}
 for(const p of bundle.policies){if(!prObject(p)||typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(p.id)||policyIds.has(p.id)||!documentIds.has(p.documentId))fail(400,'REVIEW_POLICY','Revisá las referencias de las pólizas.');policyIds.add(p.id);
  for(const k of ['company','number','endorsement','section','startsOn','endsOn','endCondition','extensionUntil','issuedOn','premiumCents','totalCents','currency','paymentMethod','installmentsCount','paymentPlan'])if(!prObject(p[k])||!Object.hasOwn(p[k],'value')||typeof p[k].status!=='string')fail(400,'REVIEW_POLICY','Faltan campos de la póliza preparada.');
  for(const k of ['parties','risks','warnings','installments','rolesNotIdentified'])if(!Array.isArray(p[k])||p[k].length>500)fail(400,'REVIEW_POLICY','Revisá los ítems de la póliza.');
  for(const party of p.parties)if(!prObject(party)||!['tomador','asegurado','beneficiario'].includes(party.role)||!prObject(party.name))fail(400,'REVIEW_PARTY','Revisá las personas y sus roles.');
  for(const risk of p.risks)if(!prObject(risk)||!prObject(risk.description)||!Array.isArray(risk.coverages)||risk.coverages.length>500||risk.coverages.some(c=>!prObject(c)||!prObject(c.name)))fail(400,'REVIEW_RISK','Revisá los riesgos y coberturas.');
 }
 for(const [id,pages] of Object.entries(textPages))if(!documentIds.has(id)||!Array.isArray(pages)||pages.length>1000||pages.some(p=>!prObject(p)||!Number.isInteger(p.page)||p.page<1||p.page>bundle.documents.find(d=>d.id===id).pages||typeof p.text!=='string'||p.text.length>200000))fail(400,'REVIEW_TEXT','Revisá el texto de origen de los documentos.');
 if(bundle.ingestion){
  const i=bundle.ingestion,company=prUploadCompanies[i.companyId];
  if(i.kind!=='pdf_text_v1'||!company||i.requiresReview!==true||i.maxPages!==5||bundle.method!=='browser_pdf_text_v1'||bundle.policies.some(p=>p.company.value!==company)||Object.values(textPages).some(pages=>pages.length>5||pages.some(p=>p.page>5)))fail(400,'REVIEW_PDF_SOURCE','Revisá la compañía y el límite de cinco páginas de la carga.');
  if(bundle.documents.some(d=>!textPages[d.id]?.some(p=>p.text.replace(/\s/g,'').length>=15)))fail(400,'REVIEW_PDF_TEXT','Los PDF sin texto utilizable requieren revisión manual.');
 }
 return {sourceId,title,bundle,textPages};
}
// Rebuild changes from the immutable source. Client input cannot replace evidence,
// warnings, roles, document IDs, or a previous reviewer's original attribution.
function prPolicyEdit(original,candidate,fail){
 function visit(base,input,key=''){
  if(prObject(base)&&Object.hasOwn(base,'value')){
   const value=prObject(input)&&Object.hasOwn(input,'value')?input.value:base.value;
   if(value!==null&&!['string','number'].includes(typeof value)||typeof value==='string'&&value.length>1500)fail(400,'REVIEW_FIELD','Revisá un campo corregido.');
   if(/Cents$/.test(key)&&value!==null&&(!Number.isSafeInteger(value)||value<0)||key==='adjustmentPercent'&&value!==null&&(typeof value!=='number'||value<0||value>1000)||key==='installmentsCount'&&value!==null&&(!Number.isInteger(value)||value<1||value>10000))fail(400,'REVIEW_AMOUNT','Revisá importes, cuotas y porcentajes.');
   if(['startsOn','endsOn','issuedOn','extensionUntil','birthDate'].includes(key)&&value!==null&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T12:00:00Z'))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value))fail(400,'REVIEW_DATE','Revisá la fecha corregida.');
   if(key==='currency'&&value!==null&&!['ARS','USD','EUR'].includes(value))fail(400,'REVIEW_CURRENCY','Revisá la moneda.');
   if(value===base.value)return structuredClone(base);
   return {...base,value,status:'corregido_por_pas',original:{value:base.value,status:base.status}};
  }
  if(Array.isArray(base))return base.map((item,i)=>visit(item,input?.[i],String(i)));
  if(prObject(base))return Object.fromEntries(Object.entries(base).map(([k,v])=>[k,visit(v,input?.[k],k)]));
  return base;
 }
 return visit(original,candidate);
}
export function policyReviewState(input,bundle,fail){
 if(!prObject(input))fail(400,'REVIEW_STATE','Revisá el borrador.');prSafeTree(input,fail);const out=prEmpty(),ids=new Set(bundle.policies.map(p=>p.id));
 for(const key of ['edits','statuses','notes','resolved','widths'])if(input[key]!==undefined&&!prObject(input[key]))fail(400,'REVIEW_STATE','Revisá el borrador.');
 for(const [id,candidate] of Object.entries(input.edits||{})){if(!ids.has(id)||!prObject(candidate))fail(400,'REVIEW_POLICY','La corrección pertenece a otra muestra.');const p=bundle.policies.find(p=>p.id===id),edited=prPolicyEdit(p,candidate,fail);if(JSON.stringify(p)!==JSON.stringify(edited))out.edits[id]=edited;}
 for(const [id,status] of Object.entries(input.statuses||{})){if(!ids.has(id)||status!=='reviewed')fail(400,'REVIEW_STATE','Revisá el estado de la póliza.');if(policyReviewBlockers(out.edits[id]||bundle.policies.find(p=>p.id===id)))fail(400,'REVIEW_INCOMPLETE','Confirmá los datos pendientes antes de marcar la póliza como revisada.');if(bundle.ingestion?.requiresReview===true&&!(out.edits[id]||bundle.policies.find(p=>p.id===id)).parties.some(p=>p.role==='tomador'&&prValue(p.name)))fail(400,'REVIEW_INCOMPLETE','Identificá al tomador antes de confirmar la revisión.');out.statuses[id]=status;}
 for(const [id,note] of Object.entries(input.notes||{})){if(!ids.has(id))fail(400,'REVIEW_POLICY','La nota pertenece a otra muestra.');out.notes[id]=prText(note,3000,fail);}
 for(const [key,resolved] of Object.entries(input.resolved||{})){const [id,index]=key.split(':');if(!ids.has(id)||!/^\d+$/.test(index)||!bundle.policies.find(p=>p.id===id).warnings[Number(index)]||typeof resolved!=='boolean')fail(400,'REVIEW_WARNING','Revisá la observación.');out.resolved[key]=resolved;}
 const cols=['client','company','number','starts','ends','issued','premium','total','payment','installments','risks','scope','review','note'];
 if(input.columns!==null&&input.columns!==undefined){if(!Array.isArray(input.columns)||new Set(input.columns).size!==input.columns.length||input.columns.some(c=>!cols.includes(c))||['client','company','number'].some(c=>!input.columns.includes(c)))fail(400,'REVIEW_COLUMNS','Revisá las columnas.');out.columns=input.columns;}
 for(const [col,width] of Object.entries(input.widths||{})){if(!cols.includes(col)||!Number.isInteger(width)||width<120||width>650)fail(400,'REVIEW_COLUMNS','Revisá el ancho de las columnas.');out.widths[col]=width;}
 if(input.presentation){if(!['pending','approved','changes'].includes(input.presentation.status))fail(400,'REVIEW_PRESENTATION','Revisá tu opinión.');out.presentation={status:input.presentation.status,note:prText(input.presentation.note,5000,fail)};}
 out.savedAt=NOW();return out;
}
export async function policyReviewApi(req,env,u,helpers){
 const {json,fail,body,first,all,run,stmt,audit,rate}=helpers;
 if(u.role!=='producer')fail(403,'REVIEW_PAS','Elegí el perfil del productor para revisar sus pólizas.');
 const path=new URL(req.url).pathname.slice('/api/pilot/work/policy-reviews'.length);
 if(path&&!/^\/[a-zA-Z0-9_-]{1,100}$/.test(path))fail(404,'NOT_FOUND','No encontramos esa muestra.');
 if(!env.BUCKET)fail(503,'REVIEW_STORAGE','El archivo privado no está disponible.');
 await prSchema(env,run);
 const scope=(id)=>`policy-review:${u.tenant_id}:${u.id}:${id}`;
 const get=async id=>{const row=await first(env,'SELECT * FROM work_policy_reviews WHERE id=? AND tenant_id=? AND owner_id=?',id,u.tenant_id,u.id);if(!row)fail(404,'NOT_FOUND','No encontramos esa muestra en esta cartera.');return row;};
 const packed=async row=>unseal(env,row.payload,scope(row.id)+':state:'+row.version);
 const view=async row=>{const p=await packed(row);return {id:row.id,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at,...p};};
 const original=async row=>{const obj=await env.BUCKET.get(row.object_key);if(!obj)fail(503,'REVIEW_SOURCE_UNAVAILABLE','No pudimos recuperar la muestra. Tus cambios siguen guardados.');return JSON.parse(new TextDecoder().decode(await unsealFile(env,new Uint8Array(await obj.arrayBuffer()),scope(row.id)+':source')));};
 const documentIndex=async()=>{
  let owners=prIndexed.get(env.DB);if(!owners){owners=new Set();prIndexed.set(env.DB,owners);}const key=u.tenant_id+':'+u.id;if(owners.has(key))return;
  const rows=await all(env,'SELECT * FROM work_policy_reviews WHERE tenant_id=? AND owner_id=? ORDER BY created_at LIMIT 50',u.tenant_id,u.id),guard=companySessionGuard(u);
  for(const row of rows){
   const indexed=await first(env,'SELECT batch_id FROM work_policy_review_document_index WHERE tenant_id=? AND owner_id=? AND batch_id=? LIMIT 1',u.tenant_id,u.id,row.id);if(indexed)continue;
   const source=await original(row),hashes=source.bundle.documents.map(d=>d.sha256);
   await run(env,'INSERT OR IGNORE INTO work_policy_review_document_index(tenant_id,owner_id,batch_id,sha256) SELECT ?,?,?,value FROM json_each(?) WHERE '+guard.sql,u.tenant_id,u.id,row.id,JSON.stringify(hashes),...guard.values);
  }
  owners.add(key);
 };
 if(req.method==='GET'){
  if(path==='/documents'){await rate(env,'policy-review-documents:'+u.id,30,15*60*1000);await documentIndex();return json({documents:await all(env,'SELECT sha256,batch_id AS batchId FROM work_policy_review_document_index WHERE tenant_id=? AND owner_id=?',u.tenant_id,u.id)});}
  if(!path){const rows=await all(env,'SELECT * FROM work_policy_reviews WHERE tenant_id=? AND owner_id=? ORDER BY updated_at DESC LIMIT 50',u.tenant_id,u.id);return json({batches:await Promise.all(rows.map(async row=>{const {state,...meta}=await view(row);return {...meta,reviewed:Object.keys(state.statuses).length,presentation:state.presentation.status};}))});}
  const row=await get(path.slice(1)),data=await original(row);return json({...await view(row),...data});
 }
 if(req.method!=='POST')fail(405,'METHOD','Operación no disponible.');
 await rate(env,'policy-review:'+u.id,100,15*60*1000);
 const b=await body(req,path?1024*1024:3*1024*1024);if(!prObject(b))fail(400,'REVIEW_FIELD','Revisá el archivo.');
 const guard=companySessionGuard(u),actorId=u.delegation?.actorId||u.id,stamp=NOW();
 const actor=await first(env,'SELECT name FROM pilot_users WHERE id=? AND tenant_id=?',actorId,u.tenant_id),actorName=actor?.name||'Usuario de Turi';
 if(!path){
  const source=prSource(b,u,fail),hash=digest(JSON.stringify(source)),id='REV-'+digest(JSON.stringify([u.tenant_id,u.id,source.sourceId])).slice(0,32);
  const prior=await first(env,'SELECT * FROM work_policy_reviews WHERE id=? AND tenant_id=? AND owner_id=?',id,u.tenant_id,u.id);
  if(prior){if(prior.source_hash!==hash)fail(409,'REVIEW_SOURCE_CHANGED','Ese origen ya existe con otro contenido. Conservamos la revisión anterior.');return json({batch:await view(prior),alreadyImported:true});}
  const isPdf=source.bundle.ingestion?.kind==='pdf_text_v1';if(isPdf)await documentIndex();
  const objectKey=`policy-reviews/${digest(u.tenant_id+'/'+u.id).slice(0,24)}/${id}/${opaque(12)}`;
  const encrypted=await sealFile(env,new TextEncoder().encode(JSON.stringify({bundle:source.bundle,textPages:source.textPages})),scope(id)+':source');
  await env.BUCKET.put(objectKey,encrypted,{httpMetadata:{contentType:'application/octet-stream'}});
  const info={ingestionCompanyId:source.bundle.ingestion?.companyId||null,title:source.title,policyCount:source.bundle.policies.length,documentCount:source.bundle.documents.length,state:prEmpty(),actorId,actorName};
  const payload=await seal(env,info,scope(id)+':state:1');
  const hashes=JSON.stringify(source.bundle.documents.map(d=>d.sha256)),duplicateSQL=isPdf?' AND NOT EXISTS(SELECT 1 FROM work_policy_review_document_index WHERE tenant_id=? AND owner_id=? AND sha256 IN (SELECT value FROM json_each(?)))':'';
  const operations=await env.DB.batch([
   stmt(env,'INSERT INTO work_policy_reviews(id,tenant_id,owner_id,source_id,source_hash,object_key,payload,version,created_at,updated_at) SELECT ?,?,?,?,?,?,?,1,?,? WHERE '+guard.sql+' AND (SELECT count(*) FROM work_policy_reviews WHERE tenant_id=? AND owner_id=?)<50'+duplicateSQL+' ON CONFLICT(tenant_id,owner_id,source_id) DO NOTHING',id,u.tenant_id,u.id,source.sourceId,hash,objectKey,payload,stamp,stamp,...guard.values,u.tenant_id,u.id,...(isPdf?[u.tenant_id,u.id,hashes]:[])),
   stmt(env,'INSERT OR IGNORE INTO work_policy_review_document_index(tenant_id,owner_id,batch_id,sha256) SELECT ?,?,?,value FROM json_each(?) WHERE EXISTS(SELECT 1 FROM work_policy_reviews WHERE id=? AND object_key=?)',u.tenant_id,u.id,id,hashes,id,objectKey)
  ]);const result=operations[0];
  if(result.meta.changes!==1){try{await env.BUCKET.delete(objectKey);}catch{}const raced=await first(env,'SELECT * FROM work_policy_reviews WHERE id=? AND tenant_id=? AND owner_id=?',id,u.tenant_id,u.id);if(raced&&raced.source_hash===hash)return json({batch:await view(raced),alreadyImported:true});fail(409,isPdf?'REVIEW_DUPLICATE':'REVIEW_CHANGED',isPdf?'No guardamos este lote: un PDF ya fue incorporado, se alcanzó el límite de lotes o cambió tu acceso. Actualizá la lista de documentos y reintentá.':'La muestra o tu acceso cambió. Actualizá antes de continuar.');}
  await audit(env,u,'work.policy_review.imported',id);return json({batch:await view(await get(id))},201);
 }
 const row=await get(path.slice(1));if(b.ownerId!==u.id)fail(403,'REVIEW_OWNER','La revisión pertenece a otro productor.');
 if(!Number.isInteger(b.expectedVersion)||b.expectedVersion!==row.version)fail(409,'REVIEW_VERSION','Otra persona guardó cambios. Conservá tu copia y actualizá antes de continuar.');
 const data=await original(row),info=await packed(row),state=policyReviewState(b.state,data.bundle,fail),nextVersion=row.version+1;
 const payload=await seal(env,{...info,state,actorId,actorName},scope(row.id)+':state:'+nextVersion);
 const result=await env.DB.batch([
  stmt(env,'UPDATE work_policy_reviews SET payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND '+guard.sql,payload,stamp,row.id,u.tenant_id,u.id,row.version,...guard.values),
  stmt(env,'INSERT INTO work_policy_review_history(batch_id,version,payload,actor_id,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM work_policy_reviews WHERE id=? AND version=? AND payload=?) ON CONFLICT(batch_id,version) DO NOTHING',row.id,row.version,row.payload,info.actorId,stamp,row.id,nextVersion,payload)
 ]);
 if(result[0].meta.changes!==1)fail(409,'REVIEW_VERSION','Otra persona guardó cambios o tu acceso cambió. Conservá tu copia y actualizá.');
 await audit(env,u,'work.policy_review.saved',row.id);return json({version:nextVersion,savedAt:state.savedAt,actorId,actorName});
}
