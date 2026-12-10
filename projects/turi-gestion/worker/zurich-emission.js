import {seal,unseal,opaque,digest,NOW} from './security.js';
import {companySessionGuard} from './company-setup.js';
import {emissionSnapshotHash} from './emission-state.js';
import {ZurichMotorError,zurichMotorView,zurichMotorLoadParameters,zurichMotorInput,zurichMotorQuote,zurichMotorCredentials,zurichMotorParseXML} from './zurich-motor.js';

// Issuance is TEST-only until Zurich validates the complete contract and response semantics.
const ZE_TEST='https://serviciostest.zurich.com.ar/preprod/wsintegracioncanales/servicioscanales.asmx';
const ZE_NS='http://www.servicioszurich.com.ar/',ZE_TYPES='http://tempuri.org/DocCanalINEmisionMotor.xsd';
const zeAAD=r=>'emission:'+r.tenant_id+':'+r.owner_id+':'+r.id;
const zeKeys=['z_env','z_plan','z_locality','z_infoauto','z_commission','z_package','z_holderLocality','z_name','z_surname','z_sex','z_street','z_number','z_pep','z_obligated','z_laundering','z_over40','z_fuel','z_nationality','z_iva'];
const zeText=(x,n=180)=>typeof x==='string'?x.trim().slice(0,n):'';
export const zurichEmissionHash=(r,p)=>digest(JSON.stringify([emissionSnapshotHash(r,p),zeKeys.map(k=>p.providerDraft?.[k]||'')]));
const zeRisk=(r,p)=>digest(JSON.stringify([r.company_id,r.branch,['vehicle_year','vehicle_gnc','vehicle_tracker','vehicle_usage','owner_same','holder_birth','holder_kind','holder_documentType','payment_method','vehicle_postal'].map(k=>p.data?.[k]||''),['z_env','z_plan','z_locality','z_infoauto','z_commission'].map(k=>p.providerDraft?.[k]||'')]));
export class ZurichEmissionError extends Error{constructor(code,message,status=409,uncertain=false){super(message);this.code=code;this.status=status;this.uncertain=uncertain;}}
const zeNeed=(ok,msg,code='ZURICH_INPUT')=>{if(!ok)throw new ZurichEmissionError(code,msg);};
const zeXML=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const zeTags=o=>Object.entries(o).map(([k,v])=>'<'+k+'>'+zeXML(v)+'</'+k+'>').join('');
const zeOne=(n,k)=>{const a=n?.children?.filter(x=>x.name===k)||[];zeNeed(a.length<=1,'Zurich devolvió un campo duplicado.','ZURICH_RESPONSE');return a[0];};
const zeVal=(n,k)=>{const v=zeOne(n,k);return v&&!v.nil?v.text.trim():'';};
export function zurichEmissionView(s={}){
 const {review,operation,...rest}=s;
 return {...rest,...(s.attempts?{attempts:s.attempts.map(x=>zurichEmissionView(x))}:{}),productionIssuanceEnabled:false,review:review?{expiresAt:review.expiresAt,holder:review.holder,plate:review.plate,coverage:review.coverage,amountCents:review.amountCents,environment:review.environment,preparedAt:review.preparedAt}:null,operation:operation?{action:operation.action,status:operation.status,transaction:operation.transaction,startedAt:operation.startedAt}:null};
}
function zeQuoteInput(params,p){
 const d=p.data||{},v=p.providerDraft||{};
 zeNeed(d.holder_kind==='person'&&d.holder_documentType==='DNI'&&d.owner_same==='yes'&&d.vehicle_usage==='particular'&&d.vehicle_gnc==='no'&&d.vehicle_tracker==='no'&&d.payment_method==='coupon','Este circuito admite una persona física con DNI, titular del auto usado, uso particular, sin GNC ni rastreador ni accesorios y Estado de Cuenta. Otros casos requieren su circuito específico.','ZURICH_SCOPE');
 return {plan:v.z_plan,locality:v.z_locality,infoauto:v.z_infoauto,commission:v.z_commission,birth:d.holder_birth,year:d.vehicle_year,postal:d.vehicle_postal};
}
export function zurichEmissionOrder(params,r,p,s){
 const d=p.data||{},v=p.providerDraft||{},input=zeQuoteInput(params,p),q=zurichMotorInput(params,input),quote=s.quote;
 zeNeed(quote&&s.riskHash===zeRisk(r,p)&&quote.environment===s.environment,'Obtené una cotización con las condiciones actuales.');
 zeNeed(NOW()-quote.queriedAt<30*60000,'La cotización superó treinta minutos. Conservá el intento y volvé a cotizar.');
 const offer=quote.offers.find(x=>x.id===v.z_package);
 zeNeed(offer&&!offer.requiresUnderwriting,'Seleccioná una alternativa disponible sin excepciones de suscripción.','ZURICH_UNDERWRITING');
 zeNeed(/^[A-Z0-9 ]{1,8}$/.test(offer.assistanceId||'')&&offer.assistanceId.trim(),'Zurich no informó la asistencia de este paquete. Se requiere su confirmación antes de emitir.');
 const local=params.localities.find(x=>x.key===v.z_holderLocality);
 zeNeed(local&&local.postal===d.holder_postal,'Elegí la localidad del tomador y su código postal contra los parámetros de Zurich.');
 zeNeed(zeText(v.z_name)&&zeText(v.z_surname)&&(v.z_name+' '+v.z_surname).trim().replace(/\s+/g,' ').toLocaleLowerCase('es')===String(d.holder_name||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('es')&&/^\d{7,8}$/.test(d.holder_document||'')&&['F','M'].includes(v.z_sex),'Completá nombre, apellido, DNI y sexo registral del tomador.');
 const civil={single:'1',married:'2',divorced:'3',widowed:'4'}[d.holder_civil];
 zeNeed(civil&&zeText(v.z_street)&&/^\d{1,7}$/.test(v.z_number||''),'Completá estado civil, calle y número del domicilio legal.');
 zeNeed(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.holder_email||'')&&/^\+?[\d ()-]{8,25}$/.test(d.holder_phone||''),'Completá correo y teléfono de contacto.');
 zeNeed(['S','N'].includes(v.z_pep)&&['true','false'].includes(v.z_obligated)&&['true','false'].includes(v.z_laundering)&&['true','false'].includes(v.z_over40),'Revisá las declaraciones de PEP, sujeto obligado y formulario solicitado por Zurich.');
 zeNeed(v.z_fuel==='N'&&d.vehicle_fuel==='nafta'&&v.z_nationality==='1'&&v.z_iva==='1','Confirmá nafta, nacionalidad argentina y consumidor final para este circuito inicial.');
 const plate=String(d.vehicle_plate||'').toUpperCase().replace(/[\s-]/g,'');
 zeNeed(/^(?:[A-Z]{3}\d{3}|[A-Z]{2}\d{3}[A-Z]{2})$/.test(plate)&&/^[A-Z0-9-]{5,30}$/i.test(d.vehicle_vin||'')&&/^[A-Z0-9-]{3,30}$/i.test(d.vehicle_engine||''),'Completá patente argentina, chasis y motor revisados.');
 zeNeed(quote.terms.start===new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),'La fecha de inicio cambió. Obtené otra cotización.');
 zeNeed(/^\d+$/.test(quote.terms.paymentPlanId||'')&&Number.isFinite(quote.terms.commission)&&quote.terms.commission===q.commission&&quote.terms.discount===0,'Las condiciones comerciales devueltas requieren revisión.');
 const person={IDPersona:'1',Nombre:zeText(v.z_name),Apellido:zeText(v.z_surname),Calle:zeText(v.z_street),Numero:v.z_number,Piso:zeText(d.holder_floor),DeptoOficina:zeText(d.holder_unit),IDLocalidad:local.id,IDProvincia:local.province,IDTipoDocumento:'DNI',NroDocumento:d.holder_document,IDTipoPersona:'P',Telefono:d.holder_phone.replace(/\D/g,''),CodigoPostal:local.postal,IDCondicionIVA:'1',IDSexo:v.z_sex,IDEstadoCivil:civil,FechaNacimiento:d.holder_birth+'T00:00:00',IDNacionalidad:'1',Email:d.holder_email,IDDomicilioCobranza:1};
 const order={OrdenID:1,IDRiesgo:'9',FamiliaID:params.familyId,SociedadID:params.societyId,PlanID:q.plan.id,IDTipoPoliza:'M',IDTipoPersona:'P',IDCondicionIVA:'1',EsRenovacion:false,IDPersonaAsegurado:'1',IDPersonaTomador:'1',Comision:q.commission,BonificacionComercial:0,BonificacionViacobro:0,FechaVigenciaDesde:quote.terms.start+'T00:00:00',FechaVigenciaHasta:quote.terms.end+'T00:00:00',IDViaCobro:'5',IDPlanPago:quote.terms.paymentPlanId,IDProducto:q.plan.product,IDSegmento:q.plan.segment,RecibePolizaElectronica:false,RecibeDocumentacionElectronica:false,Mail:d.holder_email,CantItem:1,IDBeneficio:0};
 const item={ItemID:1,OrdenID:1,IDPersonaAsegurado:'1',IDLocalidad:q.l.id,IDProvincia:q.l.province,CodigoPostal:q.l.postal,AsistenciaID:offer.assistanceId,PaqueteID:Number(offer.id),FechaNacAsegurado:d.holder_birth+'T00:00:00',CodigoInfoauto:q.infoauto,IDTipoCombustible:'N',Chasis:d.vehicle_vin.toUpperCase(),Motor:d.vehicle_engine.toUpperCase(),Patente:plate,Es0km:false,Anio:q.year,IDClausula:q.plan.clause,IDRastreoVehicular:'0',IDUso:'1'};
 return {order,item,person,domicile:{IDPersonaDomicilio:1,IDLocalidad:local.id,IDProvincia:local.province,CodigoPostal:local.postal,Calle:person.Calle,Numero:person.Numero,Piso:person.Piso,DeptoOficina:person.DeptoOficina},declarations:{FormLavado:v.z_laundering,EsPEP:v.z_pep,PersonaMayor40:v.z_over40,SujetoObligado:v.z_obligated},offer};
}
export function zurichEmissionEnvelope(credentials,prepared,transaction){
 const c=zurichMotorCredentials(credentials),{order,item,person,domicile,declarations}=prepared;
 return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><EmisionOrdenStruct xmlns="'+ZE_NS+'">'+zeTags({pUsuario:c.picUser,pPassword:c.picPassword,pUsuarioAec:c.aecUser,pPasswordAec:c.aecPassword,pIdTransaccionExterno:transaction})+'<pDatosEmision><Orden xmlns="'+ZE_TYPES+'">'+zeTags(order)+'<Canales><DocCanalINEmisionMotorOrdenCanal>'+zeTags({OrdenCanalID:1,OrdenID:1,BanderaDocumento:true})+'</DocCanalINEmisionMotorOrdenCanal></Canales><Items><DocCanalINEmisionMotorItem>'+zeTags(item)+'<Coberturas/></DocCanalINEmisionMotorItem></Items><PersonasCanal><DocCanalINEmisionMotorPersonaCanal>'+zeTags(person)+'<Domicilio>'+zeTags(domicile)+'</Domicilio><DatosAdicionales><PersonaFisica>'+zeTags({FormLavado:declarations.FormLavado,EsPEP:declarations.EsPEP,PersonaMayor40:declarations.PersonaMayor40})+'</PersonaFisica><Tipo>Fisica</Tipo></DatosAdicionales>'+zeTags({SujetoObligado:declarations.SujetoObligado})+'</DocCanalINEmisionMotorPersonaCanal></PersonasCanal></Orden></pDatosEmision></EmisionOrdenStruct></soap:Body></soap:Envelope>';
}
export function zurichEmissionNormalize(xml,prepared,transaction,credentials={}){
 const root=zurichMotorParseXML(xml),body=zeOne(root,'Body'),res=zeOne(zeOne(body,'EmisionOrdenStructResponse'),'EmisionOrdenStructResult');
 zeNeed(root.name==='Envelope'&&!zeOne(body,'Fault')&&res,'Respuesta de emisión no interpretable. Conservamos el intento.','ZURICH_RESPONSE');
 let message=zeText(zeVal(res,'mensajeResultado'),700);for(const value of Object.values(credentials))if(value)message=message.split(value).join('[resguardado]');
 const state=zeVal(res,'estado');zeNeed(['OK','Error','Warning'].includes(state),'Zurich no informó un estado válido.','ZURICH_RESPONSE');
 if(state!=='OK'){const e=new ZurichEmissionError('ZURICH_REJECTED','Zurich informó: '+(message||state),422);e.knownRejected=true;throw e;}
 const data=zeOne(res,'datosResultado'),o=zeOne(data,'Orden');
 zeNeed(o&&zeVal(zeOne(data,'RespuestaCanal'),'Codigo')==='1','Zurich no confirmó la recepción de la orden.','ZURICH_RESPONSE');
 for(const [k,v] of Object.entries({FamiliaID:prepared.order.FamiliaID,SociedadID:prepared.order.SociedadID,PlanID:prepared.order.PlanID,IDRiesgo:'9',IDTipoPoliza:'M'}))zeNeed(zeVal(o,k)===String(v),'La respuesta de emisión no corresponde a esta sociedad o plan.','ZURICH_SCOPE');
 const items=zeOne(o,'Items')?.children||[];zeNeed(items.length===1,'Zurich no devolvió el único vehículo esperado.','ZURICH_SCOPE');
 const item=items[0];for(const [k,v]of Object.entries({Patente:prepared.item.Patente,CodigoInfoauto:prepared.item.CodigoInfoauto,Anio:prepared.item.Anio,PaqueteID:prepared.item.PaqueteID}))zeNeed(zeVal(item,k)===String(v),'El vehículo o paquete devuelto no coincide con esta orden.','ZURICH_SCOPE');
 const inspect=zeVal(o,'RequiereInspeccion')==='true'||zeVal(item,'RequiereInspeccion')==='true';
 // A policy number can be returned by pre-emission. Never register coverage from this response.
 return {status:inspect?'inspection_required':'received_test',simulation:true,coverageConfirmed:false,transaction,at:NOW(),proposal:zeText(zeVal(o,'Propuesta'),40),budget:zeText(zeVal(o,'NumeroPresupuesto'),40),policyReference:zeText(zeVal(o,'PolizaUnificada')||zeVal(o,'Poliza')||zeVal(o,'NumeroPolizaAS'),40),requiresInspection:inspect,documentCount:zeOne(data,'documentacion')?.children.length||0,message:'Respuesta de TEST recibida. No otorga cobertura ni registra una póliza real. Zurich debe confirmar la interpretación de preemisión y la entrega de documentación.'};
}
export async function zurichEmissionSend(credentials,prepared,transaction,{environment='test',fetchImpl=fetch,timeoutMs=25000}={}){
 zeNeed(environment==='test','La emisión real de Zurich sigue pendiente de validación completa en TEST.','ZURICH_PRODUCTION_LOCKED');
 const body=zurichEmissionEnvelope(credentials,prepared,transaction),abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeoutMs);
 try{
  let r;try{r=await fetchImpl(ZE_TEST,{method:'POST',redirect:'manual',signal:abort.signal,headers:{'Content-Type':'text/xml; charset=utf-8',SOAPAction:'"'+ZE_NS+'EmisionOrdenStruct"'},body});}catch{throw new ZurichEmissionError('ZURICH_OUTCOME_UNKNOWN','Zurich no confirmó la respuesta. Conservamos la referencia; no repitas la orden.',503,true);}
  zeNeed(r.status===200,'Zurich respondió HTTP '+r.status+'. Conservamos el intento para revisar.','ZURICH_HTTP');
  const reader=r.body?.getReader();zeNeed(reader,'Respuesta vacía de Zurich.','ZURICH_RESPONSE');const chunks=[];let size=0;
  while(true){const v=await reader.read();if(v.done)break;size+=v.value.length;if(size>2*1024*1024){await reader.cancel();throw new ZurichEmissionError('ZURICH_RESPONSE','Respuesta de Zurich demasiado grande.');}chunks.push(v.value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  return zurichEmissionNormalize(new TextDecoder().decode(bytes),prepared,transaction,credentials);
 }finally{clearTimeout(timer);}
}
export async function zurichEmissionApi(req,env,u,r,H){
 const {json,fail,first,all,run,stmt,body,audit,current,rate}=H;
 if(u.role!=='producer'||u.id!==r.owner_id)fail(403,'PRODUCER_ONLY','Abrí el caso desde el espacio del Productor titular.');
 const p=await unseal(env,r.payload,zeAAD(r)),s=p.zurichOperational||{},connection=await first(env,"SELECT * FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id='zurich' AND authorized=1",r.tenant_id,r.owner_id),access=connection?await unseal(env,connection.encrypted_payload,'connection:'+r.tenant_id+':'+r.owner_id+':zurich:'+connection.version):{},view=zurichMotorView(access);
 if(req.method==='GET')return json({caseVersion:r.version,productionConnected:view.productionVerified,testConnected:view.testVerified,state:zurichEmissionView(s)});
 if(req.method!=='POST')fail(405,'METHOD','Usá las operaciones de Zurich.');
 const b=await body(req,4096);
 if(!b||b.authorized!==true||!['catalogs','quote','review','submit','newQuote'].includes(b.action)||!['test','production'].includes(b.environment)||Object.keys(b).some(k=>!['action','environment','authorized','confirmed','expectedVersion'].includes(k)))fail(400,'ZURICH_ACTION','Elegí una operación disponible de Zurich.');
 if(r.company_id!=='zurich'||r.branch!=='Autos')fail(409,'ZURICH_SCOPE','Elegí Zurich y Autos para este circuito.');
 if(b.expectedVersion!==r.version)fail(409,'VERSION','El expediente cambió. Recuperá su versión guardada.');
 if(b.action==='submit'&&b.environment!=='test')fail(409,'ZURICH_PRODUCTION_LOCKED','La emisión real de Zurich sigue pendiente de validación completa en TEST.');
 if(!view.configured||!connection)fail(409,'ZURICH_ACCESS','Guardá primero los accesos y parámetros de Zurich.');
 if(['quote','submit'].includes(b.action)&&!(b.environment==='test'?view.testVerified:view.productionVerified))fail(409,'ZURICH_ACCESS','Zurich debe validar el acceso de este ambiente antes de enviar la operación.');
 if(s.environment&&s.environment!==b.environment)fail(409,'ZURICH_ENVIRONMENT','Conservá este expediente en su ambiente. Creá otro para el ensayo.');
 if(s.operation?.status==='pending'||s.uncertain)fail(409,'ZURICH_OUTCOME_UNKNOWN','Hay un intento sin resultado confirmado. No repitas la orden; consultá a Zurich con su referencia.');
 if(s.receipt&&['quote','submit','newQuote'].includes(b.action))fail(409,'ZURICH_SENT','Zurich ya recibió esta orden de ensayo. Conservá el expediente.');
 await rate(env,'zurich-emission:'+u.id,40,15*60000);
 const active=await current(req,env);if(active.id!==u.id||active.role!=='producer'||active.tenant_id!==u.tenant_id)fail(403,'PRODUCER_ONLY','La sesión cambió.');
 const config=access.zurichMotor,params=await zurichMotorLoadParameters(env,u,config),hash=zurichEmissionHash(r,p),files=await all(env,"SELECT id FROM work_emission_files WHERE case_id=? AND state='ready' ORDER BY id",r.id),fileIds=files.map(x=>x.id);
 let next={...s,environment:b.environment,lastError:null},prepared;
 if(b.action==='review'||b.action==='submit'){
  prepared=zurichEmissionOrder(params,r,p,s);
  if(b.action==='submit'){
   if(b.confirmed!==true||!s.review||s.review.hash!==hash||s.review.connectionVersion!==connection.version||s.review.expiresAt<NOW()||JSON.stringify(s.review.fileIds)!==JSON.stringify(fileIds))fail(409,'ZURICH_REVIEW','Revisá nuevamente la orden, sus condiciones y los documentos antes de enviarla.');
   if(p.finalApproval?.dataHash!==emissionSnapshotHash(r,p)||JSON.stringify(p.finalApproval.fileIds)!==JSON.stringify(fileIds))fail(409,'APPROVAL','Aprobá la planilla en Revisión antes de enviar el ensayo.');
  }
 }
 if(b.action==='quote'&&s.quote)fail(409,'ZURICH_QUOTE','Elegí Nueva cotización para conservar el intento anterior.');
 const operation={id:opaque(16),transaction:'TURI-ZE-'+opaque(12),action:b.action,status:'pending',startedAt:NOW(),actorId:u.delegation?.actorId||u.id},guard=companySessionGuard(active);
 const fileGuard=" AND (SELECT count(*) FROM work_emission_files WHERE case_id=? AND state='ready')=?"+(fileIds.length?" AND NOT EXISTS(SELECT 1 FROM work_emission_files WHERE case_id=? AND state='ready' AND id NOT IN ("+fileIds.map(()=>'?').join(',')+"))":''),fileArgs=[r.id,fileIds.length,...(fileIds.length?[r.id,...fileIds]:[])];
 const reserve=await seal(env,{...p,zurichOperational:{...next,operation}},zeAAD(r));
 const claimed=await run(env,"UPDATE work_emission_cases SET payload=?,claim_token=?,status='insurer_pending',version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND EXISTS(SELECT 1 FROM pilot_connections WHERE id=? AND version=? AND authorized=1) AND "+guard.sql+fileGuard,reserve,operation.id,NOW(),r.id,r.tenant_id,r.owner_id,r.version,connection.id,connection.version,...guard.values,...fileArgs);
 if(claimed.meta.changes!==1)fail(409,'VERSION','El caso, sus documentos o el acceso cambiaron. No enviamos la operación.');
 let error,sent=false;delete next.review;
 try{
  if(b.action==='catalogs'){const query=String(p.data?.vehicle_postal||'');next.catalog={plans:params.plans.map(x=>({id:x.id,label:x.label})),localities:params.localities.filter(x=>x.postal===query).slice(0,120),holderLocalities:params.localities.filter(x=>x.postal===p.data?.holder_postal).slice(0,120)};}
  if(b.action==='quote')next.quote=await zurichMotorQuote(config.credentials,params,zeQuoteInput(params,p),b.environment,operation.transaction),next.riskHash=zeRisk(r,p);
  if(b.action==='review')next.review={hash,connectionVersion:connection.version,fileIds,preparedAt:NOW(),expiresAt:NOW()+10*60000,holder:prepared.person.Nombre+' '+prepared.person.Apellido,plate:prepared.item.Patente,coverage:prepared.offer.coverage,amountCents:prepared.offer.amountCents,environment:b.environment};
  if(b.action==='submit'){
   const live=await current(req,env);if(live.id!==u.id||live.role!=='producer'||live.tenant_id!==u.tenant_id||!await first(env,'SELECT id FROM pilot_connections WHERE id=? AND version=? AND authorized=1',connection.id,connection.version))throw new ZurichEmissionError('SESSION_CHANGED','La sesión o el acceso cambió antes del envío.');
   sent=true;next.receipt=await zurichEmissionSend(config.credentials,prepared,operation.transaction,{environment:b.environment});
  }
  if(b.action==='newQuote'){zeNeed((s.attempts||[]).length<20,'Este expediente conserva veinte intentos. Creá otro caso.');const {attempts,...old}=s;next={environment:b.environment,catalog:s.catalog,attempts:[...(attempts||[]),old]};}
 }catch(e){error=e instanceof ZurichEmissionError||e instanceof ZurichMotorError?e:new ZurichEmissionError('ZURICH_RESPONSE','No pudimos confirmar la respuesta de Zurich. Conservamos el intento.',502);next.lastError={code:error.code||'ZURICH_RESPONSE',message:error.message};if(sent&&!error.knownRejected)next.uncertain={transaction:operation.transaction,at:operation.startedAt};}
 next.operation={...operation,status:error?(next.uncertain?'uncertain':'rejected'):'completed',finishedAt:NOW()};
 const cipher=await seal(env,{...p,zurichOperational:next},zeAAD(r)),status=next.receipt?'insurer_requested':p.finalApproval?'approved':'draft';
 const saved=await env.DB.batch([stmt(env,'UPDATE work_emission_cases SET payload=?,status=?,version=version+1,updated_at=? WHERE id=? AND version=? AND claim_token=?',cipher,status,NOW(),r.id,r.version+1,operation.id),stmt(env,'INSERT OR IGNORE INTO work_emission_history(case_id,version,payload,created_at) SELECT id,version,payload,updated_at FROM work_emission_cases WHERE id=? AND version=? AND claim_token=?',r.id,r.version+2,operation.id)]);
 if(saved[0].meta.changes!==1)fail(409,'ZURICH_OUTCOME_UNKNOWN','El resultado requiere revisión. No repitas la emisión.');
 await audit(env,u,'emission.zurich_'+b.action+(error?'_rejected':''),r.id);
 const live=await current(req,env);if(live.id!==u.id||live.role!=='producer'||live.tenant_id!==u.tenant_id)fail(403,'PRODUCER_ONLY','La sesión cambió. El resultado quedó guardado en el expediente.');
 return json({caseVersion:r.version+2,state:zurichEmissionView(next),...(error?{error:error.code,message:error.message}:{})},error?error.status||422:200);
}


