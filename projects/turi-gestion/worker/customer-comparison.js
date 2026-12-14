import {customerIssuanceEnabled} from './customer-emission.js';
import {unseal,NOW,opaque} from './security.js';
import {mercantilProductionView} from './company-setup.js';
import {norteProductionView,norteOperationalCall} from './integration-expansion.js';
import {mercantilAutoProductionOperation} from './mercantil-auto-qa.js';
import {norteComparisonQuote} from './norte-emission.js';
import {zurichMotorView,zurichMotorLoadParameters,zurichMotorQuote} from './zurich-motor.js';

// Public quotation facade. Insurer credentials and the reviewing producer are
// selected on the server. This module has no issuance or payment operation.
export const CUSTOMER_COMPANIES={mercantil:'Mercantil Andina',norte:'El Norte',zurich:'Zurich'};
export const CUSTOMER_COMPARISON_FIELDS=['nBrand','nModel','nVersion','nLocality','nUse','nRC','nAdjust','nValue','mLocality','zLocality','start','installments','iibb'];
const ccClean=(v,n=120)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):'';
const ccID=v=>/^[A-Za-z0-9_.:-]{1,50}$/.test(String(v||''))?String(v):'';
const ccInt=(v,min=1,max=999999999)=>/^\d{1,12}$/.test(String(v||''))&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null;
const ccMoney=v=>{const s=String(v??'');if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))return null;const [a,b='']=s.split('.');return Number(a)*100+Number(b.padEnd(2,'0'));};
const ccDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const ccToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const ccUnwrap=r=>r?.Resultado&&typeof r.Resultado==='object'&&!Array.isArray(r.Resultado)?{...r,...r.Resultado}:r;
const ccRows=r=>Array.isArray(r?.Resultado)?r.Resultado:Array.isArray(r)?r:[];
const ccOptions=r=>ccRows(r).slice(0,1500).filter(x=>x.Id!=null&&typeof x.Nombre==='string').map(x=>({id:String(x.Id),label:ccClean(x.Nombre,200)}));
class CustomerComparisonError extends Error{}
const ccCheck=(v,m)=>{if(!v)throw new CustomerComparisonError(m);};
const ccError=e=>e instanceof CustomerComparisonError?e.message:'No pudimos confirmar la respuesta de esta compañía. Tu Productor puede revisar el caso.';
const ccVehiclePath='/Emision/Configuracion/Vehiculos/';

