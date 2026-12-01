import {digest,seal,unseal,NOW} from './security.js';
import {companyAccessState,companySessionGuard,norteSandboxView} from './company-setup.js';

// Only the official Sandbox authentication and read-only policy consultation.
// Caller input can never select a host, environment or intermediary scope.
const NORTE_SANDBOX_ORIGIN='https://api.elnorte.com.ar';
const norteTokenCache=new Map();
export class NorteSandboxError extends Error{
 constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
const norteReject=(code,message,status=422)=>{throw new NorteSandboxError(status,'NORTE_SANDBOX_'+code,message)};
export function norteCredentials(source={}){
 const out={};for(const [key,max] of [['clientId',160],['clientSecret',4096],['apiKey',4096]]){
  const v=source[key];if(typeof v!=='string'||!v.length||v.length>max||/[\x00-\x20\x7f]/.test(v))norteReject('CREDENTIALS','Completá Client ID, Client Secret y API Key de Sandbox.');out[key]=v;
 }return out;
}
function norteInteger(value,min,max){const s=String(value??'');if(!/^\d{1,12}$/.test(s))return null;const n=Number(s);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;}
const norteSafeText=(v,max=240)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,'').slice(0,max):typeof v==='number'&&Number.isFinite(v)?String(v):'';
const norteDate=v=>/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(String(v||''))?String(v).slice(0,10):'';
async function norteHttp(path,options,fetchImpl){
 let r;try{r=await fetchImpl(NORTE_SANDBOX_ORIGIN+path,{...options,redirect:'manual',signal:AbortSignal.timeout(20000)});}catch{norteReject('UNAVAILABLE','El Norte no respondió. La consulta no modifica pólizas; podés volver a intentar.',502);}
 if(r.status===401)norteReject('TOKEN_INVALID','El Norte rechazó el acceso de Sandbox. Revisá credenciales, permisos y vigencia.',422);
 if(r.status===403)norteReject('ACCESS','El Norte rechazó el acceso de Sandbox. Revisá credenciales, permisos y vigencia.',422);
 if(r.status===429)norteReject('RATE','El Norte pidió esperar antes de volver a consultar.',429);
 if(!r.ok)norteReject('PROVIDER','El Norte no pudo completar la consulta de Sandbox.',502);
 const reader=r.body?.getReader();let size=0;const chunks=[];
 try{if(reader){while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024){await reader.cancel();norteReject('RESPONSE','La respuesta de El Norte supera el tamaño permitido.',502);}chunks.push(value);}}const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}return JSON.parse(new TextDecoder().decode(bytes));}
 catch(e){if(e instanceof NorteSandboxError)throw e;norteReject('RESPONSE','El Norte devolvió una respuesta que no podemos validar.',502);}
}
async function norteToken(credentials,fetchImpl){
 const key=digest(JSON.stringify(credentials)),existing=norteTokenCache.get(key);
 if(existing?.promise)return existing.promise;if(existing?.expiresAt>NOW()+60000)return existing.token;
 if(norteTokenCache.size>=32)norteTokenCache.delete(norteTokenCache.keys().next().value);
 const promise=(async()=>{
  const form=new URLSearchParams({client_id:credentials.clientId,client_secret:credentials.clientSecret,grant_type:'password',api_key:credentials.apiKey,authentication_type_name:'b2b'});
  const data=await norteHttp('/sandbox/oauth/gam/v2.0/access_token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:form.toString()},fetchImpl);
  if(typeof data.access_token!=='string'||!data.access_token||data.access_token.length>8192||/[\x00-\x20\x7f]/.test(data.access_token)||String(data.token_type).toLowerCase()!=='bearer')norteReject('TOKEN','El Norte no devolvió una autorización válida.',502);
  const seconds=norteInteger(data.expires_in,1,86400);if(!seconds)norteReject('TOKEN','El Norte no indicó una vigencia válida para el acceso.',502);
  norteTokenCache.set(key,{token:data.access_token,expiresAt:NOW()+Math.min(seconds,3600)*1000});return data.access_token;
 })();norteTokenCache.set(key,{promise});try{return await promise;}catch(e){norteTokenCache.delete(key);throw e;}
}
export async function norteSandboxRead(source,pasCode,query={},options={}){
 const credentials=norteCredentials(source),pas=norteInteger(pasCode,1,999999999);
 if(!pas)norteReject('PAS','Ingresá el código numérico de productor habilitado por El Norte.');
 if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(k=>!['branch','page'].includes(k)))norteReject('QUERY','Elegí la rama y la página de la consulta.');
 const branch=norteInteger(query.branch??4,3,4),page=norteInteger(query.page??1,1,10000);if(!branch||!page)norteReject('QUERY','Elegí Autos o Motos y una página válida.');
 const fetchImpl=options.fetchImpl||fetch;
 const consult=async()=>{const token=await norteToken(credentials,fetchImpl);return norteHttp('/sandbox/dev/v1/Emision/Polizas/Consultas/Vigentes',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer '+token},body:JSON.stringify({IntTipo:4,Intermediarios:[pas],RamaId:[branch],Paginado:{PaginaActual:page,RegistrosPorPagina:20}})},fetchImpl);};
 let data;try{data=await consult();}catch(e){if(e.code!=='NORTE_SANDBOX_TOKEN_INVALID')throw e;norteTokenCache.delete(digest(JSON.stringify(credentials)));data=await consult();}
 if(!data||!Array.isArray(data.Resultado)||data.Resultado.length>20)norteReject('RESPONSE','El Norte no devolvió el formato de pólizas esperado.',502);
 const total=norteInteger(data.Paginado?.RegistrosTotales,0,100000000),pages=norteInteger(data.Paginado?.PaginasTotales,0,10000000);
 if(total===null||pages===null||total<data.Resultado.length)norteReject('RESPONSE','No pudimos validar la paginación de El Norte.',502);
 if(data.Resultado.some(r=>!r||norteInteger(r.Productor?.Id,1,999999999)!==pas))norteReject('SCOPE','La respuesta de El Norte no coincide con el productor configurado. No mostramos sus registros.',502);
 const records=data.Resultado.map(r=>({policy:norteSafeText(r.PolizaNumero,80),branch:norteSafeText(r.Rama?.Nombre,100),insured:norteSafeText(r.Tomador?.Nombre),from:norteDate(r.FechaInicio),to:norteDate(r.FechaFin),detail:norteSafeText(r.PolizaDescripcion,300)}));
 const verified=records.length>0;
 return {environment:'sandbox',authenticated:true,pasAttributionVerified:verified,producerName:verified?norteSafeText(data.Resultado[0].Productor.Nombre):'',records,totalRecords:total,totalPages:pages,page,readOnly:true,imported:false,issuanceEnabled:false,message:verified?'El Norte confirmó el productor y devolvió sus pólizas de Sandbox.':'Acceso válido. No hay pólizas en esta consulta para comprobar la atribución al productor.'};
}
export async function norteSandboxApi(req,env,u,id,{json,fail,first,run,audit,body,rate,current}){
 if(u.role!=='producer')fail(403,'PRODUCER_ONLY','Abrí el espacio del productor para consultar El Norte.');
 const row=await first(env,'SELECT * FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=?',id,u.tenant_id,u.id);
 if(!row)fail(404,'NOT_FOUND','No encontramos esa compañía.');if(row.company_id!=='norte')fail(409,'CONNECTOR_NOT_ENABLED','Esta conexión corresponde a El Norte.');
 const scope=`connection:${u.tenant_id}:${u.id}:norte:`,payload=await unseal(env,row.encrypted_payload,scope+row.version);
 if(req.method==='GET')return json({connectionVersion:row.version,sandbox:norteSandboxView(payload)});
 if(req.method!=='POST')fail(405,'METHOD','Usá el formulario de El Norte.');
 const b=await body(req);if(!b||b.authorized!==true||!row.authorized||b.environment!=='sandbox')fail(400,'SANDBOX_AUTHORIZATION','Confirmá tu autorización para consultar Sandbox de El Norte.');
 if(b.expectedVersion!==row.version||!Number.isSafeInteger(b.expectedVersion))fail(409,'VERSION','El acceso cambió. Actualizá la ficha.');
 if(!['verify','read'].includes(b.action)||Object.keys(b).some(k=>!['expectedVersion','authorized','environment','action','query'].includes(k)))fail(400,'SANDBOX_ACTION','Elegí verificar el acceso o consultar pólizas de Sandbox.');
 await rate(env,'norte-sandbox:'+u.id,10,60000);
 let result;const credentials=companyAccessState(payload).api;
 try{result=await norteSandboxRead(credentials,payload.pasCode,b.query||{});}catch(e){if(e instanceof NorteSandboxError)fail(e.status,e.code,e.message);throw e;}
 const active=await current(req,env);if(active.id!==u.id||active.tenant_id!==u.tenant_id||active.role!=='producer')fail(403,'PRODUCER_ONLY','Los permisos de tu cuenta cambiaron.');
 const guard=companySessionGuard(active);
 if(b.action==='verify'){
  const stamp=NOW(),version=row.version+1,marker={pasCode:payload.pasCode,credentialHash:digest(JSON.stringify([credentials.clientId,credentials.clientSecret,credentials.apiKey])),authenticatedAt:stamp,verifiedAt:result.pasAttributionVerified?stamp:null,producerName:result.producerName};
  const packed={...payload,norteSandbox:marker},encrypted=await seal(env,packed,scope+version),status=result.pasAttributionVerified?'sandbox_verified':'sandbox_authenticated';
  const changed=await run(env,'UPDATE pilot_connections SET encrypted_payload=?,status=?,method=?,version=?,updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+guard.sql,encrypted,status,'norte_sandbox',version,stamp,id,u.tenant_id,u.id,row.version,...guard.values);
  if(changed.meta.changes!==1)fail(409,'VERSION','El acceso cambió durante la verificación. Actualizá la ficha.');
  await audit(env,u,'connection.norte_sandbox_verified',id);return json({connectionVersion:version,sandbox:norteSandboxView(packed),...result});
 }
 if(!await first(env,'SELECT id FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+guard.sql,id,u.tenant_id,u.id,row.version,...guard.values))fail(409,'VERSION','El acceso cambió durante la consulta.');
 await audit(env,u,'connection.norte_sandbox_read',id);return json({connectionVersion:row.version,...result});
}
