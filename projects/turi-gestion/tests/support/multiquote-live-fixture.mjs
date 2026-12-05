import assert from 'node:assert/strict';
import worker from '../../dist/server/index.js';
import {TestDB,TestBucket} from './private-harness.mjs';
import {opaque,digest,seal} from '../../worker/security.js';
export const mqRisk={brand:'FIAT',model:'FICTICIO',version:'PRUEBA',year:'2025',locality:'FICTICIA',province:'Buenos Aires',postalCode:'1653',usage:'particular',coverage:'third_party_full'};
export const mqDetails={gnc:'no',ivaCondition:'CF'};
export const mqDraft={province:'1',mVehicle:'9999',mLocality:'71',mScheme:'0',nBrand:'FIA',nModel:'TEST',nVersion:'FAKE',nLocality:'16530',nUse:'1',nRC:'1',nAdjust:'10',nValue:'1000000.00',start:'2099-01-01',installments:'4',iibb:'1'};
export async function mqFixture(){
 const DB=new TestDB(),env={DB,BUCKET:new TestBucket(),TURI_AUTH_PEPPER:opaque(),TURI_VAULT_KEY:Buffer.alloc(32,17).toString('base64')},sessions={},account=700088;
 for(const [id,role,tenant]of [['MQ-PAS','producer','MQ-TENANT'],['MQ-PEER','producer','MQ-TENANT'],['MQ-ADMIN','superadmin','MQ-TENANT'],['MQ-OTHER','producer','MQ-OTHER']]){DB.db.prepare('INSERT INTO pilot_users(id,username,name,role,tenant_id,password_hash,mfa_secret,access_code_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,id,id,role,tenant,'fixture','','fixture',Date.now());const token=opaque(),csrf=opaque();sessions[id]={token,csrf};DB.db.prepare('INSERT INTO pilot_sessions(id,user_id,csrf,mfa,expires_at,last_seen) VALUES(?,?,?,1,?,?)').run(digest(token),id,csrf,Date.now()+3600000,Date.now());}
 const call=async(path,{as='MQ-PAS',method='POST',data,csrf=true,rawHeaders={}}={})=>{const s=sessions[as],r=await worker.fetch(new Request('https://turi.test/api/pilot'+path,{method,headers:{Origin:'https://turi.test','Content-Type':'application/json',...(s?{Cookie:'__Host-turi_session='+s.token,'X-Turi-CSRF':csrf?s.csrf:'bad'}:{}),'CF-Connecting-IP':'192.0.2.99',...rawHeaders},body:method==='GET'?undefined:JSON.stringify(data||{})}),env);return {status:r.status,data:await r.json()};};
 const credentials={mercantil:{username:'FAKE_'+opaque(),password:'SECRET_M',subscriptionKey:'SECRET_KEY_M'},norte:{clientId:'FAKE_'+opaque(),clientSecret:'SECRET_N',apiKey:'SECRET_KEY_N'}};
 for(const id of ['mercantil','norte']){const c=credentials[id],prod={pasCode:String(account),verifiedPasCode:String(account),credentials:c,verifiedAt:Date.now(),...(id==='norte'?{credentialHash:digest(JSON.stringify([c.clientId,c.clientSecret,c.apiKey]))}:{})},p={pasCode:String(account),[id==='mercantil'?'mercantilProduction':'norteProduction']:prod};DB.db.prepare("INSERT INTO pilot_connections(id,tenant_id,producer_id,company_id,method,encrypted_payload,status,version,authorized,created_at,updated_at) VALUES(?,?,?,?,?,?,'registered',1,1,?,?)").run('MQ-'+id,'MQ-TENANT','MQ-PAS',id,'api',await seal(env,p,'connection:MQ-TENANT:MQ-PAS:'+id+':1'),Date.now(),Date.now());}
 const created=await call('/work/multiquote/request',{data:{risk:mqRisk,details:mqDetails,requestKey:opaque(16)}});assert.equal(created.status,201,JSON.stringify(created));const id=created.data.record.id;
 const record=async()=>{const r=await call('/work/multiquote/requests/'+id,{method:'GET'});assert.equal(r.status,200,JSON.stringify(r));return r.data.record;};
 const act=async(action,draft=mqDraft,extra={})=>call('/work/multiquote/live/'+id,{data:{action,expectedVersion:(await record()).version,draft,confirmed:true,...extra}});
 return {DB,env,call,id,record,act,credentials,account,sessions};
}
export function mqProvider(f,{override}={}){
 const calls=[];const fetchImpl=async(url,o)=>{const u=new URL(url),b=o.headers['Content-Type']==='application/x-www-form-urlencoded'?Object.fromEntries(new URLSearchParams(o.body)):o.body?JSON.parse(o.body):{};calls.push({host:u.hostname,path:u.pathname,method:o.method,body:b});assert.equal(o.redirect,'manual');const custom=await override?.(u,b);if(custom)return custom;
 if(u.hostname==='api.mercantilandina.com.ar'){
  if(u.pathname==='/credenciales/v2/')return Response.json({access_token:'PRIVATE_TOKEN_M',token_type:'Bearer',expires_in:3600});
  if(u.pathname==='/productores/v1/')return Response.json({datos:[{cuenta:f.account}]});
  if(u.pathname==='/vehiculos/v1/')return Response.json({datos:[{infoauto:9999,nombre:'FIAT FICTICIO PRUEBA'}]});
  if(u.pathname.endsWith('/esquemas/auto'))return Response.json({productor:f.account,datos:[{comision:10,bonificacion:0,descripcion:'Ficticio'}]});
  if(u.pathname==='/generales/v1/localidades/cp/1653')return Response.json([{id:71,nombre:'FICTICIA',codigo_postal:1653,provincia:'Buenos Aires'}]);
  if(u.pathname==='/cotizaciones/v2/auto')return Response.json({id:910088,productor:{id:f.account},vehiculo:{infoauto:9999,anio:2025,nombre:'FIAT FICTICIO PRUEBA'},localidad:{id:71,codigo_postal:1653},suma_asegurada:1000000,periodo:1,cuotas:1,resultado:[{codigo_producto:777,producto:'RC FICTICIA',texto:'Base',costo:1000,franquicia:500,inspeccion:{opciones:[]}}]});
 }else if(u.hostname==='api.elnorte.com.ar'){
  if(u.pathname.endsWith('/access_token'))return Response.json({access_token:'PRIVATE_TOKEN_N',token_type:'Bearer',expires_in:3600});
  if(u.pathname.endsWith('/Marcas/Lista'))return Response.json({Resultado:[{Id:'FIA',Nombre:'FIAT'}]});
  if(u.pathname.endsWith('/Modelos/Lista'))return Response.json({Resultado:[{Id:'TEST',Nombre:'FICTICIO'}]});
  if(u.pathname.endsWith('/SubModelos/Lista'))return Response.json({Resultado:[{Id:'FAKE',Nombre:'PRUEBA'}]});
  if(u.pathname.endsWith('/SubModelos/Get'))return Response.json({Marca:{Id:'FIA',Nombre:'FIAT'},Modelo:{Id:'TEST',Nombre:'FICTICIO'},SubModelo:{Id:'FAKE',Nombre:'PRUEBA'},Usos:[{Id:1,Descripcion:'PARTICULAR'}],Valores:[{Anio:2025,Valor:'1000000.00'}],Limites:[{Codigo:1,Importe:'208000000.00'}],AjustesAutomaticos:[{Id:10,Nombre:'10%'}]});
  if(u.pathname.endsWith('/Localidades/Lista'))return Response.json({Resultado:[{LocalidadId:16530,NombreCompleto:'(1653) FICTICIA'}]});
  if(u.pathname.endsWith('/Cotizar'))return Response.json({Cotizacion:{Numero:910089,IntNumero:f.account,AES_Key:'PRIVATE_AES',Vehiculos:[{Numero:1,MarcaId:'FIA',ModeloId:'TEST',SubModeloId:'FAKE',Anio:2025,Alternativas:[{Numero:1,PlanCobertura:{Id:1,Descripcion:'RC ANUAL FICTICIA'},Prima:'800.00',PremioContado:'1000.00',PremioFinanciado:'1100.00',CuotaImporte:'275.00'}]}]}});
 }
 throw Error('UNEXPECTED '+u.origin+u.pathname);
 };
 return {calls,fetchImpl};
}
export async function mqCatalogs(f){for(const action of ['catalogs','models','versions','vehicle']){const r=await f.act(action);assert.equal(r.status,200,JSON.stringify(r));assert.deepEqual(r.data.record.comparison.errors,{});} }
