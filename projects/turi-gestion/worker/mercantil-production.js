import {seal,unseal,NOW} from './security.js';
import {companySessionGuard,mercantilProductionView} from './company-setup.js';
import {mercantilQaCredentials,mercantilProductionRead,mqaAccount,MercantilQaError} from './mercantil-qa.js';

// Production is a separate encrypted configuration. This route offers no
// quotation, customer creation, inspection, subscription or policy mutation.
export async function mercantilProductionApi(req,env,u,id,{json,fail,first,run,audit,body,rate,current}){
 if(u.role!=='producer')fail(403,'PRODUCER_ONLY','Abrí el espacio del productor para gestionar Mercantil.');
 const row=await first(env,'SELECT * FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=?',id,u.tenant_id,u.id);
 if(!row)fail(404,'NOT_FOUND','No encontramos esa compañía en tu cuenta.');
 if(row.company_id!=='mercantil')fail(409,'CONNECTOR_NOT_ENABLED','Esta conexión corresponde a Mercantil Andina.');
 const scope=`connection:${u.tenant_id}:${u.id}:mercantil:`,payload=await unseal(env,row.encrypted_payload,scope+row.version);
 if(req.method==='GET')return json({connectionVersion:row.version,production:mercantilProductionView(payload)});
 if(req.method!=='POST')fail(405,'METHOD','Usá el formulario de Mercantil.');
 const b=await body(req);
 if(!b||b.authorized!==true||!row.authorized||b.environment!=='production')fail(400,'PRODUCTION_AUTHORIZATION','Confirmá la autorización para consultar Mercantil en producción.');
 if(!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion!==row.version)fail(409,'VERSION','El acceso cambió. Actualizá la configuración.');
 if(!['configure','read'].includes(b.action))fail(400,'PRODUCTION_ACTION','Elegí verificar el acceso o una consulta de producción disponible.');
 const previous=payload.mercantilProduction||{};
 let credentials,account,result;
 try{
  if(b.action==='configure'){
   if(b.credentials!==undefined&&(!b.credentials||typeof b.credentials!=='object'||Array.isArray(b.credentials)||Object.keys(b.credentials).some(k=>!['username','password','subscriptionKey'].includes(k))||Object.values(b.credentials).some(v=>typeof v!=='string')))
    fail(400,'PRODUCTION_CREDENTIALS','Revisá los tres campos de credenciales de producción.');
   const supplied=b.credentials&&Object.values(b.credentials).some(v=>v.length>0);
   const source=supplied?b.credentials:previous.credentials;
   account=mqaAccount(b.pasCode||previous.pasCode);
   if(!account)fail(400,'PRODUCTION_PAS','Ingresá el código numérico habilitado por Mercantil para producción.');
   credentials=mercantilQaCredentials({apiUsername:source?.username,apiPassword:source?.password,subscriptionKey:source?.subscriptionKey});
   await rate(env,'mercantil-production-configure:'+u.id,5,15*60*1000);
   result=await mercantilProductionRead(credentials,account,{service:'productor'});
  }else{
   if(!mercantilProductionView(payload).verified)fail(409,'PRODUCTION_NOT_VERIFIED','Primero guardá y verificá las credenciales de producción.');
   if(b.credentials!==undefined||b.pasCode!==undefined)fail(400,'PRODUCTION_READ','Para cambiar credenciales o código usá Guardar producción y verificar productor.');
   account=mqaAccount(previous.pasCode);
   credentials=mercantilQaCredentials({apiUsername:previous.credentials?.username,apiPassword:previous.credentials?.password,subscriptionKey:previous.credentials?.subscriptionKey});
   await rate(env,'mercantil-production-read:'+u.id,15,60000);
   result=await mercantilProductionRead(credentials,account,b.query||{});
  }
 }catch(e){
  if(e instanceof MercantilQaError){
   const message=e.message.replace(/de prueba|de test/gi,'de producción').replace(/esta prueba/gi,'esta conexión').replace(/de QA/gi,'de producción');
   fail(e.status===401?422:e.status,e.code.replace('MERCANTIL_QA_','MERCANTIL_PRODUCTION_'),message);
  }
  throw e;
 }
 const active=await current(req,env);
 if(active.role!=='producer'||active.id!==u.id||active.tenant_id!==u.tenant_id)fail(403,'PRODUCER_ONLY','Los permisos de tu cuenta cambiaron durante la consulta.');
 const guard=companySessionGuard(active);
 if(b.action==='configure'){
  const version=row.version+1,stamp=NOW();
  const production={pasCode:account,credentials,verifiedPasCode:account,verifiedAt:stamp,producerName:result.producerName,authenticatedAt:result.authenticatedAt};
  const encrypted=await seal(env,{...payload,mercantilProduction:production},scope+version);
  const updated=await run(env,'UPDATE pilot_connections SET encrypted_payload=?,version=?,updated_at=? WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+guard.sql,encrypted,version,stamp,id,u.tenant_id,u.id,row.version,...guard.values);
  if(updated.meta.changes!==1)fail(409,'VERSION','El acceso cambió durante la verificación. Los nuevos datos no se guardaron.');
  await audit(env,u,'connection.mercantil_production_configured',id);
  return json({connectionVersion:version,production:mercantilProductionView({mercantilProduction:production}),...result,message:'Producción verificada para este productor. Podés consultar cartera, cobranzas, rechazos y comisiones. Para cotizar, inspeccionar y emitir Autos usá Formularios y emisión; allí se revisa y confirma cada orden.'});
 }
 const unchanged=await first(env,'SELECT id FROM pilot_connections WHERE id=? AND tenant_id=? AND producer_id=? AND version=? AND authorized=1 AND '+guard.sql,id,u.tenant_id,u.id,row.version,...guard.values);
 if(!unchanged)fail(409,'VERSION','El acceso cambió durante la consulta. Actualizá la configuración.');
 await audit(env,u,'connection.mercantil_production_read_'+result.service,id);
 return json({connectionVersion:row.version,...result,message:result.service==='productor'?'Mercantil confirmó la cuenta del productor en producción.':'Consulta de producción completada. Los resultados no modifican ni importan pólizas.'});
}
