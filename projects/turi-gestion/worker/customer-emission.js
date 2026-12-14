import {seal,unseal,opaque,digest,equal,codeHash,emailCode,NOW} from './security.js';
import {archiveActiveSQL} from './record-archive.js';
import {normalizeIntakeData} from './emission.js';
import {emissionSnapshotHash,emissionMercantilRiskHash} from './emission-state.js';
import {mercantilEmissionApi} from './mercantil-emission.js';
import {norteEmissionApi} from './norte-emission.js';
import {mailReady,deliverCustomerCode,deliverCustomerActivity} from './mail.js';

const ceAAD=r=>'emission:'+r.tenant_id+':'+r.owner_id+':'+r.id;
const ceLeadAAD=r=>'mq:'+r.tenant_id+':'+r.owner_id+':'+r.id;
const CE_COOKIE='__Host-turi_customer';
const ceBrowserProof=req=>req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(CE_COOKIE+'='))?.slice(CE_COOKIE.length+1)||'';
export const customerBrowserVerified=(req,p)=>p.customerSelfService?.verifiedEmail===p.customerProposal?.contact?.email&&p.customerSelfService.verifiedUntil>NOW()&&/^[A-Za-z0-9_-]{43}$/.test(ceBrowserProof(req))&&equal(p.customerSelfService.sessionHash||'',digest(ceBrowserProof(req)));
export const CUSTOMER_SELF_SERVICE_TERMS='Esta propuesta no es una póliza ni acredita pago o cobertura. Podés completar los datos, cumplir la inspección que solicite la compañía y confirmar una orden de emisión. La contratación, el precio final y la vigencia requieren confirmación expresa de la aseguradora. Si el caso necesita revisión personal, el Productor lo continuará en hasta 2 días hábiles.';
export function customerIssuanceEnabled(env,company){
 return ['mercantil','norte'].includes(company)&&String(env.TURI_PUBLIC_ISSUANCE_COMPANIES||'').split(',').map(x=>x.trim()).includes(company);
}
const ceText=(s,n=160)=>typeof s==='string'?s.trim().slice(0,n):'';
const ceInt=(x,min=1,max=999999999)=>/^\d{1,12}$/.test(String(x||''))&&Number(x)>=min&&Number(x)<=max?Number(x):null;
const ceMoney=x=>{if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(String(x)))return null;const [a,b='']=String(x).split('.');return Number(a)*100+Number(b.padEnd(2,'0'));};
const ceCleanName=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const ceExtraKeys=['firstName','surname','sex','cuil','street','number','holderProvince','holderLocality','nationality','pep','obligated','activityId','iibb'];
const ceEditable=['holder_document','holder_birth','holder_civil','holder_phone','holder_street','holder_unit','holder_province','holder_locality','holder_postal','vehicle_plate','vehicle_vin','vehicle_engine','vehicle_fuel'];
const cePhotosComplete=s=>Array.isArray(s.photos)&&s.photos.length>0&&s.photos.every(v=>v.groups.every(g=>!g.required||g.photos.every(f=>Number.isSafeInteger(f.min)&&Number.isSafeInteger(f.loaded)&&f.loaded>=f.min)));
const ceSafeError=s=>s?.unresolved||s?.uncertain?'La compañía todavía debe confirmar una operación. Consultá el estado; no vuelvas a enviarla.':s?.lastError?'La compañía necesita que revisemos este caso. Podés volver a consultar su estado o pedir ayuda a un asesor.':'';
const ceCuil=s=>{if(!/^\d{11}$/.test(s))return false;const v=[5,4,3,2,7,6,5,4,3,2].reduce((a,w,i)=>a+w*Number(s[i]),0),r=11-v%11;return Number(s[10])===(r===11?0:r===10?9:r);};
function ceOrder(r,p){
 const s=r.company_id==='mercantil'?p.mercantilProduction:p.norteOperational,review=s?.review;
 if(!review||review.expiresAt<NOW())return null;
 const amount=r.company_id==='mercantil'?Math.round(review.amount*100):ceMoney(review.amount);
 if(!Number.isSafeInteger(amount)||amount<=0)return null;
 const hash=digest(JSON.stringify([r.id,r.company_id,emissionSnapshotHash(r,p),p.providerDraft||{},review]));
 const source=r.company_id==='mercantil'?s.quote.resultado.find(x=>String(x.codigo_producto)===String(p.customerProposal.option.id)):s.confirmation?.alternative;
 return {insuredCents:r.company_id==='mercantil'?ceMoney(s.quote.suma_asegurada):ceMoney(p.data.vehicle_value),deductible:String(source?.franquicia??source?.deductible??''),hash,amountCents:amount,coverage:r.company_id==='mercantil'?review.product:review.coverage,reference:r.company_id==='mercantil'?review.quoteId:s.quote?.number,periodMonths:r.company_id==='mercantil'?s.quote?.periodo:12,installments:r.company_id==='mercantil'?s.quote?.cuotas:s.confirmation?.installments,installmentCents:r.company_id==='norte'?ceMoney(s.confirmation?.installment):amount,expiresAt:review.expiresAt,payment:'Pago directamente a la aseguradora por cuponera. Esta pantalla no realiza un cobro.'};
}
function ceView(r,p,env,files,verified){
 const auto=p.customerSelfService||{},s=(r.company_id==='mercantil'?p.mercantilProduction:p.norteOperational)||{},order=ceOrder(r,p),policy=s.policy;
 if(!verified)return {id:r.id,version:r.version,company:p.customerProposal.company,companyId:r.company_id,phase:'verify_email',verified:false,email:p.customerProposal.contact.email.replace(/^(.).+(@.+)$/,'$1…$2'),terms:CUSTOMER_SELF_SERVICE_TERMS};
 const offers=r.company_id==='norte'&&s.quote&&!s.confirmation?s.quote.vehicles[0].alternatives.map(a=>({id:String(a.number),coverage:a.plan,amountCents:ceMoney(Number(p.providerDraft.n_installments)===1?a.cash:a.financed),periodMonths:12})):[];
 const inspection=r.company_id==='mercantil'?{url:s.inspection?.url||null,declaredComplete:!!auto.inspectionDeclaredAt,options:s.quote?.resultado?.find(x=>String(x.codigo_producto)===String(p.customerProposal.option.id))?.inspeccion?.opciones||[],required:!!s.inspectionRequired||!!s.quote?.resultado?.find(x=>String(x.codigo_producto)===String(p.customerProposal.option.id))?.inspeccion?.opciones?.length||/autoinspecci[oó]n no fue realizada/i.test(s.lastError?.message||'')}: {groups:s.photos||[],complete:cePhotosComplete(s)};
 let phase=!auto.enabled?'assisted':!verified?'verify_email':!auto.detailsComplete?'details':s.unresolved||s.uncertain?'uncertain':policy?'issued':s.subscription||s.request?'submitted':offers.length?'choose_coverage':r.company_id==='mercantil'&&inspection.required&&!inspection.declaredComplete||r.company_id==='norte'&&s.confirmation&&!inspection.complete?'inspection':order?'ready':'prepare';
 if(!customerIssuanceEnabled(env,r.company_id)&&!['issued','submitted','uncertain','assisted'].includes(phase))phase='assisted';
 return {quoteHash:s.quote?digest(JSON.stringify(s.quote)):null,id:r.id,version:r.version,company:p.customerProposal.company,companyId:r.company_id,phase,verified,email:p.customerProposal.contact.email,data:p.data||{},extra:auto.extra||{},risk:[p.data.vehicle_brand,p.data.vehicle_model,p.data.vehicle_year].filter(Boolean).join(' · '),proposal:p.customerProposal.option,terms:CUSTOMER_SELF_SERVICE_TERMS,order,offers,inspection,error:ceSafeError(s),policy:policy?{number:policy.number,from:policy.from,to:policy.to,coverage:policy.coverage,currency:policy.currency||'ARS',amountCents:r.company_id==='mercantil'?Math.round(policy.amount*100):ceMoney(policy.amount),paymentStatus:'Consultar el estado del pago con la aseguradora.'}:null,files:files.map(f=>({id:f.id,filename:f.filename,photoType:f.photoType,bytes:f.bytes})),activities:r.company_id==='mercantil'?(s.activities||[]).map(x=>({id:String(x.id),label:x.nombre})):[],holderLocalities:r.company_id==='norte'?(s.holderLocalities?.rows||[]):s.quote?.localidad?[{id:String(s.quote.localidad.id),label:s.quote.localidad.nombre}]:[],intakeGrant:{id:r.id,token:p.customerSelfService.intakeToken},documentAvailable:!!policy};
}

