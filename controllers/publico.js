// CONTROLLER del portal público (sin sesión). Cada respuesta se arma campo por campo: lo privado nunca sale del servidor.
const Publico = require('../models/publico');
const Sim = require('../models/simulacion');
const Liga = require('../models/liga');
const { resumen } = require('../services/simulador');
const config = require('../config/liga');
const { edadEn, edadJugador } = require('../services/edad');

// Referencia de demostración de un partido simulado: ruta interna estable (temporada, jornada, posición en la jornada).
// No es una transmisión: esa página lo dice.
const demo = (t, j, i) => `/demostracion/partidos/${t}/${j}/${i}`;
const idValido = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);
const GRUPO = { POR: 'Arquero', DEF: 'Defensa', DFC: 'Defensa', LD: 'Defensa', LI: 'Defensa', MED: 'Mediocampista', MCD: 'Mediocampista', MC: 'Mediocampista', MCO: 'Mediocampista', DEL: 'Delantero', ED: 'Delantero', EI: 'Delantero', DC: 'Delantero' };

// Ficha pública: nombre, equipo, posición y goles publicados por la liga. La edad (de hoy) solo si es de un adulto.
const edadHoy = (j) => edadJugador({ nacimiento: j.fecha_nacimiento, edad_ref: j.edad != null && j.edad_fecha_ref ? { edad: j.edad, fecha: j.edad_fecha_ref } : null },
  new Date().toISOString().slice(0, 10));
const ficha = (j, e = edadHoy(j)) => ({
  id: j.id, nombre: j.nombre, equipo_id: j.equipo_id, equipo: j.equipo, logo: j.logo ?? null, posicion: GRUPO[j.posicion] ?? j.posicion,
  goles: j.goles, edad: e?.valor >= 18 ? e.valor : null, edad_estimada: e?.valor >= 18 ? e.estimada : false, nombre_por_confirmar: j.revisar,
  origen: j.origen === 'importado' ? 'Nómina de la liga' : j.origen === 'demostracion' ? 'Datos de demostración' : 'Registrado por la administración',
});

exports.torneo = async (req, res) => {
  const [equipos, posiciones, goleadores, partidos, totales] = await Promise.all([Publico.equipos(), Liga.posiciones('Segunda Etapa'), Liga.goleadores(), Publico.partidos(), Publico.totales()]);
  res.json({ liga: 'Liga Deportiva Barrial Pomasqui', categoria: 'Máxima', etapa: 'Segunda Etapa', canal: config.canalYoutube, equipos, posiciones, partidos, totales,
    goleadores: goleadores.map((g) => ({ nombre: g.nombre, jugador_id: g.jugador_id, equipo: g.equipo, equipo_id: g.equipo_id, logo: g.logo, goles: g.goles })) });
};

exports.equipo = async (req, res) => {
  const id = idValido(req.params.id);
  const equipo = id && await Publico.equipo(id);
  if (!equipo) return res.status(404).json({ error: 'El equipo no existe' });
  res.json({ ...equipo, plantilla: (await Publico.plantilla(id)).map((j) => ficha(j)) });
};

exports.jugador = async (req, res) => {
  const id = idValido(req.params.id);
  const j = id && await Publico.jugador(id);
  if (!j) return res.status(404).json({ error: 'El jugador no existe' });
  const t = (await Publico.totales()).find((x) => x.jugador_id === j.id);
  res.json({ ...ficha(j), fichas: t ? { partidos: t.partidos, goles: t.goles, amarillas: t.amarillas, rojas: t.rojas } : null });
};

// Ficha de un partido real: quién figuró y qué hizo, según la vocalía publicada
exports.partidoReal = async (req, res) => {
  const id = idValido(req.params.id);
  const p = id && await Publico.partido(id);
  if (!p) return res.status(404).json({ error: 'El partido no existe' });
  const jugadores = await Publico.participaciones(id);
  res.json({ ...p, plantillas: [p.local_id, p.visita_id].map((eq) => jugadores.filter((j) => j.equipo_id === eq)
    .map(({ nombre, jugador_id: jugadorId, goles, amarillas, rojas }) => ({ nombre, jugador_id: jugadorId, goles, amarillas, rojas }))) });
};

