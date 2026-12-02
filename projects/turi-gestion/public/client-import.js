const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function openClientImport(ctx){
 return new Promise(resolve=>{
  let file,preview,busy=false;const total={create:0,append:0,skip:0};
  const dialog=document.createElement('dialog');dialog.className='w-dialog';dialog.style.cssText='width:min(920px,94vw);max-height:90vh;overflow:auto';
  dialog.innerHTML=`<div style="padding:24px"><h2>Importar clientes</h2><p>Destino: <strong>${esc(ctx.user.name)}</strong>. Se conservan las fichas actuales. Esta carga no emite pólizas ni envía mensajes a los clientes.</p><label>Planilla de clientes preparada para Turi<input id="client-import-file" type="file" accept=".json,application/json"></label><p id="client-import-status" role="status">Elegí el archivo para ver el resultado antes de importar.</p><div id="client-import-preview" style="max-height:48vh;overflow:auto"></div><p id="client-import-error" role="alert" class="error"></p><div class="row" style="margin-top:20px"><button type="button" id="client-import-cancel">Cancelar</button><button type="button" id="client-import-start" class="primary" disabled>Importar clientes</button></div></div>`;
  document.body.append(dialog);dialog.showModal();
  const field=dialog.querySelector('#client-import-file'),status=dialog.querySelector('#client-import-status'),error=dialog.querySelector('#client-import-error'),start=dialog.querySelector('#client-import-start'),cancel=dialog.querySelector('#client-import-cancel');
  const finish=result=>{dialog.close();dialog.remove();resolve(result);};
  cancel.addEventListener('click',()=>{if(!busy)finish(null);});dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)finish(null);});
  field.addEventListener('change',async()=>{
   file=null;preview=null;start.disabled=true;error.textContent='';dialog.querySelector('#client-import-preview').innerHTML='';const selected=field.files?.[0];if(!selected)return;
   try{
    if(selected.size>1024*1024)throw Error('El archivo supera el máximo de 1 MB.');
    const parsed=JSON.parse(await selected.text());if(parsed.ownerId!==ctx.user.id)throw Error('La planilla corresponde a otro productor. Cambiá al perfil correcto antes de importarla.');
    status.textContent='Revisando coincidencias…';const result=await ctx.request('/work/clients/import','POST',{...parsed,mode:'preview'});file=parsed;preview=result;
    status.textContent=`${result.counts.create} nuevos · ${result.counts.append} fichas para completar · ${result.counts.skip} ya importados · ${result.counts.review} para revisar.`;
    dialog.querySelector('#client-import-preview').innerHTML='<table class="w-table"><thead><tr><th>Cliente</th><th>Resultado</th></tr></thead><tbody>'+result.entries.map(e=>`<tr><td>${esc(e.name)}</td><td>${esc(e.reason)}</td></tr>`).join('')+'</tbody></table>';
    start.disabled=result.counts.review>0||!(result.counts.create+result.counts.append);if(result.counts.review)error.textContent='Revisá las coincidencias indicadas antes de importar.';
   }catch(e){status.textContent='La importación no comenzó.';error.textContent=e.message;}
  });
  start.addEventListener('click',async()=>{
   if(busy||!file||!preview)return;busy=true;start.disabled=true;cancel.disabled=true;field.disabled=true;error.textContent='';
   try{
    for(let offset=0;offset<file.clients.length;offset+=10){
     const clients=file.clients.slice(offset,offset+10),expected=preview.entries.slice(offset,offset+10);
     const result=await ctx.request('/work/clients/import','POST',{...file,clients,expected,mode:'commit',confirmed:true});
     for(const row of result.results)if(row.status in total)total[row.status]++;
     status.textContent=`Revisados ${Math.min(offset+10,file.clients.length)} de ${file.clients.length}. Guardados: ${total.create} nuevos y ${total.append} fichas completadas.`;
     if(!result.complete)throw Error('Una ficha cambió durante la carga o se alcanzó un límite. Los registros guardados se conservan; volvé a elegir el archivo para continuar sin duplicarlos.');
    }
    finish(total);
   }catch(e){error.textContent=e.message;status.textContent+= ' Elegí otra vez el archivo para actualizar la vista previa y continuar.';file=null;preview=null;field.value='';}
   finally{busy=false;cancel.disabled=false;field.disabled=false;}
  });
 });
}
