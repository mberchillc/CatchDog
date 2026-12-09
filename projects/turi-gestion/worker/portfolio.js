import {digest,unseal,unsealFile} from './security.js';
import {companySessionGuard} from './company-setup.js';

// A read model: extracted documents remain evidence, not newly issued policies.
// Native records and their links are never rewritten by a portfolio query.
const pfText=(v,max=500)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,max):'';
const pfVal=f=>f?.value??null;
const pfNorm=v=>String(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const pfName=v=>String(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim().split(/\s+/).sort().join(' ');
const pfDigits=v=>String(v||'').replace(/\D/g,'');
const pfDocument=v=>{const d=pfDigits(v);return /^\d{7,8}$/.test(d)?d:'';};
const pfTaxId=v=>{const d=pfDigits(v);return /^\d{11}$/.test(d)?d:'';};
const pfNumber=v=>{const n=pfNorm(v);return /^\d+$/.test(n)?n.replace(/^0+(?=\d)/,''):n;};
const pfDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const pfFieldDate=f=>f?.status!=='contradictorio'&&pfDate(pfVal(f))?pfVal(f):null;
const pfAliases={zurichargentina:'zurich',zurichseguros:'zurich',mercantilandina:'mercantil',mercantilandinaseguros:'mercantil',federacionpatronal:'federacion',federacionpatronalseguros:'federacion',riouruguayseguros:'rus',rus:'rus',atm:'atm',atmseguros:'atm',elnorte:'norte',elnorteseguros:'norte'};
function pfCompany(label,companies){const n=pfNorm(label),known=companies.find(c=>pfNorm(c.name)===n||pfNorm(c.id)===n),id=known?.id||pfAliases[n]||'documento-'+digest(n||'sincompania').slice(0,16);return {id,name:companies.find(c=>c.id===id)?.name||pfText(label,180)||'Compañía por confirmar'};}
const pfPolicyKey=(owner,company,number,fallback)=>pfNumber(number)?owner+'|'+company+'|'+pfNumber(number):owner+'|source|'+fallback;
const pfRefKey=r=>r.batchId+':'+r.policyId+':'+r.partyIndex;
const pfIdentity=c=>({dni:pfDocument(c.identity?.dni??c.identity?.holder_document),cuit:pfTaxId(c.identity?.cuit??c.identity?.holder_cuit??c.identity?.holder_cuil)});
const pfIdConflict=(a,b)=>['dni','cuit'].some(k=>a[k]&&b[k]&&a[k]!==b[k]);
const pfIdMatch=(a,b)=>!pfIdConflict(a,b)&&['dni','cuit'].some(k=>a[k]&&a[k]===b[k]);
const pfReviewLink=(owner,r)=>'/revision-polizas/?pas='+encodeURIComponent(owner)+'&batch='+encodeURIComponent(r.batchId)+'&policy='+encodeURIComponent(r.policyId);
function pfState(p,today){
 if(p.status==='cancelled')return 'cancelled';
 if(!pfDate(p.starts_on)||!pfDate(p.expires_on)||p.expires_on<p.starts_on||p.dateConflict)return 'unconfirmed';
 if(p.starts_on>today)return 'scheduled';
 return p.expires_on<today?'expired':'active';
}
function pfClientStatus(c,policies,today){
 const linked=policies.filter(p=>p.client_id===c.id&&!p.archive);
 if(c.archive||c.archived)return {relationship:'archived',relationshipLabel:'Archivado',relationshipDate:''};
 if(c.relationshipStatus==='inactive')return {relationship:'inactive',relationshipLabel:'Baja registrada',relationshipDate:c.inactiveOn||''};
 if(c.relationshipStatus==='active'||linked.some(p=>p.portfolioStatus==='active'))return {relationship:'active',relationshipLabel:'Activo',relationshipDate:''};
 if(c.relationshipStatus==='prospect')return {relationship:'prospect',relationshipLabel:'Contacto potencial',relationshipDate:''};
 if(linked.some(p=>p.portfolioStatus==='unconfirmed'))return {relationship:'pending',relationshipLabel:'Vigencia por confirmar',relationshipDate:''};
 if(linked.some(p=>p.portfolioStatus==='scheduled'))return {relationship:'pending',relationshipLabel:'Vigencia futura',relationshipDate:''};
 const cancellations=linked.filter(p=>p.portfolioStatus==='cancelled'&&pfDate(p.cancelledOn));
 if(cancellations.length&&cancellations.length===linked.length)return {relationship:'inactive',relationshipLabel:'Baja registrada',relationshipDate:cancellations.map(p=>p.cancelledOn).sort().at(-1)};
 if(linked.length)return {relationship:'lapsed',relationshipLabel:'Sin vigencia actual informada',relationshipDate:linked.map(p=>p.expires_on).filter(pfDate).sort().at(-1)||''};
 return {relationship:'prospect',relationshipLabel:c.archived?'Archivado':'Sin póliza vinculada',relationshipDate:''};
}
function pfSlimPolicy(p){
 const field=f=>({value:f?.value??null,status:pfText(f?.status,50)}),keys=['company','number','endorsement','section','startsOn','endsOn','endCondition','extensionUntil','issuedOn','premiumCents','totalCents','currency'];
 return {...Object.fromEntries(keys.map(k=>[k,field(p[k])])),parties:(p.parties||[]).slice(0,30).map(x=>({role:x.role,...Object.fromEntries(['name','dni','cuit','birthDate','address','email','phone'].map(k=>[k,field(x[k])]))})),risks:(p.risks||[]).slice(0,100).map(r=>({description:field(r.description),coverages:(r.coverages||[]).slice(0,100).map(c=>({name:field(c.name)}))}))};
}
export async function consolidatedPortfolio(env,u,companies,data,H){
 const {all,first}=H,today=data.today,clients=(data.clients||[]).map(c=>({...c,portfolioOrigins:[]})),native=data.policies||[],groups=new Map(),failures=[];let loadedDocuments=0,extracted=0,pendingReviewDocuments=0;
 for(const p of native){const key=pfPolicyKey(p.owner_id,p.company_id,p.number,p.id);let g=groups.get(key);if(!g){g={key,native:[],sources:[]};groups.set(key,g);}g.native.push(p);}
 const admin=u.role==='superadmin',requested=data.requestedOwner||'',filter=admin?(requested?' AND owner_id=?':''):' AND owner_id=?',args=[u.tenant_id,...(admin?(requested?[requested]:[]):[u.id])];
 const exists=await first(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='work_policy_reviews'");
 const batches=exists?await all(env,'SELECT * FROM work_policy_reviews WHERE tenant_id=?'+filter+' ORDER BY updated_at DESC LIMIT 201',...args):[];
 if(batches.length>200)failures.push({reason:'Hay más lotes de los que admite esta consulta. El total es parcial.'});
 for(const row of batches.slice(0,200)){
  try{
   if(!env.BUCKET)throw Error('storage');const scope=`policy-review:${row.tenant_id}:${row.owner_id}:${row.id}`,info=await unseal(env,row.payload,scope+':state:'+row.version),obj=await env.BUCKET.get(row.object_key);if(!obj)throw Error('source');
   const bytes=await obj.arrayBuffer();if(bytes.byteLength>4*1024*1024)throw Error('size');const source=JSON.parse(new TextDecoder().decode(await unsealFile(env,new Uint8Array(bytes),scope+':source'))),bundle=source.bundle;
   if(!Array.isArray(bundle?.policies)||bundle.policies.length>100)throw Error('format');
   loadedDocuments+=(bundle.documents||[]).length;
   for(const original of bundle.policies){
    if(bundle.ingestion?.requiresReview===true&&info.state.statuses[original.id]!=='reviewed'){pendingReviewDocuments++;continue;}
    if(extracted>=5000){if(!failures.some(f=>f.reason==='La consulta superó 5000 pólizas extraídas. El total es parcial.'))failures.push({reason:'La consulta superó 5000 pólizas extraídas. El total es parcial.'});break;}
    const p=pfSlimPolicy(info.state.edits[original.id]||original),co=pfCompany(pfVal(p.company),companies),number=pfText(pfVal(p.number),120),ref={batchId:row.id,policyId:original.id,version:row.version,partyIndex:Math.max(0,p.parties.findIndex(x=>x.role==='tomador')>=0?p.parties.findIndex(x=>x.role==='tomador'):p.parties.findIndex(x=>x.role==='asegurado'))};
    const key=pfPolicyKey(row.owner_id,co.id,[p.company,p.number].some(f=>f.status==='contradictorio')?'':number,row.id+':'+original.id);let g=groups.get(key);if(!g){g={key,native:[],sources:[]};groups.set(key,g);}g.sources.push({p,original:pfSlimPolicy(original),company:co,number,ref,owner:row.owner_id,reviewed:info.state.statuses[original.id]==='reviewed',note:info.state.notes[original.id]||'',at:row.updated_at});extracted++;
   }
  }catch{failures.push({batchId:row.id,ownerId:row.owner_id,reason:'No pudimos consultar un lote de documentos. Sus datos siguen guardados; este total es parcial.'});}
 }
 function linkClient(source,nativePolicy){
  const {p,ref,owner,original}=source,party=p.parties[ref.partyIndex],origParty=original.parties[ref.partyIndex];
  const fullRef={...ref,ownerId:owner},identity={dni:pfDocument(pfVal(party?.dni)),cuit:pfTaxId(pfVal(party?.cuit))},name=pfText(pfVal(party?.name),160)||'Tomador por identificar';
  let candidates=clients.filter(c=>c.owner_id===owner&&c.reviewOrigins?.some(x=>pfRefKey(x)===pfRefKey(ref)));
  if(!candidates.length&&nativePolicy){const c=clients.find(c=>c.id===nativePolicy.client_id&&c.owner_id===owner);if(c)candidates=[c];}
  if(!candidates.length)candidates=clients.filter(c=>c.owner_id===owner&&pfIdMatch(identity,pfIdentity(c)));
  if(!candidates.length&&!identity.dni&&!identity.cuit)candidates=clients.filter(c=>c.owner_id===owner&&pfName(c.name)===pfName(name));
  if(!candidates.length){const sameName=clients.filter(c=>c.owner_id===owner&&!c.derivedFromReview&&pfName(c.name)===pfName(name)&&!pfIdConflict(identity,pfIdentity(c)));if(sameName.length===1)candidates=sameName;}
  let c=candidates.length===1?candidates[0]:null;
  if(!c){const originIdentity=pfTaxId(pfVal(origParty?.cuit))||pfDocument(pfVal(origParty?.dni)),id='RC-'+digest(JSON.stringify([u.tenant_id,owner,originIdentity||ref.batchId+':'+ref.policyId+':'+ref.partyIndex])).slice(0,32);c=clients.find(c=>c.id===id&&c.owner_id===owner);
   if(!c){c={id,owner_id:owner,name,email:pfText(pfVal(party?.email),320),phone:pfText(pfVal(party?.phone),40),notes:'',identity:{dni:identity.dni,cuit:identity.cuit,address:pfText(pfVal(party?.address),500),birthDate:pfText(pfVal(party?.birthDate),10)},source:'Documento de póliza',marketingConsent:false,archived:0,derivedFromReview:true,version:0,portfolioOrigins:[]};clients.push(c);}
  }
  if(!c.portfolioOrigins.some(x=>pfRefKey(x)===pfRefKey(ref)))c.portfolioOrigins.push(fullRef);
  return c;
 }
 const policies=[];
 for(const g of groups.values()){
  g.native.sort((a,b)=>b.updated_at-a.updated_at);g.sources.sort((a,b)=>String(pfVal(b.p.issuedOn)||'').localeCompare(String(pfVal(a.p.issuedOn)||''))||Number(b.reviewed)-Number(a.reviewed)||b.at-a.at);
  const base=g.native[0],source=g.sources[0],p=source?.p;let record;
  if(base)record={...base,companyName:companies.find(c=>c.id===base.company_id)?.name||base.company_id};
  else{
   const client=linkClient(source),risk=(p.risks||[]).map(r=>pfText(pfVal(r.description),300)).filter(Boolean).join(' · ').slice(0,900),start=pfFieldDate(p.startsOn),end=pfFieldDate(p.endsOn),currency=pfVal(p.currency);
   record={id:'RP-'+digest(JSON.stringify([u.tenant_id,g.key])).slice(0,32),owner_id:source.owner,client_id:client.id,company_id:source.company.id,companyName:source.company.name,number:source.number,branch:pfText(pfVal(p.section),160),risk:risk||'Riesgo por identificar',starts_on:start||'',expires_on:end||'',premiumCents:pfVal(p.totalCents),currency:['ARS','USD','EUR'].includes(currency)?currency:null,paymentStatus:'unknown',paymentMethod:'unknown',coverage:(p.risks||[]).flatMap(r=>(r.coverages||[]).map(c=>pfText(pfVal(c.name),160))).join(' · ').slice(0,1200),notes:pfText(source.note,3000),source:'Datos extraídos de documento',derivedFromReview:true,version:source.ref.version,status:'active',dateConflict:p.endsOn?.status==='contradictorio',endCondition:pfText(pfVal(p.endCondition),300),extensionUntil:pfFieldDate(p.extensionUntil),issuedOn:pfFieldDate(p.issuedOn)};
  }
  const differences=[];if(g.native.length>1)differences.push('Hay varias fichas operativas con el mismo número. Se muestran juntas para revisar sus vínculos.');
  for(const s of g.sources){linkClient(s,base);if(base&&(pfFieldDate(s.p.startsOn)&&pfFieldDate(s.p.startsOn)!==base.starts_on||pfFieldDate(s.p.endsOn)&&pfFieldDate(s.p.endsOn)!==base.expires_on))differences.push('La vigencia del documento difiere de la ficha registrada. Se conserva la ficha; verificá la diferencia.');}
  if(record.extensionUntil)differences.push('El documento menciona una prórroga hasta '+record.extensionUntil+'. Debe confirmarse antes de usarla como vencimiento.');
  record.portfolioStatus=pfState(record,today);if(record.derivedFromReview)record.status=record.portfolioStatus;
  record.reviewSources=g.sources.map(s=>({...s.ref,ownerId:s.owner,href:pfReviewLink(s.owner,s.ref),reviewed:s.reviewed,number:s.number,endorsement:pfText(pfVal(s.p.endorsement),120),issuedOn:pfFieldDate(s.p.issuedOn)}));
  record.reviewPending=record.reviewSources.some(s=>!s.reviewed);record.portfolioDifferences=[...new Set(differences)];record.operationalIds=g.native.map(p=>p.id);policies.push(record);
 }
 const activeClients=clients.map(c=>({...c,...pfClientStatus(c,policies,today),policyCount:policies.filter(p=>p.client_id===c.id&&!p.archive).length,sourceVersion:c.derivedFromReview?digest(JSON.stringify(c.portfolioOrigins.map(r=>[r.batchId,r.policyId,r.partyIndex,r.version]))):null}));
 return {status:failures.length?'partial':'complete',issues:failures,clients:activeClients,policies,documents:loadedDocuments,pendingReviewDocuments,extractedPolicies:extracted,operationalRecords:native.length,duplicatesJoined:native.length+extracted-policies.length,readOnly:true};
}

// Explicitly saving a document-derived customer creates only a normal CRM card.
// It never creates a policy, changes its review, or grants marketing consent.
export async function portfolioClientSource(env,u,companies,id,token,H){
 const {all,fail}=H,admin=u.role==='superadmin',filter=admin?'':' AND owner_id=?',args=[u.tenant_id,...(admin?[]:[u.id])],data={today:new Date().toLocaleDateString('en-CA',{timeZone:'America/Argentina/Buenos_Aires'})};
 for(const type of ['clients','policies']){const rows=await all(env,'SELECT * FROM work_'+type+' WHERE tenant_id=?'+filter+' ORDER BY updated_at DESC LIMIT 500',...args);data[type]=await Promise.all(rows.map(async row=>{const {payload,...r}=row;return {...r,...await unseal(env,payload,`work:${row.tenant_id}:${row.owner_id}:${type}:${row.id}`)};}));}
 const portfolio=await consolidatedPortfolio(env,u,companies,data,H),client=portfolio.clients.find(c=>c.id===id&&c.derivedFromReview);
 if(portfolio.status!=='complete'||!client||client.sourceVersion!==token)fail(409,'PORTFOLIO_CHANGED','El origen o la ficha cambió. Actualizá Clientes antes de guardar.');
 const session=companySessionGuard(u),refs=client.portfolioOrigins;if(!refs.length||refs.length>100)fail(409,'PORTFOLIO_CHANGED','Revisá las referencias del cliente.');
 return {client,guard:{sql:session.sql+refs.map(()=> ' AND EXISTS(SELECT 1 FROM work_policy_reviews WHERE id=? AND tenant_id=? AND owner_id=? AND version=?)').join(''),values:[...session.values,...refs.flatMap(r=>[r.batchId,u.tenant_id,r.ownerId,r.version])]}};
}
