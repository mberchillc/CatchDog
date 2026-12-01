'use strict';
window.TuriMercantilProduction=(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function html(record){
  const p=record.production||{},to=new Date().toISOString().slice(0,10),from=new Date(Date.parse(to+'T00:00:00Z')-6*86400000).toISOString().slice(0,10);
  return `<section id="mercantil-production" class="w-span"><details ${p.configured?'open':''}><summary><strong>Mercantil · Producción · accesos y cartera</strong></summary><p id="mp-state" role="status">${p.verified?'Consultas de producción habilitadas para '+esc(p.producerName)+'.':'Pendiente de configurar y verificar con Mercantil.'}</p><p>Guardá aquí las credenciales de Producción entregadas por Mercantil. Se conservan separadas de TEST. Esta conexión permite consultar información real. Para cotizar, inspeccionar y emitir Autos, abrí Formularios y emisión: cada orden requiere tu revisión y confirmación.</p>${!record.id?'<p>Primero guardá la configuración de la compañía para crear su ficha.</p>':''}<div class="w-form"><label>Código PAS habilitado en Producción<input name="mp_pas" maxlength="12" inputmode="numeric" autocomplete="off" placeholder="${p.pasConfigured?'Guardado '+esc(p.pasHint)+'; vacío conserva el actual':'Código indicado por Mercantil'}"></label><label>Usuario API de Producción<input name="mp_username" maxlength="160" autocomplete="off" spellcheck="false" placeholder="${p.configured?'Guardado; vacío conserva el valor':''}"></label><label>Contraseña API de Producción<input name="mp_password" type="password" maxlength="512" autocomplete="off" placeholder="${p.configured?'Guardada; vacío conserva el valor':''}"></label><label>Subscription Key de Producción<input name="mp_subscriptionKey" type="password" maxlength="256" autocomplete="off" placeholder="${p.configured?'Guardada; vacío conserva el valor':''}"></label></div><p class="small">Para reemplazar credenciales completá los tres campos juntos. Vacíos conservan los datos de producción guardados. Marcá la autorización al pie del formulario antes de operar.</p><button type="button" data-mp-action="configure" ${record.id?'':'disabled'}>Guardar producción y verificar productor</button><h4>Consultar información de producción</h4><div class="w-form"><label>Consulta<select name="mp_service"><option value="productor">Verificar cuenta del productor</option><option value="operaciones">Operaciones y pólizas</option><option value="cobranzas">Cobranzas</option><option value="rechazos">Rechazos de pago</option><option value="comisiones">Comisiones acreditadas</option></select></label><label>Página<input name="mp_page" type="number" min="1" max="10000" value="1"></label><label>Desde<input name="mp_from" type="date" value="${from}"></label><label>Hasta<input name="mp_to" type="date" value="${to}"></label><label>Rama · sólo para comisiones<input name="mp_branch" type="number" min="1" max="999" placeholder="Número informado por Mercantil"></label></div><p class="small">Hasta 31 días por consulta y 20 resultados por página. Los resultados se muestran aquí, sin alterar ni importar pólizas.</p><button type="button" data-mp-action="read" ${p.verified?'':'disabled'}>Consultar producción</button><div id="mp-result" role="status"></div></details></section>`;
 }
 function resultHtml(result){
  const rows=(result.records||[]).map(r=>`<tr><td>${esc(r.policy)}${r.endorsement?` / ${esc(r.endorsement)}`:''}</td><td>${esc(r.insured||'—')}</td><td>${esc(r.date||'—')}</td><td>${Number.isFinite(r.amount)?esc(r.amount.toLocaleString('es-AR',{maximumFractionDigits:2}))+' '+esc(r.currency):'—'}</td><td>${esc(r.detail||'—')}</td></tr>`).join('');
  return `<h4>Producción · ${esc(result.producerName)}</h4><p>${esc(result.message)}</p>${Array.isArray(result.records)?`<p>${esc(result.totalRecords)} registros. Página ${esc(result.page)}${result.totalPages?' de '+esc(result.totalPages):''}.</p>${rows?`<div class="table-wrap"><table><thead><tr><th>Póliza / endoso</th><th>Asegurado</th><th>Fecha</th><th>Importe</th><th>Detalle</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p>Mercantil no devolvió registros para este período.</p>'}`:''}`;
 }
 function mount(form,saved,record,active){
  form.querySelector('#company-access-progress').insertAdjacentHTML('beforebegin',html(record));
  const root=form.querySelector('#mercantil-production'),present=()=>active(saved)&&document.querySelector('#company-access-form')===form;
  let production=record.production||{};
  const clear=()=>{root.querySelector('#mp-result').textContent='';};
  form.addEventListener('input',clear);form.addEventListener('change',clear);
  root.addEventListener('click',async event=>{
   const button=event.target.closest('[data-mp-action]');if(!button||form.dataset.busy==='1'||!present())return;
   const err=form.querySelector('#dialog-error'),progress=form.querySelector('#company-access-progress');err.textContent='';clear();
   if(!form.elements.authorized.checked){err.textContent='Marcá la autorización para gestionar estos accesos desde Turi.';return;}
   const values=new FormData(form),action=button.dataset.mpAction;
   const data={expectedVersion:Number(form.dataset.version),environment:'production',authorized:true,action};
   if(action==='configure'){
    data.pasCode=String(values.get('mp_pas')||'');
    data.credentials=Object.fromEntries(['username','password','subscriptionKey'].map(k=>[k,String(values.get('mp_'+k)||'')]));
   }else{
    const branch=String(values.get('mp_branch')||'');
    data.query={service:String(values.get('mp_service')||'productor'),page:Number(values.get('mp_page')||1),from:String(values.get('mp_from')||''),to:String(values.get('mp_to')||''),...(branch?{branch:Number(branch)}:{})};
   }
   const buttons=[...form.querySelectorAll('button')].map(b=>[b,b.disabled]);for(const [b] of buttons)b.disabled=true;
   form.dataset.busy='1';progress.hidden=false;progress.textContent=action==='configure'?'Verificando el productor con Mercantil en producción…':'Consultando Mercantil en producción…';
   try{
    const result=await saved.request('/connections/'+encodeURIComponent(record.id)+'/mercantil-production','POST',data);
    if(!present())return;
    form.dataset.version=String(result.connectionVersion);
    if(result.production){production=result.production;root.querySelector('#mp-state').textContent='Consultas de producción habilitadas para '+production.producerName+'.';root.querySelector('[name="mp_pas"]').placeholder='Guardado '+production.pasHint+'; vacío conserva el actual';}
    root.querySelector('#mp-result').innerHTML=resultHtml(result);
   }catch(e){if(!present())return;if(e.status===401){saved.expired(e);return;}err.textContent=e.message;}
   finally{
    for(const name of ['mp_username','mp_password','mp_subscriptionKey','mp_pas'])root.querySelector('[name="'+name+'"]').value='';
    form.dataset.busy='0';progress.hidden=true;progress.textContent='';for(const [b,disabled] of buttons)b.disabled=disabled;
    root.querySelector('[data-mp-action="read"]').disabled=!production.verified;
   }
  });
 }
 return {mount};
})();