async function ccConnections(env,owner,H){
 const producerId=String(env.TURI_PUBLIC_QUOTE_PRODUCER_ID||env.TURI_MASTURI_MERCANTIL_PRODUCER_ID||'');
 if(!producerId)return {};
 const producer=await H.first(env,"SELECT id,tenant_id FROM pilot_users WHERE id=? AND tenant_id=? AND role='producer' AND disabled=0",producerId,owner.tenant_id);if(!producer)return {};
 const out={};
 for(const id of Object.keys(CUSTOMER_COMPANIES)){
  const row=await H.first(env,'SELECT * FROM pilot_connections WHERE tenant_id=? AND producer_id=? AND company_id=? AND authorized=1',owner.tenant_id,producerId,id);if(!row)continue;
  try{const payload=await unseal(env,row.encrypted_payload,`connection:${row.tenant_id}:${row.producer_id}:${id}:${row.version}`);
   const ready=id==='zurich'?zurichMotorView(payload).productionVerified:(id==='mercantil'?mercantilProductionView(payload):norteProductionView(payload)).verified;
   if(!ready)continue;
   const config=payload[id==='mercantil'?'mercantilProduction':id==='norte'?'norteProduction':'zurichMotor'];
   out[id]={row,producer,payload,config,pas:String(config.pasCode||''),check:async()=>ccCheck(await H.first(env,'SELECT id FROM pilot_connections WHERE id=? AND version=? AND authorized=1 AND EXISTS(SELECT 1 FROM pilot_users WHERE id=? AND disabled=0)',row.id,row.version,producerId),'La conexión cambió. Iniciá una cotización nueva.')};
  }catch{/* An unavailable connection never exposes its private payload. */}
 }
 return out;
}
const ccNCall=(c,path,data)=>norteOperationalCall(c.config.credentials,'production',path,data,{timeoutMs:18000});
const ccMCall=(c,action,data,state={})=>mercantilAutoProductionOperation(c.config.credentials,c.pas,action,data,state,{timeoutMs:18000});
async function ccNVehicle(c,d){
 ccCheck(ccID(d.nBrand)&&ccID(d.nModel)&&ccID(d.nVersion),'Elegí marca, modelo y versión del catálogo.');
 const raw=ccUnwrap(await ccNCall(c,ccVehiclePath+'SubModelos/Get',{IntNumero:Number(c.pas),MarcaId:d.nBrand,ModeloId:d.nModel,SubModeloId:d.nVersion}));
 ccCheck(String(raw.Marca?.Id)===d.nBrand&&String(raw.Modelo?.Id)===d.nModel&&String(raw.SubModelo?.Id)===d.nVersion&&Array.isArray(raw.Valores)&&Array.isArray(raw.Usos),'El catálogo no confirmó el vehículo seleccionado.');
 return {brand:d.nBrand,model:d.nModel,version:d.nVersion,label:[raw.Marca.Nombre,raw.Modelo.Nombre,raw.SubModelo.Nombre].map(x=>ccClean(x)).join(' '),brandLabel:ccClean(raw.Marca.Nombre),modelLabel:ccClean(raw.Modelo.Nombre),versionLabel:ccClean(raw.SubModelo.Nombre),years:raw.Valores.slice(0,120).map(x=>({id:String(x.Anio),label:String(x.Anio),value:String(x.Valor)})),uses:raw.Usos.slice(0,80).map(x=>({id:String(x.Id),label:ccClean(x.Descripcion)})),limits:(raw.Limites||[]).slice(0,40).map(x=>({id:String(x.Codigo),label:String(x.Importe??x.Valor??x.Codigo)})),adjustments:ccOptions(raw.AjustesAutomaticos||[])};
}
async function ccNLocalities(c,d){
 ccCheck(ccInt(d.provinceId,1,25)&&Number(d.provinceId)!==2&&/^\d{4}$/.test(d.postalCode),'Elegí provincia y código postal de guarda.');
 const raw=ccRows(await ccNCall(c,'/General/Distritos/Localidades/Lista',{ProvinciaId:Number(d.provinceId)}));
 return raw.filter(x=>String(x.NombreCompleto||'').includes(d.postalCode)).slice(0,150).map(x=>({id:String(x.LocalidadId??x.CodigoUnivoco),label:ccClean(x.NombreCompleto||x.Nombre,200)}));
}
export async function customerComparisonCatalog(env,owner,input,H){
 const d=input.product||{},stage=String(input.stage||''),cs=await ccConnections(env,owner,H);
 if(['brands','models','versions','vehicle'].includes(stage)){
  const c=cs.norte;ccCheck(c,'El catálogo de El Norte no está disponible. Podés pedir asesoramiento.');await c.check();
  if(stage==='brands')return {source:'El Norte',rows:ccOptions(await ccNCall(c,ccVehiclePath+'Marcas/Lista',{}))};
  ccCheck(ccID(d.nBrand),'Elegí una marca.');
  if(stage==='models')return {source:'El Norte',rows:ccOptions(await ccNCall(c,ccVehiclePath+'Modelos/Lista',{MarcaId:d.nBrand}))};
  ccCheck(ccID(d.nModel),'Elegí un modelo.');
  if(stage==='versions')return {source:'El Norte',rows:ccOptions(await ccNCall(c,ccVehiclePath+'SubModelos/Lista',{MarcaId:d.nBrand,ModeloId:d.nModel}))};
  return {source:'El Norte',vehicle:await ccNVehicle(c,d)};
 }
 ccCheck(stage==='conditions'&&['auto','camioneta'].includes(input.productType)&&ccInt(d.year,1980,new Date().getFullYear())&&/^\d{4}$/.test(d.postalCode)&&ccClean(d.brand).length>1&&ccClean(d.model).length>0,'Completá vehículo, año y código postal.');
 const results={};await Promise.all(Object.keys(CUSTOMER_COMPANIES).map(async id=>{
  const c=cs[id];if(!c){results[id]={status:'unavailable',message:'Conexión temporalmente no disponible.'};return;}
  try{await c.check();
   if(id==='mercantil'){
    const a=(await ccMCall(c,'vehicles',{query:[ccClean(d.brand),ccClean(d.model)].join(' '),year:Number(d.year)})).state;
    const b=await ccMCall(c,'localities',{postal:Number(d.postalCode)},a);
    results[id]={status:'ready',vehicles:a.vehicles.datos.map(v=>({id:String(v.infoauto),label:ccClean(v.nombre,220)})),localities:b.state.localities.datos.map(v=>({id:String(v.id),label:[v.nombre,v.provincia,v.codigo_postal].join(' · ')}))};
   }else if(id==='norte')results[id]={status:'ready',vehicle:await ccNVehicle(c,d),localities:await ccNLocalities(c,d)};
   else{const p=await zurichMotorLoadParameters(env,c.producer,c.config);results[id]={status:'ready',plans:p.plans.map(v=>({id:v.id,label:v.label})),localities:p.localities.filter(v=>v.postal===d.postalCode).slice(0,150).map(v=>({id:v.key,label:v.label+' · '+v.postal}))};}
   await c.check();
  }catch(e){results[id]={status:'unavailable',message:ccError(e)};}
 }));return {providers:results};
}

