// VISTAS DE SCOUTING sobre el escenario simulado (puro). Solo leen datos observables y el historial de evaluaciones:
// nunca `interno` ni el potencial latente. Las alertas se CALCULAN desde el historial, así que no pueden duplicarse.
const talento = require('./talento');
const { datosObservables } = require('./simulador');

// Umbrales versionados (calibrados para que en una temporada haya pocas alertas destacadas). No son científicos.
const ALERTAS = { version: '1.0.0', observar: 62, destacada: 68, persistencia: 3, ventana: 4, mejora: 3 };

const fechaActual = (m) => m.historial.at(-1)?.fecha ?? m.fechaInicio;
const equipoDe = (m) => new Map(m.equipos.map((e) => [e.id, e.nombre]));
const evaluacionesActuales = (m) => new Map(talento.evaluar(datosObservables(m), { fecha: fechaActual(m) }).map((e) => [e.id, e]));

function ficha(m, datos, ev, equipos) {
  return {
    id: datos.id, nombre: datos.nombre, posicion: datos.posicion, grupo: ev.grupo, edad: ev.edad, equipo: equipos.get(datos.equipo_id), equipo_id: datos.equipo_id, estrellas: datos.estrellas,
    simulado: true, origen_id: datos.id,
    estadisticas: { pj: m.estadisticas[datos.id].pj, minutos: datos.minutos, goles: datos.goles, asistencias: datos.asistencias, amarillas: datos.amarillas, rojas: datos.rojas },
    estado: ev.estado, motivo_estado: ev.motivo_estado, rendimiento: ev.rendimiento, indice: ev.indice,
    potencial: ev.potencial, confianza: ev.confianza, destaca_por: ev.destaca_por,
  };
}

// Listado observable, del mayor índice al menor (sin índice al final)
function jugadores(m) {
  const ev = evaluacionesActuales(m), eq = equipoDe(m);
  return datosObservables(m).map((d) => ficha(m, d, ev.get(d.id), eq))
    .sort((a, b) => (b.indice ?? -1) - (a.indice ?? -1) || a.nombre.localeCompare(b.nombre));
}

// Detalle: componentes, limitaciones y evolución por jornada (para comparar momentos)
function detalle(m, id) {
  const datos = datosObservables(m).find((d) => d.id === id);
  if (!datos) return null;
  const ev = evaluacionesActuales(m).get(id);
  let goles = 0, asistencias = 0;
  const evolucion = m.historial.map((h) => {
    for (const p of m.partidos) if (p.jornada === h.jornada) for (const part of p.participaciones) if (part.jugador_id === id) { goles += part.goles; asistencias += part.asistencias; }
    const e = h.evaluaciones[id];
    return { jornada: h.jornada, fecha: h.fecha, minutos: e.minutos, goles, asistencias, estado: e.estado, rendimiento: e.rendimiento, indice: e.indice, confianza: e.confianza };
  });
  return { ...ficha(m, datos, ev, equipoDe(m)), componentes: ev.componentes, faltantes: ev.faltantes, limitaciones: ev.limitaciones, evolucion };
}

// Una alerta por jugador y tipo, con la jornada en que la condición empezó a cumplirse y el motivo
function alertas(m, config = ALERTAS) {
  const C = config, H = m.historial, salida = [];
  if (!H.length) return salida;
  const n = H.length - 1, eq = equipoDe(m);
  for (const j of m.jugadores) {
    const serie = H.map((h) => h.evaluaciones[j.id]);
    const act = serie[n];
    if (act.rendimiento == null) continue; // datos insuficientes (o portero): no hay alerta
    const desde = (cumple) => { let i = n; while (i > 0 && cumple(serie[i - 1])) i--; return H[i].jornada; };
    const base = { jugador_id: j.id, nombre: j.nombre, posicion: j.posicion, equipo: eq.get(j.equipo_id), indice: act.indice, confianza: act.confianza, version: C.version };
    const alto = (e) => e.estado === 'consolidada' && e.indice >= C.destacada;
    const conIndice = act.indice != null; // solo hasta 21 años con edad conocida
    const persiste = conIndice && serie.length >= C.persistencia && serie.slice(-C.persistencia).every(alto);
    if (persiste) {
      salida.push({ ...base, tipo: 'promesa_destacada', desde_jornada: desde(alto), motivo: `Índice de ${C.destacada} o más, con evaluación consolidada, en las últimas ${C.persistencia} jornadas o más` });
    } else if (conIndice && act.indice >= C.observar) {
      const visto = (e) => e.indice != null && e.indice >= C.observar;
      salida.push({ ...base, tipo: 'para_observar', desde_jornada: desde(visto), motivo: `Índice de ${C.observar} o más${act.estado === 'provisional' ? ' con pocos minutos todavía (provisional)' : ', aún sin la persistencia de una promesa destacada'}` });
    }
    const antes = serie[n - C.ventana];
    if (antes && antes.estado === 'consolidada' && act.estado === 'consolidada') {
      const delta = Math.round((act.rendimiento - antes.rendimiento) * 10) / 10;
      if (delta >= C.mejora) salida.push({ ...base, tipo: 'en_progresion', desde_jornada: H[n].jornada, motivo: `Su rendimiento subió ${delta} puntos en las últimas ${C.ventana} jornadas` });
    }
  }
  const orden = { promesa_destacada: 0, en_progresion: 1, para_observar: 2 };
  // La señal sale de actuaciones simuladas: se dice en el propio motivo, que es lo que se guarda y ve el ojeador
  return salida.map((a) => ({ ...a, motivo: `Actuaciones simuladas: ${a.motivo}` }))
    .sort((a, b) => orden[a.tipo] - orden[b.tipo] || (b.indice ?? -1) - (a.indice ?? -1));
}

// Coincidencia con las preferencias del ojeador (posición y rango de edad)
const coincide = (p, j) => (p.posiciones ?? []).includes(j.grupo)
  && (p.interes_edad_min == null || j.edad >= p.interes_edad_min) && (p.interes_edad_max == null || j.edad <= p.interes_edad_max);

// Señales que interesan a un ojeador: las de quienes sigue o encajan con sus preferencias
function alertasPara(m, preferencias, seguidos, config = ALERTAS) {
  const porId = new Map(jugadores(m).map((j) => [j.id, j]));
  return alertas(m, config).filter((a) => seguidos.has(a.jugador_id) || coincide(preferencias, porId.get(a.jugador_id)));
}

module.exports = { ALERTAS, jugadores, detalle, alertas, alertasPara, coincide };
