
/* ficha: alternar entre cotizar online y pedir un asesor */
(() => {
  const bs = document.querySelectorAll('.f-modo button'), cot = document.getElementById('cot'), ases = document.getElementById('f-ases');
  const modo = m => { bs.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.modo === m))); cot.hidden = m !== 'yo'; ases.hidden = m !== 'asesor'; };
  bs.forEach(b => b.addEventListener('click', () => modo(b.dataset.modo)));
  document.querySelectorAll('[data-ir-asesor]').forEach(a => a.addEventListener('click', () => modo('asesor')));

})();
