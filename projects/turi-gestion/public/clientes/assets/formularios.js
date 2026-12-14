'use strict';
(()=>{
 const {call,key,advisor,esc}=window.TuriPlusFlow;
 const back=document.createElement('button');back.type='button';back.className='plus-back';back.textContent='← Volver';back.addEventListener('click',()=>{if(document.querySelector('.plus-flow [data-plus=back]'))window.TuriPlusFlow.back();else if(history.length>1)history.back();else location.href='index.html';});document.body.append(back);
 document.querySelectorAll('a[href="https://wa.me/"]').forEach(a=>a.href=advisor());
 document.querySelectorAll('form').forEach(form=>{
  if(form.classList.contains('cot')||form.id==='buscar')return;
  const consent=document.createElement('label');consent.className='plus-form-consent';consent.innerHTML='<input type="checkbox" data-advisor-consent required><span>Autorizo a Turi y a Mauro Berchi a usar mis datos para responder esta consulta.</span>';form.append(consent);
  const result=document.createElement('p');result.className='plus-form-result';result.setAttribute('role','status');result.hidden=true;form.append(result);
  const requestKey=key();let busy=false;
  form.addEventListener('submit',async e=>{e.preventDefault();e.stopImmediatePropagation();if(busy)return;if(!form.reportValidity())return;
   const fields=[...form.querySelectorAll('input:not([type=checkbox]),textarea,select')],read=(re)=>fields.find(f=>re.test(f.name||f.id||f.type))?.value?.trim()||'',name=read(/nombre|name/i),phone=read(/tel|phone/i),email=read(/email|correo/i),notes=fields.map(f=>(f.name||f.id||f.type)+': '+f.value).join(' · ');
   if(!name||(!phone&&!email)){result.textContent='Completá nombre y WhatsApp o correo. También podés contactarnos directamente por WhatsApp.';result.hidden=false;return;}
   const productType=location.pathname.includes('asistencias')?'asistencia_viajero':location.pathname.includes('moto')?'moto':'otro';busy=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);
   try{await call('submit',{requestKey,productType,product:{description:notes},contact:{name,phone,email},consent:true,notes,tracking:{landing:'clientes-asesor'}});result.textContent='Recibimos tu consulta. Tu asesor la continuará personalmente.';result.hidden=false;form.querySelectorAll('input,textarea,select').forEach(f=>f.disabled=true);}
   catch(err){result.textContent=err.message;result.hidden=false;form.querySelectorAll('button').forEach(b=>b.disabled=false);}finally{busy=false;}
  },true);
 });
 document.querySelectorAll('.btn-comprar').forEach(b=>{b.textContent='Consultar este plan';b.addEventListener('click',()=>window.open(advisor('Quiero consultar un plan de asistencia al viajero'),'_blank','noopener'));});
})();
