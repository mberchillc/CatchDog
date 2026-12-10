import {zurichMotorView,ZURICH_DRAFT_KEYS} from './zurich-motor.js';
import {seal,unseal,NOW,opaque} from './security.js';
import {companySessionGuard,mercantilProductionView} from './company-setup.js';
import {norteProductionView,norteOperationalCall} from './integration-expansion.js';
import {mercantilAutoProductionOperation} from './mercantil-auto-qa.js';
import {norteComparisonQuote} from './norte-emission.js';
import {archiveActiveSQL,requireUnarchived} from './record-archive.js';

// PAS-only comparison. Fixed production adapters; no confirmation, inspection,
// issuance, payment, shared-account fallback, or synthetic insurer prices.
const mqlAAD=r=>'mq:'+r.tenant_id+':'+r.owner_id+':'+r.id;
const mqlBase='/Emision/Configuracion/Vehiculos/';
const mqlKeys=['province','mVehicle','mLocality','mScheme','nBrand','nModel','nVersion','nLocality','nUse','nRC','nAdjust','nValue','start','installments','iibb',...ZURICH_DRAFT_KEYS];
const mqlText=(v,n=180)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,n):'';
const mqlInt=(v,min=1,max=999999999)=>/^\d{1,12}$/.test(String(v??''))&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null;
const mqlUnwrap=r=>r?.Resultado&&typeof r.Resultado==='object'&&!Array.isArray(r.Resultado)?{...r,...r.Resultado}:r;
const mqlList=r=>Array.isArray(r?.Resultado)?r.Resultado:Array.isArray(r)?r:null;
class MqlInputError extends Error{}
const mqlCheck=(v,message)=>{if(!v)throw new MqlInputError(message);};
const mqlMoney=v=>{const s=String(v??'');if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))return null;const [a,b='']=s.split('.');return Number(a)*100+Number(b.padEnd(2,'0'));};
const mqlDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
function mqlCatalog(r){const rows=mqlList(r);mqlCheck(rows&&rows.length<=15000,'No pudimos interpretar el catálogo de El Norte.');return rows.slice(0,1000).map(x=>{mqlCheck(x.Id!==undefined&&typeof x.Nombre==='string','Opción de catálogo incompleta.');return {id:String(x.Id),label:mqlText(x.Nombre)};});}
function mqlDraft(input){const out={};for(const k of mqlKeys){const v=input?.[k];mqlCheck(v==null||typeof v==='string'&&v.length<=100,'Revisá los campos de las compañías.');out[k]=mqlText(v,100);}return out;}
function mqlError(e,sent=false){return {status:sent&&(!e.providerStatus||e.providerStatus>=500)&&!(/PROVIDER_REJECTED|TOKEN_REJECTED|PAS_MISMATCH|CATALOG|SCHEME|FIELD|SCOPE/.test(e.code||''))?'unknown':'error',message:e.status||e instanceof MqlInputError?mqlText(e.message,700):'No pudimos confirmar una respuesta válida. Revisá la conexión y el catálogo antes de continuar.'};}
export function multiquoteComparisonView(s){if(!s)return null;const {operation,mercantilState,bindings,...safe}=s;return {...safe,operation:operation?{status:operation.status,startedAt:operation.startedAt}:null};}
export function multiquoteComparisonBusy(s){return s?.operation?.status==='pending'||Object.values(s?.results||{}).some(x=>x.status==='unknown');}
async function mqlConnections(env,u,H){const out={};for(const id of ['mercantil','norte']){const row=await H.first(env,'SELECT * FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id=? AND authorized=1',u.tenant_id,u.id,id);if(!row)continue;const p=await unseal(env,row.encrypted_payload,`connection:${u.tenant_id}:${u.id}:${id}:${row.version}`),v=id==='mercantil'?mercantilProductionView(p):norteProductionView(p);if(v.verified)out[id]={row,pas:String(p[id==='mercantil'?'mercantilProduction':'norteProduction'].pasCode),credentials:p[id==='mercantil'?'mercantilProduction':'norteProduction'].credentials};}return out;}
export async function multiquoteLiveApi(req,env,u,path,H){
 const {json,fail,first,run,body,rate,audit,current}=H;
 if(u.role!=='producer')fail(403,'PRODUCER_ONLY','Elegí un Productor en «Ver como» para usar sus conexiones y conservar la titularidad.');
 const connections=await mqlConnections(env,u,H);
 if(path==='/multiquote/live/connections'&&req.method==='GET'){const zr=await first(env,"SELECT * FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id='zurich' AND authorized=1",u.tenant_id,u.id),zp=zr?await unseal(env,zr.encrypted_payload,`connection:${u.tenant_id}:${u.id}:zurich:${zr.version}`):{};return json({providers:[...['mercantil','norte'].map(id=>({id,connected:!!connections[id],environment:'production',branch:'Autos'})),{id:'zurich',connected:zurichMotorView(zp).productionVerified,environment:'production',branch:'Autos'}]});}
 const match=path.match(/^\/multiquote\/live\/([A-Za-z0-9_-]{10,80})$/);if(!match||req.method!=='POST')fail(404,'NOT_FOUND','Consulta no disponible.');
 const r=await first(env,'SELECT * FROM work_quote_intakes WHERE id=? AND tenant_id=? AND owner_id=?',match[1],u.tenant_id,u.id);if(!r)fail(404,'NOT_FOUND','No encontramos ese pedido.');await requireUnarchived(env,r,'quoteIntakes',fail);
 const p=await unseal(env,r.payload,mqlAAD(r)),b=await body(req,16384);
 if(p.customerProposal)fail(409,'CUSTOMER_PROPOSAL','Continuá este trámite desde la revisión de la propuesta del cliente.');
 if(!b||!['catalogs','models','versions','vehicle','save','quote'].includes(b.action)||Object.keys(b).some(k=>!['action','expectedVersion','draft','confirmed'].includes(k)))fail(400,'FIELD','Usá los controles del multicotizador.');
 if(b.expectedVersion!==r.version)fail(409,'VERSION','El pedido cambió. Recuperalo desde Cotizaciones antes de continuar.');
 await rate(env,'multiquote-live:'+u.id,35,60000);
 const fresh=async()=>{const a=await current(req,env);if(a.id!==u.id||a.role!=='producer'||a.tenant_id!==u.tenant_id)fail(403,'PRODUCER_ONLY','La sesión cambió.');return a;};
 const active=await fresh(),s=p.comparison||{},d=mqlDraft(b.draft||s.draft),risk=p.risk||{},details=p.details||{};
 if(multiquoteComparisonBusy(s))fail(409,'QUOTE_PENDING','Hay una consulta pendiente o sin respuesta confirmada. Conservamos el intento: no vuelvas a enviarlo.');
 if(['mercantil','norte'].some(id=>s.results?.[id]?.status==='quoted')&&b.action==='catalogs')fail(409,'QUOTE_EXISTS','Estas cotizaciones ya están guardadas. Para cambiar condiciones, editá y guardá el pedido; el antecedente se conserva.');
 if(!risk.brand||!risk.model||!risk.year||!/^\d{4}$/.test(risk.postalCode||''))fail(400,'RISK','Completá marca, modelo, año y código postal de cuatro dígitos, y guardá el pedido. Este circuito conectado es de Autos.');
 const bound=Object.fromEntries(Object.entries(connections).map(([id,c])=>[id,{id:c.row.id,version:c.row.version,pas:c.pas}]));
 if(s.bindings&&JSON.stringify(s.bindings)!==JSON.stringify(bound)&&b.action!=='catalogs')fail(409,'ACCESS_CHANGED','Las conexiones cambiaron. Consultá nuevamente los catálogos.');
 if(s.results?.zurich?.status==='quoted'&&ZURICH_DRAFT_KEYS.some(k=>(s.draft?.[k]||'')!==d[k]))fail(409,'QUOTE_EXISTS','Las condiciones cotizadas de Zurich se conservan. Editá y guardá el pedido para iniciar otra comparación.');
 for(const id of ['mercantil','norte'])if(s.results?.[id]?.status==='quoted'){const keys=id==='mercantil'?['mVehicle','mLocality','mScheme']:mqlKeys.filter(k=>!k.startsWith('m'));if(keys.some(k=>(s.draft?.[k]||'')!==d[k]))fail(409,'QUOTE_EXISTS','Las condiciones ya cotizadas se conservan. Editá y guardá el pedido para iniciar otra comparación.');}
 let next={...s,draft:d,bindings:bound,results:{...(s.results||{})},errors:{},updatedAt:NOW()};
 if(b.action==='catalogs')next={draft:d,bindings:bound,results:s.results?.zurich?{zurich:s.results.zurich}:{},errors:{},updatedAt:NOW(),...(s.zurich?{zurich:s.zurich}:{})};
 if(b.action==='quote'&&b.confirmed!==true)fail(400,'CONFIRM','Confirmá que ambas selecciones corresponden al mismo vehículo y localidad.');
 const operation={id:opaque(16),status:'pending',action:b.action,startedAt:NOW(),actorId:u.delegation?.actorId||u.id};
 const guard=companySessionGuard(active),connectionSQL=Object.values(connections).map(()=> ' AND EXISTS(SELECT 1 FROM pilot_connections WHERE id=? AND version=? AND authorized=1)').join(''),connectionValues=Object.values(connections).flatMap(c=>[c.row.id,c.row.version]);
 const reserved=await seal(env,{...p,comparison:{...next,operation}},mqlAAD(r));
 const claim=await run(env,'UPDATE work_quote_intakes SET payload=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=? AND '+archiveActiveSQL('quoteIntakes','work_quote_intakes')+' AND '+guard.sql+connectionSQL,reserved,NOW(),r.id,u.tenant_id,u.id,r.version,...guard.values,...connectionValues);
 if(claim.meta.changes!==1)fail(409,'VERSION','El pedido, la conexión o la sesión cambió. No se envió la consulta.');
 const connectionStillCurrent=async(c)=>{await fresh();if(!await first(env,'SELECT id FROM pilot_connections WHERE id=? AND version=? AND authorized=1',c.row.id,c.row.version))fail(409,'ACCESS_CHANGED','La conexión cambió antes de consultar.');};
 const ncall=(path,data)=>norteOperationalCall(connections.norte.credentials,'production',path,data,{timeoutMs:18000});
 const mcall=(action,input,state={})=>mercantilAutoProductionOperation(connections.mercantil.credentials,connections.mercantil.pas,action,input,state,{timeoutMs:18000});
 const capture=async(id,fn)=>{try{await fn();}catch(e){next.errors[id]=e.status?mqlText(e.message,700):mqlText(e.message,300)||'Revisá los datos de la compañía.';}};
 try{
  if(b.action==='catalogs'){
   await Promise.allSettled([
    capture('mercantil',async()=>{mqlCheck(connections.mercantil,'No hay una conexión de producción verificada para este Productor.');await connectionStillCurrent(connections.mercantil);let a=(await mcall('vehicles',{query:[risk.brand,risk.model].join(' '),year:Number(risk.year)})).state;a=(await mcall('schemes',{},a)).state;a=(await mcall('localities',{postal:Number(risk.postalCode)},a)).state;next.mercantilState=a;next.mercantil={vehicles:a.vehicles.datos,schemes:a.schemes,localities:a.localities.datos};}),
    capture('norte',async()=>{mqlCheck(connections.norte,'No hay una conexión de producción verificada para este Productor.');await connectionStillCurrent(connections.norte);next.norte={brands:mqlCatalog(await ncall(mqlBase+'Marcas/Lista',{}))};const province=mqlInt(d.province,1,25);mqlCheck(province&&province!==2,'Elegí la provincia de guarda para buscar sus localidades.');const rows=mqlList(await ncall('/General/Distritos/Localidades/Lista',{ProvinciaId:province}));mqlCheck(rows&&rows.length<20000,'Catálogo de localidades no interpretable.');next.norte.localities={province,rows:rows.filter(x=>String(x.NombreCompleto||'').includes(risk.postalCode)).slice(0,150).map(x=>({id:String(x.LocalidadId??x.CodigoUnivoco),label:mqlText(x.NombreCompleto||x.Nombre)}))};})
   ]);
  }
  if(['models','versions','vehicle'].includes(b.action)&&next.results.norte?.status==='quoted')fail(409,'QUOTE_EXISTS','Las condiciones de El Norte ya tienen una cotización. Conservá el resultado antes de preparar otro riesgo.');
  if(['models','versions','vehicle'].includes(b.action))await capture('norte',async()=>{
   mqlCheck(connections.norte,'Configurá primero la conexión de El Norte.');await connectionStillCurrent(connections.norte);const n=next.norte||{};
   mqlCheck(n.brands?.some(x=>x.id===d.nBrand),'Elegí una marca del catálogo.');
   if(b.action==='models'){n.models={brand:d.nBrand,rows:mqlCatalog(await ncall(mqlBase+'Modelos/Lista',{MarcaId:d.nBrand}))};delete n.versions;delete n.vehicle;d.nModel='';d.nVersion='';}
   else{mqlCheck(n.models?.brand===d.nBrand&&n.models.rows.some(x=>x.id===d.nModel),'Elegí un modelo del catálogo actual.');if(b.action==='versions'){n.versions={brand:d.nBrand,model:d.nModel,rows:mqlCatalog(await ncall(mqlBase+'SubModelos/Lista',{MarcaId:d.nBrand,ModeloId:d.nModel}))};delete n.vehicle;d.nVersion='';}
    else{mqlCheck(n.versions?.brand===d.nBrand&&n.versions.model===d.nModel&&n.versions.rows.some(x=>x.id===d.nVersion),'Elegí una versión del catálogo actual.');const raw=mqlUnwrap(await ncall(mqlBase+'SubModelos/Get',{IntNumero:Number(connections.norte.pas),MarcaId:d.nBrand,ModeloId:d.nModel,SubModeloId:d.nVersion}));mqlCheck(String(raw.Marca?.Id)===d.nBrand&&String(raw.Modelo?.Id)===d.nModel&&String(raw.SubModelo?.Id)===d.nVersion&&Array.isArray(raw.Valores)&&Array.isArray(raw.Usos),'El vehículo devuelto no coincide con la selección.');const year=raw.Valores.find(x=>Number(x.Anio)===Number(risk.year));mqlCheck(year&&mqlMoney(year.Valor)>0,'El Norte no ofrece un valor para ese año y versión.');n.vehicle={brand:d.nBrand,model:d.nModel,version:d.nVersion,label:[raw.Marca.Nombre,raw.Modelo.Nombre,raw.SubModelo.Nombre].map(x=>mqlText(x)).join(' '),year:Number(risk.year),referenceValue:String(year.Valor),uses:raw.Usos.map(x=>({id:String(x.Id),label:mqlText(x.Descripcion)})),limits:(raw.Limites||[]).map(x=>({id:String(x.Codigo),label:String(x.Importe??x.Valor??x.Codigo)})),adjustments:mqlCatalog(raw.AjustesAutomaticos||[])};d.nValue=String(year.Valor);d.nUse='';d.nRC='';d.nAdjust='';}
   }next.norte=n;
  });
  if(b.action==='quote'){
   const scope=()=>mqlCheck(risk.usage==='particular'&&details.gnc==='no'&&details.ivaCondition==='CF'&&details.paymentMethod!=='debit','Confirmá uso particular, sin GNC, consumidor final y pago por cuponera. El circuito requiere persona física titular, sin rastreador ni accesorios declarables.');
   await Promise.allSettled(['mercantil','norte'].map(async id=>{
    if(next.results[id]?.status==='quoted'||next.results[id]?.status==='no_offer')return;
    let sent=false;try{
     mqlCheck(connections[id],'No hay conexión de producción verificada.');scope();await connectionStillCurrent(connections[id]);
     if(id==='mercantil'){
      const a=next.mercantilState,v=a?.vehicles?.datos?.find(x=>String(x.infoauto)===d.mVehicle),l=a?.localities?.datos?.find(x=>String(x.id)===d.mLocality),scheme=a?.schemes?.[mqlInt(d.mScheme,0,999)];
      mqlCheck(v&&a.vehicles.year===Number(risk.year)&&l&&l.codigo_postal===Number(risk.postalCode)&&scheme&&Number.isFinite(scheme.comision)&&Number.isFinite(scheme.bonificacion),'Elegí versión, localidad y condición comercial de Mercantil.');
      const input={localidad:{codigo_postal:Number(risk.postalCode),id:l.id},vehiculo:{infoauto:Number(v.infoauto),anio:Number(risk.year),uso:1,gnc:false,rastreo:0},comision:scheme.comision,bonificacion:scheme.bonificacion,periodo:1,cuotas:1,pago:{tipo_pago:'C'},ajuste_suma:0,iva:5};
      sent=true;const q=(await mcall('quote',input,a)).result;
      mqlCheck(q.vehiculo?.infoauto===Number(v.infoauto)&&q.vehiculo?.anio===Number(risk.year)&&q.localidad?.codigo_postal===Number(risk.postalCode),'Mercantil devolvió un riesgo distinto.');
      const offers=q.resultado.filter(x=>!x.error&&mqlMoney(x.costo)>0).map(x=>({id:String(x.codigo_producto),coverage:[x.producto,x.texto].filter(Boolean).join(' · '),amountCents:mqlMoney(x.costo),installments:q.cuotas||1,periodMonths:q.periodo||1,deductible:typeof x.franquicia==='number'?String(x.franquicia):mqlText(x.franquicia),insuredCents:mqlMoney(q.suma_asegurada),inspection:x.inspeccion?.opciones?.map(x=>x.descripcion)||[]}));
      next.results[id]={status:offers.length?'quoted':'no_offer',sourceType:'insurer_api',company:'Mercantil Andina',environment:'production',reference:q.id,queriedAt:NOW(),providerDate:q.fecha_cotizacion,vehicle:v.nombre,locality:l.nombre+' · '+l.provincia,offers,notice:q.advertencia,unavailableProducts:q.resultado.filter(x=>x.error).map(x=>({coverage:x.producto,reason:x.error})),terms:{periodMonths:q.periodo||1,installments:q.cuotas||1,payment:'Cuponera por convenio',commission:scheme.comision,discount:scheme.bonificacion,adjustment:0},expiresAt:null};
     }else{
      const n=next.norte,v=n?.vehicle,l=n?.localities?.rows.find(x=>x.id===d.nLocality),use=v?.uses.find(x=>x.id===d.nUse),rc=v?.limits.find(x=>x.id===d.nRC),adjust=v?.adjustments.find(x=>x.id===d.nAdjust);
      mqlCheck(v&&v.brand===d.nBrand&&v.model===d.nModel&&v.version===d.nVersion&&v.year===Number(risk.year)&&n.localities?.province===Number(d.province)&&l&&use&&/particular/i.test(use.label)&&rc&&adjust&&mqlMoney(d.nValue)>0&&mqlInt(d.installments,1,12)&&['1','2','3'].includes(d.iibb),'Completá versión, uso particular, suma asegurada, RC, ajuste, localidad, cuotas e Ingresos Brutos de El Norte.');
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());mqlCheck(mqlDay(d.start)&&d.start>=today,'Elegí un inicio de vigencia válido, desde hoy.');
      const input={Tomador:{PersonaTipo:'F',CondicionIVA:5,CondicionIIBB:Number(d.iibb)},RamaId:4,IntNumero:Number(connections.norte.pas),Vigencia:{Id:12,FechaInicio:d.start},Cuotas:{Cantidad:Number(d.installments)},Vehiculos:[{Numero:1,MarcaId:d.nBrand,ModeloId:d.nModel,SubModeloId:d.nVersion,Anio:Number(risk.year),UsoId:Number(d.nUse),Valor:d.nValue,LimiteRC:Number(d.nRC),AjusteAutomaticoId:Number(d.nAdjust),ProvinciaId:Number(d.province),LocalidadId:Number(d.nLocality),GNC:false,Es0KM:false,Accesorios:[],Adicionales:[]}]};
      sent=true;const q=norteComparisonQuote(await ncall('/Cotizaciones/Vehiculos/Cotizar',input),connections.norte.pas,'production'),vehicle=q.vehicles[0];mqlCheck(vehicle.year===Number(risk.year)&&vehicle.brand===d.nBrand&&vehicle.model===d.nModel&&vehicle.version===d.nVersion,'El Norte devolvió un vehículo distinto.');
      next.results[id]={status:vehicle.alternatives.length?'quoted':'no_offer',sourceType:'insurer_api',company:'El Norte',environment:'production',reference:String(q.number),queriedAt:NOW(),providerDate:q.createdAt,vehicle:v.label,locality:l.label,offers:vehicle.alternatives.map(a=>({id:String(a.number),coverage:a.plan,premiumCents:mqlMoney(a.premium),cashCents:mqlMoney(a.cash),financedCents:mqlMoney(a.financed),amountCents:a.installmentVerified?mqlMoney(a.installment):null,installments:Number(d.installments),periodMonths:12,insuredCents:mqlMoney(d.nValue),deductible:a.deductible,extras:a.extras})),terms:{periodMonths:12,start:d.start,installments:Number(d.installments),payment:'Cuponera',rc:rc.label,adjustment:adjust.label},expiresAt:null};
     }
    }catch(e){next.results[id]={company:id==='norte'?'El Norte':'Mercantil Andina',...mqlError(e,sent),queriedAt:NOW(),...(sent?{attemptId:operation.id}:{} )};}
   }));
  }
 }catch(e){next.errors.general='La consulta requiere revisión. El intento queda conservado.';}
 next.operation={...operation,status:'complete',completedAt:NOW()};
 const packed=await seal(env,{...p,comparison:next},mqlAAD(r)),status=Object.values(next.results||{}).some(x=>x.status==='unknown')?'comparison_unknown':Object.values(next.results||{}).some(x=>x.status==='quoted')?'insurer_quoted':r.status;
 const finished=await run(env,'UPDATE work_quote_intakes SET payload=?,status=?,version=version+1,updated_at=? WHERE id=? AND tenant_id=? AND owner_id=? AND version=?',packed,status,NOW(),r.id,u.tenant_id,u.id,r.version+1);
 if(finished.meta.changes!==1)fail(409,'VERSION','El resultado necesita recuperación. No repitas la consulta a compañías.');
 await audit(env,u,'work.multiquote.'+b.action,r.id);await fresh();
 const latest=await first(env,'SELECT * FROM work_quote_intakes WHERE id=? AND tenant_id=? AND owner_id=?',r.id,u.tenant_id,u.id);await requireUnarchived(env,latest,'quoteIntakes',fail);
 return json({record:{id:latest.id,owner_id:latest.owner_id,version:latest.version,status:latest.status,comparison:multiquoteComparisonView(next)}});
}
