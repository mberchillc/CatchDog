'use strict';
window.TuriZurichEmission=(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(v/100);
 const field=(label,key,value='',type='text')=>'<label>'+esc(label)+'<input data-zurich-field="'+key+'" type="'+type+'" value="'+esc(value)+'" maxlength="180" autocomplete="off"></label>';
 const select=(label,key,rows,value='')=>'<label>'+esc(label)+'<select data-zurich-field="'+key+'">'+rows.map(([k,l])=>'<option value="'+esc(k)+'" '+(String(value)===String(k)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
 const bool=[['','Elegir'],['false','No'],['true','Sí']];
 const actions={catalogs:'Cargar planes y localidades por código postal',quote:'Cotizar con Zurich',review:'Preparar y revisar orden',submit:'Enviar orden a TEST',newQuote:'Nueva cotización conservando el intento'};
 function render(state){
  const s=state.record?.zurichOperational||{},v=state.providerDraft||{},action=v.z_action||'catalogs',val=k=>v[k]||'',catalog=s.catalog||{},blocked=s.operation?.status==='pending'||s.uncertain||s.receipt;
  let result='',fields='';
  if(action==='catalogs')fields='<p>Se buscan las localidades por los códigos postales guardados en Bien y Contacto. Podés volver a esos pasos, corregirlos, guardar y actualizar el catálogo.</p>';
  if(['quote','review','submit'].includes(action)){
   fields=select('Plan Zurich','z_plan',[['','Elegir'],...(catalog.plans||[]).map(x=>[x.id,x.label])],val('z_plan'))+select('Localidad de guarda','z_locality',[['','Elegir'],...(catalog.localities||[]).map(x=>[x.key,x.label+' · '+x.postal])],val('z_locality'))+field('Código InfoAuto confirmado','z_infoauto',val('z_infoauto'))+field('Comisión habilitada (%)','z_commission',val('z_commission'),'number');
  }
  if(['review','submit'].includes(action)){
   fields+=select('Alternativa de la cotización','z_package',[['','Elegir'],...(s.quote?.offers||[]).map(x=>[x.id,x.coverage+' · '+money(x.amountCents)])],val('z_package'))+
    field('Nombre','z_name',val('z_name'))+field('Apellido','z_surname',val('z_surname'))+
    select('Sexo registral','z_sex',[['','Elegir'],['F','Femenino'],['M','Masculino']],val('z_sex'))+
    select('Localidad del tomador','z_holderLocality',[['','Elegir'],...(catalog.holderLocalities||[]).map(x=>[x.key,x.label+' · '+x.postal])],val('z_holderLocality'))+
    field('Calle del domicilio legal','z_street',val('z_street'))+field('Número','z_number',val('z_number'))+
    select('Combustible confirmado','z_fuel',[['','Elegir'],['N','Nafta']],val('z_fuel'))+
    select('Nacionalidad confirmada','z_nationality',[['','Elegir'],['1','Argentina']],val('z_nationality'))+
    select('Condición de IVA confirmada','z_iva',[['','Elegir'],['1','Consumidor final']],val('z_iva'))+
    select('Persona políticamente expuesta','z_pep',[['','Elegir'],['S','Sí'],['N','No']],val('z_pep'))+
    select('Sujeto obligado','z_obligated',bool,val('z_obligated'))+
    select('Formulario de lavado/PEP presentado','z_laundering',bool,val('z_laundering'))+
    select('Prima anual superior a $40.000 (campo del contrato Zurich)','z_over40',bool,val('z_over40'));
  }
  if(s.lastError)result+='<p class="error" role="alert">'+esc(s.lastError.message)+'</p>';
  if(s.quote)result+='<p><strong>Cotización '+esc(s.environment==='test'?'TEST':'de producción')+'</strong> · '+esc(s.quote.reference)+' · '+s.quote.offers.length+' alternativas. Premio para '+esc(s.quote.terms.periodDays)+' días. No se informó cantidad de cuotas.</p>';
  if(s.review)result+='<section class="ei-note"><h3>Orden preparada '+esc(s.review.environment==='test'?'para TEST':'sin emisión real')+'</h3><p>'+esc(s.review.holder)+' · '+esc(s.review.plate)+'<br>'+esc(s.review.coverage)+' · '+money(s.review.amountCents)+'</p><p>Estado de Cuenta de Zurich. La revisión vence en diez minutos. Editar datos, condiciones o documentos exige revisar nuevamente.</p>'+(action==='submit'?'<label class="check"><input id="zurich-order-confirm" type="checkbox"><span>Revisé esta orden y la documentación. Confirmo enviar únicamente al ambiente TEST, sin cobertura real.</span></label>':'')+'</section>';
  if(s.uncertain||s.operation?.status==='pending')result+='<p class="ei-note">Intento pendiente de aclaración con Zurich. Conservamos su referencia '+esc(s.uncertain?.transaction||'')+'. No se reenviará automáticamente.</p>';
  if(s.receipt)result+='<p class="ei-note">'+esc(s.receipt.message)+'<br>Propuesta: '+esc(s.receipt.proposal||'no informada')+' · Referencia de póliza: '+esc(s.receipt.policyReference||'no informada')+' · '+(s.receipt.requiresInspection?'Zurich requiere inspección.':'Revisar resultado con Zurich.')+'</p>';
  const env=s.environment||val('z_env')||'production';
  return '<section class="ei-section" id="zurich-emission" data-pas-stages="9"><h2>Preparar emisión con Zurich.</h2><p>Auto usado, persona física titular con DNI, nacionalidad argentina, consumidor final, nafta y uso particular, sin GNC, rastreador ni accesorios. Pago por Estado de Cuenta.</p><p><strong>La emisión real sigue pendiente del ensayo completo con Zurich.</strong> Producción permite cotizar y preparar la orden. TEST permite ensayarla cuando Zurich valide el acceso.</p>'+(!state.record?'<p>Guardá primero el expediente.</p>':'<div class="ei-fields">'+(s.environment?'<p>Ambiente: '+esc(env)+'</p>':select('Ambiente del expediente','z_env',[['production','Producción · preparar sin emitir'],['test','TEST · sin cobertura real']],env))+select('Operación','z_action',Object.entries(actions),action)+fields+'</div>'+result+'<button type="button" class="primary" data-emission="zurich-run" '+(state.busy||blocked||action==='submit'&&env!=='test'?'disabled':'')+'>'+esc(actions[action])+'</button>')+'</section>';
 }
 function delivery(state){return '<h2>Entrega de Zurich.</h2><p>La emisión real y la entrega del PDF oficial siguen pendientes del ensayo completo en TEST. Una propuesta, un número de preemisión o un resultado de prueba no confirman cobertura.</p>'+(state.record?.zurichOperational?.receipt?'<p>Respuesta de TEST guardada en este expediente. No se entrega al cliente como póliza.</p>':'');}
 return {render,delivery};
})();


