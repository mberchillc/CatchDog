import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {fixture,ui,wait,PAS,PEER,ADMIN} from './support/supervision-fixture.mjs';
const source=readFileSync('public/plan-tiers.js','utf8');
test('distintivos iguales para distintos PAS y su supervisión, sin modificar permisos ni registros',async()=>{
 const f=await fixture(),pas=await ui(f,{page:'clients'}),peer=await ui(f,{as:PEER,page:'clients'}),mirror=await ui(f,{as:ADMIN,producerId:PAS,page:'clients'}),admin=await ui(f,{as:ADMIN,page:'clients'});
 try{
  const levels=w=>Array.from(w.document.querySelectorAll('.w-sidebar nav [data-plan-tier]')).map(el=>[el.dataset.page,el.dataset.planTier]);
  assert.deepEqual(levels(pas.w),levels(mirror.w));assert.deepEqual(levels(pas.w),levels(peer.w));
  for(const w of [pas.w,peer.w,mirror.w]){
   assert.equal(w.document.querySelector('[data-page="clients"]').dataset.planTier,'base');
   assert.equal(w.document.querySelector('[data-page="multiquote"]').dataset.planTier,'full');
   assert.equal(w.document.querySelector('[data-page="assistants"]').dataset.planTier,'plus');
   assert.equal(w.document.querySelector('.w-page-heading h1').dataset.planTier,'base');
   assert.equal(w.document.querySelector('.w-plan-guide').open,false);
  }
  assert.equal(admin.w.document.querySelectorAll('[data-plan-tier]').length,0);
  assert.equal(pas.calls.filter(x=>x.method!=='GET').length,0);assert.equal(peer.calls.filter(x=>x.method!=='GET').length,0);
  pas.w.document.querySelector('[data-page="assistants"]').click();
  await wait(()=>pas.w.document.querySelector('#ai-connections .ai-provider[data-plan-tier="plus"]'));
  assert.equal(pas.w.document.querySelectorAll('.ai-provider[data-plan-tier="plus"]').length,5);
  assert.equal(pas.w.document.querySelector('.w-page-heading h1').dataset.planTier,'plus');
  assert.equal(pas.calls.filter(x=>x.method!=='GET').length,0);
 }finally{pas.close();peer.close();mirror.close();admin.close();}
});
test('repintar formularios conserva manejadores, nombres accesibles, estados y etiquetas únicas',async()=>{
 const dom=new JSDOM('<main id="pilot"><aside class="w-sidebar"><nav><button data-work="nav" data-page="clients">Clientes</button></nav></aside><div class="w-page-heading"><h1>Clientes</h1></div><div id="w-body"><button data-mql-action="quote" disabled aria-describedby="existing">Cotizar</button></div></main>',{runScripts:'outside-only'}),w=dom.window;w.eval(source);
 try{
  const host=w.document.querySelector('#pilot');w.TuriPlanTiers.mount(host,{producer:true,section:'clients'});const quote=host.querySelector('[data-mql-action]');assert.equal(quote.disabled,true);assert.equal(quote.dataset.planTier,'full');assert.equal(quote.getAttribute('aria-describedby'),'existing turi-plan-description-full');
  assert.equal(quote.querySelector('[data-plan-badge]').getAttribute('aria-hidden'),'true');
  let clicks=0;const clients=host.querySelector('[data-page="clients"]');clients.addEventListener('click',()=>clicks++);clients.click();assert.equal(clicks,1);
  host.querySelector('#w-body').innerHTML='<button data-emission="share">Compartir planilla</button><button data-emission="save">Guardar</button>';
  await new Promise(r=>setTimeout(r,5));assert.equal(host.querySelector('[data-emission="share"]').dataset.planTier,'full');assert.equal(host.querySelector('[data-emission="save"]').hasAttribute('data-plan-tier'),false);
  host.querySelector('[data-emission="share"]').append(w.document.createElement('i'));await new Promise(r=>setTimeout(r,5));assert.equal(host.querySelector('[data-emission="share"]').querySelectorAll('[data-plan-badge]').length,1);
  w.TuriPlanTiers.reset();host.querySelector('#w-body').innerHTML='<button data-mql-action="quote">Otro ámbito</button>';await new Promise(r=>setTimeout(r,5));assert.equal(host.querySelector('[data-mql-action]').hasAttribute('data-plan-tier'),false);
 }finally{w.close();}
});

