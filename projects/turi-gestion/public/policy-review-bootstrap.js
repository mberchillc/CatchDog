import {mountPolicyCompanyUpload} from './policy-company-upload.js';
import {createPolicyReviewSync} from './policy-review-sync.js';
const q=new URLSearchParams(location.search),pas=q.get('pas')||'',requested=q.get('batch')||'';
const $=s=>document.querySelector(s),launch=$('#review-launch'),area=$('#review-app');
let csrf='',prefix='',profile=null,sync=null,boot=null;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(path,method='GET',data){
 const r=await fetch('/api/pilot'+prefix+path,{method,credentials:'same-origin',headers:method==='GET'?{}:{'Content-Type':'application/json','X-Turi-CSRF':csrf},body:data?JSON.stringify(data):undefined});
 const j=await r.json();if(!r.ok)throw Object.assign(Error(j.message||'No pudimos guardar la revisión.'),{code:j.error,status:r.status});return j;
}
function message(text){const t=$('#toast');t.textContent=text;t.hidden=false;setTimeout(()=>t.hidden=true,5000);}
function exportCopy(state){const data={schemaVersion:1,ownerId:profile.user.id,batchId:boot.id,expectedVersion:sync.state().version,title:boot.title,state};const b=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(b),a=document.createElement('a');a.href=url;a.download='Turi-revision-'+boot.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);message('Copia de respaldo descargada.');}
function status(kind,value){
 const el=$('#save-state');el.textContent=kind==='saved'?`Guardado por ${value.actorName}`:kind==='saving'?'Guardando en Turi…':kind==='pending'?'Cambios pendientes de guardar':'No se guardó · conservá tu copia';
 el.classList.toggle('sync-error',kind==='error');
 if(kind==='error'){const a=$('#sync-alert');a.hidden=false;a.textContent=value.status===409?'Otra persona guardó cambios. Descargá tu copia antes de actualizar para conservar tus correcciones.':value.status===401?'Tu sesión terminó. Descargá tu copia e ingresá nuevamente para continuar.':value.message;message(a.textContent);}
}
$('#review-import-file').addEventListener('change',async e=>{
 const file=e.target.files?.[0];if(!file)return;const info=$('#review-launch-status');info.textContent='Cargando la muestra en el archivo privado…';
 try{if(file.size>3*1024*1024)throw Error('La muestra preparada supera los 3 MB.');const data=JSON.parse(await file.text());if(data.ownerId!==profile.user.id)throw Error('El archivo no corresponde al productor que estás viendo.');const r=await request('/work/policy-reviews','POST',data);const url=new URL(location.href);url.searchParams.set('pas',profile.user.id);url.searchParams.set('batch',r.batch.id);location.assign(url.href);}catch(e){info.textContent=e.message;}finally{e.target.value='';}
});
async function start(){
 const account=await request('/auth/me');csrf=account.csrf;
 if(account.user.role==='superadmin'){if(!/^[A-Za-z0-9_-]{1,100}$/.test(pas))throw Error('Entrá desde Pólizas en la vista del productor que querés revisar.');prefix='/supervision/'+pas;profile=await request('/auth/me');}
 else{if(pas&&pas!==account.user.id)throw Error('Esta revisión pertenece a otro productor.');profile=account;}
 const back=profile.supervision?'/admin/vista-pas/'+encodeURIComponent(profile.user.id)+'/#view=policies':'/privado/#view=policies';
 $('#review-launch-back').href=back;$('#review-back').href=back;
 $('#review-launch-name').textContent=profile.user.name;
 const uploadHost=$('#policy-company-upload');
 const upload=mountPolicyCompanyUpload({host:uploadHost,request,ownerId:profile.user.id,ownerName:profile.user.name,onBeforeOpen:()=>{if(sync?.state().dirty){message('Guardá la revisión actual antes de abrir una carga nueva.');return false;}launch.hidden=true;area.hidden=true;return true;},onClose:()=>{uploadHost.hidden=true;if(boot){area.hidden=false;launch.hidden=true;}else launch.hidden=false;}});
 $('#review-upload-launch').hidden=false;$('#review-upload-launch').addEventListener('click',()=>upload.open());
 document.addEventListener('click',e=>{if(e.target.closest('[data-action="company-upload"]'))upload.open();});
 if(q.get('upload')==='1')upload.open();
 const {batches}=await request('/work/policy-reviews');
 if(!batches.length){$('#review-launch-status').textContent='Todavía no hay lotes de revisión. Podés comenzar cargando PDFs por compañía.';$('#review-import-label').hidden=false;return;}
 const chosen=requested?batches.find(b=>b.id===requested):batches[0];if(!chosen)throw Error('No encontramos esa muestra en esta cartera.');
 boot=await request('/work/policy-reviews/'+chosen.id);
 try{const overview=await request('/work/overview'),pf=overview.portfolio;const total=(pf?.policies||overview.policies).filter(p=>!p.archive).length;$('#review-portfolio-context').textContent=pf?.status==='partial'?'La consulta de cartera está incompleta. Revisá el aviso en Pólizas.':`Cartera consolidada: ${total} pólizas distintas. En este lote: ${boot.policyCount} pólizas de ${boot.documentCount} PDF.`;}catch{$('#review-portfolio-context').textContent='Volvé a Pólizas para consultar el total de la cartera consolidada.';}

 const picker=$('#review-batches');picker.innerHTML=batches.map(b=>`<option value="${esc(b.id)}">${esc(b.title.replace(/\bmuestra\b/gi,'lote'))}</option>`).join('');picker.value=chosen.id;
 picker.addEventListener('change',()=>{if(sync.state().dirty&&!confirm('Hay cambios sin guardar. Descargá una copia antes de cambiar de muestra. ¿Cambiar de todos modos?')){picker.value=chosen.id;return;}const url=new URL(location.href);url.searchParams.set('batch',picker.value);location.assign(url.href);});
 sync=createPolicyReviewSync({request,ownerId:profile.user.id,batchId:boot.id,version:boot.version,onStatus:status});
 window.TuriPolicyReviewBoot={bundle:boot.bundle,textPages:boot.textPages,savedReview:boot.state};
 window.TuriPolicyReviewBridge={scheduleSave:state=>sync.schedule(state),save:async state=>{try{await sync.flush(state);message('Revisión guardada en Turi Gestión.');}catch{}},exportCopy};
 $('#review-reload').addEventListener('click',()=>{if(!sync.state().dirty||confirm('Hay cambios sin guardar. Descargá una copia antes de actualizar. ¿Actualizar de todos modos?'))location.reload();});
 window.addEventListener('beforeunload',e=>{if(sync.state().dirty){e.preventDefault();e.returnValue='';}});
 await import('./policy-review-app.js?v=company-upload-20261209');
 area.querySelector('.profile-name b').textContent=profile.user.name;area.querySelector('.profile-name small').textContent=profile.supervision?'Vista de Superadmin':'Revisión compartida';area.querySelector('.avatar').textContent=profile.user.name.split(' ').map(s=>s[0]).slice(0,2).join('');
 $('#save-state').textContent=boot.state.savedAt?`Guardado por ${boot.actorName}`:'Muestra compartida en Turi';
 if(profile.supervision){$('#review-scope').textContent='Superadmin · Viendo como '+profile.user.name;$('#review-scope').hidden=false;}
 area.hidden=q.get('upload')==='1';launch.hidden=true;if(q.get('policy'))document.dispatchEvent(new CustomEvent('turi-review-open',{detail:{policyId:q.get('policy')}}));
}
start().catch(e=>{launch.hidden=false;area.hidden=true;$('#review-launch-status').textContent=e.status===401?'Ingresá a Turi Gestión y volvé a abrir esta sección.':e.message;$('#review-launch-back').textContent=e.status===401?'Ingresar a Turi':'Volver a Turi';$('#review-launch-back').href=pas?'/admin/vista-pas/'+encodeURIComponent(pas)+'/#view=policies':'/privado/#view=policies';});
