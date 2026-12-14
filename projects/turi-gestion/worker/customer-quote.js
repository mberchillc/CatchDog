import {customerIssuanceEnabled,CUSTOMER_SELF_SERVICE_TERMS} from './customer-emission.js';
import {customerComparisonView,customerComparisonSelection} from './customer-comparison.js';
import {emissionSnapshotHash} from './emission-state.js';
import {seal,unseal,opaque,digest,codeHash,equal,NOW} from './security.js';
import {archiveActiveSQL} from './record-archive.js';
import {mercantilProductionView} from './company-setup.js';
import {mercantilQaCredentials} from './mercantil-qa.js';
import {mercantilAutoProductionOperation} from './mercantil-auto-qa.js';
import {normalizeIntakeData} from './emission.js';
import {deliverCustomerReview,mailReady} from './mail.js';

const cqAAD=r=>'mq:'+r.tenant_id+':'+r.owner_id+':'+r.id;
const cqCaseAAD=r=>'emission:'+r.tenant_id+':'+r.owner_id+':'+r.id;
export const CUSTOMER_QUOTE_TERMS='Esto no es una póliza. Es una propuesta preliminar sujeta a revisión y aprobación del Productor Asesor de Seguros y a la aceptación de la aseguradora. No acredita contratación, pago ni cobertura. La emisión y la vigencia deben ser confirmadas expresamente. La revisión del Productor tomará hasta 2 días hábiles. La revisión Express no garantiza aprobación ni emisión.';
export const customerToken=(env,row,key)=>codeHash(env,'customer-quote:'+row.id,key);
export async function customerConnection(env,owner,H){
 const rows=await H.all(env,"SELECT c.* FROM pilot_connections c JOIN pilot_users u ON u.id=c.producer_id AND u.tenant_id=c.tenant_id WHERE c.tenant_id=? AND c.company_id='mercantil' AND c.authorized=1 AND u.role='producer' AND u.disabled=0",owner.tenant_id);
 const configured=String(env.TURI_MASTURI_MERCANTIL_PRODUCER_ID||'');const ready=[];
 for(const row of rows){if(configured&&row.producer_id!==configured)continue;const p=await unseal(env,row.encrypted_payload,`connection:${row.tenant_id}:${row.producer_id}:mercantil:${row.version}`);if(mercantilProductionView(p).verified)ready.push({row,production:p.mercantilProduction});}
 if(ready.length!==1)return null;
 const c=ready[0],p=c.production;c.credentials=mercantilQaCredentials({apiUsername:p.credentials.username,apiPassword:p.credentials.password,subscriptionKey:p.credentials.subscriptionKey});c.account=p.pasCode;return c;
}
const cqQuery=p=>[p.brand,p.model].filter(Boolean).join(' ').trim().slice(0,80);
export async function customerCatalog(env,owner,input,H){
 const p=input.product||{};if(!['auto','camioneta'].includes(input.productType)||!/^\d{4}$/.test(p.year||'')||cqQuery(p).length<2)H.fail(400,'VEHICLE','Ingresá marca, modelo y año antes de consultar el catálogo.');
 const c=await customerConnection(env,owner,H);if(!c)H.fail(409,'LIVE_UNAVAILABLE','Por ahora continuá con la referencia pública y la revisión del Productor.');
 let r;try{r=await mercantilAutoProductionOperation(c.credentials,c.account,'vehicles',{query:cqQuery(p),year:Number(p.year)},{},{timeoutMs:20000});}catch(e){H.fail(e.status||502,'LIVE_UNAVAILABLE','No pudimos consultar el catálogo de Mercantil. Podés continuar con la referencia pública.');}
 return {company:'Mercantil Andina',vehicles:r.result.datos.map(x=>({id:x.infoauto,name:x.nombre})),year:Number(p.year)};
}
export async function enrichCustomerQuote(env,row,p,input,H){
 if(!['auto','camioneta'].includes(p.productType))return {...p,liveQuote:{status:'not_applicable'}};
 const d=p.productData||{},scope=d.usage==='particular'&&d.taxCondition==='CF'&&d.tracker==='no'&&['yes','no'].includes(d.gnc)&&/^\d{4}$/.test(d.postalCode||'')&&/^\d{1,12}$/.test(d.infoauto||'');
 if(!scope)return {...p,liveQuote:{status:'needs_data',message:'Para consultar Mercantil elegí el modelo del catálogo y confirmá CP de guarda, GNC, rastreador y condición fiscal. Otros perfiles requieren revisión personal.'}};
 const c=await customerConnection(env,row,H);if(!c)return {...p,liveQuote:{status:'unavailable',message:'La cotización de Mercantil no está disponible. La referencia pública sigue siendo orientativa.'}};
 let s={};try{
  s=(await mercantilAutoProductionOperation(c.credentials,c.account,'vehicles',{query:cqQuery(d),year:Number(d.year)},s,{timeoutMs:20000})).state;
  if(!s.vehicles.datos.some(v=>v.infoauto===Number(d.infoauto)))H.fail(400,'VEHICLE','El modelo elegido no coincide con el catálogo de Mercantil para ese año.');
  s=(await mercantilAutoProductionOperation(c.credentials,c.account,'schemes',{},s,{timeoutMs:20000})).state;
  const scheme=s.schemes.find(x=>Number.isFinite(x.comision)&&Number.isFinite(x.bonificacion));if(!scheme)throw Error('SCHEME');
  const request={localidad:{codigo_postal:Number(d.postalCode)},vehiculo:{infoauto:Number(d.infoauto),anio:Number(d.year),uso:1,gnc:d.gnc==='yes',rastreo:0},comision:scheme.comision,bonificacion:scheme.bonificacion,periodo:1,cuotas:1,pago:{tipo_pago:'C'},ajuste_suma:0,iva:5};
  const result=await mercantilAutoProductionOperation(c.credentials,c.account,'quote',request,s,{timeoutMs:20000});s=result.state;
  return {...p,liveQuote:{status:'quoted',reviewerId:c.row.producer_id,account:c.account,state:s,quotedAt:NOW(),expiresAt:NOW()+86400000}};
 }catch(e){return {...p,liveQuote:{status:/OUTCOME_UNKNOWN|RESPONSE|PAS_MISMATCH/.test(e.code||'')?'uncertain':'unavailable',reviewerId:c.row.producer_id,message:'No pudimos confirmar una cotización de Mercantil en este intento. Conservamos tu consulta para revisión del Productor.'}};}
}
export function customerQuoteView(row,p){
 const live=p.liveQuote||{},quote=live.state?.quote,options=(quote?.resultado||[]).filter(x=>!x.error&&Number.isFinite(x.costo)&&x.costo>0&&x.costo<=10000000000).map(x=>({id:String(x.codigo_producto),label:x.texto||x.producto,amountCents:Math.round(x.costo*100),deductible:x.franquicia??null}));
 return {id:row.id,productType:p.productType,comparison:customerComparisonView(p.liveComparison),estimate:p.estimate||null,live:{status:live.status||'unavailable',message:live.message||'',company:'Mercantil Andina',quoteId:quote?.id||null,periodMonths:quote?.periodo||1,installments:quote?.cuotas||1,insuredAmount:quote?.suma_asegurada||null,quotedAt:live.quotedAt||null,expiresAt:live.expiresAt||null,options},proposal:p.customerProposal?{...p.customerProposal,...(p.customerProposal.selfService?{intakeUrl:null}:{}),terms:p.customerProposal.selfService?CUSTOMER_SELF_SERVICE_TERMS:CUSTOMER_QUOTE_TERMS}:null};
}
async function cqMail(env,caseRow,p,H,express){
 const recipient=await H.first(env,"SELECT email,email_verified FROM pilot_users WHERE id=? AND tenant_id=? AND disabled=0",caseRow.owner_id,caseRow.tenant_id);
 if(!recipient?.email_verified||!recipient.email||!mailReady(env))return {state:'not_configured'};
 try{const id=await deliverCustomerReview(env,{email:recipient.email,id:caseRow.id+(express?'-express':'-standard'),caseId:caseRow.id,express});return {state:'sent',providerId:id,sentAt:NOW()};}catch{return {state:'delivery_failed'};}
}
export async function customerProposalApi(req,env,owner,input,action,H){
 const {fail,first,run,stmt}=H,id=String(input.id||'');if(!/^[A-Za-z0-9_-]{10,80}$/.test(id))fail(403,'PROPOSAL_LINK','La propuesta no está disponible.');
 const row=await first(env,'SELECT * FROM work_quote_intakes WHERE id=? AND tenant_id=? AND owner_id=? AND '+archiveActiveSQL('quoteIntakes','work_quote_intakes'),id,owner.tenant_id,owner.id);
 if(!row)fail(403,'PROPOSAL_LINK','La propuesta no está disponible.');const p=await unseal(env,row.payload,cqAAD(row));
 if(!p.customerTokenHash||!equal(p.customerTokenHash,digest(String(input.token||'')))||NOW()-row.created_at>7*86400000)fail(403,'PROPOSAL_LINK','El enlace venció. Iniciá una consulta nueva.');
 let result=customerQuoteView(row,p);const fulfillment=proposal=>proposal?.selfService?{...proposal,terms:CUSTOMER_SELF_SERVICE_TERMS,intakeUrl:null,fulfillmentUrl:new URL('/clientes/solicitud.html',new URL(req.url).origin).href+'#id='+row.id+'&token='+input.token}:proposal;if(result.proposal)result.proposal=fulfillment(result.proposal);
 if(action==='status'){
  if(p.customerProposal?.caseId){const c=await first(env,'SELECT * FROM work_emission_cases WHERE id=? AND tenant_id=? AND owner_id=?',p.customerProposal.caseId,row.tenant_id,p.customerProposal.reviewerId);if(c){const cp=await unseal(env,c.payload,cqCaseAAD(c));result.proposal={...result.proposal,decision:cp.customerDecision?.status||'pending',decisionAt:cp.customerDecision?.at||null,payment:cp.mercantilProduction?.subscription?.issued?{url:'https://pagos.mercantilandina.com.ar/',policyNumber:cp.mercantilProduction.subscription.poliza,collector:'insurer',status:'pending_confirmation'}:null};}}
  return result;
 }
 if(action!=='accept'&&action!=='express')fail(404,'NOT_FOUND','Operación no disponible.');
 if(input.accepted!==true)fail(400,'CONSENT','Confirmá que solicitás la revisión de esta propuesta y que entendiste su alcance.');
 if(action==='express'&&!p.customerProposal)fail(409,'PROPOSAL','Elegí primero la propuesta para revisión del Productor.');
 if(p.customerProposal&&(action==='accept'||p.customerProposal.express?.active))return result;
 let proposal=p.customerProposal;
 if(!proposal){
  const selection=String(input.option||''),chosen=customerComparisonSelection(p,selection),option=p.liveComparison?chosen?.option:result.live.options.find(x=>x.id===selection);
  if(p.liveComparison?!chosen:(!option||p.liveQuote?.status!=='quoted'||p.liveQuote.expiresAt<NOW()))fail(409,'QUOTE','Elegí una cotización vigente de la compañía. Las referencias orientativas no son ofertas de una aseguradora.');
  if(input.selfService===true&&(!chosen||!customerIssuanceEnabled(env,chosen.companyId)))fail(409,'CUSTOMER_ISSUANCE','Esta propuesta requiere que te acompañe un asesor.');
  if(chosen&&!await first(env,'SELECT id FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id=? AND version=? AND authorized=1',row.tenant_id,chosen.reviewerId,chosen.companyId,chosen.snapshot.connectionVersion))fail(409,'ACCESS_CHANGED','La conexión cambió desde la cotización. Iniciá una consulta nueva.');
  const caseId='mc_'+digest(row.id).slice(0,32),reviewerId=chosen?.reviewerId||p.liveQuote.reviewerId,c=await first(env,"SELECT id FROM pilot_users WHERE id=? AND tenant_id=? AND role='producer' AND disabled=0",reviewerId,row.tenant_id);if(!c)fail(409,'PRODUCER','El Productor no está disponible para revisar.');
  const d=p.productData,data=normalizeIntakeData({holder_kind:'person',holder_name:p.contact.name,holder_email:p.contact.email,holder_phone:p.contact.phone,holder_tax:d.taxCondition,holder_birth:d.birthDate,owner_same:'yes',vehicle_brand:d.brand,vehicle_model:d.model,vehicle_version:d.version,vehicle_year:d.year,vehicle_usage:d.usage,vehicle_gnc:d.gnc,vehicle_tracker:d.tracker,vehicle_postal:d.postalCode,vehicle_value:chosen?.insuredAmount!=null?String(chosen.insuredAmount):'',vehicle_locality:d.locality,vehicle_province:d.province,vehicle_coverage:option.label,payment_method:'coupon'},'Autos').data;
  proposal={selfService:input.selfService===true,caseId,reviewerId,sellerId:row.owner_id,leadId:row.id,option,company:chosen?.company||'Mercantil Andina',companyId:chosen?.companyId||'mercantil',quoteId:chosen?.quoteId||result.live.quoteId,periodMonths:chosen?.periodMonths||result.live.periodMonths,installments:chosen?chosen.installments:result.live.installments,insuredAmount:chosen?chosen.insuredAmount:result.live.insuredAmount,contact:p.contact,risk:p.risk,acceptedAt:NOW(),status:'pending',express:{active:false,feeCents:0},totalCents:option.amountCents};
  const shell={id:caseId,tenant_id:row.tenant_id,owner_id:reviewerId,company_id:proposal.companyId,branch:'Autos'},responseId=opaque(24),intakeToken=chosen?opaque():null;
  const received={data,missing:normalizeIntakeData(data,'Autos').missing,fileIds:[],consent:true,receivedAt:NOW()};
  if(intakeToken)proposal.intakeUrl=new URL('/formularios/emision/',new URL(req.url).origin).href+'#case='+caseId+'&token='+intakeToken;
  const casePayload={title:'Propuesta web · '+p.contact.name,data,proposal:'Cotización '+proposal.company+' '+proposal.quoteId+' · '+option.label+' · sujeta a revisión del Productor',notes:'Origen Más Turi. La atribución del vendedor se conserva en customerProposal.sellerId.',customerProposal:proposal,customerQuoteSnapshot:!chosen||chosen.companyId==='mercantil'?p.liveQuote:null,customerComparisonSnapshot:chosen?.snapshot||null,customerOriginalRisk:data};
  if(proposal.selfService)casePayload.customerSelfService={version:1,enabled:true,intakeToken,createdAt:NOW()};
  if(intakeToken){casePayload.verificationRequest={tokenHash:digest(intakeToken),dataHash:emissionSnapshotHash(shell,casePayload),fileIds:[],sentAt:NOW(),round:1};casePayload.clientResponses=[{responseId,...received}];}
  if(chosen?.companyId==='norte')casePayload.providerDraft={n_env:'production',n_action:'recover',n_recover:String(proposal.quoteId),n_rama:'4',n_brand:d.nBrand,n_model:d.nModel,n_version:d.nVersion,n_use:d.nUse,n_rc:d.nRC,n_adjust:d.nAdjust,n_province:d.provinceId,n_locality:d.nLocality,n_start:d.start,n_installments:d.installments,n_iibb:d.iibb};
  const cipher=await seal(env,casePayload,cqCaseAAD(shell)),response=await seal(env,received,'response:'+cqCaseAAD(shell));
  const next={...p,customerProposal:proposal},encrypted=await seal(env,next,cqAAD(row));
  const saved=await env.DB.batch([
   stmt(env,"UPDATE work_quote_intakes SET payload=?,status='customer_pending',version=version+1,updated_at=? WHERE id=? AND version=?",encrypted,NOW(),row.id,row.version),
   stmt(env,"INSERT OR IGNORE INTO work_emission_cases(id,tenant_id,owner_id,company_id,branch,payload,response_payload,response_id,status,version,created_at,updated_at,token_used_at,token_hash,token_expires_at) SELECT ?,?,?,?,'Autos',?,?,?,'received',1,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM work_quote_intakes WHERE id=? AND version=?)",caseId,row.tenant_id,reviewerId,proposal.companyId,cipher,response,responseId,NOW(),NOW(),intakeToken?null:NOW(),intakeToken?digest(intakeToken):null,intakeToken?NOW()+7*86400000:null,row.id,row.version+1),
   stmt(env,'INSERT OR IGNORE INTO work_emission_history(case_id,version,payload,created_at) SELECT id,version,payload,updated_at FROM work_emission_cases WHERE id=?',caseId)
  ]);if(saved[0].meta.changes!==1)fail(409,'VERSION','La propuesta cambió. Recuperá su estado.');
  const email=proposal.selfService?{state:'self_service_in_progress'}:await cqMail(env,shell,casePayload,H,false);proposal={...proposal,email};
  const cp={...casePayload,customerProposal:proposal};await run(env,'UPDATE work_emission_cases SET payload=? WHERE id=? AND version=1',await seal(env,cp,cqCaseAAD(shell)),caseId);
  return {...result,proposal:fulfillment({...proposal,terms:CUSTOMER_QUOTE_TERMS})};
 }
 // Express is a priority request, never a collection by the Productor.
 // Mercantil's supplied contract only documents payment coupons after issuance.
 const c=await first(env,'SELECT * FROM work_emission_cases WHERE id=? AND tenant_id=? AND owner_id=?',proposal.caseId,row.tenant_id,proposal.reviewerId);if(!c)fail(409,'CASE','No encontramos el trámite.');
 const cp=await unseal(env,c.payload,cqCaseAAD(c));if(cp.customerDecision?.status&&cp.customerDecision.status!=='pending')fail(409,'DECIDED','Tu Productor ya respondió esta propuesta.');
 if(!Number.isSafeInteger(proposal.installments)||proposal.installments<1)fail(409,'INSTALLMENT','La compañía no informó una primera cuota verificable. El Productor puede evaluar la prioridad personalmente.');
 const firstInstallmentCents=proposal.option.installmentCents||Math.round(proposal.option.amountCents/proposal.installments),feeCents=Math.round(firstInstallmentCents*5/100),totalCents=proposal.option.amountCents+feeCents;
 const express={active:true,ratePercent:5,feeCents,baseCents:firstInstallmentCents,base:'first_installment',hours:'De 9 a 19, hora de Argentina',activatedAt:NOW(),responseMinutes:60,feeStatus:'pending_insurer_confirmation',paymentStatus:'not_collected',paymentUrl:null};proposal={...proposal,express,totalCents};
 const claim=opaque(16),pending={...p,customerProposal:proposal,expressClaim:claim},encrypted=await seal(env,pending,cqAAD(row)),casePending=await seal(env,{...cp,customerProposal:proposal,expressClaim:claim},cqCaseAAD(c));
 const reserved=await env.DB.batch([stmt(env,'UPDATE work_quote_intakes SET payload=?,version=version+1,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM work_emission_cases WHERE id=? AND version=?)',encrypted,NOW(),row.id,row.version,c.id,c.version),stmt(env,'UPDATE work_emission_cases SET payload=?,version=version+1,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM work_quote_intakes WHERE id=? AND version=? AND payload=?)',casePending,NOW(),c.id,c.version,row.id,row.version+1,encrypted)]);if(reserved.some(r=>r.meta.changes!==1))fail(409,'VERSION','La solicitud cambió. Recuperá su estado.');
 const email=await cqMail(env,c,cp,H,true);proposal={...proposal,express,email};const finalCase=await seal(env,{...cp,customerProposal:proposal},cqCaseAAD(c));
 const final=await env.DB.batch([stmt(env,'UPDATE work_quote_intakes SET payload=?,updated_at=? WHERE id=? AND version=?',await seal(env,{...p,customerProposal:proposal},cqAAD(row)),NOW(),row.id,row.version+1),stmt(env,'UPDATE work_emission_cases SET payload=?,version=version+1,updated_at=? WHERE id=? AND version=? AND payload=?',finalCase,NOW(),c.id,c.version+1,casePending),stmt(env,'INSERT OR IGNORE INTO work_emission_history(case_id,version,payload,created_at) SELECT id,version,payload,updated_at FROM work_emission_cases WHERE id=?',c.id)]);
 if(final.some(r=>r.meta.changes!==1))fail(409,'EXPRESS_RECOVERY','La prioridad quedó solicitada, pero su aviso necesita recuperación. No se realizó un cobro.');
 return {...result,proposal:fulfillment({...proposal,terms:CUSTOMER_QUOTE_TERMS})};
}