// Temporada SIMULADA (equipos y plantillas de la liga, resultados generados): solo lo observable; nunca `interno` ni evaluaciones
exports.simulacion = async (req, res) => {
  const e = await Sim.cargar();
  const base = { etiqueta: config.etiquetaSimulado, liga: config.nombre };
  const m = e.mundo;
  const equipo = new Map(m.equipos.map((x) => [x.id, x.nombre]));
  const logo = new Map(m.equipos.map((x) => [x.id, x.logo ?? null]));
  const jugado = new Map(m.partidos.map((p) => [`${p.jornada}|${p.local}`, p]));
  const hoySim = m.calendario[Math.max(0, e.jornada - 1)]?.fecha ?? m.fechaInicio;
  const estadios = await Sim.estadios(m);
  res.json({
    ...base, temporada: e.temporada, anio: Sim.anioDe(e.temporada), jornada: e.jornada, total: m.calendario.length,
    equipos: m.equipos.map(({ id, nombre, logo: l }) => ({ id, nombre, logo: l ?? null, jugadores: m.jugadores.filter((j) => j.equipo_id === id).length })),
    // Suspensiones pendientes para la próxima jornada: es un hecho público de la liga simulada
    sancionados: m.jugadores.filter((j) => j.interno.sancion > 0).map((j) => ({ id: j.id, nombre: j.nombre, equipo: equipo.get(j.equipo_id), logo: logo.get(j.equipo_id), partidos: j.interno.sancion })),
    estado: e.jornada === 0 ? 'Por empezar' : e.jornada >= m.calendario.length ? 'Terminada' : 'En curso',
    calendario: m.calendario.map((j) => ({ jornada: j.numero, fecha: j.fecha, partidos: j.partidos.map((p, i) => {
      const r = jugado.get(`${j.numero}|${p.local}`);
      return { indice: i, local_id: p.local, visita_id: p.visita, local: equipo.get(p.local), visita: equipo.get(p.visita), local_logo: logo.get(p.local), visita_logo: logo.get(p.visita), marcador: r ? [r.goles_local, r.goles_visita] : null, demo: demo(e.temporada, j.numero, i), ...Sim.estadioDe(estadios, p.local) };
    }) })),
    clasificacion: resumen(m).clasificacion.map((t) => ({ ...t, logo: logo.get(t.equipo_id) })),
    estadisticas: m.jugadores.map((j) => {
      const s = m.estadisticas[j.id];
      return { id: j.id, nombre: j.nombre, equipo_id: j.equipo_id, equipo: equipo.get(j.equipo_id), logo: logo.get(j.equipo_id), posicion: GRUPO[j.posicion] ?? j.posicion,
        pj: s.pj, minutos: s.minutos, goles: s.goles, asistencias: s.asistencias, amarillas: s.amarillas, rojas: s.rojas,
        // Cantera FICTICIA (juveniles inventados): su edad es del escenario, no de una persona real
        cantera: j.cantera ? { estrellas: j.cantera.estrellas, edad: edadEn(j.nacimiento, hoySim) } : null };
    }),
  });
};

// Juvenil de la cantera ficticia: valoración, media y evolución por temporada (sin el potencial, que es interno)
exports.cantera = async (req, res) => {
  const id = idValido(req.params.id);
  const j = id && (await Sim.cantera()).find((x) => x.id === id);
  if (!j) return res.status(404).json({ error: 'No forma parte de la cantera ficticia' });
  res.json({ id: j.id, nombre: j.nombre, equipo: j.equipo, logo: j.logo, posicion: GRUPO[j.posicion] ?? j.posicion, edad: j.edad, estrellas: j.estrellas,
    media: j.media, temporada_ingreso: j.temporada_ingreso, actual: j.temporada,
    historial: j.historial.map((h) => ({ anio: h.anio, edad: h.edad, media_inicio: h.media_inicio, media: h.media, pj: h.pj, minutos: h.minutos, goles: h.goles, asistencias: h.asistencias })),
    etiqueta: 'Cantera ficticia: juvenil inventado por el simulador. No es un jugador real de la liga.' });
};

