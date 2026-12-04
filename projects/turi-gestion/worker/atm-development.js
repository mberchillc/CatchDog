import {seal,unseal,digest,NOW} from './security.js';
import {companyAccessState,companySessionGuard,atmDevelopmentView} from './company-setup.js';

// Documented ATM Development services only. Neither requests nor caller input can
// choose production, an arbitrary host, a policy operation, or an emission method.
const ATM_DEV_ORIGIN='https://wsatm-dev.atmseguros.com.ar';
export class AtmDevelopmentError extends Error{constructor(status,code,message){super(message);this.status=status;this.code='ATM_DEVELOPMENT_'+code;}}
const atmReject=(code,message,status=422)=>{throw new AtmDevelopmentError(status,code,message)};
function atmCredentials(source){
 const username=source?.username,password=source?.password;
 if(typeof username!=='string'||!username.trim()||username.length>160||/[\x00-\x20\x7f]/.test(username)||typeof password!=='string'||!password.length||password.length>512||/[\x00-\x1f\x7f]/.test(password))atmReject('CREDENTIALS','Completá el usuario y la contraseña API de Desarrollo de ATM.');
 return {username,password};
}
const atmText=(v,max=240)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,max):'';
async function atmJson(path,options,fetchImpl){
 let r;try{r=await fetchImpl(ATM_DEV_ORIGIN+path,{...options,redirect:'manual',signal:AbortSignal.timeout(20000)});}catch{atmReject('UNAVAILABLE','ATM Desarrollo no respondió. Su horario informado es de lunes a viernes de 8 a 18; podés volver a intentar.',502);}
 if(r.status===401||r.status===403)atmReject('ACCESS','ATM rechazó el acceso de Desarrollo. Revisá credenciales y habilitación.');
 if(r.status===429)atmReject('RATE','ATM pidió esperar antes de volver a consultar.',429);
 if(!r.ok)atmReject('PROVIDER',`ATM devolvió HTTP ${r.status} al ${path.startsWith('/api/v1/ws_vendedores')?'verificar el vendedor':'consultar los planes'} en Desarrollo.`,502);
 const reader=r.body?.getReader();if(!reader)atmReject('RESPONSE','ATM no devolvió una respuesta válida.',502);
 const chunks=[];let length=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>512*1024){await reader.cancel();atmReject('RESPONSE','La respuesta de ATM supera el tamaño permitido.',502);}chunks.push(value);}const bytes=new Uint8Array(length);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}return JSON.parse(new TextDecoder().decode(bytes));}
 catch(e){if(e instanceof AtmDevelopmentError)throw e;atmReject('RESPONSE','ATM devolvió un formato de respuesta que no podemos validar.',502);}
 finally{reader.releaseLock();}
}
export async function atmDevelopmentRead(source,vendorCode,query={},options={}){
 const credentials=atmCredentials(source);
 if(typeof vendorCode!=='string'||!/^\d{10}$/.test(vendorCode))atmReject('VENDOR','Ingresá los diez dígitos del vendedor API, conservando los ceros iniciales.');
 if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(k=>k!=='section'))atmReject('QUERY','Elegí Autos o Motos para consultar los planes.');
 const section=Number(query.section??3);if(![3,4].includes(section))atmReject('QUERY','Elegí Autos (3) o Motos (4).');
 const fetchImpl=options.fetchImpl||fetch;
 const data=await atmJson('/api/v1/ws_vendedores',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({usuario:credentials.username,password:credentials.password})},fetchImpl);
 if(data?.error===true)atmReject('ACCESS','ATM no autorizó esas credenciales de Desarrollo.');
 if(!data||data.error!==false||!Array.isArray(data.errores)||data.errores.length||!Array.isArray(data.vendedores)||data.vendedores.length>500)atmReject('RESPONSE','ATM no devolvió el listado de vendedores esperado.',502);
 const matching=data.vendedores.filter(v=>v&&v.prodlargo===vendorCode&&typeof v.usuario==='string'&&v.usuario.toUpperCase()===credentials.username.toUpperCase());
 if(matching.length!==1||!atmText(matching[0].apellido)||!['S','N'].includes(matching[0].inspeccion))atmReject('SCOPE','ATM no confirmó la correspondencia entre usuario y vendedor. No mostramos datos de otras cuentas.',502);
 const seller=matching[0],params=new URLSearchParams({usa:credentials.username,vendedor:vendorCode,seccion:String(section)});
 const response=await atmJson('/api/v1/get_plans?'+params,{method:'GET',headers:{Accept:'application/json'}},fetchImpl);
 if(!Array.isArray(response)||response.length>100)atmReject('PLANS','ATM no devolvió el formato de planes esperado.',502);
 const plans=response.map(p=>{
  if(!p||typeof p.Plan!=='string'||!/^[a-zA-Z0-9_.-]{1,20}$/.test(p.Plan)||!atmText(p.Descripcion,300)||!atmText(p.FormaDePago,100)||!Number.isInteger(p.FormaDePagoCodigo)||p.FormaDePagoCodigo<0||p.FormaDePagoCodigo>100)atmReject('PLANS','Hay un plan de ATM que no podemos validar.',502);
  return {code:p.Plan,description:atmText(p.Descripcion,300),payment:atmText(p.FormaDePago,100),paymentCode:p.FormaDePagoCodigo};
 });
 return {environment:'development',authenticated:true,vendorVerified:true,producerName:atmText(seller.apellido),inspectionAllowed:seller.inspeccion==='S',section,plans,readOnly:true,issuanceEnabled:false,automaticQuotes:false,message:`ATM confirmó el usuario y el vendedor y devolvió ${plans.length} ${plans.length===1?'plan':'planes'} de ${section===3?'Autos':'Motos'} en Desarrollo. Cotización y emisión siguen pendientes de integración.`};
}
export async function atmDevelopmentApi(req,env,u,id,{json,fail,first,run,audit,body,rate,current}){
 if(u.role!=='producer')fail(403,'PRODUCER_ONLY','Abrí el espacio del productor para verificar ATM.');
 const row=await first(env,'SELECT * FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=?',id,u.tenant_id,u.id);
 if(!row)fail(404,'NOT_FOUND','No encontramos esa compañía.');if(row.company_id!=='atm')fail(409,'CONNECTOR_NOT_ENABLED','Esta conexión corresponde a ATM.');
 const scope=`connection:${u.tenant_id}:${u.id}:atm:`,payload=await unseal(env,row.encrypted_payload,scope+row.version);
 if(req.method==='GET')return json({connectionVersion:row.version,development:atmDevelopmentView(payload)});
 if(req.method!=='POST')fail(405,'METHOD','Usá el formulario de ATM.');
 const b=await body(req);if(!b||b.authorized!==true||!row.authorized||b.environment!=='development')fail(400,'ATM_DEVELOPMENT_AUTHORIZATION','Confirmá tu autorización para consultar ATM Desarrollo.');
 if(!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion!==row.version)fail(409,'VERSION','El acceso cambió. Actualizá la ficha.');
 if(!['verify','plans'].includes(b.action)||Object.keys(b).some(k=>!['expectedVersion','authorized','environment','action','section'].includes(k)))fail(400,'ATM_DEVELOPMENT_ACTION','Elegí verificar el vendedor o consultar planes de Desarrollo.');
 await rate(env,'atm-development:'+u.id,10,60000);
 const credentials=companyAccessState(payload).api,vendorCode=payload.atmDevelopment?.vendorCode;
 let result;try{result=await atmDevelopmentRead(credentials,vendorCode,{section:b.section??3});}catch(e){if(e instanceof AtmDevelopmentError)fail(e.status,e.code,e.message);throw e;}
 const active=await current(req,env);if(active.id!==u.id||active.tenant_id!==u.tenant_id||active.role!=='producer')fail(403,'PRODUCER_ONLY','Tus permisos cambiaron.');
 const guard=companySessionGuard(active);
 if(b.action==='verify'){
  const stamp=NOW(),version=row.version+1,marker={vendorCode,pasCode:payload.pasCode,credentialHash:digest(JSON.stringify([credentials.username,credentials.password,vendorCode])),verifiedAt:stamp,producerName:result.producerName,inspectionAllowed:result.inspectionAllowed,planCount:result.plans.length,section:result.section};
  const packed={...payload,atmDevelopment:marker},encrypted=await seal(env,packed,scope+version);
  const changed=await run(env,"UPDATE pilot_connections SET encrypted_payload=?,version=?,status='development_verified',method='atm_development',updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND "+guard.sql,encrypted,version,stamp,id,u.tenant_id,u.id,row.version,...guard.values);
  if(changed.meta.changes!==1)fail(409,'VERSION','La configuración cambió durante la consulta. Actualizá antes de guardar.');
  await audit(env,u,'connection.atm_development_verified',id);return json({...result,connectionVersion:version,development:atmDevelopmentView(packed)});
 }
 const live=await first(env,'SELECT version FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=? AND '+guard.sql,id,u.tenant_id,u.id,...guard.values);
 if(!live||live.version!==row.version)fail(409,'VERSION','El acceso cambió durante la consulta. Volvé a abrir la ficha.');
 await audit(env,u,'connection.atm_development_plans_read',id);return json({...result,connectionVersion:row.version});
}