export async function customerEmissionApi(req,env,H){
 const {fail,first,all,run,stmt,body,rate,json,audit}=H;
 if(req.method!=='POST')fail(405,'METHOD','Usá los controles de tu solicitud.');
 const b=await body(req,32768),action=new URL(req.url).pathname.split('/').at(-1),id=String(b.id||''),token=String(b.token||'');
 if(!/^[A-Za-z0-9_-]{10,80}$/.test(id)||!/^[a-f0-9]{64}$/.test(token))fail(403,'CUSTOMER_ACCESS','La solicitud no está disponible.');
 await rate(env,'customer-emission-ip:'+(req.headers.get('cf-connecting-ip')||'unknown'),180,3600000);
 await rate(env,'customer-emission:'+id,90,15*60000);
 const lead=await first(env,'SELECT q.* FROM work_quote_intakes q JOIN pilot_users u ON u.id=q.owner_id AND u.tenant_id=q.tenant_id WHERE q.id=? AND u.disabled=0 AND '+archiveActiveSQL('quoteIntakes','q'),id);
 if(!lead||NOW()-lead.created_at>7*86400000)fail(403,'CUSTOMER_ACCESS','La solicitud venció. Contactá a tu asesor.');
 const lp=await unseal(env,lead.payload,ceLeadAAD(lead));
 if(!equal(lp.customerTokenHash||'',digest(token))||!lp.customerProposal?.selfService)fail(403,'CUSTOMER_ACCESS','La solicitud no está disponible.');
 const caseId=lp.customerProposal.caseId,ownerId=lp.customerProposal.reviewerId;
 const load=async()=>{
  const r=await first(env,"SELECT c.* FROM work_emission_cases c JOIN pilot_users u ON u.id=c.owner_id AND u.tenant_id=c.tenant_id WHERE c.id=? AND c.tenant_id=? AND c.owner_id=? AND u.role='producer' AND u.disabled=0 AND c.status<>'customer_denied' AND "+archiveActiveSQL('emission','c'),caseId,lead.tenant_id,ownerId);
  if(!r)fail(403,'CUSTOMER_ACCESS','La solicitud requiere que te comuniques con tu asesor.');
  const p=await unseal(env,r.payload,ceAAD(r));
  if(!p.customerSelfService||p.customerProposal?.leadId!==lead.id||p.customerProposal?.companyId!==r.company_id||!['mercantil','norte'].includes(r.company_id))fail(403,'CUSTOMER_ACCESS','La solicitud no está disponible.');
  return {r,p};
 };
 const fileRows=async r=>Promise.all((await all(env,"SELECT * FROM work_emission_files WHERE case_id=? AND state='ready' ORDER BY id",r.id)).map(async f=>({...f,...await unseal(env,f.payload,'meta:document:'+f.tenant_id+':'+f.owner_id+':'+f.id)})));
 let {r,p}=await load();
 const save=async next=>{
  const cipher=await seal(env,next,ceAAD(r)),result=await run(env,"UPDATE work_emission_cases SET payload=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status<>'insurer_pending'",cipher,NOW(),r.id,r.version);
  if(result.meta.changes!==1)fail(409,'CUSTOMER_VERSION','La solicitud cambió o está esperando a la compañía. Recuperá el estado antes de continuar.');
  ({r,p}=await load());
 };
 const result=async()=>json(ceView(r,p,env,await fileRows(r),customerBrowserVerified(req,p)));
 if(action==='prepare')return result();
 if(action==='send-code'){
  if(!p.customerSelfService.enabled||!customerIssuanceEnabled(env,r.company_id))fail(409,'ASSISTED','Un asesor continuará esta solicitud.');
  await rate(env,'customer-code:'+id,3,3600000);
  if(!mailReady(env))fail(503,'CUSTOMER_EMAIL','La verificación por correo no está disponible. Tu asesor puede continuar la solicitud.');
  const code=emailCode(),challenge=opaque(16),a={...p.customerSelfService,challenge:{id:challenge,hash:codeHash(env,'customer-emission:'+caseId+':'+challenge,code),expiresAt:NOW()+10*60000,attempts:0,sent:false}};
  await save({...p,customerSelfService:a});
  try{await deliverCustomerCode(env,{email:p.customerProposal.contact.email,code,id:challenge,url:new URL('/clientes/solicitud.html',new URL(req.url).origin).href+'#id='+lead.id+'&token='+token});}catch{fail(502,'CUSTOMER_EMAIL','No pudimos enviar el código. Intentá nuevamente más tarde.');}
  await save({...p,customerSelfService:{...p.customerSelfService,challenge:{...p.customerSelfService.challenge,sent:true}}});return json({sent:true});
 }
 if(action==='verify-code'){
  const a=p.customerSelfService,c=a.challenge;
  if(!c?.sent||c.expiresAt<NOW()||c.attempts>=5)fail(403,'CUSTOMER_CODE','El código venció o llegó al límite de intentos. Solicitá otro.');
  const valid=/^\d{6}$/.test(String(b.code||''))&&equal(c.hash,codeHash(env,'customer-emission:'+caseId+':'+c.id,String(b.code)));
  const proof=valid?opaque():null;
  await save({...p,customerSelfService:{...a,challenge:{...c,attempts:c.attempts+1,...(valid?{sent:false}: {})},...(valid?{verifiedEmail:p.customerProposal.contact.email,verifiedUntil:NOW()+24*3600000,sessionHash:digest(proof)}: {})}});
  if(!valid)fail(403,'CUSTOMER_CODE','El código no es correcto.');return json({verified:true},200,{'Set-Cookie':CE_COOKIE+'='+proof+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400'});
 }
 const verified=()=>customerBrowserVerified(req,p);
 if(!verified())fail(403,'CUSTOMER_VERIFY','Confirmá tu correo antes de continuar.');
 if(!p.customerSelfService.enabled&&action!=='status'&&action!=='document')fail(409,'ASSISTED','El Productor continuará este caso.');
 if(!customerIssuanceEnabled(env,r.company_id)&&!['status','document','handoff'].includes(action))fail(409,'ASSISTED','Tu asesor continuará este caso.');
 const pending=()=>{const s=p[r.company_id==='mercantil'?'mercantilProduction':'norteOperational']||{};return s.subscription||s.request||s.policy||s.unresolved||s.uncertain||s.operation?.status==='pending';};
 const persistClient=async()=>{
  if(r.client_id){
   const client=await first(env,'SELECT c.* FROM work_clients c WHERE c.id=? AND c.tenant_id=? AND c.owner_id=? AND c.archived=0 AND '+archiveActiveSQL('clients','c'),r.client_id,r.tenant_id,r.owner_id);
   if(!client)fail(409,'CUSTOMER_CLIENT','La vinculación del cliente requiere revisión del Productor.');
   const old=await unseal(env,client.payload,'work:'+r.tenant_id+':'+r.owner_id+':clients:'+client.id);
   if(old.webCaseId!==r.id)fail(409,'CUSTOMER_CLIENT','El Productor vinculó otro registro. Continuá la gestión con él para verificar esa información.');
   if(p.customerSelfService.clientVersion&&client.version!==p.customerSelfService.clientVersion)fail(409,'CUSTOMER_CLIENT','El Productor editó el cliente. Continuá con él para verificar esos cambios.');
   const next={...old,name:p.data.holder_name,email:p.data.holder_email,phone:p.data.holder_phone,identity:Object.fromEntries(Object.entries(p.data).filter(([k])=>k.startsWith('holder_')))},cipher=await seal(env,next,'work:'+r.tenant_id+':'+r.owner_id+':clients:'+client.id);
   const updated=await run(env,'UPDATE work_clients SET payload=?,version=version+1,updated_at=? WHERE id=? AND version=?',cipher,NOW(),client.id,client.version);
   if(updated.meta.changes!==1)fail(409,'CUSTOMER_CLIENT','El registro cambió. Recuperá el estado antes de continuar.');return client.version+1;
  }
  const clientId='cw_'+digest(r.id).slice(0,32),payload=await seal(env,{webCaseId:r.id,name:p.data.holder_name,email:p.data.holder_email,phone:p.data.holder_phone,source:'Autogestión web verificada',identity:Object.fromEntries(Object.entries(p.data).filter(([k])=>k.startsWith('holder_'))),marketingConsent:false},'work:'+r.tenant_id+':'+r.owner_id+':clients:'+clientId),claim=opaque(16),stamp=NOW();
  const writes=await env.DB.batch([stmt(env,"UPDATE work_emission_cases SET claim_token=?,version=version+1,updated_at=? WHERE id=? AND version=? AND client_id IS NULL AND status<>'insurer_pending'",claim,stamp,r.id,r.version),stmt(env,'INSERT OR IGNORE INTO work_clients(id,tenant_id,owner_id,payload,version,created_at,updated_at,archived) SELECT ?,?,?,?,1,?,?,0 WHERE EXISTS(SELECT 1 FROM work_emission_cases WHERE id=? AND claim_token=?)',clientId,r.tenant_id,r.owner_id,payload,stamp,stamp,r.id,claim),stmt(env,'UPDATE work_emission_cases SET client_id=? WHERE id=? AND claim_token=? AND EXISTS(SELECT 1 FROM work_clients WHERE id=? AND tenant_id=? AND owner_id=?)',clientId,r.id,claim,clientId,r.tenant_id,r.owner_id)]);
  if(writes[0].meta.changes!==1)fail(409,'CUSTOMER_VERSION','La solicitud cambió. Recuperá el estado.');({r,p}=await load());return 1;
 };
 const invoke=async(providerAction,input={})=>{
  const principal={id:'web:'+lead.id,role:'customer',tenant_id:r.tenant_id},current=async()=>{
   const fresh=await load();if(!customerBrowserVerified(req,fresh.p)||!fresh.p.customerSelfService.enabled)fail(403,'CUSTOMER_VERIFY','El permiso cambió. Recuperá tu solicitud.');return principal;
  };
  const linked=r.client_id?await first(env,'SELECT c.* FROM work_clients c WHERE c.id=? AND c.tenant_id=? AND c.owner_id=? AND c.archived=0 AND '+archiveActiveSQL('clients','c'),r.client_id,r.tenant_id,r.owner_id):null;
  if(r.client_id){const c=linked?await unseal(env,linked.payload,'work:'+r.tenant_id+':'+r.owner_id+':clients:'+linked.id):null;if(c?.webCaseId!==r.id||c.identity?.holder_document!==p.data.holder_document||p.customerSelfService.clientVersion&&linked.version!==p.customerSelfService.clientVersion)fail(409,'CUSTOMER_CLIENT','El registro del cliente requiere revisión del Productor.');}
  const guard={sql:"EXISTS(SELECT 1 FROM pilot_users WHERE id=? AND tenant_id=? AND role='producer' AND disabled=0) AND EXISTS(SELECT 1 FROM work_quote_intakes WHERE id=? AND payload=?)"+(linked?' AND EXISTS(SELECT 1 FROM work_clients WHERE id=? AND version=? AND payload=? AND archived=0 AND '+archiveActiveSQL('clients','work_clients')+')':''),values:[r.owner_id,r.tenant_id,lead.id,lead.payload,...(linked?[linked.id,linked.version,linked.payload]:[])]};
  const data={action:providerAction,input,environment:'production',authorized:true,expectedVersion:r.version,...(['subscribe','submit'].includes(providerAction)?{confirmed:true}: {})};
  const request=new Request(req.url,{method:'POST',headers:req.headers,body:JSON.stringify(data)});
  const controller=r.company_id==='mercantil'?mercantilEmissionApi:norteEmissionApi;
  const response=await controller(request,env,principal,r,{...H,current,body:async()=>data,customerExecution:{principal,caseId:r.id,ownerId:r.owner_id,guard},audit:async(e,u,act,record)=>audit(e,{id:r.owner_id,tenant_id:r.tenant_id},'customer.'+act,record)});
  const output=await response.json();({r,p}=await load());return {ok:response.ok,...output};
 };
 if(['save','confirm-coverage','issue','handoff','edit'].includes(action)&&b.expectedVersion!==r.version)fail(409,'CUSTOMER_VERSION','La solicitud cambió. Recuperá su estado antes de continuar.');
 if(action==='edit'){
  if(pending())fail(409,'CUSTOMER_LOCKED','La compañía ya recibió una operación. Consultá su estado antes de editar.');
  if(p[r.company_id==='mercantil'?'mercantilProduction':'norteOperational']?.quote){const archived=await invoke('newQuote');if(!archived.ok)return result();}
  await save({...p,customerSelfService:{...p.customerSelfService,detailsComplete:false,validation:null,forceRequote:true}});return result();
 }
 if(action==='save'){
  if(pending())fail(409,'CUSTOMER_LOCKED','La compañía ya recibió una operación. Consultá su estado antes de modificar el caso.');
  if(!b.data||typeof b.data!=='object'||Array.isArray(b.data)||!b.extra||typeof b.extra!=='object'||Array.isArray(b.extra)||Object.keys(b.data).some(k=>!ceEditable.includes(k))||Object.keys(b.extra).some(k=>!ceExtraKeys.includes(k)))fail(400,'CUSTOMER_FIELDS','Revisá los datos de la solicitud.');
  const extra=Object.fromEntries(ceExtraKeys.map(k=>[k,ceText(b.extra[k])])),normalized=normalizeIntakeData({...p.data,...b.data,holder_kind:'person',holder_documentType:'DNI',holder_tax:'CF',holder_name:[extra.firstName,extra.surname].join(' ').trim(),holder_email:p.customerProposal.contact.email,holder_street:[extra.street,extra.number].filter(Boolean).join(' '),payment_method:'coupon',payment_payer:[extra.firstName,extra.surname].join(' ').trim(),payment_document:b.data.holder_document||p.data.holder_document,owner_same:'yes'},'Autos');
  if(normalized.errors.length)fail(400,'CUSTOMER_FIELDS',normalized.errors.join(' '));
  if(b.draft===true){if(p.customerSelfService.detailsComplete&&(p.mercantilProduction?.quote||p.norteOperational?.quote))fail(409,'CUSTOMER_REQUOTE','El caso ya tiene una cotización preparada. Pedí ayuda al asesor para cambiar los datos conservando este intento.');await save({...p,data:normalized.data,customerSelfService:{...p.customerSelfService,extra,detailsComplete:false,validation:null}});return result();}
  const d=normalized.data,required=['holder_document','holder_birth','holder_civil','holder_phone','holder_postal','vehicle_plate','vehicle_vin','vehicle_engine'];
  if(required.some(k=>!d[k])||!extra.firstName||!extra.surname||!extra.street||!extra.number||!(r.company_id==='norte'?['F','M','N']:['F','M']).includes(extra.sex)||!ceCuil(extra.cuil)||extra.cuil.slice(2,-1)!==d.holder_document.padStart(8,'0')||!/^\d{7,8}$/.test(d.holder_document))fail(400,'CUSTOMER_FIELDS','Completá identidad, CUIL válido, nacimiento, estado civil, domicilio, contacto, patente, chasis y motor.');
  if(d.holder_birth<'1900-01-01'||d.holder_birth>=new Date().toISOString().slice(0,10))fail(400,'CUSTOMER_BIRTH','Revisá la fecha de nacimiento.');
  if(b.declarations!==true||extra.nationality!=='1'||!['SI','NO'].includes(extra.pep)||!['SI','NO'].includes(extra.obligated)||!['1','2','3'].includes(extra.iibb))fail(400,'CUSTOMER_DECLARATIONS','Revisá las declaraciones y la condición fiscal. Otros perfiles pueden continuarse con un asesor.');
  if(r.company_id==='mercantil'&&(extra.iibb!=='1'||d.holder_postal!==d.vehicle_postal||extra.pep!=='NO'||extra.obligated!=='NO'))fail(409,'CUSTOMER_SCOPE','Este recorrido de Mercantil requiere no inscripto en Ingresos Brutos, domicilio en la localidad de guarda y declaraciones que no requieran validación adicional. Un asesor puede continuar los demás casos.');
  const v={...(p.providerDraft||{})};if(r.company_id==='norte')Object.assign(v,{n_name:extra.firstName,n_surname:extra.surname,n_sex:extra.sex,n_cuil:extra.cuil,n_street:extra.street,n_number:extra.number,n_holderProvince:extra.holderProvince,n_holderLocality:extra.holderLocality,n_nationality:'1',n_pep:extra.pep,n_obligated:extra.obligated,n_iibb:extra.iibb,n_action:'quote'});
  const prior=p.customerSelfService,changed=emissionSnapshotHash(r,{data:d})!==emissionSnapshotHash(r,p)||JSON.stringify(v)!==JSON.stringify(p.providerDraft||{});
  if(changed&&(p.mercantilProduction?.quote||p.norteOperational?.quote)&&prior.detailsComplete)fail(409,'CUSTOMER_REQUOTE','Los datos ya tienen una cotización preparada. Iniciá otra consulta o pedí ayuda al asesor para conservar correctamente este intento.');
  await save({...p,data:d,providerDraft:v,customerSelfService:{...prior,extra,detailsComplete:true,validation:null,declarationsAt:NOW()}});return result();
 }
 if(action==='catalogs'){
  if(!p.customerSelfService.detailsComplete)fail(409,'CUSTOMER_DETAILS','Guardá tus datos antes de consultar los requisitos.');
  if(r.company_id==='mercantil'){
   if(!p.mercantilProduction?.quote){const snapshot=p.customerQuoteSnapshot;if(!snapshot?.state?.quote||snapshot.expiresAt<NOW())fail(409,'CUSTOMER_REQUOTE','La cotización venció. Iniciá otra consulta.');if(['vehicle_brand','vehicle_model','vehicle_year','vehicle_postal','vehicle_usage','vehicle_gnc','vehicle_tracker','holder_tax'].some(k=>(p.data[k]||'')!==(p.customerOriginalRisk?.[k]||'')))fail(409,'CUSTOMER_REQUOTE','El riesgo cambió. Iniciá otra consulta antes de emitir.');if(p.customerSelfService.forceRequote){const refreshed=await invoke('quote',snapshot.state.quoteInput);if(!refreshed.ok)return result();}else await save({...p,mercantilProduction:{...snapshot.state,dataHash:emissionMercantilRiskHash(r,p),sourceCustomerQuote:p.customerProposal.quoteId}});}
   if(!p.mercantilProduction.activities)await invoke('activities');
  }else{
   const actions=[['brands','brands'],['models','models'],['versions','versions'],['vehicle','vehicle'],['localities','localities']];
   for(const [key,op]of actions)if(!p.norteOperational?.[key]){const outcome=await invoke(op);if(!outcome.ok)return result();}
   await invoke('localities',{target:'holder',query:p.data.holder_postal});
  }
  return result();
 }
 if(action==='prepare-order'){
  if(!p.customerSelfService.detailsComplete)fail(409,'CUSTOMER_DETAILS','Completá tus datos antes de preparar la orden.');
  if(pending())return result();
  const clientVersion=await persistClient();
  const fileIds=(await fileRows(r)).map(x=>x.id).sort();
  await save({...p,customerSelfService:{...p.customerSelfService,clientVersion,validation:{dataHash:emissionSnapshotHash(r,p),fileIds,expiresAt:NOW()+15*60000,verifiedEmail:p.customerProposal.contact.email,source:'customer_self_service',preparedAt:NOW()}}});
  if(r.company_id==='mercantil'){
   const s=p.mercantilProduction||{},x=p.customerSelfService.extra;
   if(!s.quote)fail(409,'CUSTOMER_CATALOG','Recuperá primero los requisitos de la compañía.');
   if(!s.holder){
    const found=await invoke('existingClient',{dni:Number(p.data.holder_document),sexo:x.sex});
    if(!found.ok){
     if(!/HTTP 404\b/.test(found.message||''))return result();
     const created=await invoke('client',{dni:Number(p.data.holder_document),sexo:x.sex,nacimiento:p.data.holder_birth,nombre:x.firstName,apellido:x.surname,calle:x.street,numero:x.number,departamento:p.data.holder_unit,cuil:Number(x.cuil),email:p.data.holder_email,telefono1:p.data.holder_phone.replace(/\D/g,'').replace(/^549/,'').replace(/^54/,''),activityId:Number(x.activityId),noInscriptoIibb:true});if(!created.ok)return result();
    }
   }
   const h=p.mercantilProduction.holder;
   if(ceCleanName([h.nombre,h.apellido].join(' '))!==ceCleanName(p.data.holder_name))fail(409,'CUSTOMER_IDENTITY','La identidad requiere verificación personal por tu asesor.');
   await invoke('review',{codigo_producto:Number(p.customerProposal.option.id)});
  }else{
   if(!p.norteOperational?.quote){const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());if(p.providerDraft.n_start<today)fail(409,'CUSTOMER_DATE','La fecha solicitada ya pasó. Iniciá otra cotización con una fecha actual.');await invoke('quote');return result();}
   if(!p.norteOperational.confirmation)return result();
   await invoke('review');
  }
  return result();
 }
 if(action==='confirm-coverage'){
  if(r.company_id!=='norte'||p.norteOperational?.confirmation||!p.norteOperational?.quote||pending())fail(409,'CUSTOMER_QUOTE','Recuperá las alternativas vigentes.');
  const q=p.norteOperational.quote,selected=q.vehicles[0].alternatives.find(x=>String(x.number)===String(b.option));
  if(!selected||b.accepted!==true||b.quoteHash!==digest(JSON.stringify(q)))fail(409,'CUSTOMER_QUOTE','Revisá y confirmá una alternativa de la cotización actual.');
  await save({...p,data:{...p.data,vehicle_coverage:selected.plan},providerDraft:{...p.providerDraft,n_alternative:String(selected.number)}});const confirmed=await invoke('confirm');if(confirmed.ok)await invoke('photos');return result();
 }
 if(action==='inspection'){
  if(r.company_id!=='mercantil'||!p.mercantilProduction?.quote||p.mercantilProduction.subscription)fail(409,'CUSTOMER_INSPECTION','Recuperá los requisitos actuales de inspección.');
  if(!p.mercantilProduction.inspection){const x=p.customerSelfService.extra;await invoke('inspection',{codigo_producto:Number(p.customerProposal.option.id),opcion:ceText(b.option,50)||'AUTOINSPECCION',dominio:p.data.vehicle_plate.toUpperCase(),nombre:x.firstName,apellido:x.surname});}
  else if(b.completed===true)await save({...p,customerSelfService:{...p.customerSelfService,inspectionDeclaredAt:NOW()}});
  return result();
 }
 if(action==='upload-photo'){
  if(r.company_id!=='norte'||!p.norteOperational?.confirmation||pending())fail(409,'CUSTOMER_INSPECTION','Recuperá los requisitos actuales de inspección.');
  await invoke('uploadPhoto',{vehicleNumber:1,fileId:ceText(b.fileId,80),photoType:ceText(b.photoType,100)});return result();
 }
 if(action==='issue'){
  const order=ceOrder(r,p),view=ceView(r,p,env,await fileRows(r),verified());
  if(pending())return result();
  if(!order||!equal(order.hash,String(b.orderHash||''))||b.confirmed!==true||b.acceptedTerms!==true)fail(409,'CUSTOMER_ORDER','Revisá el precio, la cobertura, los datos y las condiciones antes de confirmar la emisión.');
  if(r.company_id==='mercantil'&&view.inspection.required&&!view.inspection.declaredComplete)fail(409,'CUSTOMER_INSPECTION','Completá primero la autoinspección solicitada. La compañía verificará su resultado.');
  await save({...p,customerSelfService:{...p.customerSelfService,issuanceConsent:{orderHash:order.hash,acceptedTermsAt:NOW(),terms:CUSTOMER_SELF_SERVICE_TERMS,amountCents:order.amountCents,verifiedEmail:p.customerProposal.contact.email}}});
  const response=await invoke(r.company_id==='mercantil'?'subscribe':'submit');
  if(response.ok)try{await deliverCustomerActivity(env,{caseId:r.id,id:r.id+'-issued-request',kind:'requested',email:p.customerProposal.contact.email});}catch{/* Insurer outcome is persisted independently of email delivery. */}
  if(response.ok){const reviewer=await first(env,'SELECT email,email_verified FROM pilot_users WHERE id=? AND tenant_id=?',r.owner_id,r.tenant_id);if(reviewer?.email_verified)try{await deliverCustomerActivity(env,{caseId:r.id,id:r.id+'-producer-request',kind:'producer_requested',email:reviewer.email});}catch{}}
  return result();
 }
 if(action==='status'){
  const s=p[r.company_id==='mercantil'?'mercantilProduction':'norteOperational']||{};
  if(r.company_id==='mercantil'){
   if(s.subscription||s.unresolved?.action==='subscribe'){const check=await invoke('requests');if(check.ok&&p.mercantilProduction.subscription?.issued)await invoke('policy');}
   else if(s.holder&&!s.unresolved)await invoke('clientStatus');
  }else if(s.request||s.uncertain?.action==='submit'){
   const outcome=await invoke('requests',{page:ceInt(b.page||1,1,100)||1});
   if(outcome.ok&&p.norteOperational.request?.policy)await invoke('policy',{page:Math.min((p.norteOperational.policySearch?.page||0)+1,100)});
  }else if(s.uncertain&&['confirm','uploadPhoto'].includes(s.uncertain.action))await invoke('photos');
  return result();
 }
 if(action==='document'){
  const s=p[r.company_id==='mercantil'?'mercantilProduction':'norteOperational'];if(!s?.policy)fail(409,'CUSTOMER_POLICY','La aseguradora debe confirmar la póliza antes de descargarla.');
  const output=await invoke(r.company_id==='mercantil'?'policyDocument':'document',{component:1});
  const link=output.result?.documentUrl;if(!output.ok||!link)fail(409,'CUSTOMER_DOCUMENT','La aseguradora todavía no publicó el documento. Tu solicitud y su estado se conservan.');return json({documentUrl:link,policy:s.policy.number});
 }
 if(action==='handoff'){
  if(pending())fail(409,'CUSTOMER_PENDING','La compañía ya recibió una operación. Consultá su resultado antes de cambiar el recorrido.');
  await save({...p,customerSelfService:{...p.customerSelfService,enabled:false,handoffAt:NOW()},customerDecision:{status:'pending'}});
  const reviewer=await first(env,'SELECT email,email_verified FROM pilot_users WHERE id=? AND tenant_id=?',r.owner_id,r.tenant_id);
  if(reviewer?.email_verified)try{await deliverCustomerActivity(env,{caseId:r.id,id:r.id+'-handoff',kind:'handoff',email:reviewer.email});}catch{}
  return result();
 }
 fail(404,'CUSTOMER_ACTION','No encontramos esa operación.');
}
