export const UPLOAD_COMPANIES=[
{id:'mercantil',name:'Mercantil Andina',aliases:['mercantil andina']},{id:'zurich',name:'Zurich Argentina',aliases:['zurich']},{id:'segunda',name:'La Segunda',aliases:['la segunda']},{id:'federacion',name:'Federación Patronal',aliases:['federacion patronal']},{id:'sancor',name:'Sancor Seguros',aliases:['sancor seguros']},{id:'atm',name:'ATM',aliases:['atm seguros','atm compania']},{id:'rus',name:'Río Uruguay Seguros',aliases:['rio uruguay']},{id:'woranz',name:'Woranz',aliases:['woranz']},{id:'norte',name:'El Norte',aliases:['el norte seguros','el norte s a','el norte sociedad']},{id:'sancristobal',name:'San Cristóbal',aliases:['san cristobal']}];
export const PDF_UPLOAD_LIMIT=100,PDF_FILE_LIMIT=10*1024*1024;
export const normalizePdfText=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export async function pdfHash(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
const pdfField=(value=null,pages=[],evidence='Sin identificar en la lectura; completar o confirmar con el original.',status)=>({value,status:status||(value===null?'no_consta':'por_revisar'),pages,evidence});
function candidate(pages,regex,convert=x=>x){const found=[];for(const p of pages){for(const m of p.text.matchAll(new RegExp(regex.source,regex.flags.includes('g')?regex.flags:regex.flags+'g'))){const v=convert(m[1].trim());if(v!==null&&v!=='')found.push({value:v,page:p.page,evidence:m[0].slice(0,300)});}}const values=[...new Set(found.map(x=>x.value))];if(!values.length)return pdfField();const f=found[0];return pdfField(values.length===1?f.value:null,[...new Set(found.map(x=>x.page))],values.length===1?f.evidence:'Más de un valor posible: '+values.join(' / '),values.length===1?'por_revisar':'contradictorio');}
const dateValue=s=>{const a=s.match(/^(\d{2})[\/.-](\d{2})[\/.-](\d{4})$/);if(!a)return null;const d=a[3]+'-'+a[2]+'-'+a[1];return Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d?d:null;};
export function policyFromPdf(document,pages,company){
 const fields=['number','endorsement','section','startsOn','endsOn','endCondition','extensionUntil','issuedOn','premiumCents','totalCents','currency','paymentMethod','installmentsCount','paymentPlan'],p={id:'PDF-'+document.sha256.slice(0,32),documentId:document.id,company:pdfField(company.name,[],'Compañía seleccionada por el Productor; confirmar contra el PDF.','informado_por_pas')};
 for(const k of fields)p[k]=pdfField();
 p.number=candidate(pages,/\bP[ÓO]LIZA(?:\s*(?:N[ÚU]MERO|NRO\.?|N[°º.]?))?\s*[:#-]?\s*([0-9][0-9A-Z./-]{2,48})/gi);
 p.endorsement=candidate(pages,/\bENDOSO(?:\s*(?:NRO\.?|N[°º.]?))?\s*[:#-]?\s*([0-9][0-9A-Z./-]{0,30})/gi);
 p.section=candidate(pages,/\b(?:SECCI[ÓO]N|RAMO)\s*:\s*([^\n]{3,65})/gi);
 p.startsOn=candidate(pages,/\b(?:INICIO\s+DE\s+VIGENCIA|VIGENCIA\s+DESDE)\s*:?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/gi,dateValue);
 p.endsOn=candidate(pages,/\b(?:FIN\s+DE\s+VIGENCIA|VIGENCIA\s+HASTA)\s*:?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/gi,dateValue);
 p.issuedOn=candidate(pages,/\bFECHA\s+DE\s+EMISI[ÓO]N\s*:?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/gi,dateValue);
 p.parties=['tomador','asegurado','beneficiario'].map(role=>({role,...Object.fromEntries(['name','dni','cuit','birthDate','address','email','phone'].map(k=>[k,pdfField()])),note:'Rol pendiente de individualizar; no se presume que coincida con otro.'}));
 p.risks=[{item:pdfField(1,[],'Espacio de revisión; confirmar cantidad de ítems.'),...Object.fromEntries(['description','address','scope','mobility','adjustmentPercent','adjustmentClause'].map(k=>[k,pdfField()])),coverages:[Object.fromEntries(['name','sumInsuredCents','currency','scope','deductible'].map(k=>[k,pdfField()]))]}];
 p.warnings=[{code:'lectura_de_texto_para_revisar',detail:'Sólo se leyó texto de las primeras '+pages.length+' páginas. Los datos detectados son candidatos y no una extracción completa de coberturas, personas o importes.',action:'Revisar el original y completar los campos antes de confirmar. No se presume cobertura vigente.',pages:pages.map(p=>p.page)}];
 p.installments=[];p.rolesNotIdentified=[];return p;
}
let pdfLibrary;
export async function readPolicyPdf(file,company,{library,isCurrent=()=>true,onTask=()=>{}}={}){
 if(!company||!UPLOAD_COMPANIES.some(x=>x.id===company.id))throw Error('Elegí una compañía.');
 if(!/\.pdf$/i.test(file.name)||file.size>PDF_FILE_LIMIT||file.size<8)throw Error('Usá un PDF de hasta 10 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer());if(new TextDecoder().decode(bytes.slice(0,8)).indexOf('%PDF-')!==0)throw Error('El archivo no tiene una cabecera PDF válida.');
 const sha256=await pdfHash(bytes);if(!isCurrent())throw Error('Lectura detenida.');
 const lib=library||await(pdfLibrary||=import('/vendor/pdfjs/pdf.min.mjs'));lib.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.min.mjs';
 const task=lib.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true,useWasm:false,standardFontDataUrl:'/vendor/pdfjs/standard_fonts/',wasmUrl:'/vendor/pdfjs/wasm/',stopAtErrors:true});onTask(task);let doc;
 try{
  doc=await task.promise;if(doc.numPages<1||doc.numPages>1000)throw Error('La cantidad de páginas excede lo admitido.');
  const pages=[];
  for(let n=1;n<=Math.min(5,doc.numPages);n++){if(!isCurrent())throw Error('Lectura detenida.');const page=await doc.getPage(n),content=await page.getTextContent();let text='',y=null;
   for(const x of content.items){if(typeof x.str!=='string')continue;const nextY=x.transform?.[5];if(y!==null&&nextY!==undefined&&Math.abs(nextY-y)>3)text+='\n';text+=x.str+(x.hasEOL?'\n':' ');y=nextY??y;if(text.length>200000)throw Error('Una página supera el límite de texto; requiere revisión individual.');}
   pages.push({page:n,text:text.trim()});page.cleanup?.();
  }
  if(!pages.some(p=>p.text.replace(/\s/g,'').length>=15))throw Error('Sin texto utilizable en las primeras 5 páginas. PDF escaneado o imagen: requiere revisión manual.');
  const text=normalizePdfText(pages.map(p=>p.text).join('\n')),detected=UPLOAD_COMPANIES.filter(c=>c.aliases.some(a=>text.includes(a)));
  if(detected.length===1&&detected[0].id!==company.id)throw Error('El texto identifica '+detected[0].name+'. Seleccionalo en esa compañía.');
  const document={id:'DOC-'+sha256.slice(0,32),filename:file.name,sha256,pages:doc.numPages,bytes:file.size,readPages:pages.length};
  return {document,pages,policy:policyFromPdf(document,pages,company)};
 }catch(e){if(e.name==='PasswordException')throw Error('El PDF está protegido. Guardá una copia sin contraseña y volvé a cargarla.');throw e;}
 finally{onTask(null);await task.destroy();}
}
export async function pdfReviewPacket(entries,ownerId,company){
 const ordered=[...entries].sort((a,b)=>a.document.sha256.localeCompare(b.document.sha256)),key=await pdfHash(new TextEncoder().encode(ordered.map(x=>x.document.sha256).join(':')));
 return {ownerId,sourceId:'pdf-text-v1:'+company.id+':'+key.slice(0,40),title:company.name+' · PDF para revisar',bundle:{schemaVersion:1,method:'browser_pdf_text_v1',paidApiUsed:false,productionImported:false,ingestion:{kind:'pdf_text_v1',companyId:company.id,requiresReview:true,maxPages:5},documents:ordered.map(x=>x.document),policies:ordered.map(x=>x.policy)},textPages:Object.fromEntries(ordered.map(x=>[x.document.id,x.pages]))};
}
