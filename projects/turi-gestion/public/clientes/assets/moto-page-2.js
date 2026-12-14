

// mano del hero: la uña del índice apoya sobre el borde inferior derecho de la píldora lavanda
(() => {
  const mano = document.querySelector('.mano'), pill = document.getElementById('pill-asesor'), cont = document.querySelector('.hero-der');
  if (!mano || !pill) return;
  // la mano queda fija: se ubica al cargar; cuando la persona usa el cotizador y la caja crece, la altura de la mano se mantiene
  let usado = false, topFijo = null;
  document.getElementById('cot').addEventListener('pointerdown', () => { usado = true; }, true);
  document.getElementById('cot').addEventListener('keydown', () => { usado = true; }, true);
  function ubicar(){
    if (getComputedStyle(mano).display === 'none') return;
    const z = parseFloat(document.documentElement.style.zoom) || 1;
    const R = el => { const r = el.getBoundingClientRect(); return {left:r.left/z, right:r.right/z, top:r.top/z, bottom:r.bottom/z, height:r.height/z}; };
    const c = R(cont), p = R(pill);
    // ancho mínimo 241px; si hay más espacio a la derecha, crece hasta tocar el borde (el recorte de la imagen queda afuera)
    mano.style.width = Math.max(241, Math.ceil((c.right - p.right + 93) / (1 - 28/241)) + 2) + 'px';
    const k = mano.offsetWidth / 241, dedoX = 28 * k, dedoY = 58 * k;
    const left = p.right - 93 - dedoX - c.left, top = p.bottom + 9 - dedoY - c.top;
    mano.style.left = left + 'px'; mano.style.top = top + 'px'; mano.style.right = 'auto'; mano.style.bottom = 'auto';
  }
  window.addEventListener('resize', ubicar); window.addEventListener('load', ubicar); document.fonts && document.fonts.ready.then(ubicar); ubicar();
  // cuando el cotizador crece, la mano baja con la píldora para no taparla
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => requestAnimationFrame(ubicar)); ro.observe(document.querySelector('.hero-cot')); }
})();

/* Destacado del mes: true lo muestra, false lo oculta */
const PROMO_ACTIVA = true;

(() => {
  const S = window.TURI_SEGUROS;
// el mismo cotizador funciona en el hero y en el cierre
function iniciarCotizador(form, conParametros){window.TuriPlusFlow.mount(form,conParametros);}
  ['cot', 'cot-2'].forEach((id, i) => { const f = document.getElementById(id); if (f) iniciarCotizador(f, i === 0); });

  // guías
  const gf = document.getElementById('guia-form');

})();
