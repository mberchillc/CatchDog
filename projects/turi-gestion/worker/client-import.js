import {seal,unseal,NOW,digest,equal} from './security.js';
import {companySessionGuard} from './company-setup.js';

export const clientImportName=value=>String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[.,]/g,'').trim().split(/\s+/).sort().join(' ');
function importText(value,max,label,fail,required=false){if(value==null&&!required)return '';if(typeof value!=='string'||value.length>max||required&&!value.trim())fail(400,'IMPORT_FIELD','Revisá '+label+'.');return value.trim();}
function importInput(input,u,fail){
 if(!input||typeof input!=='object'||Array.isArray(input)||input.ownerId!==u.id)fail(403,'IMPORT_OWNER','La planilla no corresponde al productor seleccionado.');
 const sourceId=importText(input.sourceId,120,'el origen',fail,true),sourceLabel=importText(input.sourceLabel,100,'el nombre de la planilla',fail,true);
 const sourceUrl=importText(input.sourceUrl,500,'el enlace de origen',fail);if(sourceUrl){try{const url=new URL(sourceUrl);if(url.protocol!=='https:'||url.username||url.password)throw Error();}catch{fail(400,'IMPORT_URL','El origen debe ser un enlace HTTPS sin credenciales.');}}
 if(!Array.isArray(input.clients)||!input.clients.length||input.clients.length>300)fail(400,'IMPORT_COUNT','Elegí una planilla con hasta 300 clientes.');
 const seen=new Set();const clients=input.clients.map(c=>{
  if(!c||typeof c!=='object'||Array.isArray(c))fail(400,'IMPORT_FIELD','Revisá los clientes de la planilla.');
  const externalKey=importText(c.externalKey,120,'la referencia del cliente',fail,true);if(!/^[a-zA-Z0-9_.:-]+$/.test(externalKey)||seen.has(externalKey))fail(400,'IMPORT_KEY','Las referencias del archivo deben ser únicas.');seen.add(externalKey);
  const name=importText(c.name,160,'el nombre del cliente',fail,true),email=importText(c.email,320,'el correo',fail),phone=importText(c.phone,40,'el teléfono',fail),notes=importText(c.notes,3000,'las notas (máximo 3000 caracteres)',fail);
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'IMPORT_EMAIL','Hay un correo inválido en la planilla.');
  if(phone&&(!/^[+\d\s().-]{6,40}$/.test(phone)||!/^\d{6,15}$/.test(phone.replace(/\D/g,''))))fail(400,'IMPORT_PHONE','Hay un teléfono inválido en la planilla.');
  return {externalKey,name,email,phone,notes};
 });
 const names=clients.map(c=>clientImportName(c.name));if(new Set(names).size!==names.length)fail(400,'IMPORT_DUPLICATE','Agrupá primero las variantes del mismo nombre en la planilla.');
 return {ownerId:u.id,sourceId,sourceLabel,sourceUrl,clients};
}
function importSignature(env,u,source,c,entry){return digest(env.TURI_AUTH_PEPPER+'|client-import|'+JSON.stringify([u.tenant_id,u.id,u.session_id,source.sourceId,source.sourceLabel,source.sourceUrl,c,entry.id,entry.version,entry.action]));}
export async function clientImportApi(req,env,u,helpers){
 const {json,fail,body,all,first,run,audit,rate}=helpers;
 if(req.method!=='POST'||u.role!=='producer')fail(403,'IMPORT_PAS','Elegí el perfil del productor para importar sus clientes.');
 const input=await body(req,1024*1024),source=importInput(input,u,fail);
 if(!['preview','commit'].includes(input.mode))fail(400,'IMPORT_MODE','Primero revisá la vista previa.');
 await rate(env,'client-import:'+u.id,input.mode==='preview'?30:80,15*60*1000);
 const rows=await all(env,'SELECT * FROM work_clients WHERE tenant_id=? AND owner_id=?',u.tenant_id,u.id);
 const records=await Promise.all(rows.map(async row=>({...row,data:await unseal(env,row.payload,`work:${u.tenant_id}:${u.id}:clients:${row.id}`)})));
 const archived=await all(env,"SELECT record_id FROM work_record_archives WHERE tenant_id=? AND owner_id=? AND record_type='clients' AND state='archived'",u.tenant_id,u.id);
 const archivedIds=new Set(archived.map(a=>a.record_id));
 const plan=source.clients.map(c=>{
  const imported=records.filter(r=>(r.data.imports||[]).some(i=>i.sourceId===source.sourceId&&i.externalKey===c.externalKey));
  const matches=imported.length?imported:records.filter(r=>clientImportName(r.data.name)===clientImportName(c.name));
  const id='IMP-'+digest(JSON.stringify([u.tenant_id,u.id,source.sourceId,c.externalKey])).slice(0,32),record=matches[0];
  let action='create',reason='Cliente nuevo',target=id,version=0;
  if(matches.length>1){action='review';reason='Hay más de un cliente con ese nombre';}
  else if(record){
   target=record.id;version=record.version;
   const previous=(record.data.imports||[]).find(i=>i.sourceId===source.sourceId&&i.externalKey===c.externalKey);
   if(previous){action=previous.checksum===digest(JSON.stringify(c))?'skip':'review';reason=action==='skip'?'Ya importado; se conserva el registro':'La fuente cambió: requiere revisión';}
   else if(record.archived||archivedIds.has(record.id)){action='review';reason='Cliente en Históricos; no se reactiva automáticamente';}
   else if([record.data.notes,c.notes].filter(Boolean).join('\n\n').length>3000||(record.data.imports||[]).length>=20){action='review';reason='Requiere incorporar los antecedentes manualmente';}
   else{action='append';reason='Conservar ficha y agregar antecedentes';}
  }
  const entry={externalKey:c.externalKey,name:c.name,id:target,version,action,reason};
  return {...entry,proof:importSignature(env,u,source,c,entry)};
 });
 const counts=Object.fromEntries(['create','append','skip','review'].map(a=>[a,plan.filter(e=>e.action===a).length]));
 if(input.mode==='preview')return json({entries:plan,counts,ownerId:u.id,ownerName:u.name});
 if(input.confirmed!==true||!Array.isArray(input.expected)||input.expected.length!==source.clients.length||source.clients.length>10)fail(400,'IMPORT_CONFIRM','Revisá y confirmá hasta diez clientes por tanda.');
 // A proof binds every incoming row to its preview, scope, target version and action.
 for(let i=0;i<plan.length;i++){
  const expected=input.expected[i],c=source.clients[i];
  if(!expected||expected.externalKey!==c.externalKey||typeof expected.proof!=='string'||!equal(expected.proof,importSignature(env,u,source,c,expected)))fail(409,'IMPORT_PREVIEW','La vista previa no corresponde a esta planilla o sesión. Revisala de nuevo.');
  if(plan[i].action!=='skip'&&(expected.id!==plan[i].id||expected.version!==plan[i].version||expected.action!==plan[i].action))fail(409,'IMPORT_CHANGED','Una ficha cambió desde la vista previa. No se guardó esta tanda; revisala de nuevo.');
  if(plan[i].action==='review')fail(409,'IMPORT_REVIEW','Hay una coincidencia pendiente de revisión.');
 }
 const results=[];
 for(let i=0;i<plan.length;i++){
  const p=plan[i],c=source.clients[i];if(p.action==='skip'){results.push({externalKey:c.externalKey,id:p.id,status:'skip'});continue;}
  const previous=records.find(r=>r.id===p.id),stamp=NOW(),guard=companySessionGuard(u,stamp);
  const note=[previous?.data.notes,c.notes].filter(Boolean).join('\n\n');
  const data={...(previous?.data||{}),name:previous?.data.name||c.name,email:previous?.data.email||c.email,phone:previous?.data.phone||c.phone,notes:note,source:previous?.data.source||source.sourceLabel,marketingConsent:previous?.data.marketingConsent===true,imports:[...(previous?.data.imports||[]),{sourceId:source.sourceId,externalKey:c.externalKey,checksum:digest(JSON.stringify(c)),sourceUrl:source.sourceUrl,importedAt:stamp}]};
  const payload=await seal(env,data,`work:${u.tenant_id}:${u.id}:clients:${p.id}`);
  let saved;
  if(previous)saved=await run(env,'UPDATE work_clients SET payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND '+guard.sql+' AND '+"NOT EXISTS (SELECT 1 FROM work_record_archives a WHERE a.record_type='clients' AND a.record_id=work_clients.id AND a.state='archived')",payload,stamp,p.id,u.tenant_id,u.id,p.version,...guard.values);
  else saved=await run(env,'INSERT OR IGNORE INTO work_clients(id,tenant_id,owner_id,payload,version,created_at,updated_at,archived) SELECT ?,?,?,?,1,?,?,0 WHERE (SELECT count(*) FROM work_clients WHERE tenant_id=?)<500 AND '+guard.sql,p.id,u.tenant_id,u.id,payload,stamp,stamp,u.tenant_id,...guard.values);
  if(saved.meta.changes!==1){results.push({externalKey:c.externalKey,id:p.id,status:'conflict'});continue;}
  await audit(env,u,previous?'work.clients.imported':'work.clients.created',p.id);
  results.push({externalKey:c.externalKey,id:p.id,status:p.action});
 }
 return json({results,complete:results.every(r=>r.status!=='conflict'),ownerId:u.id});
}
