import {seal,unseal,NOW,opaque} from './security.js';
import {companyAccessState,companySessionGuard} from './company-setup.js';
import {MercantilQaError,mercantilQaCredentials,mqaAccessToken,mqaAccount,mercantilProductionAccessToken} from './mercantil-qa.js';

// Fixed hosts only. The QA entry point remains on TEST; production requires
// its separate case workflow and verified production credentials.
const MAQ_HOST='https://apidev.mercantilandina.com.ar';
const maqFail=(status,code,message)=>{throw new MercantilQaError(status,code,message);};
const maqText=v=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,'').slice(0,1000):typeof v==='number'&&Number.isFinite(v)?String(v):'';
const maqInt=(v,name,min=1,max=999999999)=>{if(!Number.isSafeInteger(v)||v<min||v>max)maqFail(400,'QA_FIELD','Revisá '+name+'.');return v;};
function maqActivityRecord(x){
 if(!x||typeof x!=='object'||Array.isArray(x))return null;
 const fields=Object.fromEntries(Object.entries(x).map(([k,v])=>[k.toLowerCase(),v]));
 const id=Number(fields.id??fields.codigo),nombre=maqText(fields.nombre??fields.descripcion??fields.texto);
 return Number.isSafeInteger(id)&&id>0&&nombre?{id,nombre}:null;
}
function maqActivityList(data){
 if(typeof data==='string'){try{data=JSON.parse(data);}catch{return null;}}
 const candidates=[];const visit=(value,depth=0)=>{if(depth>3||!value||typeof value!=='object')return;if(Array.isArray(value)){const records=value.map(maqActivityRecord).filter(Boolean);if(records.length)candidates.push(records);else for(const x of value.slice(0,20))visit(x,depth+1);}else for(const x of Object.values(value))visit(x,depth+1);};visit(data);
 return candidates.length===1?candidates[0]:null;
}
const maqNeedsInspection=s=>s.inspectionRequired===true||/autoinspecci[oó]n no fue realizada/i.test(s.lastError?.message||'');
const maqCases=p=>[{id:'legacy',label:'Ensayo inicial',state:p.mercantilAutoQa||{}},...Object.entries(p.mercantilAutoQaCases||{}).map(([id,state])=>({id,label:state.label||'Ensayo TEST',state}))];
function maqInspectionView(inspection){
 if(!inspection)return null;
 try{const link=new URL(inspection.url),id=Number(link.searchParams.get('idRepo'));if(link.hostname==='tst.barbara.com.ar'&&Number.isSafeInteger(id)&&id>0)return {...inspection,inspectionId:id};}catch{}
 return inspection;
}
function maqString(v,name,pattern){if(typeof v!=='string'||!pattern.test(v))maqFail(400,'QA_FIELD','Revisá '+name+'.');return v;}
function maqErrorText(data,credentials,token){
 const values=[];const visit=(v,depth=0)=>{if(depth>4||values.length>8)return;if(typeof v==='string')values.push(v);else if(Array.isArray(v))v.slice(0,5).forEach(x=>visit(x,depth+1));else if(v&&typeof v==='object'){const entries=Object.entries(v),known=entries.filter(([k])=>/^(message|messages|mensaje|mensajes|error|error_description|descripcion|description|detail|details|errors|errores|title|modelstate|validationerrors)$/i.test(k));for(const [,x] of (known.length?known:depth?entries.slice(0,8):[]))visit(x,depth+1);}};visit(data);
 if(!values.length&&data&&typeof data==='object')values.push('Campos de respuesta: '+Object.keys(data).filter(k=>/^[A-Za-z_]{1,40}$/.test(k)).slice(0,12).join(', '));
 let s=[...new Set(values)].filter(v=>!/^\s*[0-9a-f]{8,64}\s*$/i.test(v)).join(' · ').replace(/<[^>]*>/g,' ').replace(/https?:\/\/\S+/gi,'[enlace omitido]');
 for(const secret of [credentials.username,credentials.password,credentials.subscriptionKey,token])if(secret)s=s.split(secret).join('[dato resguardado]');
 return maqText(s);
}
async function maqHttp(path,method,data,credentials,token,{fetchImpl=fetch,timeoutMs=25000}={},environment='qa'){
 const control=new AbortController(),timer=setTimeout(()=>control.abort(),timeoutMs);
 try{
  const response=await fetchImpl((environment==='production'?'https://api.mercantilandina.com.ar':MAQ_HOST)+path,{method,redirect:'manual',signal:control.signal,headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token,'Ocp-Apim-Subscription-Key':credentials.subscriptionKey},...(method==='POST'?{body:JSON.stringify(data)}:{})});
  const reader=response.body?.getReader();let raw='',size=0;const decoder=new TextDecoder();
  if(!reader)maqFail(502,'QA_RESPONSE','Mercantil TEST devolvió una respuesta sin contenido.');
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024){await reader.cancel();maqFail(502,'QA_RESPONSE','La respuesta TEST superó el tamaño permitido.');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
  let result;try{result=JSON.parse(raw);}catch{maqFail(502,'QA_RESPONSE','Mercantil TEST respondió con HTTP '+response.status+' y un formato que requiere revisión.');}
  if(!response.ok){const detail=maqErrorText(result,credentials,token);maqFail(response.status===429?429:422,response.status===401?'QA_TOKEN_REJECTED':response.status>=500&&method==='POST'?'QA_OUTCOME_UNKNOWN':'QA_PROVIDER_REJECTED','Mercantil TEST respondió HTTP '+response.status+(detail?': '+detail:'. No se confirmó la operación.'));}
  return result;
 }catch(e){if(e instanceof MercantilQaError)throw e;maqFail(control.signal.aborted?504:502,'QA_OUTCOME_UNKNOWN','No se pudo confirmar la respuesta de Mercantil TEST. Si era una operación de alta, consultá su estado antes de repetirla.');}
 finally{clearTimeout(timer);}
}
function maqBoundAccount(data,account,required=false){
 const value=data?.productor;
 if((required||value!==undefined)&&mqaAccount(typeof value==='object'&&value!==null?value.id??value.cuenta:value)!==account)maqFail(502,'QA_PAS_MISMATCH','La respuesta de TEST no coincide con el productor habilitado.');
}
function maqQuoteBody(b,account){
 if(!b||typeof b!=='object'||Array.isArray(b))maqFail(400,'QA_FIELD','Completá la solicitud de cotización.');
 const v=b.vehiculo||{},l=b.localidad||{};
 if(typeof v.gnc!=='boolean')maqFail(400,'QA_FIELD','Confirmá si tiene GNC.');
 for(const [key,val] of Object.entries({comision:b.comision,bonificacion:b.bonificacion,ajuste_suma:b.ajuste_suma}))if(typeof val!=='number'||!Number.isFinite(val)||val<0||val>100)maqFail(400,'QA_FIELD','Revisá '+key+'.');
 return {localidad:{codigo_postal:maqInt(l.codigo_postal,'código postal',1,9999),...(l.id!==undefined?{id:maqInt(l.id,'localidad')}: {})},vehiculo:{infoauto:maqInt(v.infoauto,'modelo Infoauto'),anio:maqInt(v.anio,'año',1950,new Date().getUTCFullYear()+1),uso:maqInt(v.uso,'uso',1,99),gnc:v.gnc,rastreo:maqInt(v.rastreo,'rastreador',0,99)},comision:b.comision,bonificacion:b.bonificacion,periodo:maqInt(b.periodo,'período',1,24),cuotas:maqInt(b.cuotas,'cuotas',1,24),pago:{tipo_pago:maqString(b.pago?.tipo_pago,'forma de pago',/^[A-Z]{1,20}$/)},ajuste_suma:b.ajuste_suma,iva:maqInt(b.iva,'condición fiscal',1,99),desglose:true,productor:{id:Number(account)}};
}
function maqQuoteView(data){
 const result=Array.isArray(data?.resultado)?data.resultado:null;
 if(!result||result.length>150||!maqText(data.id))maqFail(502,'QA_RESPONSE','Mercantil TEST respondió pero no se pudo interpretar la cotización.');
 const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>typeof obj?.[k]==='number'||typeof obj?.[k]==='boolean'||typeof obj?.[k]==='string').map(k=>[k,typeof obj[k]==='string'?maqText(obj[k]):obj[k]]));
 return {id:maqText(data.id),rama:data.rama,localidad:pick(data.localidad,['id','nombre','provincia','codigo_postal']),vehiculo:pick(data.vehiculo,['id','nombre','anio','valor','uso','gnc','infoauto','rastreo']),suma_asegurada:data.suma_asegurada,periodo:data.periodo,cuotas:data.cuotas,pago:pick(data.pago,['tipo_pago','descripcion']),comision:data.comision,bonificacion:data.bonificacion,advertencia:maqText(data.advertencia),fecha_cotizacion:maqText(data.fecha_cotizacion),resultado:result.map(r=>({codigo_producto:r.codigo_producto,producto:maqText(r.producto),texto:maqText(r.texto||r.descripcion),costo:r.costo,franquicia:r.franquicia,error:maqText(r.error),cantidad_cuotas:r.cantidad_cuotas,adicional:pick(r.adicional,['granizo']),inspeccion:{opciones:(r.inspeccion?.opciones||[]).slice(0,20).map(x=>({id:maqText(x.id),descripcion:maqText(x.descripcion)}))}}))};
}
export async function mercantilAutoQaOperation(credentials,account,action,input,state={},options={}){
 return maqAutoOperation(credentials,account,action,input,state,options,'qa');
}
export async function mercantilAutoProductionOperation(credentials,account,action,input,state={},options={}){
 try{return await maqAutoOperation(credentials,account,action,input,state,options,'production');}
 catch(e){if(e instanceof MercantilQaError)throw new MercantilQaError(e.status,e.code.replace(/^QA_|^MERCANTIL_QA_/,'MERCANTIL_AUTO_'),e.message.replace(/Mercantil TEST/g,'Mercantil').replace(/\bTEST\b/g,'producción').replace(/\btest\b/gi,'producción').replace(/ensayo/gi,'expediente'));throw e;}
}
async function maqAutoOperation(credentials,account,action,input,state,options,environment){
 account=mqaAccount(account);if(!account)maqFail(400,'QA_ACCOUNT','Revisá el código PAS de Mercantil.');
 let session=environment==='production'?await mercantilProductionAccessToken(credentials,options):await mqaAccessToken(credentials,options);
 const call=async(path,method='GET',data)=>{try{return await maqHttp(path,method,data,credentials,session.token,options,environment);}catch(e){if(environment!=='production'||e.code!=='QA_TOKEN_REJECTED')throw e;session=await mercantilProductionAccessToken(credentials,options,true);if(method!=='GET')throw e;return maqHttp(path,method,data,credentials,session.token,options,environment);}};
 const producers=await call('/productores/v1/');
 if(!Array.isArray(producers?.datos)||producers.datos.filter(p=>mqaAccount(p.cuenta)===account).length!==1)maqFail(409,'QA_PAS_MISMATCH','El acceso de TEST no confirmó una única cuenta para este productor.');
 const next={...state,account};let result;
 if(action==='vehicles'){
  const query=maqString(input?.query,'marca o modelo',/^[\p{L}\p{N} .-]{2,80}$/u),year=maqInt(input?.year,'año',1950,new Date().getUTCFullYear()+1);
  const data=await call('/vehiculos/v1/?'+new URLSearchParams({q:query,anio:String(year),tipo:'AUTO',offset:'0',limit:'50'}));
  if(!Array.isArray(data?.datos)||data.datos.length>100)maqFail(502,'QA_RESPONSE','No pudimos interpretar el catálogo de vehículos de TEST.');
  result={datos:data.datos.map(x=>({codigo:x.codigo,infoauto:x.infoauto,nombre:maqText(x.nombre),propulsion:x.propulsion})),cantidad:data.cantidad,total:data.total};
  next.vehicles={year,...result};
 }else if(action==='localities'){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['postal','query'].includes(k))||Object.keys(input).length!==1)maqFail(400,'QA_LOCALITY','Buscá por código postal o por nombre, uno por vez.');
  const path=input.postal!==undefined?'/generales/v1/localidades/cp/'+maqInt(input.postal,'código postal',1,9999):'/generales/v1/localidades?'+new URLSearchParams({q:maqString(input.query,'nombre de localidad',/^[\p{L}\p{N} .-]{2,80}$/u)});
  const rows=await call(path);
  if(!Array.isArray(rows)||rows.length>500||rows.some(x=>!Number.isSafeInteger(Number(x.id))||Number(x.id)<1||!Number.isSafeInteger(Number(x.codigo_postal))||Number(x.codigo_postal)<1||Number(x.codigo_postal)>9999||!maqText(x.nombre)||!maqText(x.provincia)))maqFail(502,'QA_RESPONSE','Mercantil no devolvió localidades verificables.');
  result={datos:rows.map(x=>({id:Number(x.id),nombre:maqText(x.nombre),codigo_postal:Number(x.codigo_postal),provincia:maqText(x.provincia)}))};next.localities=result;
 }else if(action==='schemes'){
  const data=await call('/productores/v1/'+account+'/esquemas/auto');maqBoundAccount(data,account);
  if(!Array.isArray(data?.datos)||data.datos.length>1000)maqFail(502,'QA_RESPONSE','No pudimos interpretar los esquemas comerciales de TEST.');
  result={datos:data.datos.map(x=>({esquema:maqText(x.esquema),comision:x.comision,bonificacion:x.bonificacion,recargo:x.recargo,descripcion:maqText(x.descripcion)}))};next.schemes=result.datos;
 }else if(action==='quote'){
  const body=maqQuoteBody(input,account);
  if(environment==='production'&&(body.vehiculo.uso!==1||body.vehiculo.rastreo!==0||body.iva!==5||body.pago.tipo_pago!=='C'))maqFail(400,'QA_SCOPE','Este circuito admite Autos de uso particular, sin rastreador, consumidor final y pago por convenio.');
  if(!state.vehicles?.datos?.some(v=>v.infoauto===body.vehiculo.infoauto)||state.vehicles.year!==body.vehiculo.anio)maqFail(409,'QA_CATALOG','Buscá primero el vehículo y año en el catálogo TEST.');
  if(!state.schemes?.some(s=>s.comision===body.comision&&s.bonificacion===body.bonificacion))maqFail(409,'QA_SCHEME','Elegí comisión y bonificación entre los esquemas TEST habilitados.');
  if(state.quote)maqFail(409,'QA_QUOTE_EXISTS','Este ensayo ya tiene una cotización. Prepará otro ensayo para conservar sus resultados.');
  const data=await call('/cotizaciones/v2/auto','POST',body);maqBoundAccount(data,account,environment==='production');result=maqQuoteView(data);next.quote=result;next.quoteInput=body;next.inspectionRequired=false;delete next.inspection;delete next.subscription;delete next.requestStatus;
 }else if(action==='reconcileInspection'){
  const pending=state.unresolved;
  if(!state.quote||pending?.action!=='inspection'||pending.id!==input?.operationId||state.quote.id!==input?.quoteId||input?.confirmed!==true)maqFail(409,'QA_RECONCILE','Confirmá una respuesta de Mercantil correspondiente a este intento de inspección pendiente.');
  const evidence={quoteId:state.quote.id,inspectionId:maqInt(input.inspectionId,'número de inspección confirmado'),sourceReference:maqString(input.sourceReference,'referencia de la confirmación',/^[^<>\r\n]{10,250}$/u),confirmedAt:NOW(),providerResponseConfirmed:true,completed:false};
  // Reconciliation records the provider's response to the exact pending
  // operation. It never calls the inspection service or marks photos complete.
  next.inspectionReconciliations=[...(state.inspectionReconciliations||[]),{pendingOperation:pending,evidence}];next.inspectionEvidence=evidence;next.inspectionRequired=true;delete next.unresolved;result=evidence;
 }else if(action==='inspection'){
  if(!state.quote)maqFail(409,'QA_QUOTE','Primero obtené una cotización de TEST.');
  const product=state.quote.resultado.find(x=>x.codigo_producto===input?.codigo_producto&&!x.error);
  const offered=product?.inspeccion?.opciones?.filter(x=>x.id)||[];
  const requiredAuto=!!product&&!offered.length&&maqNeedsInspection(state)&&input?.opcion==='AUTOINSPECCION';
  if(!offered.some(x=>x.id===input?.opcion)&&!requiredAuto)maqFail(409,'QA_INSPECTION','Elegí una modalidad de inspección ofrecida por Mercantil para esa cobertura.');
  const body={opcion:maqString(input.opcion,'modalidad',/^[A-Z_0-9]{1,50}$/),dominio:maqString(input.dominio,'patente',/^[A-Z0-9]{6,7}$/),apellido:maqString(input.apellido,'apellido',/^[\p{L} .'-]{1,100}$/u),nombre:maqString(input.nombre,'nombre',/^[\p{L} .'-]{1,100}$/u)};
  const data=await call('/suscripciones/v2/inspecciones/auto/'+encodeURIComponent(state.quote.id),'POST',body);
  const link=new URL(data?.url);if(link.protocol!=='https:'||link.username||link.password)maqFail(502,'QA_RESPONSE','La inspección TEST devolvió un enlace no válido.');
  if(environment==='production'&&(!(link.hostname==='barbara.com.ar'||link.hostname.endsWith('.barbara.com.ar'))||/^tst\.|^test\./.test(link.hostname)))maqFail(502,'QA_RESPONSE','La inspección de producción no devolvió un enlace autorizado de Bárbara.');
  result=maqInspectionView({codigo_producto:product.codigo_producto,url:link.href,estado:'enlace_generado',completed:false});next.inspection=result;next.inspectionRequired=true;
 }else if(action==='activities'){
  // Official api-generales / get-actividades, checked in the authenticated
  // developer portal on 2026-11-25. This is the persona catalog, not branch risks.
  const data=await call('/generales/v1/actividades?limite=500&pagina=0');
  const rows=maqActivityList(data);
  if(!rows||rows.length>3000){const shape=typeof data==='object'&&data?Object.entries(data).slice(0,10).map(([k,v])=>k+': '+(Array.isArray(v)?'lista '+v.length+(v[0]&&typeof v[0]==='object'?' ('+Object.keys(v[0]).slice(0,8).join(', ')+')':''):typeof v)).join('; '):typeof data;maqFail(502,'QA_ACTIVITY_CATALOG','El catálogo de actividades requiere revisar su formato. Estructura recibida: '+maqText(shape));}
  result={datos:rows};next.activities=result.datos;
 }else if(action==='client'){
  if(!state.quote?.localidad?.id)maqFail(409,'QA_QUOTE','Cotizá primero para confirmar la localidad TEST.');
  const dni=maqInt(input?.dni,'DNI',1,999999999),sexo=maqString(input?.sexo,'sexo registral',/^[MF]$/);
  if(state.holder)maqFail(409,'QA_CLIENT_EXISTS','Este ensayo ya tiene un tomador creado en TEST.');
  const birth=maqString(input?.nacimiento,'fecha de nacimiento',/^\d{4}-\d{2}-\d{2}$/);if(!Number.isFinite(Date.parse(birth+'T00:00:00Z'))||new Date(birth+'T00:00:00Z').toISOString().slice(0,10)!==birth)maqFail(400,'QA_FIELD','Revisá la fecha de nacimiento.');
  const body={persona:'FISICA',tipoDocumento:'4',dni,sexo,apellido:maqString(input.apellido,'apellido',/^[\p{L} .'-]{1,100}$/u),nombre:maqString(input.nombre,'nombre',/^[\p{L} .'-]{1,100}$/u),nacimiento:birth,distribucionDigital:false,localidad:{id:state.quote.localidad.id,postal:state.quote.localidad.codigo_postal,nombre:state.quote.localidad.nombre,provincia:state.quote.localidad.provincia},calle:maqString(input.calle,'calle',/^[\p{L}\p{N} .'-]{1,150}$/u),numero:maqString(input.numero,'número de domicilio',/^[\p{L}\p{N} -]{1,20}$/u),departamento:maqText(input.departamento||''),iva:{inscripcion:{id:5,nombre:'consumidor final'},retencion:false,percepcion:false}};
  for(const field of ['cuil','cuit'])if(input[field]!==undefined)body[field]=maqInt(input[field],field,10000000000,99999999999);
  if(!body.cuil)maqFail(400,'QA_FIELD','Completá el CUIL del tomador.');
  body.contacto=maqString(input.contacto||input.nombre+' '+input.apellido,'nombre de contacto',/^[\p{L}\p{N} .'-]{2,150}$/u);
  body.email=maqString(input.email,'correo de contacto',/^[^\s@<>]{1,100}@[^\s@<>]{1,100}\.[^\s@<>]{2,30}$/);
  body.telefono1=maqString(input.telefono1,'celular de contacto, sin 0 inicial, sin 15 y sin espacios',/^[1-9]\d{7,13}$/);
  const activity=state.activities?.find(x=>x.id===input.activityId);if(!activity)maqFail(400,'QA_ACTIVITY_CATALOG','Consultá el catálogo de actividades de Mercantil y elegí la correspondiente al tomador.');
  body.actividad={id:activity.id,nombre:activity.nombre};
  if(input.noInscriptoIibb!==true)maqFail(400,'QA_FIELD','Confirmá la condición no inscripta en Ingresos Brutos para este ensayo.');
  body.ingresosBrutos={inscripcion:{id:0,nombre:'No inscripto'},retencion:false,percepcion:false};
  const data=await call('/clientes/v1/','POST',body);
  if(!maqText(data?.id)||Number(data.dni)!==dni||data.sexo!==sexo)maqFail(502,'QA_RESPONSE','El alta de tomador TEST no devolvió una identidad coincidente.');
  result={id:maqText(data.id),nombre:maqText(data.nombre),apellido:maqText(data.apellido),created:true};next.holder={...result,dni,sexo};
 }else if(action==='existingClient'){
  if(state.holder||state.subscription||(environment==='qa'&&state.quote))maqFail(409,'QA_CLIENT_EXISTS','Para usar otro tomador prepará un ensayo nuevo.');
  const dni=maqInt(input?.dni,'DNI del tomador de prueba',1,999999999),sexo=maqString(input?.sexo,'sexo registral',/^[MF]$/);
  const data=await call('/clientes/v1/personas?'+new URLSearchParams({dni:String(dni),sexo}));
  if(!maqText(data?.id)||Number(data.dni)!==dni||data.sexo!==sexo)maqFail(502,'QA_CLIENT_MISMATCH','Mercantil TEST no confirmó la identidad del tomador consultado.');
  result={id:maqText(data.id),nombre:maqText(data.nombre),apellido:maqText(data.apellido),estado:maqText(data.estado),checkedAt:NOW()};next.holder={id:result.id,nombre:result.nombre,apellido:result.apellido,dni,sexo,created:false};next.holderStatus=result;
 }else if(action==='clientStatus'){
  if(!state.holder?.id)maqFail(409,'QA_CLIENT','Primero completá el alta del tomador de este ensayo.');
  const dni=maqInt(state.holder.dni,'DNI guardado del tomador',1,999999999),sexo=maqString(state.holder.sexo,'sexo registral guardado',/^[MF]$/);
  // Official Postman: Consultar cliente por doc y sexo. Identifiers come only
  // from the holder already confirmed for this encrypted TEST workflow.
  const data=await call('/clientes/v1/personas?'+new URLSearchParams({dni:String(dni),sexo}));
  if(maqText(data?.id)!==maqText(state.holder.id)||Number(data.dni)!==dni||data.sexo!==sexo)maqFail(502,'QA_CLIENT_MISMATCH','La consulta TEST no devolvió la identidad del tomador de este ensayo.');
  result={id:maqText(data.id),nombre:maqText(data.nombre),apellido:maqText(data.apellido),estado:maqText(data.estado),checkedAt:NOW()};next.holderStatus=result;
 }else if(action==='subscribe'){
  if(!state.quote)maqFail(409,'QA_QUOTE','Primero obtené una cotización de TEST.');
  const product=state.quote.resultado.find(x=>x.codigo_producto===input?.codigo_producto&&!x.error);
  if(!product)maqFail(409,'QA_PRODUCT','Elegí una cobertura válida de esta cotización TEST.');
  if(state.subscription)maqFail(409,'QA_ALREADY_SENT','Esta cotización ya tiene una suscripción TEST. Consultá su estado.');
  if(state.holder&&(state.holder.dni!==input?.tomador?.dni||state.holder.sexo!==input?.tomador?.sexo))maqFail(409,'QA_CLIENT_MISMATCH','El tomador no coincide con el creado para este ensayo TEST.');
  if(environment==='production'){
   if(!state.holder?.id)maqFail(409,'QA_CLIENT','Primero vinculá el tomador de este expediente.');
   const holder=await call('/clientes/v1/personas?'+new URLSearchParams({dni:String(state.holder.dni),sexo:state.holder.sexo}));
   if(String(holder?.id)!==String(state.holder.id)||Number(holder.dni)!==state.holder.dni||holder.sexo!==state.holder.sexo)maqFail(409,'QA_CLIENT_MISMATCH','Mercantil no confirmó la identidad del tomador de este expediente.');
   if(holder.estado!=='ACTIVO'||Number(holder.iva?.inscripcion?.id)!==5)maqFail(409,'QA_CLIENT','Este circuito requiere un tomador ACTIVO y consumidor final confirmado por Mercantil.');
  }
  // The documented CONVENIO example requires no bank/card data. No debit is created here.
  const body={codigo_producto:product.codigo_producto,pago:{tipoPago:'CONVENIO'},tomador:{dni:maqInt(input?.tomador?.dni,'DNI',1,999999999),sexo:maqString(input?.tomador?.sexo,'sexo registral',/^[MF]$/)},vehiculo:{dominio:maqString(input?.vehiculo?.dominio,'patente',/^[A-Z0-9]{6,7}$/),chasis:maqString(input?.vehiculo?.chasis,'chasis',/^[A-Z0-9]{8,30}$/),motor:maqString(input?.vehiculo?.motor,'motor',/^[A-Z0-9]{4,30}$/)}};
  const data=await call('/suscripciones/v2/auto/'+encodeURIComponent(state.quote.id),'POST',body);maqBoundAccount(data,account,environment==='production');
  if(!maqText(data?.solicitud)&&!maqText(data?.poliza))maqFail(502,'QA_RESPONSE','Mercantil TEST no confirmó un número de solicitud ni de póliza.');
  result={solicitud:maqText(data.solicitud),poliza:maqText(data.poliza),estado_solicitud:maqText(data.estado_solicitud?.descripcion??data.estado_solicitud),codigo_estado:maqText(data.estado_solicitud?.codigo),fecha_solicitud:maqText(data.fecha_solicitud),fecha_vigencia:maqText(data.fecha_vigencia),issued:!!maqText(data.poliza)&&Number(data.poliza)>0&&data.estado_solicitud?.codigo==='E'};next.subscription=result;
 }else if(action==='requests'){
  const id=state.subscription?.solicitud||state.quote?.id;
  const data=id?await call('/solicitudes/v1/?'+new URLSearchParams({accion:'ASEGURAR',productor:account,q:id})):{items:[]};
  // Only the current QA quote/subscription is exposed, never the whole copied portfolio.
  if(!Array.isArray(data?.items))maqFail(502,'QA_RESPONSE','Mercantil TEST respondió pero no se pudo interpretar el seguimiento de la solicitud.');
  result={solicitud:maqText(id),checkedAt:NOW(),coincidencias:data.items.filter(x=>String(x.referencia??x.solicitud??x.id)===id).map(x=>({solicitud:maqText(x.referencia??x.solicitud??x.id),poliza:maqText(x.poliza),estado:maqText(x.estado?.descripcion??x.estado_solicitud?.descripcion??x.estado??x.estado_solicitud),codigo_estado:maqText(x.estado?.codigo??x.estado_solicitud?.codigo)}))};
  // Mercantil API team confirmed by email on 2026-11-25 that history is not
  // available in TEST. Keep the supported request list; do not call history.
  result.historiaDisponible=false;
  next.requestStatus=result;
  if(environment==='production'&&state.subscription){const match=result.coincidencias.find(x=>x.solicitud===state.subscription.solicitud&&Number(x.poliza)>0&&x.codigo_estado==='E');if(match)next.subscription={...state.subscription,poliza:match.poliza,estado_solicitud:match.estado,codigo_estado:'E',issued:true};}
 }else if(environment==='production'&&['policy','policyDocument'].includes(action)){
  const id=state.subscription?.issued&&state.subscription.poliza;
  if(!/^\d{1,12}$/.test(String(id||'')))maqFail(409,'QA_POLICY','Mercantil debe confirmar primero la póliza emitida.');
  const data=await call('/polizas/v1/'+id+'/0');
  if(String(data?.poliza)!==String(id)||mqaAccount(data.productor?.id)!==account||Number(data.tomador?.dni)!==state.holder?.dni||data.tomador?.sexo!==state.holder?.sexo)maqFail(502,'QA_PAS_MISMATCH','La póliza de Mercantil no coincide con el productor y el tomador del expediente.');
  result={number:String(id),endorsement:0,from:maqText(data.desde).slice(0,10),to:maqText(data.hasta).slice(0,10),risk:maqText(data.bien),coverage:maqText(data.cobertura),amount:data.costo?.premio,currency:maqText(data.costo?.moneda),payment:maqText(data.pago),checkedAt:NOW()};
  if(!/^\d{4}-\d{2}-\d{2}$/.test(result.from)||!/^\d{4}-\d{2}-\d{2}$/.test(result.to)||result.to<result.from||!Number.isFinite(result.amount)||result.amount<0||result.amount>10000000000||!['ARS','USD'].includes(result.currency))maqFail(502,'QA_RESPONSE','Mercantil no devolvió vigencia e importes válidos para registrar la póliza.');
  next.policy=result;
  if(action==='policyDocument'){
   const document=await call('/polizas/v1/'+id+'/0/poliza');let link;try{link=new URL(document?.url);}catch{maqFail(502,'QA_RESPONSE','Mercantil no devolvió el enlace de la póliza.');}
   if(link.protocol!=='https:'||link.username||link.password||!(link.hostname==='mercantilandina.com.ar'||link.hostname.endsWith('.mercantilandina.com.ar')))maqFail(502,'QA_RESPONSE','El documento de Mercantil requiere verificar su dominio antes de abrirlo.');
   result={...result,documentUrl:link.href};
  }
 }else maqFail(400,'QA_ACTION','Elegí una operación de Automotores TEST.');
 return {environment,productionReady:environment==='production',action,result,state:next};
}
export async function mercantilAutoQaApi(req,env,u,id,{json,fail,first,run,audit,body,rate,current}){
 if(u.role!=='producer')fail(403,'PRODUCER_ONLY','Abrí el espacio del productor para ensayar.');
 const row=await first(env,'SELECT * FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=?',id,u.tenant_id,u.id);
 if(!row||row.company_id!=='mercantil')fail(404,'NOT_FOUND','No encontramos Mercantil en este espacio.');
 if(!['GET','POST'].includes(req.method))fail(405,'METHOD','Usá el formulario TEST.');
 const scope=`connection:${u.tenant_id}:${u.id}:mercantil:`,payload=await unseal(env,row.encrypted_payload,scope+row.version),b=req.method==='POST'?await body(req):null;
 const caseId=b?.caseId??new URL(req.url).searchParams.get('case')??'legacy',cases=maqCases(payload),selected=cases.find(c=>c.id===caseId);
 if(!selected)fail(404,'QA_CASE','No encontramos ese ensayo en este acceso.');
 const state=selected.state,storeState=(s,key=caseId)=>key==='legacy'?{...payload,mercantilAutoQa:s}:{...payload,mercantilAutoQaCases:{...(payload.mercantilAutoQaCases||{}),[key]:s}};
 const view=(s,key=caseId,p=payload)=>{const inspection=maqInspectionView(s.inspection);return {environment:'qa',productionReady:false,caseId:key,cases:maqCases(p).map(c=>({id:c.id,label:c.label,quoteId:c.state.quote?.id||null,unresolved:!!c.state.unresolved})),quote:s.quote||null,inspection,inspectionEvidence:s.inspectionEvidence?{...s.inspectionEvidence,recordedInspectionId:s.inspectionEvidence.inspectionId,inspectionId:inspection?.inspectionId||s.inspectionEvidence.inspectionId}:null,inspectionRequired:maqNeedsInspection(s),subscription:s.subscription||null,requestStatus:s.requestStatus?{solicitud:s.requestStatus.solicitud,checkedAt:s.requestStatus.checkedAt,coincidencias:s.requestStatus.coincidencias,historiaDisponible:false}:null,holder:s.holder?{id:s.holder.id,nombre:s.holder.nombre,apellido:s.holder.apellido,created:s.holder.created!==false}:null,holderStatus:s.holderStatus||null,activities:s.activities||null,vehicles:s.vehicles||null,schemes:s.schemes||null,operation:s.operation||null,unresolved:s.unresolved||null,lastError:s.lastError||null};};
 if(req.method==='GET')return json({connectionVersion:row.version,...view(state)});
 if(b?.authorized!==true||b?.environment!=='qa'||!row.authorized||row.status!=='qa_auth_verified')fail(400,'QA_AUTH','Confirmá el ensayo TEST con un acceso QA ya validado.');
 if(b.expectedVersion!==row.version)fail(409,'VERSION','La configuración cambió. Volvé a abrir la ficha.');
 if(!['vehicles','localities','schemes','quote','activities','inspection','reconcileInspection','client','existingClient','clientStatus','subscribe','requests','newCase'].includes(b.action))fail(400,'QA_ACTION','Elegí una operación de Automotores TEST.');
 if(state.account&&state.account!==mqaAccount(payload.pasCode))fail(409,'QA_ACCOUNT','El productor cambió desde el ensayo anterior. Requiere una nueva revisión.');
 const unresolved=state.unresolved||(state.operation?.status==='pending'||state.operation?.status==='uncertain'?state.operation:null);
 if(unresolved&&['quote','inspection','client','existingClient','subscribe'].includes(b.action))fail(409,'QA_UNCERTAIN','Hay una operación sin resultado confirmado. Revisá el estado en Mercantil antes de repetirla.');
 if(b.action==='inspection'&&cases.some(c=>c.id!==caseId&&c.state.unresolved?.action==='inspection'))fail(409,'QA_UNCERTAIN','Hay otra autoinspección sin respuesta confirmada. Mercantil debe revisarla antes de generar otra.');
 await rate(env,'mercantil-auto-qa:'+u.id,30,15*60*1000);
 const active=await current(req,env);if(active.id!==u.id||active.tenant_id!==u.tenant_id||active.role!=='producer')fail(403,'PRODUCER_ONLY','Los permisos cambiaron antes del ensayo.');
 if(b.action==='newCase'){
  if(cases.length>=10)fail(409,'QA_CASE_LIMIT','Este acceso ya tiene diez ensayos guardados.');
  if(cases.some(c=>c.state.operation?.status==='pending'))fail(409,'QA_BUSY','Esperá que termine la operación en curso antes de preparar otro ensayo.');
  if(cases.some(c=>{const pending=c.state.unresolved||(c.state.operation?.status==='uncertain'?c.state.operation:null);return pending&&pending.action!=='inspection';}))fail(409,'QA_UNCERTAIN','Hay un alta sin resultado confirmado. Mercantil debe revisarla antes de preparar otro ensayo.');
  const label=b.input?.label||'Ensayo TEST '+(cases.length+1);
  if(typeof label!=='string'||!/^[\p{L}\p{N} .·()_-]{1,80}$/u.test(label))fail(400,'QA_CASE','Usá un nombre breve para el ensayo.');
  const key=opaque(12),fresh={label,createdAt:NOW(),account:mqaAccount(payload.pasCode),...(state.vehicles?{vehicles:state.vehicles}:{}),...(state.schemes?{schemes:state.schemes}:{}),...(state.activities?{activities:state.activities}:{})};
  // Preserve the original case and all unresolved operations unchanged. Only
  // catalogs are reused; every new case must obtain its own quote reference.
  const nextPayload=storeState(fresh,key),encrypted=await seal(env,nextPayload,scope+(row.version+1)),guard=companySessionGuard(active);
  const saved=await run(env,'UPDATE pilot_connections SET encrypted_payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+guard.sql,encrypted,NOW(),id,u.tenant_id,u.id,row.version,...guard.values);
  if(saved.meta.changes!==1)fail(409,'VERSION','Otro proceso cambió el acceso. No se creó el ensayo.');
  await audit(env,u,'connection.mercantil_auto_qa_newCase',id);
  return json({connectionVersion:row.version+1,...view(fresh,key,nextPayload)});
 }
 const credentials=mercantilQaCredentials({apiUsername:companyAccessState(payload).api.username,apiPassword:companyAccessState(payload).api.password,subscriptionKey:companyAccessState(payload).api.subscriptionKey});
 const guard=companySessionGuard(active),operation={id:opaque(12),action:b.action,status:'pending',startedAt:NOW()},reserved={...state,inspectionRequired:maqNeedsInspection(state),operation,lastError:null,...(unresolved?{unresolved}:{})};
 const encrypted=await seal(env,storeState(reserved),scope+(row.version+1));
 const claimed=await run(env,'UPDATE pilot_connections SET encrypted_payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+guard.sql,encrypted,NOW(),id,u.tenant_id,u.id,row.version,...guard.values);
 if(claimed.meta.changes!==1)fail(409,'VERSION','Otro proceso cambió el acceso. No se envió la operación.');
 let result,error;
 try{result=await mercantilAutoQaOperation(credentials,payload.pasCode,b.action,b.input,reserved);if(b.action==='quote'&&cases.some(c=>c.id!==caseId&&c.state.quote?.id===result.state.quote?.id)){result=null;maqFail(502,'QA_OUTCOME_UNKNOWN','Mercantil devolvió una referencia ya utilizada en otro ensayo. Debe revisarse antes de avanzar.');}}catch(e){error=e instanceof MercantilQaError?e:new MercantilQaError(502,'QA_OUTCOME_UNKNOWN','El resultado TEST requiere revisión antes de repetir la operación.');if(['quote','inspection','client','subscribe'].includes(b.action)&&['QA_RESPONSE','QA_PAS_MISMATCH'].includes(error.code))error=new MercantilQaError(502,'QA_OUTCOME_UNKNOWN',error.message+' Revisá el estado antes de repetir el alta.');}
 const finalState=result?.state||reserved;finalState.operation={...operation,status:error?(error.code==='QA_OUTCOME_UNKNOWN'?'uncertain':'rejected'):'completed',finishedAt:NOW()};
 if(error?.code==='QA_OUTCOME_UNKNOWN'&&['quote','inspection','client','subscribe'].includes(b.action))finalState.unresolved=finalState.operation;
 if(error)finalState.lastError={code:error.code,message:error.message};
 const live=await current(req,env);if(live.id!==u.id||live.tenant_id!==u.tenant_id||live.role!=='producer')fail(403,'PRODUCER_ONLY','La sesión cambió durante el ensayo.');
 const finalPayload=storeState(finalState),finalEncrypted=await seal(env,finalPayload,scope+(row.version+2)),finalGuard=companySessionGuard(live);
 const saved=await run(env,'UPDATE pilot_connections SET encrypted_payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+finalGuard.sql,finalEncrypted,NOW(),id,u.tenant_id,u.id,row.version+1,...finalGuard.values);
 if(saved.meta.changes!==1)fail(409,'QA_UNCERTAIN','El resultado no pudo guardarse porque cambió el acceso. Revisá Mercantil antes de repetir el alta.');
 await audit(env,u,'connection.mercantil_auto_qa_'+b.action+(error?'_rejected':''),id);
 return json({connectionVersion:row.version+2,...view(finalState,caseId,finalPayload),...(result?{action:b.action,result:result.result}:{error:error.code,message:error.message})},error?error.status:200);
}
