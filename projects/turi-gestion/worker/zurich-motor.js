import {opaque,seal,unseal,NOW,digest} from './security.js';
import {companySessionGuard} from './company-setup.js';
import {requireUnarchived} from './record-archive.js';

const ZM_URLS={test:'https://serviciostest.zurich.com.ar/preprod/wsintegracioncanales/servicioscanales.asmx',production:'https://www.servicioszurich.com.ar/ws/servicioscanales.asmx'};
const ZM_NS='http://www.servicioszurich.com.ar/',ZM_TYPES='https://www.servicioszurich.com.ar/';
const zmText=(v,n=300)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):'';
const zmInt=(v,a=1,b=999999999)=>/^\d{1,12}$/.test(String(v??''))&&Number.isSafeInteger(Number(v))&&Number(v)>=a&&Number(v)<=b?Number(v):null;
const zmDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const zmToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export class ZurichMotorError extends Error{constructor(code,message,status=422,providerStatus){super(message);this.code=code;this.status=status;this.providerStatus=providerStatus;}}
const zmCheck=(v,code,msg)=>{if(!v)throw new ZurichMotorError(code,msg);};
const zmXML=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const zmTag=(k,v)=>'<'+k+'>'+zmXML(v)+'</'+k+'>';
const zmTags=o=>Object.entries(o).map(([k,v])=>zmTag(k,v)).join('');
export function zurichMotorCredentials(v){
 const keys=['aecUser','aecPassword','picUser','picPassword'];zmCheck(v&&keys.every(k=>typeof v[k]==='string'&&v[k].length>0&&v[k].length<513&&!/[\x00-\x1f]/.test(v[k])),'ZURICH_ACCESS','Completá los dos pares de acceso AEC y PIC de Zurich.');
 return Object.fromEntries(keys.map(k=>[k,k.endsWith('User')?v[k].trim():v[k]]));
}
export function zurichMotorParameters(input){
 zmCheck(input&&input.schema==='turi-zurich-motor-v1'&&zmInt(input.familyId)&&zmInt(input.societyId)&&typeof input.sourceName==='string'&&input.sourceName.length<=200&&zmDay(input.reviewedOn),'ZURICH_PARAMETERS','El archivo debe contener los parámetros de Automotores habilitados por Zurich para esta sociedad.');
 zmCheck(Array.isArray(input.plans)&&input.plans.length>0&&input.plans.length<=2&&Array.isArray(input.localities)&&input.localities.length>0&&input.localities.length<=35000,'ZURICH_PARAMETERS','Revisá los planes y las localidades del archivo de parámetros.');
 const plans=input.plans.map(p=>{zmCheck([971,2084].includes(Number(p.id))&&zmInt(p.segment)&&p.product==='9'&&p.policyType==='M'&&p.clause==='N'&&p.payment==='5'&&p.paymentPlan==='91'&&Number.isFinite(p.commissionMin)&&Number.isFinite(p.commissionMax)&&p.commissionMin>=0&&p.commissionMax<=30&&p.commissionMin<=p.commissionMax&&Array.isArray(p.packages)&&p.packages.length<=80,'ZURICH_PARAMETERS','Sólo se admiten los planes 971/2084 con sus condiciones mensuales de Estado de Cuenta confirmadas por Zurich.');return {...p,id:String(p.id),label:zmText(p.label,180),packages:p.packages.map(x=>{zmCheck(zmInt(x.id)&&typeof x.label==='string','ZURICH_PARAMETERS','Paquete de Zurich incompleto.');return {id:String(x.id),label:zmText(x.label,180)};})};});
 zmCheck(new Set(plans.map(p=>p.id)).size===plans.length,'ZURICH_PARAMETERS','Hay planes repetidos.');
 const localities=input.localities.map(l=>{zmCheck(zmInt(l.id)&&zmInt(l.province,1,25)&&/^\d{4}$/.test(l.postal)&&typeof l.label==='string'&&l.label.length<=200,'ZURICH_PARAMETERS','Hay localidades incompletas en los parámetros.');return {id:String(l.id),province:String(l.province),postal:l.postal,key:String(l.province)+':'+String(l.id)+':'+l.postal,label:zmText(l.label,200)};});
 zmCheck(new Set(localities.map(l=>l.key)).size===localities.length,'ZURICH_PARAMETERS','Hay localidades repetidas.');
 return {schema:input.schema,familyId:String(input.familyId),societyId:String(input.societyId),sourceName:input.sourceName,reviewedOn:input.reviewedOn,plans,localities};
}
const zmHash=p=>digest(JSON.stringify([p.credentials,p.familyId,p.societyId,p.parameters?.sha256]));
export function zurichMotorView(payload={}){
 const p=payload.zurichMotor||{},configured=!!(p.credentials?.aecUser&&p.credentials?.aecPassword&&p.credentials?.picUser&&p.credentials?.picPassword&&p.parameters?.key&&p.familyId&&p.societyId),hash=configured?zmHash(p):'';
 const verified=env=>!!(configured&&p.verification?.[env]?.credentialHash===hash&&p.verification[env].verifiedAt>0&&p.verification[env].societyId===p.societyId);
 return {configured,societyId:p.societyId||'',familyId:p.familyId||'',productionVerified:verified('production'),testVerified:verified('test'),verifiedAt:verified('production')?p.verification.production.verifiedAt:null,sourceName:configured?p.parameters.sourceName:'',reviewedOn:configured?p.parameters.reviewedOn:'',quoteEnabled:verified('production'),issuanceEnabled:false,issuanceReason:'Emisión pendiente de ensayo controlado en TEST. No se habilitan emisiones reales desde este acceso.',portfolioAvailable:false,paymentsAvailable:false};
}
const zmParamAAD=(u,key)=>'zurich-parameters:'+u.tenant_id+':'+u.id+':'+key;
export async function zurichMotorLoadParameters(env,u,p){
 const ref=p.parameters,prefix='zurich-parameters/'+u.tenant_id+'/'+u.id+'/';zmCheck(ref?.key?.startsWith(prefix),'ZURICH_PARAMETERS','Cargá los parámetros de tu propia sociedad de Zurich.');
 const obj=await env.BUCKET?.get(ref.key);zmCheck(obj&&obj.size<=5*1024*1024,'ZURICH_PARAMETERS','No pudimos recuperar tus parámetros privados de Zurich.');
 const cipher=new TextDecoder().decode(await obj.arrayBuffer()),data=await unseal(env,cipher,zmParamAAD(u,ref.key));zmCheck(digest(JSON.stringify(data))===ref.sha256,'ZURICH_PARAMETERS','Los parámetros requieren una nueva carga verificada.');
 const clean=zurichMotorParameters(data);zmCheck(clean.familyId===p.familyId&&clean.societyId===p.societyId,'ZURICH_SCOPE','La sociedad de los parámetros no coincide con este acceso.');return clean;
}
// Bounded XML subset: no DTDs, external entities, execution or provider-controlled URLs.
export function zurichMotorParseXML(xml){
 zmCheck(typeof xml==='string'&&xml.length<=2*1024*1024&&!/<!DOCTYPE|<!ENTITY/i.test(xml),'ZURICH_RESPONSE','Zurich devolvió un XML no admitido.');
 const decode=s=>s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,e)=>{if(e[0]==='#'){const n=e[1]?.toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));zmCheck(n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff),'ZURICH_RESPONSE','Carácter XML inválido.');return String.fromCodePoint(n);}return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[e];});
 const root={name:'#root',children:[],text:''},stack=[root];let nodes=0,index=0;const tokens=xml.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[^>]+>|[^<]+/g);
 for(const m of tokens){zmCheck(m.index===index,'ZURICH_RESPONSE','XML incompleto.');index=m.index+m[0].length;const t=m[0];if(t.startsWith('<?')||t.startsWith('<!--'))continue;if(t.startsWith('<![CDATA[')){stack.at(-1).text+=t.slice(9,-3);continue;}if(t.startsWith('</')){const k=t.match(/^<\/([A-Za-z_][\w.:-]*)\s*>$/)?.[1];zmCheck(stack.length>1&&stack.at(-1).raw===k,'ZURICH_RESPONSE','Estructura XML inválida.');stack.pop();}else if(t[0]==='<'){const match=t.match(/^<([A-Za-z_][\w.:-]*)(?:\s+[^<>]*?)?\/?>$/);zmCheck(match&&++nodes<=60000&&stack.length<50,'ZURICH_RESPONSE','Estructura XML inválida o excesiva.');const n={raw:match[1],name:match[1].split(':').at(-1),children:[],text:'',nil:/\b(?:\w+:)?nil\s*=\s*["']true["']/.test(t)};stack.at(-1).children.push(n);if(!t.endsWith('/>'))stack.push(n);}else{zmCheck(!/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(t),'ZURICH_RESPONSE','Entidad XML no admitida.');stack.at(-1).text+=decode(t);}}
 zmCheck(index===xml.length&&stack.length===1&&root.children.length===1,'ZURICH_RESPONSE','XML incompleto.');return root.children[0];
}
const zmOne=(n,k)=>{const rows=n?.children?.filter(x=>x.name===k)||[];zmCheck(rows.length<=1,'ZURICH_RESPONSE','Campo XML duplicado.');return rows[0];};
const zmValue=(n,k)=>{const v=zmOne(n,k);return v&&!v.nil?v.text.trim():'';};
const zmRows=(n,k,item)=>zmOne(n,k)?.children.filter(x=>x.name===item)||[];
const zmCents=v=>{if(!/^\d{1,11}(?:\.\d{1,6})?$/.test(v))return null;const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)?n:null;};
export function zurichMotorInput(params,input){
 const plan=params.plans.find(x=>x.id===String(input.plan)),l=params.localities.find(x=>x.key===String(input.locality)),year=zmInt(input.year,1980,new Date().getFullYear()),commission=Number(input.commission);
 zmCheck(plan&&l&&l.postal===input.postal&&zmInt(input.infoauto)&&year&&zmDay(input.birth)&&input.birth>= '1900-01-01'&&input.birth<=zmToday()&&input.commission!==''&&Number.isFinite(commission)&&commission>=plan.commissionMin&&commission<=plan.commissionMax,'ZURICH_INPUT','Completá plan, localidad, código InfoAuto, año, nacimiento real del asegurado y comisión dentro del rango habilitado.');
 return {plan,l,year,commission,birth:input.birth,infoauto:String(input.infoauto),postal:input.postal};
}
export function zurichMotorEnvelope(credentials,params,input,transaction){
 const c=zurichMotorCredentials(credentials),v=zurichMotorInput(params,input),today=zmToday(),end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+31);
 const order={OrdenID:1,IDRiesgo:'9',FamiliaID:params.familyId,SociedadID:params.societyId,PlanID:v.plan.id,IDTipoPoliza:'M',IDTipoPersona:'P',IDCondicionIVA:'1',EsRenovacion:false,Comision:v.commission,BonificacionComercial:0,BonificacionViacobro:0,FechaVigenciaDesde:today+'T00:00:00',FechaVigenciaHasta:end.toISOString().slice(0,10)+'T00:00:00',IDViaCobro:'5',IDPlanPago:'91',IDProducto:v.plan.product,IDSegmento:v.plan.segment,IDProvincia:v.l.province,CantItem:1,AdmiteExcepciones:false,IDBeneficio:0};
 const item={ItemID:1,OrdenID:1,IDLocalidad:v.l.id,CodigoPostal:v.l.postal,AsistenciaID:'N',PaqueteID:-1,AniosSinSiniestro:0,FechaNacAsegurado:v.birth+'T00:00:00',CodigoInfoauto:v.infoauto,MesAnioFacturacion:today+'T00:00:00',Es0km:false,Anio:v.year,IDClausula:v.plan.clause,IDRastreoVehicular:'0',IDUso:'1',PerteneceDesglose:true};
 const auth={pUsuario:c.picUser,pPassword:c.picPassword,pUsuarioAec:c.aecUser,pPasswordAec:c.aecPassword,pIdTransaccionExterno:transaction};
 return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><CotizarAutomovilStruct xmlns="'+ZM_NS+'">'+zmTags(auth)+'<cotizacionIn><Orden xmlns="'+ZM_TYPES+'">'+zmTags(order)+'<Items><DocCanalINCotizacionMotorItem>'+zmTags(item)+'<Detalles/></DocCanalINCotizacionMotorItem></Items></Orden></cotizacionIn></CotizarAutomovilStruct></soap:Body></soap:Envelope>';
}
export function zurichMotorNormalize(xml,params,input,environment,transaction,credentials){
 const cleanMessage=text=>{let s=zmText(text,700);for(const v of Object.values(credentials||{}))if(v)s=s.split(v).join('[resguardado]');return s;};
 const root=zurichMotorParseXML(xml);zmCheck(root.name==='Envelope','ZURICH_RESPONSE','Respuesta SOAP no reconocida.');const body=zmOne(root,'Body'),fault=zmOne(body,'Fault');zmCheck(!fault,'ZURICH_PROVIDER','Zurich no pudo procesar la consulta SOAP. Revisá el acceso y los parámetros.');
 const response=zmOne(body,'CotizarAutomovilStructResponse'),result=zmOne(response,'CotizarAutomovilStructResult'),state=zmValue(result,'estado'),message=cleanMessage(zmValue(result,'mensajeResultado'));
 if(/autenticaci[oó]n/i.test(message))throw new ZurichMotorError('ZURICH_AUTH','Zurich rechazó los accesos AEC/PIC de '+(environment==='test'?'TEST':'producción')+'. Solicitá su revisión al equipo de Canales.');
 zmCheck(state,'ZURICH_RESPONSE','Zurich devolvió una respuesta sin estado.');zmCheck(state==='OK','ZURICH_REJECTED','Zurich informó: '+(message||'consulta no aceptada.'));
 const data=zmOne(result,'datosResultado'),reply=zmOne(data,'RespuestaCanal'),o=zmOne(data,'Orden'),v=zurichMotorInput(params,input);
 zmCheck(zmValue(reply,'Codigo')==='1'&&o,'ZURICH_REJECTED','Zurich no confirmó una cotización correcta.');
 for(const [k,value]of Object.entries({SociedadID:params.societyId,FamiliaID:params.familyId,PlanID:v.plan.id,IDRiesgo:'9',IDTipoPoliza:'M',IDMoneda:'0',IDViaCobro:'5'}))zmCheck(zmValue(o,k)===value,'ZURICH_SCOPE','La respuesta de Zurich no corresponde a la sociedad, plan o condición consultada.');
 const items=zmRows(o,'Items','DocCanalOUTCotizacionMotorItem'),rows=zmRows(o,'Desglose','DocCanalOUTCotizacionMotorDesglose');
 zmCheck(items.length>0&&items.length<=100&&rows.length<=80,'ZURICH_RESPONSE','Desglose de Zurich no interpretable.');
 for(const item of items)for(const [k,value]of Object.entries({CodigoInfoauto:v.infoauto,Anio:String(v.year),IDLocalidad:v.l.id,IDProvincia:v.l.province,CodigoPostal:v.l.postal,IDUso:'1'}))zmCheck(zmValue(item,k)===value,'ZURICH_SCOPE','El vehículo o la guarda devueltos por Zurich no coinciden con el pedido.');
 const from=zmValue(o,'FechaVigenciaDesde').slice(0,10),to=zmValue(o,'FechaVigenciaHasta').slice(0,10);zmCheck(zmDay(from)&&zmDay(to)&&to>from,'ZURICH_RESPONSE','Vigencia de Zurich inválida.');
 const offers=rows.map(row=>{
  const id=zmValue(row,'PaqueteID'),item=items.find(x=>zmValue(x,'PaqueteID')===id),cost=zmCents(zmValue(row,'Premio')),annual=zmCents(zmValue(row,'PremioAnual'));
  zmCheck(item&&zmInt(id)&&v.plan.packages.some(x=>x.id===id)&&cost>0&&annual>0,'ZURICH_RESPONSE','Hay un paquete o importe de Zurich que requiere revisión.');
  const coverages=zmRows(item,'Cobertura','DocCanalOUTCotizacionMotorItemCobertura').map(c=>({code:zmValue(c,'IDCobertura'),name:zmText(zmValue(c,'NombreCobertura')),insuredCents:zmCents(zmValue(c,'SA'))}));
  return {id,coverage:zmText(zmValue(row,'DescripcionLarga'))||v.plan.packages.find(x=>x.id===id).label,amountCents:cost,amountLabel:'Premio de la vigencia',annualCents:annual,premiumCents:zmCents(zmValue(row,'PrimaVigencia')),insuredCents:zmCents(zmValue(item,'ValorVehiculo')),deductible:zmText(zmValue(row,'Franquicia')),periodMonths:1,periodDays:Number(zmValue(o,'CantidadDias'))||null,installments:null,extras:[zmText(zmValue(row,'Comentarios'),1200)],coverages,requiresUnderwriting:zmValue(row,'Suscripcion')==='true'||zmOne(row,'PaqueteExcepcion')?.children.length>0};
 });
 zmCheck(new Set(offers.map(x=>x.id)).size===offers.length,'ZURICH_RESPONSE','Zurich devolvió paquetes repetidos.');
 return {status:offers.length?'quoted':'no_offer',sourceType:'insurer_api',company:'Zurich',environment,reference:transaction,referenceType:'turi_request',queriedAt:NOW(),vehicle:'InfoAuto '+v.infoauto+' · '+v.year,locality:v.l.label+' · '+v.l.postal,offers,terms:{periodMonths:1,periodDays:Number(zmValue(o,'CantidadDias'))||null,start:from,end:to,installments:null,payment:'Estado de Cuenta · plan mensual '+zmValue(o,'IDPlanPago'),commission:Number(zmValue(o,'Comision')),discount:Number(zmValue(o,'BonificacionComercial')),planId:v.plan.id},expiresAt:null,notice:'Cotización sin número de presupuesto persistido: referencia de consulta Turi. Prima, premio de vigencia y premio anual son conceptos distintos. La emisión y la cobertura requieren aceptación de Zurich.'};
}
export async function zurichMotorQuote(credentials,params,input,environment,transaction,options={}){
 zmCheck(Object.hasOwn(ZM_URLS,environment),'ZURICH_ENVIRONMENT','Elegí TEST o producción.');const body=zurichMotorEnvelope(credentials,params,input,transaction),abort=new AbortController(),timer=setTimeout(()=>abort.abort(),options.timeoutMs||25000);
 try{
  let r;try{r=await(options.fetchImpl||fetch)(ZM_URLS[environment],{method:'POST',redirect:'manual',signal:abort.signal,headers:{'Content-Type':'text/xml; charset=utf-8',SOAPAction:'"'+ZM_NS+'CotizarAutomovilStruct"'},body});}catch{throw new ZurichMotorError('ZURICH_UNAVAILABLE','Zurich no confirmó respuesta. No repitas el intento hasta revisar su estado.',503);}
  if(r.status!==200)throw new ZurichMotorError('ZURICH_HTTP','El servicio de Zurich respondió HTTP '+r.status+'.',502,r.status);
  const reader=r.body?.getReader();zmCheck(reader,'ZURICH_RESPONSE','Zurich devolvió una respuesta vacía.');let total=0,chunks=[];while(true){const{done,value}=await reader.read();if(done)break;total+=value.length;if(total>2*1024*1024){await reader.cancel();throw new ZurichMotorError('ZURICH_RESPONSE','La respuesta de Zurich supera el tamaño permitido.');}chunks.push(value);}const bytes=new Uint8Array(total);let offset=0;for(const b of chunks){bytes.set(b,offset);offset+=b.length;}
  return zurichMotorNormalize(new TextDecoder().decode(bytes),params,input,environment,transaction,credentials);
 }finally{clearTimeout(timer);}
}
async function zmConnection(env,u,H){
 const row=await H.first(env,"SELECT * FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id='zurich'",u.tenant_id,u.id);return {row,payload:row?await unseal(env,row.encrypted_payload,'connection:'+u.tenant_id+':'+u.id+':zurich:'+row.version):{}};
}
async function zmSave(req,env,u,H,row,payload,action){
 const active=await H.current(req,env);zmCheck(active.id===u.id&&active.role==='producer'&&active.tenant_id===u.tenant_id,'ZURICH_SESSION','La sesión cambió.',403);
 const guard=companySessionGuard(active),id=row?.id||opaque(16),version=(row?.version||0)+1,stamp=NOW(),cipher=await seal(env,payload,'connection:'+u.tenant_id+':'+u.id+':zurich:'+version),view=zurichMotorView(payload),status=view.productionVerified?'production_verified':'credentials_saved';let result;
 if(row)result=await H.run(env,'UPDATE pilot_connections SET encrypted_payload=?,version=?,method=?,status=?,authorized=1,updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND '+guard.sql,cipher,version,'zurich_motor',status,stamp,id,u.tenant_id,u.id,row.version,...guard.values);
 else result=await H.run(env,"INSERT INTO pilot_connections(id,tenant_id,producer_id,company_id,method,encrypted_payload,status,version,authorized,created_at,updated_at) SELECT ?,?,?,'zurich','zurich_motor',?,?,?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id='zurich') AND (SELECT count(*) FROM pilot_connections WHERE tenant_id=? AND producer_id=?)<15 AND "+guard.sql,id,u.tenant_id,u.id,cipher,status,version,stamp,stamp,u.tenant_id,u.id,u.tenant_id,u.id,...guard.values);
 if(result.meta.changes!==1)H.fail(409,'VERSION','La conexión o la sesión cambió. No guardamos esta versión.');await H.audit(env,u,action,id);return {id,version,zurichMotor:view};
}
export async function zurichMotorSetupApi(req,env,u,H){
 if(u.role!=='producer')H.fail(403,'PRODUCER_ONLY','Abrí el espacio del Productor titular para configurar Zurich.');
 const {row,payload}=await zmConnection(env,u,H);if(req.method==='GET'){
  const view=zurichMotorView(payload);let storage={parametersStored:false};
  if(view.configured)try{const parameters=await zurichMotorLoadParameters(env,u,payload.zurichMotor);storage={parametersStored:true,localityCount:parameters.localities.length,planIds:parameters.plans.map(p=>p.id)};}catch{storage={parametersStored:false,parametersError:'Los parámetros están referenciados, pero no pudimos comprobar su lectura. No hace falta seleccionar un archivo para verificar el acceso; revisá este aviso.'};}
  return H.json({id:row?.id||null,version:row?.version||0,zurichMotor:{...view,...storage}});
 }
 if(req.method!=='POST')H.fail(405,'METHOD','Usá la ficha de Zurich.');
 const b=await H.body(req,4*1024*1024);if(b?.authorized!==true||!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion!==(row?.version||0))H.fail(409,'AUTHORIZATION_OR_VERSION','Confirmá la autorización y actualizá la ficha de Zurich.');
 if(Object.keys(b).some(k=>!['authorized','expectedVersion','credentials','parameters','action','environment'].includes(k)))H.fail(400,'INPUT','Usá los controles de Zurich.');
 await H.rate(env,'zurich-setup:'+u.id,15,60000);
 try{
  if(b.action==='configure'){
   const previous=payload.zurichMotor||{};let credentials=previous.credentials,parameters=previous.parameters,familyId=previous.familyId,societyId=previous.societyId;
   if(b.credentials){const next={...credentials};for(const [user,pwd]of [['aecUser','aecPassword'],['picUser','picPassword']]){if(b.credentials[user]||b.credentials[pwd]){zmCheck(b.credentials[user]&&b.credentials[pwd],'ZURICH_ACCESS','Para reemplazar un acceso, completá usuario y contraseña juntos.');next[user]=b.credentials[user];next[pwd]=b.credentials[pwd];}}credentials=zurichMotorCredentials(next);}
   else credentials=zurichMotorCredentials(credentials);
   if(b.parameters){const clean=zurichMotorParameters(b.parameters);zmCheck(env.BUCKET,'ZURICH_STORAGE','El almacenamiento privado no está disponible.');const key='zurich-parameters/'+u.tenant_id+'/'+u.id+'/'+opaque(16),cipher=await seal(env,clean,zmParamAAD(u,key));await env.BUCKET.put(key,new TextEncoder().encode(cipher));parameters={key,sha256:digest(JSON.stringify(clean)),sourceName:clean.sourceName,reviewedOn:clean.reviewedOn};familyId=clean.familyId;societyId=clean.societyId;}
   zmCheck(parameters&&familyId&&societyId,'ZURICH_PARAMETERS','Cargá el archivo de parámetros de Zurich preparado para Turi.');const next={credentials,parameters,familyId,societyId,verification:previous.verification||{}};if(zmHash(next)!==zmHash(previous))next.verification={};
   return H.json({...await zmSave(req,env,u,H,row,{...payload,pasCode:payload.pasCode||societyId,zurichMotor:next},'connection.zurich_configured'),message:'Accesos y parámetros guardados cifrados para este Productor.'});
  }
  if(b.action==='verify'){
   zmCheck(row&&row.authorized&&Object.hasOwn(ZM_URLS,b.environment),'ZURICH_ACCESS','Guardá primero el acceso y elegí el ambiente.');const p=payload.zurichMotor,params=await zurichMotorLoadParameters(env,u,p);
   const location=params.localities.find(x=>x.id==='2023'&&x.postal==='5153');zmCheck(location,'ZURICH_PARAMETERS','Falta la localidad del ejemplo documental de Zurich para verificar este acceso.');
   const input={plan:params.plans[0].id,infoauto:'120344',year:2010,locality:location.key,postal:location.postal,birth:'1990-01-01',commission:String(params.plans[0].commissionMin<=15&&params.plans[0].commissionMax>=15?15:params.plans[0].commissionMin)},transaction='TURI-VERIFY-'+opaque(12);
   const result=await zurichMotorQuote(p.credentials,params,input,b.environment,transaction),next={...p,verification:{...p.verification,[b.environment]:{verifiedAt:NOW(),credentialHash:zmHash(p),societyId:p.societyId}}};
   return H.json({...await zmSave(req,env,u,H,row,{...payload,zurichMotor:next},'connection.zurich_'+b.environment+'_verified'),alternatives:result.offers.length,message:'Zurich confirmó la sociedad y devolvió '+result.offers.length+' alternativas para el ejemplo documental, sin emitir pólizas.'});
  }
  H.fail(400,'ZURICH_ACTION','Elegí guardar o verificar el acceso de Zurich.');
 }catch(e){if(e instanceof ZurichMotorError)H.fail(e.status,e.code,e.message);throw e;}
}
export const ZURICH_DRAFT_KEYS=['zPlan','zLocality','zInfoauto','zBirth','zCommission'];
export async function zurichMotorComparisonApi(req,env,u,path,H){
 const {json,fail,first,run,body,current,audit}=H;if(u.role!=='producer')fail(403,'PRODUCER_ONLY','Abrí el espacio del Productor titular.');const match=path.match(/^\/multiquote\/zurich\/([A-Za-z0-9_-]{10,80})$/);if(req.method!=='POST'||!match)fail(404,'NOT_FOUND','Consulta no disponible.');
 const row=await first(env,'SELECT * FROM work_quote_intakes WHERE id=? AND tenant_id=? AND owner_id=?',match[1],u.tenant_id,u.id);if(!row)fail(404,'NOT_FOUND','No encontramos el pedido.');await requireUnarchived(env,row,'quoteIntakes',fail);
 const p=await unseal(env,row.payload,'mq:'+row.tenant_id+':'+row.owner_id+':'+row.id),b=await body(req,16384),s=p.comparison||{};
 if(!['catalogs','save','quote'].includes(b.action)||!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion!==row.version||Object.keys(b).some(k=>!['action','expectedVersion','draft','confirmed'].includes(k)))fail(409,'VERSION','Actualizá el pedido y usá sus controles de Zurich.');
 if(s.operation?.status==='pending'||Object.values(s.results||{}).some(x=>x.status==='unknown'))fail(409,'QUOTE_PENDING','Hay una consulta pendiente o sin confirmar. Conservamos el intento; no lo repitas.');
 if(s.results?.zurich?.status==='quoted')fail(409,'QUOTE_EXISTS','La cotización de Zurich se conserva. Editá y guardá el pedido para iniciar otra comparación.');
 const c=await zmConnection(env,u,H),view=zurichMotorView(c.payload);if(!view.productionVerified||!c.row.authorized)fail(422,'ZURICH_NOT_CONNECTED','Zurich requiere accesos y parámetros propios de este Productor, verificados en producción.');
 const risk=p.risk||{},details=p.details||{};if(!risk.brand||!risk.model||!risk.year||!/^\d{4}$/.test(risk.postalCode||''))fail(400,'RISK','Guardá marca, modelo, año y código postal del auto.');
 const draft={...(s.draft||{})};for(const key of ZURICH_DRAFT_KEYS){const v=b.draft?.[key]??draft[key]??'';if(typeof v!=='string'||v.length>100)fail(400,'FIELD','Revisá las condiciones de Zurich.');draft[key]=v;}
 if(b.action==='quote'&&(b.confirmed!==true||risk.usage!=='particular'||details.gnc!=='no'||details.ivaCondition!=='CF'))fail(400,'ZURICH_CONFIRM','Confirmá el mismo vehículo y guarda, persona física titular, consumidor final, uso particular, sin GNC, rastreador ni accesorios.');
 if(b.action!=='catalogs'&&s.zurich?.connectionVersion!==c.row.version)fail(409,'ACCESS_CHANGED','El acceso de Zurich cambió. Recuperá nuevamente sus parámetros.');
 await H.rate(env,'zurich-quote:'+u.id,15,60000);const active=await current(req,env),guard=companySessionGuard(active);if(active.id!==u.id||active.role!=='producer'||active.tenant_id!==u.tenant_id)fail(403,'PRODUCER_ONLY','La sesión cambió.');
 const transaction='TURI-'+opaque(16),operation={id:transaction,status:'pending',action:'zurich-'+b.action,startedAt:NOW(),actorId:u.delegation?.actorId||u.id},next={...s,draft,results:{...(s.results||{})},errors:{...(s.errors||{})}};delete next.errors.zurich;
 const aad='mq:'+row.tenant_id+':'+row.owner_id+':'+row.id,cipher=await seal(env,{...p,comparison:{...next,operation}},aad);
 const claimed=await run(env,'UPDATE work_quote_intakes SET payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND '+guard.sql+' AND EXISTS(SELECT 1 FROM pilot_connections WHERE id=? AND version=? AND authorized=1)',cipher,NOW(),row.id,u.tenant_id,u.id,row.version,...guard.values,c.row.id,c.row.version);
 if(claimed.meta.changes!==1)fail(409,'VERSION','La sesión, conexión o pedido cambió. No se consultó Zurich.');
 let sent=false;
 try{
  const params=await zurichMotorLoadParameters(env,u,c.payload.zurichMotor);
  if(b.action==='catalogs')next.zurich={connectionVersion:c.row.version,sourceName:params.sourceName,reviewedOn:params.reviewedOn,sourceType:'insurer_parameters_file',plans:params.plans.map(x=>({id:x.id,label:x.label,commissionMin:x.commissionMin,commissionMax:x.commissionMax})),localities:params.localities.filter(x=>x.postal===risk.postalCode).slice(0,150)};
  if(b.action==='quote'){
   const input={plan:draft.zPlan,infoauto:draft.zInfoauto,year:Number(risk.year),locality:draft.zLocality,postal:risk.postalCode,birth:draft.zBirth,commission:draft.zCommission};zurichMotorInput(params,input);
   const fresh=await current(req,env);if(fresh.id!==u.id||fresh.role!=='producer'||fresh.tenant_id!==u.tenant_id)fail(403,'PRODUCER_ONLY','La sesión cambió.');const same=await first(env,'SELECT id FROM pilot_connections WHERE id=? AND version=? AND authorized=1',c.row.id,c.row.version);if(!same)fail(409,'ACCESS_CHANGED','El acceso cambió antes de consultar Zurich.');
   sent=true;next.results.zurich=await zurichMotorQuote(c.payload.zurichMotor.credentials,params,input,'production',transaction);
  }
 }catch(e){
  const known=e instanceof ZurichMotorError;next.errors.zurich=known?e.message:'No pudimos completar la consulta de Zurich.';
  if(b.action==='quote')next.results.zurich={company:'Zurich',environment:'production',status:sent&&!['ZURICH_AUTH','ZURICH_REJECTED'].includes(e.code)&&(!e.providerStatus||e.providerStatus>=500)?'unknown':'error',message:next.errors.zurich,queriedAt:NOW(),attemptId:transaction};
 }
 next.operation={...operation,status:'complete',completedAt:NOW()};const packed=await seal(env,{...p,comparison:next},aad),status=Object.values(next.results).some(x=>x.status==='unknown')?'comparison_unknown':Object.values(next.results).some(x=>x.status==='quoted')?'insurer_quoted':row.status;
 const changed=await run(env,'UPDATE work_quote_intakes SET payload=?,status=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=?',packed,status,NOW(),row.id,u.tenant_id,u.id,row.version+1);if(changed.meta.changes!==1)fail(409,'VERSION','Hay una consulta que requiere recuperación. No la repitas.');
 await audit(env,u,'work.zurich.'+b.action,row.id);await current(req,env);const latest=await first(env,'SELECT * FROM work_quote_intakes WHERE id=? AND tenant_id=? AND owner_id=?',row.id,u.tenant_id,u.id);await requireUnarchived(env,latest,'quoteIntakes',fail);
 const {mercantilState,bindings,operation:privateOperation,...safe}=next;return json({record:{id:row.id,owner_id:u.id,version:latest.version,status,comparison:{...safe,operation:{status:next.operation.status,startedAt:next.operation.startedAt}}}});
}
