
/* Escala proporcional: entre 1008 y 1440 px de ancho toda la página se reduce como el diseño de 1440 */
(() => {
  const ajustar = () => { const w = window.innerWidth; document.documentElement.style.zoom = (w >= 1008 && w < 1440) ? (w / 1440).toFixed(4) : ''; };
  ajustar(); window.addEventListener('resize', ajustar);
})();
