'use strict';
// Commercial feature labels only. Authorization stays on the existing server.
window.TuriPlanTiers=(()=>{
 const pages=Object.freeze({home:'base',clients:'base',policies:'base',claims:'base',quotes:'base',tasks:'base',documents:'base',companies:'base',archive:'base',activity:'base',multiquote:'full',emission:'full',assistants:'plus'});
 const plans=Object.freeze({
  base:{label:'Base',description:'Organización de clientes, cartera, agenda y documentos. Incluido también en Full y Plus.',path:'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0 M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0'},
  full:{label:'Full',description:'Operación conectada: cotización con APIs, formularios de cliente y gestión con aseguradoras. Incluido también en Plus.',path:'M12 3 2 8l10 5 10-5-10-5 M2 12l10 5 10-5 M2 16l10 5 10-5'},
  plus:{label:'Plus',description:'Productividad avanzada, automatización y asistencia de inteligencia artificial.',path:'m13 2-9 12h7l-1 8 10-12h-7l1-8'}
 });
 let root=null,observer=null,generation=0,scheduled=false,page='';
 const id=level=>'turi-plan-description-'+level;
 function badge(level){
  const p=plans[level],b=document.createElement('span');b.className='w-plan-badge w-plan-'+level;b.dataset.planBadge=level;b.setAttribute('aria-hidden','true');b.title='Plan '+p.label+' · '+p.description;
  b.innerHTML='<svg class="w-plan-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="'+p.path+'"/></svg><span>'+p.label+'</span>';return b;
 }
 function mark(el,level){
  if(!el||!plans[level])return;
  const old=Array.from(el.children).find(x=>x.hasAttribute('data-plan-badge'));
  if(old?.dataset.planBadge!==level){old?.remove();el.append(badge(level));}
  el.dataset.planTier=level;
  const previous=(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(x=>x&&!x.startsWith('turi-plan-description-'));el.setAttribute('aria-describedby',[...previous,id(level)].join(' '));
 }
 function guide(){
  if(root.querySelector('.w-plan-guide'))return;
  const nav=root.querySelector('.w-sidebar nav');if(!nav)return;
  const el=document.createElement('details');el.className='w-plan-guide';
  el.innerHTML='<summary>Planes de Turi <span aria-hidden="true">⌄</span></summary><div class="w-plan-guide-body"></div>';
  const body=el.querySelector('.w-plan-guide-body');
  for(const [level,p]of Object.entries(plans)){const row=document.createElement('div');row.className='w-plan-guide-row';row.append(badge(level));const text=document.createElement('p');text.id=id(level);const spoken=document.createElement('span');spoken.className='w-plan-sr';spoken.textContent='Plan '+p.label+'. ';text.append(spoken,document.createTextNode(p.description));row.append(text);body.append(row);}
  const note=document.createElement('p');note.className='w-plan-guide-note';note.textContent='Full incluye Base. Plus incluye Full.';body.append(note);
  nav.before(el);
 }
 function apply(){
  if(!root?.isConnected)return;
  guide();
  for(const el of root.querySelectorAll('[data-work="nav"][data-page]'))mark(el,pages[el.dataset.page]);
  mark(root.querySelector('.w-page-heading h1'),pages[page]);
  const rules=[
   ['base','button[data-work="new"][data-type],button[data-work="edit"][data-type],button[data-work="import-clients"],button[data-work="update-renewals"],button[data-work="add-endorsement"],button[data-doc="upload"],button[data-doc="download"],button[data-doc="edit"],button[data-work="documents"],.w-page-heading button[data-action="add"]'],
   ['full','button[data-work="company-setup"],button[data-work="policy-review"],button[data-work="policy-upload"],button[data-work="emission-from-quote"],button[data-work="client-case"],button[data-mql-action],button[data-zm-action],button[data-ix],#company-access-form button[type="submit"],#zurich-setup-form button[type="submit"]'],
   ['full','button[data-emission="new"],button[data-emission="share"],button[data-emission="share-verify"],button[data-emission="incorporate"],button[data-emission="approve"],button[data-emission="dispatch"],button[data-emission="mercantil-run"],button[data-emission="norte-run"],button[data-emission="zurich-run"],button[data-emission="mercantil-document"],button[data-emission="norte-document"]'],
   ['plus','button[data-ai="toggle"],#ai-provider-panel button[type="submit"]']
  ];
  for(const [level,selector]of rules)for(const el of root.querySelectorAll(selector))mark(el,level);
 }
 function reset(){generation++;observer?.disconnect();observer=null;root=null;scheduled=false;page='';}
 function mount(host,{producer=false,section=''}={}){
  reset();if(!producer||!host)return;root=host;page=section;apply();
  const turn=generation;observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(()=>{if(turn!==generation)return;scheduled=false;apply();});});
  observer.observe(host,{childList:true,subtree:true});
 }
 return {mount,reset};
})();

