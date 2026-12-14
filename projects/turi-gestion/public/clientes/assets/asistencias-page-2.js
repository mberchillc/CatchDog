
/* cotizador de asistencia: arma el resumen y lleva a los planes */
(() => {
  const f = document.getElementById('a-form'), res = document.getElementById('resumen-viaje');
  const fecha = v => v ? v.split('-').reverse().slice(0, 2).join('/') : '';

  document.querySelectorAll('[data-destino]').forEach(a => a.addEventListener('click', () => { f.destino.value = a.dataset.destino; }));
  const ord = document.querySelectorAll('[data-orden]');
  ord.forEach(b => b.addEventListener('click', () => ord.forEach(x => x.setAttribute('aria-pressed', String(x === b)))));
})();
