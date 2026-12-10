'use strict';
window.TuriCompanySetup=(()=>{
 let ctx;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={username:'Usuario API',password:'Contraseña API',subscriptionKey:'Subscription Key',clientId:'Client ID',clientSecret:'Client Secret',apiKey:'Clave o token API'};
 const limits={pasCode:120,taxId:20,portalUser:160,portalPassword:512,username:160,password:512,subscriptionKey:256,clientId:160,clientSecret:4096,apiKey:4096};
 const input=(label,name,{value='',type='text',extra='',configured=false}={})=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="${limits[name.replace('api_','')]||512}" autocomplete="off" spellcheck="false" ${configured?'placeholder="Guardado; vacío conserva el valor"':''} ${extra.replace(/\s*maxlength="[^"]*"/g,'')}></label>`;
 const active=(saved)=>ctx?.user.id===saved.user.id&&ctx?.user.role==='producer';
 function requestLink(company){const email=company.setup.contactEmail;if(!email)return '';const subject='Integración API de '+company.name+' con Turi Gestión';const body='Hola, solicito el procedimiento para integrar Turi Gestión con mi código PAS. Necesito documentación vigente, credenciales autorizadas de prueba, consulta de cartera/pólizas/vencimientos y cotización. Por favor, confirmen requisitos, permisos y canal seguro para entregar credenciales.';return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;}
 function guide(company){const s=company.setup,contact=requestLink(company);return `<section class="w-span"><h3>Cómo obtener el acceso de ${esc(company.name)}</h3><p>${esc(s.summary)}</p><ol>${s.steps.map(v=>`<li>${esc(v)}</li>`).join('')}</ol><div class="row"><a href="${esc(s.documentation)}" target="_blank" rel="noopener noreferrer">Documentación o canal oficial ↗</a>${contact?`<a href="${esc(contact)}">Preparar pedido por correo</a>`:`<a href="${esc(company.portal)}" target="_blank" rel="noopener noreferrer">Abrir portal del PAS ↗</a>`}</div></section>`;}
 function qaControls(company){
  const today=new Date().toISOString().slice(0,10),cutoff=company.setup.qaDataCutoff;
  const to=/^\d{4}-\d{2}-\d{2}$/.test(cutoff||'')&&cutoff<today?cutoff:today;
  const from=new Date(Date.parse(to+'T00:00:00Z')-6*86400000).toISOString().slice(0,10);
  const branches=company.setup.qaBranches||[];
  const branchField=branches.length?`<select name="qa_branch"><option value="">Elegí una rama</option>${branches.map(b=>`<option value="${esc(b.code)}" ${b.code===5?'selected':''}>${esc(b.name)} (${esc(b.code)})</option>`).join('')}</select>`:'<input name="qa_branch" type="number" min="1" max="999" placeholder="Número informado por Mercantil">';
  const notice=cutoff?`<p class="small">Mercantil informó que su copia de TEST contiene datos hasta el ${esc(cutoff.split('-').reverse().join('/'))}. Proponemos una semana anterior a ese corte; podés cambiarla. Esta información fue revisada el ${esc((company.setup.qaDataReviewedOn||'').split('-').reverse().join('/'))}.</p>`:'';
  return `<section class="w-span"><h3>Consultas de prueba · Mercantil</h3>${notice}<p>Primero verificamos que el usuario API incluya tu código de productor. Estos resultados pertenecen a TEST y se muestran por separado de tu cartera de trabajo.</p><div class="w-form"><label>Consulta<select name="qa_service"><option value="productor">Verificar cuenta del productor</option><option value="operaciones">Operaciones y pólizas</option><option value="cobranzas">Cobranzas</option><option value="rechazos">Rechazos de pago</option><option value="comisiones">Comisiones acreditadas</option></select></label><label>Página<input name="qa_page" type="number" min="1" max="10000" value="1"></label><label>Desde<input name="qa_from" type="date" value="${from}"></label><label>Hasta<input name="qa_to" type="date" value="${to}"></label><label>Rama · sólo para comisiones${branchField}</label></div><p class="small">Consultas de hasta 31 días y 20 resultados por página. Guardamos la configuración; los resultados de TEST no se importan ni modifican pólizas.</p><button type="submit" value="read">Guardar y consultar TEST</button><div id="mercantil-qa-result" role="status"></div></section>`;
 }
 function qaResult(result){
  const rows=(result.records||[]).map(r=>`<tr><td>${esc(r.policy)}${r.endorsement?` / ${esc(r.endorsement)}`:''}</td><td>${esc(r.insured||'—')}</td><td>${esc(r.date||'—')}</td><td>${r.amount===null?'—':esc(r.amount.toLocaleString('es-AR',{maximumFractionDigits:2}))+' '+esc(r.currency)}</td><td>${esc(r.detail||'—')}</td></tr>`).join('');
  return `<h4>Cuenta verificada en TEST · ${esc(result.producerName)}</h4><p>${esc(result.message)}</p>${Array.isArray(result.records)?`<p>${result.totalRecords?`Página ${esc(result.page)} de ${esc(result.totalPages)} · `:''}${esc(result.totalRecords)} registros informados por Mercantil.</p>${rows?`<div class="table-wrap"><table><thead><tr><th>Póliza / endoso</th><th>Asegurado</th><th>Fecha</th><th>Importe</th><th>Detalle</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p>Mercantil no devolvió registros para este período.</p>'}`:''}`;
 }
 function norteControls(record){
  const p=record.norteSandbox||{};
  return `<section class="w-span"><h3>El Norte · Sandbox</h3><p>${p.verified?'Productor verificado: '+esc(p.producerName)+'.':p.authenticated?'Acceso autenticado; atribución al productor pendiente.':'Acceso pendiente de verificar.'}</p><p>Consultá las pólizas de prueba de tu código de productor. Los resultados se muestran por separado de tu cartera real.</p><div class="w-form"><label>Rama<select name="norte_branch"><option value="4">Autos</option><option value="3">Motos</option></select></label><label>Página<input name="norte_page" type="number" min="1" max="10000" value="1"></label></div><p class="small">Hasta 20 resultados por página. Esta consulta no crea, modifica ni importa pólizas. Producción, cotización y emisión se habilitan por separado.</p><button type="submit" value="norte" class="primary">Guardar y verificar Sandbox de El Norte</button><div id="norte-result" role="status"></div></section>`;
 }
 function norteResult(result){
  const rows=(result.records||[]).map(r=>`<tr><td>${esc(r.policy)}</td><td>${esc(r.branch)}</td><td>${esc(r.insured)}</td><td>${esc(r.from)} / ${esc(r.to)}</td><td>${esc(r.detail)}</td></tr>`).join('');
  return `<h4>Sandbox · ${result.pasAttributionVerified?'Productor '+esc(result.producerName):'Acceso autenticado'}</h4><p>${esc(result.message)}</p><p>${esc(result.totalRecords)} registros · página ${esc(result.page)} de ${esc(result.totalPages)}.</p>${rows?`<div class="table-wrap"><table><thead><tr><th>Póliza</th><th>Rama</th><th>Tomador</th><th>Vigencia</th><th>Detalle</th></tr></thead><tbody>${rows}</tbody></table></div>`:''}`;
 }

 function atmControls(record){
  const p=record.atmDevelopment||{};
  return `<section class="w-span"><h3>ATM · Desarrollo</h3><p>${p.verified?'Vendedor verificado: '+esc(p.producerName)+'.':'Vendedor pendiente de verificar.'}</p><div class="w-form"><label>Vendedor API · diez dígitos<input name="atmVendorCode" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" ${p.vendorConfigured?'placeholder="Guardado: '+esc(p.vendorHint)+'; vacío conserva"':'required placeholder="Incluí los ceros iniciales"'}></label><label>Planes a consultar<select name="atmSection"><option value="3">Autos</option><option value="4">Motos</option></select></label></div><p class="small">Usá sólo las credenciales de Desarrollo. Horario informado por ATM: lunes a viernes de 8 a 18. Verificamos usuario y vendedor antes de mostrar los planes. Cotización, emisión y producción siguen pendientes.</p><div class="row"><button type="submit" value="atm-verify" class="primary">Guardar y verificar Desarrollo de ATM</button><button type="submit" value="atm-plans">Guardar y consultar planes de ATM</button></div><div id="atm-development-result" role="status"></div></section>`;
 }
 function atmResult(r){
  return `<h4>ATM Desarrollo · ${esc(r.producerName)}</h4><p>${esc(r.message)}</p><p>Permiso de inspección informado por ATM: ${r.inspectionAllowed?'habilitado':'no habilitado'}. Su circuito en Turi requiere integración adicional.</p>${r.plans.length?`<div class="table-wrap"><table><thead><tr><th>Plan</th><th>Descripción</th><th>Forma de pago</th></tr></thead><tbody>${r.plans.map(p=>`<tr><td>${esc(p.code)}</td><td>${esc(p.description)}</td><td>${esc(p.payment)}</td></tr>`).join('')}</tbody></table></div>`:'<p>ATM no devolvió planes para esta sección.</p>'}`;
 }

 async function open(companyId){
  if(companyId==='zurich'&&window.TuriZurichSetup)return window.TuriZurichSetup.open(ctx);
  const saved=ctx;if(!saved||saved.user.role!=='producer')return;
  const company=saved.companies.find(c=>c.id===companyId);if(!company?.setup?.priority)return;
  const d=await saved.request('/company-setup/'+encodeURIComponent(companyId));if(!active(saved))return;
  const r=d.record,apiFields=company.setup.apiFields||['username','password','apiKey'];
  saved.modal((companyId==='mercantil'?'Configurar accesos · ':'Configurar API de prueba · ')+company.name,`<form id="company-access-form" class="w-form" autocomplete="off" data-company="${esc(companyId)}" data-version="${r.version}"><p class="w-span">Tu código PAS identifica tu cartera. Podés guardar el acceso que usás en el portal y completar las credenciales API cuando la compañía las habilite.</p>${input('Código PAS'+(r.pasConfigured?' · cambiar sólo si corresponde':''),'pasCode',{extra:r.pasConfigured?'maxlength="120" placeholder="Código resguardado; vacío conserva el actual"':'required maxlength="120"'})}${input('CUIT del titular (opcional)','taxId',{value:r.taxId,extra:'maxlength="20" inputmode="numeric"'})}${r.pasConfigured?`<p class="small w-span">Código guardado: ${esc(r.pasHint)}. Versión ${r.version}.</p>`:''}<h3 class="w-span">Acceso al portal PAS · opcional</h3>${input('Usuario con el que ingresás a tu perfil PAS','portalUser',{configured:r.portalConfigured,extra:'maxlength="160"'})}${input('Contraseña del portal PAS','portalPassword',{type:'password',configured:r.portalConfigured})}<p class="w-form-hint w-span">Los dos campos vacíos conservan el acceso guardado. Para reemplazarlo, completá ambos. Guardar este acceso deja la conexión API pendiente de validación.</p><details class="w-span" ${Object.values(r.apiConfigured).some(Boolean)?'open':''}><summary><strong>${companyId==="mercantil"?"Credenciales API de TEST":companyId==="norte"?"Credenciales API de Sandbox":companyId==="atm"?"Credenciales API de Desarrollo":"Credenciales API de integración"} · completar cuando las tengas</strong></summary><p class="small">Usá los datos habilitados por ${esc(company.name)} para el servicio de integración. Si la compañía confirma que coinciden con los del portal, podés cargarlos también aquí.</p><div class="w-form">${apiFields.map(key=>input(labels[key],'api_'+key,{type:key==='username'||key==='clientId'?'text':'password',configured:r.apiConfigured[key]})).join('')}</div></details>${company.setup.validation==='mercantil_qa'?qaControls(company):''}${guide(company)}<label class="check w-span"><input type="checkbox" name="authorized" required><span>Confirmo que este código y estos accesos me pertenecen o que tengo autorización para gestionarlos desde Turi.</span></label><p class="w-form-hint w-span">Los accesos se guardan cifrados y pertenecen a tu cuenta. Cada servicio requiere comprobar sus permisos y la atribución a tu cartera.</p><p id="company-access-progress" class="w-span" role="status" hidden></p><div id="dialog-error" class="error w-span" role="alert"></div><div class="w-form-actions w-span"><button type="button" data-work="close">Cancelar</button><button type="submit" value="save">Guardar configuración</button>${company.setup.validation==='mercantil_qa'?'<button type="submit" class="primary" value="test">Guardar y probar acceso QA</button>':''}</div></form>`);
  const f=document.querySelector('#company-access-form');
  if(companyId==='atm')f.querySelector('#company-access-progress').insertAdjacentHTML('beforebegin',atmControls(r));
  if(companyId==='norte')f.querySelector('#company-access-progress').insertAdjacentHTML('beforebegin',norteControls(r));
  if(company.setup.validation==='mercantil_qa'&&window.TuriMercantilAutoQa){f.querySelector('#company-access-progress').insertAdjacentHTML('beforebegin',window.TuriMercantilAutoQa.html());window.TuriMercantilAutoQa.mount(f,saved,r,active);}
  if(companyId==='mercantil'&&window.TuriMercantilProduction)window.TuriMercantilProduction.mount(f,saved,r,active);
  if(['mercantil','norte'].includes(companyId)&&window.TuriIntegrationExpansion)window.TuriIntegrationExpansion.mount(f,saved,r,active,companyId);
  const clearQa=()=>{for(const id of ['#mercantil-qa-result','#norte-result','#atm-development-result']){const result=f.querySelector(id);if(result)result.textContent='';}};
  f.addEventListener('input',clearQa);f.addEventListener('change',clearQa);
  f.addEventListener('submit',async event=>{
   event.preventDefault();event.stopPropagation();if(f.dataset.busy==='1'||!active(saved))return;
   f.dataset.busy='1';for(const button of f.querySelectorAll('button[type="submit"]'))button.disabled=true;
   const err=f.querySelector('#dialog-error'),progress=f.querySelector('#company-access-progress');err.textContent='';clearQa();progress.hidden=false;progress.textContent='Guardando configuración…';let persisted=false;
   try{
    const values=new FormData(f),api=Object.fromEntries(apiFields.map(k=>[k,String(values.get('api_'+k)||'')]));
    const result=await saved.request('/company-setup/'+encodeURIComponent(companyId),'POST',{expectedVersion:Number(f.dataset.version),pasCode:String(values.get('pasCode')||''),taxId:String(values.get('taxId')||''),portalUser:String(values.get('portalUser')||''),portalPassword:String(values.get('portalPassword')||''),api,...(companyId==='atm'?{atmVendorCode:String(values.get('atmVendorCode')||'')}:{ }),authorized:f.elements.authorized.checked});
    if(!active(saved)||document.querySelector('#company-access-form')!==f)return;persisted=true;f.dataset.version=String(result.record.version);
    if(['atm-verify','atm-plans'].includes(event.submitter?.value)){
     progress.textContent='Verificando el vendedor y consultando los planes con ATM Desarrollo…';
     const testResult=await saved.request('/connections/'+encodeURIComponent(result.record.id)+'/atm-development','POST',{expectedVersion:result.record.version,environment:'development',authorized:true,action:event.submitter.value==='atm-verify'?'verify':'plans',section:Number(values.get('atmSection')||3)});
     if(!active(saved)||document.querySelector('#company-access-form')!==f)return;
     f.dataset.version=String(testResult.connectionVersion);f.querySelector('#atm-development-result').innerHTML=atmResult(testResult);
    }else if(event.submitter?.value==='norte'){
     progress.textContent='Autenticando y verificando el productor con El Norte en Sandbox…';
     const testResult=await saved.request('/connections/'+encodeURIComponent(result.record.id)+'/norte-sandbox','POST',{expectedVersion:result.record.version,environment:'sandbox',authorized:true,action:'verify',query:{branch:Number(values.get('norte_branch')),page:Number(values.get('norte_page'))}});
     if(!active(saved)||document.querySelector('#company-access-form')!==f)return;
     f.dataset.version=String(testResult.connectionVersion);f.querySelector('#norte-result').innerHTML=norteResult(testResult);
    }else if(event.submitter?.value==='read'){
     progress.textContent='Verificando la cuenta y consultando Mercantil en TEST…';
     const branch=String(values.get('qa_branch')||'');
     const testResult=await saved.request('/connections/'+encodeURIComponent(result.record.id)+'/mercantil-qa/read','POST',{expectedVersion:result.record.version,authorized:true,service:String(values.get('qa_service')||'productor'),page:Number(values.get('qa_page')||1),from:String(values.get('qa_from')||''),to:String(values.get('qa_to')||''),...(branch?{branch:Number(branch)}:{})});
     if(!active(saved)||document.querySelector('#company-access-form')!==f)return;
     f.querySelector('#mercantil-qa-result').innerHTML=qaResult(testResult);
    }else if(event.submitter?.value==='test'){
     progress.textContent='Comprobando el acceso con Mercantil en TEST…';
     const testResult=await saved.request('/connections/'+encodeURIComponent(result.record.id)+'/mercantil-qa','POST',{expectedVersion:result.record.version,useSaved:true,authorized:true});
     if(!active(saved)||document.querySelector('#company-access-form')!==f)return;await saved.changed(testResult.message);
    }else await saved.changed(result.message);
   }catch(e){if(!active(saved)||document.querySelector('#company-access-form')!==f)return;if(e.status===401){saved.expired(e);return;}err.textContent=(persisted?'La configuración quedó guardada. ':'')+e.message;}
   finally{for(const field of f.querySelectorAll('input'))if(field.name==='portalUser'||field.name==='portalPassword'||field.name.startsWith('api_'))field.value='';f.dataset.busy='0';progress.textContent='';progress.hidden=true;for(const button of f.querySelectorAll('button[type="submit"]'))button.disabled=false;}
  });
 }
 return {configure(options){ctx=options},open,reset(){ctx=null;}};
})();
