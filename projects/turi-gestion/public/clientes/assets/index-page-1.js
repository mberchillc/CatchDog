
(() => {
  const form = document.getElementById('buscar'), q = document.getElementById('q'), sug = document.getElementById('sug'), mic = document.getElementById('mic');
  let opciones = [], activo = -1;
  function destino(op){
    if (op.tipo === 'asistencia') return 'asistencias.html';
    if (op.tipo === 'seguro') return 'seguros.html?seguro=' + op.id + '#cotizador';
    return 'seguros.html?q=' + encodeURIComponent(op.texto) + '#cotizador';
  }
  function pintar(){
    const texto = q.value;
    opciones = [];
    if (turiEsAsistencia(texto)) opciones.push({tipo:'asistencia', nombre:'Asistencia al viajero', meta:'Asistencias'});
    turiBuscar(texto).slice(0, 6).forEach(s => opciones.push({tipo:'seguro', id:s.id, nombre:s.nombre, icon:s.icon, auto:s.auto, meta: s.auto ? 'Cotización online' : 'Te cotiza un asesor'}));
    if (texto.trim() && !opciones.length) opciones.push({tipo:'libre', texto, nombre:'Contale a un asesor: “' + texto.trim() + '”', meta:'Lo buscamos por vos'});
    sug.innerHTML = '';
    opciones.forEach((op, i) => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'option'); if (i === activo) b.classList.add('activo');
      const bg = op.tipo === 'asistencia' ? '#DCEBF7' : op.auto ? '#D6F2E2' : '#E4E2FA';
      const ico = op.icon ? turiIcon(op.icon) : turiIcon(op.tipo === 'asistencia' ? '<path d="M2 16l20-6-4 8zM8 14l3-6 3 3"/>' : '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>');
      b.innerHTML = '<span class="sug-ico" style="background:' + bg + '">' + ico + '</span><span></span><span class="sug-meta"></span>';
      b.children[1].textContent = op.nombre; b.children[2].textContent = op.meta;
      b.addEventListener('click', () => { location.href = destino(op); });
      li.appendChild(b); sug.appendChild(li);
    });
    sug.hidden = !opciones.length;
    q.setAttribute('aria-expanded', String(!sug.hidden));
  }
  q.addEventListener('input', () => { activo = -1; pintar(); });
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && opciones.length){ e.preventDefault(); activo = (activo + 1) % opciones.length; pintar(); }
    if (e.key === 'ArrowUp' && opciones.length){ e.preventDefault(); activo = (activo - 1 + opciones.length) % opciones.length; pintar(); }
    if (e.key === 'Escape'){ sug.hidden = true; }
  });
  document.addEventListener('click', e => { if (!form.contains(e.target)) sug.hidden = true; });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!q.value.trim()) { q.focus(); return; }
    pintar(); location.href = destino(opciones[Math.max(activo, 0)]);
  });
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) mic.title = 'Escribí lo que necesitás: el dictado se activa en Chrome y Safari';
  mic.addEventListener('click', () => {
    if (!SR) { q.focus(); return; }
    try {
      const r = new SR(); r.lang = 'es-AR'; r.interimResults = true;
      mic.classList.add('escuchando');
      r.onresult = ev => { q.value = Array.from(ev.results).map(x => x[0].transcript).join(' '); pintar(); };
      r.onend = r.onerror = () => { mic.classList.remove('escuchando'); q.focus(); };
      r.start();
    } catch (e) { mic.classList.remove('escuchando'); q.focus(); }
  });
})();
