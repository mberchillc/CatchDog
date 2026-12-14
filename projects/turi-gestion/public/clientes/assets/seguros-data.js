/* Catálogo de seguros para el buscador (landing y cotizador).
   auto: true = precio al instante online · false = lo cotiza un asesor.
   Ajustar esta lista con los productos reales de TURI. */
window.TURI_SEGUROS = [
  { id:"auto",  nombre:"Auto", label:"auto", auto:true,  kw:"auto coche vehiculo camioneta", icon:'<path d="M3 15v-3l2-5h14l2 5v3zM3 15v3h3v-3M18 15v3h3v-3M7 12h10"/>' },
  { id:"moto",  nombre:"Moto", label:"moto", auto:false,  kw:"moto motocicleta scooter", icon:'<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16l5-6h4l4 6M13 6h3l-1.5 4"/>' },
  { id:"ap",    nombre:"Accidentes personales", label:"accidentes personales", auto:false, kw:"accidentes personales ap", icon:'<circle cx="12" cy="5" r="2"/><path d="M12 8v6M8 11h8M12 14l-3 6M12 14l3 6"/>' },
  { id:"hogar", nombre:"Hogar", label:"hogar", auto:false, kw:"hogar casa depto departamento inquilino alquiler incendio robo", icon:'<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5"/>' },
  { id:"bici",  nombre:"Bici y monopatín", label:"bici y monopatín", auto:false, kw:"bici bicicleta monopatin", icon:'<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h6l2 7M10 9L8.5 6H7M12 16l4-7"/>' },
  { id:"cel",   nombre:"Celular y notebook", label:"celular y notebook", auto:false, kw:"celular telefono notebook compu tecnologia tablet", icon:'<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>' },
  { id:"com",   nombre:"Comercio y pyme", label:"comercio y pyme", auto:false, kw:"comercio local negocio pyme oficina empresa", icon:'<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5"/>' },
  { id:"cons",  nombre:"Consorcio", label:"consorcio", auto:false, kw:"consorcio edificio", icon:'<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>' },
  { id:"vida",  nombre:"Vida", label:"vida", auto:false, kw:"vida", icon:'<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>' },
  { id:"masc",  nombre:"Mascotas", label:"mascotas", auto:false, kw:"mascota perro gato", icon:'<circle cx="7" cy="10" r="1.8"/><circle cx="11" cy="6.5" r="1.8"/><circle cx="15.5" cy="7.5" r="1.8"/><circle cx="18" cy="12" r="1.8"/><path d="M8.5 17.5c0-2.5 1.8-4.5 3.8-4.5s3.7 2 3.7 4.5c0 1.6-1.6 2-3.7 2s-3.8-.4-3.8-2z"/>' },
  { id:"rc",    nombre:"Responsabilidad civil profesional", label:"responsabilidad civil", auto:false, kw:"rc responsabilidad civil profesional mala praxis", icon:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18"/>' },
  { id:"art",   nombre:"ART", label:"ART", auto:false, kw:"art trabajo empleados riesgos", icon:'<path d="M4 17h16M5 17a7 7 0 0 1 14 0M10 10V6h4v4"/>' },
  { id:"cau",   nombre:"Caución", label:"caución", auto:false, kw:"caucion garantia alquiler", icon:'<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 14l2 2 3-4"/>' },
  { id:"emb",   nombre:"Embarcaciones", label:"embarcaciones", auto:false, kw:"barco lancha velero embarcacion", icon:'<path d="M3 16h18l-2 4H5zM12 4v12M12 5l6 9h-6"/>' }
];
window.TURI_ASISTENCIA_KW = "viaje viajar viajero asistencia vacaciones exterior europa schengen estudio intercambio crucero turismo";
window.turiNorm = s => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
window.turiIcon = (paths, size) => `<svg width="${size||20}" height="${size||20}" viewBox="0 0 24 24" fill="none" stroke="#0E3B2B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
window.turiBuscar = q => {
  const n = turiNorm(q);
  if (!n) return [];
  const palabras = n.split(/\s+/).filter(w => w.length > 2);
  return TURI_SEGUROS.filter(s => {
    const hay = turiNorm(s.nombre + " " + s.kw).split(/\s+/);
    return palabras.some(w => hay.some(h => h.startsWith(w) || (w.length > 4 && w.startsWith(h) && h.length > 3)));
  });
};
window.turiEsAsistencia = q => {
  const n = turiNorm(q);
  return !!n && n.split(/\s+/).some(w => w.length > 2 && TURI_ASISTENCIA_KW.includes(w));
};
