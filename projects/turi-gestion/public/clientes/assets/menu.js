/* Menú de celular: abre y cierra el panel de las 3 rayitas */
(() => {
  const btn = document.querySelector('.menu-btn'), panel = document.getElementById('menu-movil');
  if (!btn || !panel) return;
  const cerrar = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; btn.focus(); };
  btn.addEventListener('click', () => { panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.body.style.overflow = 'hidden'; panel.querySelector('a,button').focus(); });
  panel.querySelector('.menu-cerrar').addEventListener('click', cerrar);
  panel.querySelectorAll('a').forEach(a => a.addEventListener('click', () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) cerrar(); });
})();