exports.partido = async (req, res) => {
  const jornada = idValido(req.params.jornada), indice = idValido(req.params.indice);
  const e = await Sim.cargar();
  const cruce = e && jornada && indice !== null && e.mundo.calendario[jornada - 1]?.partidos[indice];
  const p = cruce && e.mundo.partidos.find((x) => x.jornada === jornada && x.local === cruce.local);
  if (!p) return res.status(404).json({ error: 'Ese partido todavía no se ha jugado' });
  const equipo = new Map(e.mundo.equipos.map((x) => [x.id, x.nombre]));
  const logo = new Map(e.mundo.equipos.map((x) => [x.id, x.logo ?? null]));
  const nombre = new Map(e.mundo.jugadores.map((j) => [j.id, j.nombre]));
  res.json({
    etiqueta: config.etiquetaSimulado, temporada: e.temporada, anio: Sim.anioDe(e.temporada), demo: demo(e.temporada, jornada, indice), jornada, fecha: p.fecha, local: equipo.get(p.local), visita: equipo.get(p.visita), marcador: [p.goles_local, p.goles_visita],
    local_logo: logo.get(p.local), visita_logo: logo.get(p.visita), ...Sim.estadioDe(await Sim.estadios(e.mundo), p.local),
    eventos: p.eventos.map((ev) => ({ minuto: ev.minuto, tipo: ev.tipo, equipo: equipo.get(ev.equipo), logo: logo.get(ev.equipo), jugador_id: ev.jugador ?? ev.sale,
      jugador: nombre.get(ev.jugador ?? ev.sale), asistente: nombre.get(ev.asistente) ?? null, entra: nombre.get(ev.entra) ?? null })),
    participaciones: p.participaciones.map((x) => ({ equipo: equipo.get(x.equipo_id), logo: logo.get(x.equipo_id), jugador_id: x.jugador_id, jugador: nombre.get(x.jugador_id), titular: x.titular, minutos: x.minutos,
      goles: x.goles, asistencias: x.asistencias, amarillas: x.amarillas, rojas: x.rojas })),
  });
};

// Página de referencia de demostración de un partido simulado, de cualquier temporada guardada (también las cerradas)
exports.demostracion = async (req, res) => {
  const [t, j, i] = ['temporada', 'jornada', 'indice'].map((k) => idValido(req.params[k]));
  const temp = t && await Sim.temporada(t);
  const cruce = temp?.mundo && j && i !== null && temp.mundo.calendario[j - 1]?.partidos[i];
  if (!cruce) return res.status(404).json({ error: 'Ese partido simulado no existe' });
  const m = temp.mundo, eq = new Map(m.equipos.map((x) => [x.id, x]));
  const r = m.partidos.find((x) => x.jornada === j && x.local === cruce.local);
  const lado = (id) => ({ nombre: eq.get(id)?.nombre ?? '—', logo: eq.get(id)?.logo ?? null });
  res.json({ etiqueta: config.etiquetaSimulado, temporada: t, anio: temp.anio, cerrada: temp.cerrada, jornada: j, fecha: m.calendario[j - 1].fecha,
    local: lado(cruce.local), visita: lado(cruce.visita), marcador: r ? [r.goles_local, r.goles_visita] : null, ruta: demo(t, j, i), ...Sim.estadioDe(await Sim.estadios(m), cruce.local),
    ficha: r && t === (await Sim.cargar()).temporada ? `/torneo#sim/partido/${j}/${i}` : null });
};
