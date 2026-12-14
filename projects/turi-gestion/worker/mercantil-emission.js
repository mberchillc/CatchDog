import {emissionExecutor} from './emission-executor.js';
import {seal,unseal,opaque,digest,NOW} from './security.js';
import {companySessionGuard,mercantilProductionView} from './company-setup.js';
import {mercantilQaCredentials,MercantilQaError} from './mercantil-qa.js';
import {mercantilAutoProductionOperation} from './mercantil-auto-qa.js';
import {emissionSnapshotHash,emissionMercantilRiskHash} from './emission-state.js';

const meAAD=r=>'emission:'+r.tenant_id+':'+r.owner_id+':'+r.id;
const meMutations=new Set(['quote','client','inspection','subscribe']);
const meActions=new Set(['vehicles','localities','schemes','quote','activities','existingClient','client','clientStatus','inspection','review','subscribe','requests','policy','policyDocument','newQuote']);
const meDigits=v=>String(v||'').replace(/[\s.-]/g,'');
export function mercantilEmissionView(state={}){
 const {intent,review,...safe}=state;
 return {...safe,review:review?{product:review.product,amount:review.amount,quoteId:review.quoteId,holder:review.holder,vehicle:review.vehicle,payment:'CONVENIO',expiresAt:review.expiresAt}:null};
}
export async function mercantilEmissionApi(req,env,u,r,H){
 const {json,fail,first,all,run,stmt,audit,body,rate,current}=H;
 const executor=emissionExecutor(u,r,H);if(!executor.matches(u))fail(403,'PRODUCER_ONLY','Abrí este expediente desde la vista del Productor titular.');
 const p=await unseal(env,r.payload,meAAD(r)),s=p.mercantilProduction||{};
 const c=await first(env,"SELECT * FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id='mercantil' AND authorized=1",r.tenant_id,r.owner_id);
 const access=c?await unseal(env,c.encrypted_payload,`connection:${r.tenant_id}:${r.owner_id}:mercantil:${c.version}`):{};
 const connected=!!c&&mercantilProductionView(access).verified;
 if(req.method==='GET')return json({caseVersion:r.version,connected,environment:'production',state:mercantilEmissionView(s),approved:!!p.finalApproval&&p.finalApproval.dataHash===emissionSnapshotHash(r,p)});
 if(req.method!=='POST')fail(405,'METHOD','Usá los controles de Mercantil.');
 const b=await body(req,32768);
 if(!b||b.environment!=='production'||b.authorized!==true)fail(400,'AUTHORIZATION','Confirmá la operación de producción como Productor.');
 if(!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion!==r.version)fail(409,'VERSION','El expediente cambió. Recuperá su versión guardada.');
 if(!meActions.has(b.action)||b.credentials!==undefined||b.account!==undefined||b.url!==undefined)fail(400,'ACTION','Elegí una operación disponible de Mercantil.');
 if(!connected)fail(409,'MERCANTIL_ACCESS','Guardá y verificá primero el acceso de producción en Compañías.');
 if(!executor.customer&&p.customerProposal&&['review','subscribe'].includes(b.action)&&p.customerDecision?.status!=='approved')fail(409,'CUSTOMER_REVIEW','Aprobá la propuesta del cliente antes de preparar la emisión.');
 if(r.branch!=='Autos'||r.company_id!=='mercantil')fail(409,'MERCANTIL_SCOPE','Este circuito corresponde a Autos de Mercantil.');
 if(s.operation?.status==='pending'){
  if(NOW()-s.operation.startedAt<3*60000||!['requests','clientStatus','policy','policyDocument'].includes(b.action))fail(409,'BUSY','Hay una operación en curso. Consultá el resultado guardado antes de continuar.');
  if(meMutations.has(s.operation.action))s.unresolved={...s.operation,status:'uncertain'};
 }
 const unresolved=s.unresolved;
 if(unresolved&&['quote','client','inspection','subscribe','newQuote'].includes(b.action))fail(409,'OUTCOME_UNKNOWN','Mercantil todavía no confirmó una operación anterior. Consultá su estado antes de repetir un alta.');
 if(s.subscription?.issued&&['quote','client','inspection','subscribe','newQuote'].includes(b.action))fail(409,'POLICY_ISSUED','Este expediente ya tiene una póliza emitida. Conservá sus datos y prepará un caso nuevo.');
 const approval=executor.approval(p),dataHash=emissionSnapshotHash(r,p),riskHash=emissionMercantilRiskHash(r,p),account=access.mercantilProduction.pasCode;
 if(s.account&&s.account!==account)fail(409,'ACCOUNT_CHANGED','El código de productor cambió. Revisá la conexión y el expediente.');
 if(s.dataHash&&s.dataHash!==riskHash&&!['vehicles','localities','schemes','activities','newQuote','requests','policy','policyDocument'].includes(b.action))fail(409,'DATA_CHANGED','Los datos del riesgo fueron editados después de cotizar. Guardalos y elegí Nueva cotización para conservar el intento anterior.');
 const d=p.data||{};
 const fileIds=(await all(env,"SELECT id FROM work_emission_files WHERE case_id=? AND state='ready' ORDER BY id",r.id)).map(f=>f.id);
 if(['quote','client','existingClient','review','subscribe'].includes(b.action)&&(d.holder_kind==='company'||d.holder_documentType!=='DNI'||d.holder_tax!=='CF'||d.owner_same!=='yes'||d.vehicle_usage!=='particular'||d.payment_method!=='coupon'))fail(409,'SUPPORTED_SCOPE','Este circuito admite tomador persona física y titular del vehículo, DNI, consumidor final, uso particular y cuponera por convenio. Otros casos requieren su circuito específico.');
 await rate(env,'mercantil-emission:'+u.id,60,15*60000);
 const active=await current(req,env);if(!executor.matches(active))fail(403,'PRODUCER_ONLY','Tu sesión o tus permisos cambiaron.');
 const liveGuard=executor.guard(active),stamp=NOW(),operation={id:opaque(16),action:b.action,status:'pending',startedAt:stamp,actorId:u.delegation?.actorId||u.id};
 let input=b.input||{},prepared={...s,account,lastError:null};delete prepared.review;
 if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'INPUT','Revisá los datos de la operación.');
 if(b.action==='quote'){
  if(d.vehicle_tracker!=='no')fail(409,'TRACKER','Confirmá si tiene rastreador en Cobertura. Este circuito admite vehículos sin rastreador.');
  if(Number(input.vehiculo?.anio)!==Number(d.vehicle_year)||Number(input.localidad?.codigo_postal)!==Number(d.vehicle_postal)||!['yes','no'].includes(d.vehicle_gnc))fail(409,'RISK','Confirmá año, código postal de guarda y GNC en los datos del bien.');
  input={...input,vehiculo:{...input.vehiculo,uso:1,gnc:d.vehicle_gnc==='yes',rastreo:0},iva:5,pago:{tipo_pago:'C'}};prepared.dataHash=riskHash;
 }
 if(['client','existingClient'].includes(b.action)){
  const dni=Number(meDigits(d.holder_document));if(!Number.isSafeInteger(dni)||dni<1||dni>999999999)fail(400,'DNI','Revisá el DNI del tomador del expediente.');
  if(input.dni!==dni)fail(409,'HOLDER','El DNI debe coincidir con el tomador del expediente.');
  if(b.action==='client'&&input.nacimiento!==d.holder_birth)fail(409,'BIRTH','El nacimiento debe coincidir con la planilla revisada.');
 }
 if(b.action==='review'){
  if(!r.client_id||!approval||approval.dataHash!==dataHash)fail(409,'APPROVAL','Guardá e incorporá los datos al cliente y aprobá la planilla como Productor antes de emitir.');
  if(JSON.stringify(approval.fileIds||[])!==JSON.stringify(fileIds))fail(409,'DOCUMENTS_CHANGED','La documentación cambió. Revisala y aprobá nuevamente la planilla.');
  if(!s.quote||!s.holder)fail(409,'REVIEW','Completá la cotización y vinculá el tomador de Mercantil.');
  const product=s.quote.resultado?.find(x=>x.codigo_producto===input.codigo_producto&&!x.error);
  if(!product||!Number.isFinite(product.costo)||product.costo<=0)fail(400,'PRODUCT','Elegí una cobertura válida de esta cotización.');
  if(s.holder.dni!==Number(meDigits(d.holder_document)))fail(409,'HOLDER','El tomador de Mercantil no coincide con el expediente.');
  const vehicle={dominio:String(d.vehicle_plate||'').trim().toUpperCase(),chasis:String(d.vehicle_vin||'').trim().toUpperCase(),motor:String(d.vehicle_engine||'').trim().toUpperCase()};
  if(!/^[A-Z0-9]{6,7}$/.test(vehicle.dominio)||!/^[A-Z0-9]{8,30}$/.test(vehicle.chasis)||!/^[A-Z0-9]{4,30}$/.test(vehicle.motor))fail(400,'VEHICLE','Completá patente, chasis y motor en la planilla del bien.');
  prepared.review={input:{codigo_producto:product.codigo_producto,tomador:{dni:s.holder.dni,sexo:s.holder.sexo},vehiculo:vehicle},product:[...new Set([product.producto,product.texto].filter(Boolean))].join(' · '),amount:product.costo,quoteId:s.quote.id,holder:[s.holder.nombre,s.holder.apellido].filter(Boolean).join(' '),vehicle,dataHash,fileIds,expiresAt:stamp+10*60000};
 }
 if(b.action==='subscribe'){
  if(b.confirmed!==true||Object.keys(input).length||!s.review||s.review.expiresAt<stamp||s.review.dataHash!==dataHash||approval?.dataHash!==dataHash)fail(409,'ISSUANCE_REVIEW','Revisá la orden de emisión y confirmala desde tu sesión de Productor.');
  if(JSON.stringify(s.review.fileIds||[])!==JSON.stringify(fileIds)||JSON.stringify(approval.fileIds||[])!==JSON.stringify(fileIds))fail(409,'DOCUMENTS_CHANGED','Los documentos cambiaron después de revisar la orden. Revisá y aprobá nuevamente.');
  input=s.review.input;
 }
 if(b.action==='newQuote'){
  if((s.attempts||[]).length>=20)fail(409,'ATTEMPTS','Este caso tiene veinte intentos conservados. Prepará otro expediente.');
  const {attempts,...previous}=s;prepared={account,attempts:[...(attempts||[]),previous],...(s.vehicles?{vehicles:s.vehicles}:{}),...(s.schemes?{schemes:s.schemes}:{}),...(s.activities?{activities:s.activities}:{})};
 }
 const reserved={...prepared,operation,intent:meMutations.has(b.action)?{action:b.action,input,startedAt:stamp}:s.intent};
 const payload={...p,mercantilProduction:reserved},cipher=await seal(env,payload,meAAD(r));
 const docGuard=b.action==='subscribe'?" AND (SELECT count(*) FROM work_emission_files WHERE case_id=? AND state='ready')=?"+(fileIds.length?" AND NOT EXISTS(SELECT 1 FROM work_emission_files WHERE case_id=? AND state='ready' AND id NOT IN ("+fileIds.map(()=>'?').join(',')+"))":''):'';
 const docArgs=b.action==='subscribe'?[r.id,fileIds.length,...(fileIds.length?[r.id,...fileIds]:[])]:[];
 const claim=await run(env,"UPDATE work_emission_cases SET payload=?,claim_token=?,status='insurer_pending',version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND EXISTS(SELECT 1 FROM pilot_connections WHERE id=? AND version=? AND authorized=1) AND "+liveGuard.sql+docGuard,cipher,operation.id,stamp,r.id,r.tenant_id,r.owner_id,r.version,c.id,c.version,...liveGuard.values,...docArgs);
 if(claim.meta.changes!==1)fail(409,'VERSION','El caso o el acceso cambió. No se envió la operación.');
 const credentials=mercantilQaCredentials({apiUsername:access.mercantilProduction.credentials.username,apiPassword:access.mercantilProduction.credentials.password,subscriptionKey:access.mercantilProduction.credentials.subscriptionKey});
 let result,next=reserved,error;
 try{
  if(b.action==='newQuote')result={state:reserved,result:{message:'Intento anterior conservado. Podés obtener otra cotización.'}};
  else if(b.action==='review'){
   const check=await mercantilAutoProductionOperation(credentials,account,'clientStatus',{},reserved);
   if(check.result.estado!=='ACTIVO')fail(409,'HOLDER_STATUS','Mercantil debe confirmar al tomador como ACTIVO antes de emitir.');
   result={state:{...check.state,review:prepared.review},result:mercantilEmissionView({review:prepared.review}).review};
  }else result=await mercantilAutoProductionOperation(credentials,account,b.action,input,reserved);
  next=result.state;
  if(b.action==='requests'&&next.subscription?.issued&&unresolved?.action==='subscribe')delete next.unresolved;
 }catch(e){
  error=e instanceof MercantilQaError||e.status?e:{status:502,code:'MERCANTIL_AUTO_OUTCOME_UNKNOWN',message:'No pudimos confirmar la respuesta de Mercantil. Consultá el estado guardado antes de repetir la operación.'};
  if(meMutations.has(b.action)&&(/OUTCOME_UNKNOWN|RESPONSE|PAS_MISMATCH/.test(error.code||'')))next={...reserved,unresolved:operation};
  next.lastError={code:error.code||'MERCANTIL_AUTO_ERROR',message:error.message};
  delete next.review;
 }
 next.operation={...operation,status:error?(next.unresolved?'uncertain':'rejected'):'completed',finishedAt:NOW()};
 if(error&&next.unresolved)next.unresolved=next.operation;
 // Persist the insurer outcome even if the initiating session expired. It is
 // an already-authorized completion, not another insurer action. Disclosure
 // still requires a fresh session below; pending operations cannot be replayed.
 const finalPayload={...p,mercantilProduction:next},finalCipher=await seal(env,finalPayload,meAAD(r)),finalStamp=NOW(),status=next.subscription?.issued?'issued':next.subscription?'insurer_requested':p.finalApproval?'approved':r.status;
 const saved=await env.DB.batch([
  stmt(env,'UPDATE work_emission_cases SET payload=?,status=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND claim_token=?',finalCipher,status,finalStamp,r.id,r.tenant_id,r.owner_id,r.version+1,operation.id),
  stmt(env,'INSERT OR IGNORE INTO work_emission_history(case_id,version,payload,created_at) SELECT id,version,payload,updated_at FROM work_emission_cases WHERE id=? AND claim_token=? AND version=?',r.id,operation.id,r.version+2)
 ]);
 if(saved[0].meta.changes!==1)fail(409,'OUTCOME_UNKNOWN','El resultado necesita recuperación antes de repetir una operación.');
 await audit(env,u,'emission.mercantil_'+b.action+(error?'_rejected':''),r.id);
 const live=await current(req,env);if(!executor.matches(live))fail(403,'PRODUCER_ONLY','Tu sesión cambió. El resultado quedó guardado en el expediente.');
 if(!error&&next.policy&&r.client_id&&['policy','policyDocument'].includes(b.action)){
  const policy=next.policy,rows=await all(env,"SELECT * FROM work_policies WHERE tenant_id=? AND owner_id=? AND company_id='mercantil'",r.tenant_id,r.owner_id);
  let existing;for(const row of rows){const data=await unseal(env,row.payload,`work:${r.tenant_id}:${r.owner_id}:policies:${row.id}`);if(data.number===policy.number){if(row.client_id!==r.client_id)fail(409,'POLICY_CLIENT','La póliza figura bajo otro cliente. Revisá su vinculación antes de cambiarla.');existing=row;break;}}
  if(!existing){
   const id='mp_'+digest(JSON.stringify([r.tenant_id,r.owner_id,policy.number])).slice(0,32),policyPayload={number:policy.number,risk:policy.risk,coverage:policy.coverage,premiumCents:Math.round(policy.amount*100),currency:policy.currency,paymentStatus:'unknown',paymentMethod:'coupon',source:'API Mercantil · Producción',providerCaseId:r.id,notes:'Datos confirmados por Mercantil. El estado del cobro se consulta por separado.'},encrypted=await seal(env,policyPayload,`work:${r.tenant_id}:${r.owner_id}:policies:${id}`),guard=executor.guard(live);
   const imported=await run(env,"INSERT OR IGNORE INTO work_policies(id,tenant_id,owner_id,client_id,company_id,branch,status,starts_on,expires_on,payload,version,created_at,updated_at) SELECT ?,?,?,?,'mercantil','Autos','active',?,?,?,1,?,? WHERE "+guard.sql,id,r.tenant_id,r.owner_id,r.client_id,policy.from,policy.to,encrypted,finalStamp,finalStamp,...guard.values);
   const check=await first(env,'SELECT client_id FROM work_policies WHERE id=? AND tenant_id=? AND owner_id=?',id,r.tenant_id,r.owner_id);if(!check||check.client_id!==r.client_id)fail(409,'POLICY_SAVE','La póliza fue confirmada, pero falta revisar su vinculación en la cartera.');if(imported.meta.changes===1)await audit(env,u,'emission.mercantil_policy_imported',r.id);
  }
 }
 return json({caseVersion:r.version+2,connected:true,environment:'production',state:mercantilEmissionView(next),...(result?{result:result.result}:{error:error.code,message:error.message})},error?error.status:200);
}