export async function enrichCustomerComparison(env,row,p,input,H){
 const d=p.productData||{},cs=await ccConnections(env,row,H),stamp=NOW(),results={},snapshot={version:1,reviewerId:null,quotedAt:stamp,expiresAt:stamp+86400000,results};
 const scope=['auto','camioneta'].includes(p.productType)&&d.usage==='particular'&&d.taxCondition==='CF'&&d.gnc==='no'&&d.tracker==='no'&&d.accessories==='no'&&input.confirmVehicle===true;
 await Promise.all(Object.keys(CUSTOMER_COMPANIES).map(async id=>{
  const c=cs[id];let sent=false;
  if(!scope){results[id]={company:CUSTOMER_COMPANIES[id],status:'needs_review',message:'Este riesgo requiere asesoramiento personal antes de cotizar.'};return;}
  if(!c){results[id]={company:CUSTOMER_COMPANIES[id],status:'unavailable',message:'No hay una respuesta conectada disponible para este intento.'};return;}
  try{await c.check();let result;
   if(id==='mercantil'){
    let state=(await ccMCall(c,'vehicles',{query:[d.brand,d.model].join(' '),year:Number(d.year)})).state;
    const vehicle=state.vehicles.datos.find(x=>String(x.infoauto)===d.infoauto);ccCheck(vehicle,'Confirmá la versión exacta de Mercantil / InfoAuto.');
    state=(await ccMCall(c,'localities',{postal:Number(d.postalCode)},state)).state;
    const locality=state.localities.datos.find(x=>String(x.id)===d.mLocality&&x.codigo_postal===Number(d.postalCode));ccCheck(locality,'Elegí la localidad de Mercantil correspondiente al código postal.');
    state=(await ccMCall(c,'schemes',{},state)).state;const scheme=state.schemes.find(x=>Number.isFinite(x.comision)&&Number.isFinite(x.bonificacion));ccCheck(scheme,'La compañía no confirmó condiciones comerciales.');
    const request={localidad:{codigo_postal:Number(d.postalCode),id:locality.id},vehiculo:{infoauto:Number(d.infoauto),anio:Number(d.year),uso:1,gnc:false,rastreo:0},comision:scheme.comision,bonificacion:scheme.bonificacion,periodo:1,cuotas:1,pago:{tipo_pago:'C'},ajuste_suma:0,iva:5};
    sent=true;state=(await ccMCall(c,'quote',request,state)).state;const q=state.quote;
    ccCheck(q.vehiculo?.infoauto===Number(d.infoauto)&&q.vehiculo?.anio===Number(d.year)&&q.localidad?.codigo_postal===Number(d.postalCode),'La cotización no confirmó el vehículo y la guarda.');
    result={status:'quoted',company:CUSTOMER_COMPANIES[id],reference:String(q.id),referenceType:'insurer_quote',terms:{periodMonths:q.periodo||1,installments:q.cuotas||1,payment:'Cuponera por convenio'},offers:q.resultado.filter(x=>!x.error&&ccMoney(x.costo)>0).map(x=>({id:String(x.codigo_producto),coverage:[x.producto,x.texto].filter(Boolean).join(' · '),amountCents:ccMoney(x.costo),amountLabel:'Premio del período',installmentCents:q.cuotas===1?ccMoney(x.costo):null,installments:q.cuotas||1,periodMonths:q.periodo||1,insuredCents:ccMoney(q.suma_asegurada),deductible:String(x.franquicia??''),coverages:[],extras:[]})),notice:ccClean(q.advertencia,1000)};
    p.liveQuote={status:'quoted',reviewerId:c.row.producer_id,account:c.pas,state,quotedAt:stamp,expiresAt:snapshot.expiresAt};
   }else if(id==='norte'){
    const vehicle=await ccNVehicle(c,d),localities=await ccNLocalities(c,d),locality=localities.find(x=>x.id===d.nLocality),year=vehicle.years.find(x=>x.id===d.year),use=vehicle.uses.find(x=>x.id===d.nUse&&/particular/i.test(x.label)),rc=vehicle.limits.find(x=>x.id===d.nRC),adjust=vehicle.adjustments.find(x=>x.id===d.nAdjust);
    ccCheck(locality&&year&&use&&rc&&adjust&&ccMoney(d.nValue)>0&&ccInt(d.installments,1,12)&&['1','2','3'].includes(d.iibb)&&ccDay(d.start)&&d.start>=ccToday(),'Revisá localidad, uso, suma, responsabilidad civil, ajuste, cuotas, Ingresos Brutos e inicio de El Norte.');
    ccCheck(vehicle.brandLabel.toLowerCase()===d.brand.toLowerCase()&&vehicle.modelLabel.toLowerCase()===d.model.toLowerCase(),'La marca o modelo de El Norte no coincide con el vehículo declarado.');
    const request={Tomador:{PersonaTipo:'F',CondicionIVA:5,CondicionIIBB:Number(d.iibb)},RamaId:4,IntNumero:Number(c.pas),Vigencia:{Id:12,FechaInicio:d.start},Cuotas:{Cantidad:Number(d.installments)},Vehiculos:[{Numero:1,MarcaId:d.nBrand,ModeloId:d.nModel,SubModeloId:d.nVersion,Anio:Number(d.year),UsoId:Number(d.nUse),Valor:d.nValue,LimiteRC:Number(d.nRC),AjusteAutomaticoId:Number(d.nAdjust),ProvinciaId:Number(d.provinceId),LocalidadId:Number(d.nLocality),GNC:false,Es0KM:false,Accesorios:[],Adicionales:[]}]};
    sent=true;const q=norteComparisonQuote(await ccNCall(c,'/Cotizaciones/Vehiculos/Cotizar',request),c.pas,'production'),v=q.vehicles[0];ccCheck(v.year===Number(d.year)&&v.brand===d.nBrand&&v.model===d.nModel&&v.version===d.nVersion,'El Norte devolvió un vehículo distinto.');
    result={status:'quoted',company:CUSTOMER_COMPANIES[id],reference:String(q.number),referenceType:'insurer_quote',terms:{periodMonths:12,installments:null,requestedInstallments:Number(d.installments),payment:'Cuponera',start:d.start,rc:rc.label,adjustment:adjust.label},offers:v.alternatives.map(x=>({id:String(x.number),coverage:x.plan,amountCents:Number(d.installments)===1?ccMoney(x.cash):ccMoney(x.financed),amountLabel:Number(d.installments)===1?'Premio anual contado':'Premio anual financiado',cashCents:ccMoney(x.cash),financedCents:ccMoney(x.financed),premiumCents:ccMoney(x.premium),installmentCents:x.installmentVerified?ccMoney(x.installment):null,installments:x.installmentsVerified?x.installments:null,periodMonths:12,insuredCents:ccMoney(d.nValue),deductible:x.deductible,extras:x.extras,coverages:[]}))};
   }else{
    ccCheck(ccDay(d.birthDate),'Completá la fecha de nacimiento real para consultar Zurich.');const params=await zurichMotorLoadParameters(env,c.producer,c.config);ccCheck(/^\d{1,12}$/.test(d.infoauto),'Confirmá el código InfoAuto de tu vehículo.');
    const quoted=[];for(const plan of params.plans){
     const desired=Number(env.TURI_PUBLIC_ZURICH_COMMISSION??15),commission=desired>=plan.commissionMin&&desired<=plan.commissionMax?desired:plan.commissionMin;
     sent=true;const q=await zurichMotorQuote(c.config.credentials,params,{plan:plan.id,infoauto:d.infoauto,year:Number(d.year),locality:d.zLocality,postal:d.postalCode,birth:d.birthDate,commission:String(commission)},'production','TURI-WEB-'+row.id+'-'+plan.id);
     quoted.push(q);
    }
    result={status:'quoted',company:CUSTOMER_COMPANIES[id],reference:quoted.map(x=>x.reference).join(' / '),referenceType:'turi_request',terms:{periodMonths:1,installments:null,payment:'Estado de Cuenta · plan mensual'},offers:quoted.flatMap((q,i)=>q.offers.map(x=>({...x,id:params.plans[i].id+':'+x.id,plan:params.plans[i].label,reference:q.reference,installmentCents:null}))),notice:'Referencia de consulta Turi; Zurich no informó un número de presupuesto persistido. El premio del período y el premio anual se muestran por separado.'};
   }
   await c.check();result.status=result.offers.length?'quoted':'no_offer';result.selfServiceAvailable=customerIssuanceEnabled(env,id);result.sourceType='insurer_api';result.environment='production';result.queriedAt=NOW();result.expiresAt=snapshot.expiresAt;result.connectionVersion=c.row.version;results[id]=result;snapshot.reviewerId=c.row.producer_id;
  }catch(e){results[id]={company:CUSTOMER_COMPANIES[id],status:sent?'unconfirmed':'needs_data',message:ccError(e),queriedAt:NOW()};}
 }));
 return {...p,liveComparison:snapshot};
}
export function customerComparisonView(s){
 if(!s)return null;return {quotedAt:s.quotedAt,expiresAt:s.expiresAt,providers:Object.entries(CUSTOMER_COMPANIES).map(([id,company])=>{const {connectionVersion,...safe}=s.results?.[id]||{status:'unavailable'};return {id,company,...safe};})};
}
export function customerComparisonSelection(p,selection){
 if(!p.liveComparison||typeof selection!=='string')return null;const [companyId,...parts]=selection.split(':'),r=p.liveComparison.results?.[companyId],offer=r?.offers?.find(x=>x.id===parts.join(':'));
 if(r?.status!=='quoted'||r.environment!=='production'||r.sourceType!=='insurer_api'||r.expiresAt<NOW()||!offer||!Number.isSafeInteger(offer.amountCents)||offer.amountCents<=0)return null;
 return {companyId,company:CUSTOMER_COMPANIES[companyId],quoteId:offer.reference||r.reference,periodMonths:offer.periodMonths||r.terms.periodMonths,installments:offer.installments??r.terms.installments??null,insuredAmount:offer.insuredCents==null?null:offer.insuredCents/100,reviewerId:p.liveComparison.reviewerId,option:{...offer,label:offer.coverage},snapshot:{...r,selectedOffer:offer}};
}
