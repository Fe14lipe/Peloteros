// CONTROLLER: alertas, observaciones y solicitudes del ojeador; representantes, solicitudes, simulación y parámetros del administrador
const Solicitud = require('../models/solicitudes');
const Alertas = require('../models/alertas');
const Sim = require('../models/simulacion');
const { resumen } = require('../services/simulador');
const Usuario = require('../models/usuarios');
const Auditoria = require('../models/auditoria');
const Panel = require('../models/panel');
const Novedades = require('../models/novedades');

const idValido = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
const fechaValida = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f) && new Date(`${f}T00:00:00Z`).toISOString?.().startsWith(f);

// --- Alertas ---
exports.alertas = async (req, res) => {
  await Alertas.sincronizar(await Sim.cargar(), req.session.uid); // cubre a quien fue aprobado o cambió preferencias después de la jornada
  const alertas = await Alertas.listar(req.session.uid);
  const nuevas = alertas.filter((a) => !a.vista);
  res.json({ alertas, resumen: { jugadores: new Set(nuevas.map((a) => a.jugador_id)).size, equipos: [...new Set(nuevas.map((a) => a.equipo))] } });
};
exports.alertasVistas = async (req, res) => { await Alertas.marcarVistas(req.session.uid); res.json({ ok: true }); };

// --- Observaciones privadas ---
async function jugadorExiste(ambito, id) {
  if (ambito === 'real') return (await require('../models/ojeadores').jugador(0, id)) !== undefined;
  const e = await Sim.cargar();
  return Boolean(e?.mundo.jugadores.some((j) => j.id === id));
}
const destino = (req) => ({ ambito: ['real', 'sim'].includes(req.params.ambito) ? req.params.ambito : null, id: idValido(req.params.id) });

exports.observaciones = async (req, res) => {
  const { ambito, id } = destino(req);
  if (!ambito || !id) return res.status(400).json({ error: 'Jugador inválido' });
  res.json(await Solicitud.observaciones(req.session.uid, ambito, id));
};
exports.anotar = async (req, res) => {
  const { ambito, id } = destino(req);
  const nota = texto(req.body.texto, 600);
  if (!ambito || !id || !(await jugadorExiste(ambito, id))) return res.status(404).json({ error: 'El jugador no existe' });
  if (!nota) return res.status(400).json({ error: 'Escribe la observación' });
  await Solicitud.anotar(req.session.uid, ambito, id, nota);
  res.status(201).json({ ok: true });
};
exports.borrarObservacion = async (req, res) => {
  const filas = await Solicitud.borrarObservacion(req.session.uid, idValido(req.params.id));
  filas.length ? res.json({ ok: true }) : res.status(404).json({ error: 'No existe' });
};

// --- Solicitudes de observación ---
// Equipo y plantilla salen del servidor: el navegador solo manda ids
async function equipoCon(ambito, equipoId) {
  if (ambito === 'real') {
    const e = equipoId && await Solicitud.equipoReal(equipoId);
    return e && { equipo: e, plantilla: await Solicitud.plantilla(equipoId) };
  }
  const s = await Sim.cargar();
  const e = s?.mundo.equipos.find((x) => x.id === equipoId);
  return e && { equipo: e, plantilla: s.mundo.jugadores.filter((j) => j.equipo_id === equipoId).map(({ id, nombre }) => ({ id, nombre })) };
}

// Opciones para el formulario: equipos reales y simulados con sus plantillas bajo demanda
exports.equiposSolicitud = async (req, res) => {
  const s = await Sim.cargar();
  res.json({ real: await Solicitud.equipos(), sim: s?.mundo.equipos ?? [] });
};
exports.plantillaSolicitud = async (req, res) => {
  const r = await equipoCon(req.params.ambito === 'sim' ? 'sim' : 'real', idValido(req.params.id));
  r ? res.json(r.plantilla) : res.status(404).json({ error: 'El equipo no existe' });
};

exports.misSolicitudes = async (req, res) => res.json(await Solicitud.deOjeador(req.session.uid));
exports.solicitar = async (req, res) => {
  const ambito = ['real', 'sim'].includes(req.body.ambito) ? req.body.ambito : null;
  const campos = {};
  const r = ambito && await equipoCon(ambito, idValido(req.body.equipo_id));
  if (!r) campos.equipo_id = 'Elige un equipo';
  const ids = Array.isArray(req.body.jugadores) ? [...new Set(req.body.jugadores.map(idValido))] : [];
  const jugadores = r ? r.plantilla.filter((j) => ids.includes(j.id)) : [];
  if (r && (!ids.length || ids.length > 10 || jugadores.length !== ids.length)) campos.jugadores = 'Elige de 1 a 10 jugadores de ese equipo';
  const motivo = texto(req.body.motivo, 200), fecha = String(req.body.fecha ?? ''), mensaje = texto(req.body.mensaje, 600) || null;
  if (!motivo) campos.motivo = 'Indica el motivo';
  if (!fechaValida(fecha) || fecha < hoy()) campos.fecha = 'Elige una fecha desde hoy';
  if (Object.keys(campos).length) return res.status(400).json({ error: 'Revisa los campos marcados', campos });
  const u = await Usuario.porId(req.session.uid);
  const id = await Solicitud.crear(u.id, u.nombre, { ambito, equipoId: r.equipo.id, equipo: r.equipo.nombre, jugadores, motivo, fecha, mensaje });
  await Auditoria.registrar(req, 'observacion_solicitada', 'solicitud', id);
  for (const j of jugadores) await Panel.cambiarProceso(u.id, j.id, 'observacion_solicitada', `Solicitud de observación n.º ${id}`);
  res.status(201).json({ ok: true, id, mensaje: 'Solicitud registrada. La gestiona la administración; no se envió ningún mensaje al equipo.' });
};

// --- Administración ---
const ORDEN = ['registrada', 'en_gestion', 'visita_coordinada', 'observacion_realizada', 'cerrada'];
const siguiente = (actual, nuevo) => actual !== 'cerrada' && (nuevo === 'cerrada' || ORDEN.indexOf(nuevo) === ORDEN.indexOf(actual) + 1);

exports.solicitudes = async (req, res) => res.json(await Solicitud.todas());
exports.avanzarSolicitud = async (req, res) => {
  const id = idValido(req.params.id), nuevo = req.body.estado;
  if (!id || !ORDEN.includes(nuevo)) return res.status(400).json({ error: 'Estado inválido' });
  const actor = req.session.uid ? (await Usuario.porId(req.session.uid)).nombre : `Administrador (${req.session.user})`;
  const r = await Solicitud.avanzar(id, nuevo, req.session.uid ?? null, actor, texto(req.body.nota, 300) || null, (a) => siguiente(a, nuevo));
  if (r.error) return res.status(r.status).json({ error: r.error });
  await Auditoria.registrar(req, 'observacion_' + nuevo, 'solicitud', id);
  if (['visita_coordinada', 'observacion_realizada'].includes(nuevo)) await Novedades.deSolicitud(id, nuevo, texto(req.body.nota, 300) || null);
  res.json({ ok: true });
};

exports.representantes = async (req, res) => res.json({ equipos: await Solicitud.equipos(), representantes: await Solicitud.representantes() });
exports.crearRepresentante = async (req, res) => {
  const d = { equipoId: idValido(req.body.equipo_id), nombre: texto(req.body.nombre, 121), cargo: texto(req.body.cargo, 40), contacto: texto(req.body.contacto, 120) || null };
  if (!d.equipoId || !(await Solicitud.equipoReal(d.equipoId))) return res.status(400).json({ error: 'Elige un equipo' });
  if (d.nombre.length < 2 || !d.cargo) return res.status(400).json({ error: 'Escribe nombre y cargo del representante' });
  await Solicitud.crearRepresentante(d);
  await Auditoria.registrar(req, 'representante_creado', 'equipo', d.equipoId);
  res.status(201).json({ ok: true });
};
exports.activarRepresentante = async (req, res) => {
  const filas = await Solicitud.activarRepresentante(idValido(req.params.id), req.body.activo === true);
  filas.length ? res.json({ ok: true }) : res.status(404).json({ error: 'No existe' });
};

exports.simulacion = async (req, res) => {
  const e = await Sim.cargar();
  res.json({ jornada: e?.jornada ?? 0, total: e?.mundo.calendario.length ?? null, equipos: e?.mundo.equipos.length ?? 0, temporada: e?.temporada, anio: e && Sim.anioDe(e.temporada), parametros: await Alertas.parametros() });
};
const ocupado = (res) => Sim.ocupado() && res.status(409).json({ error: 'Hay un proceso de varias temporadas en curso; espera a que termine' });
exports.avanzarSimulacion = async (req, res) => {
  if (ocupado(res)) return;
  const desde = Number(req.body.desde);
  if (!Number.isInteger(desde) || desde < 0) return res.status(400).json({ error: 'Falta la jornada actual' });
  const r = await Sim.avanzar(desde, req.body.completa === true);
  if (!r.avanzo) return res.status(409).json({ error: r.jornada >= r.total ? 'La temporada simulada ya terminó' : 'La simulación ya avanzó; recarga la página' });
  await Auditoria.registrar(req, 'sim_avanzar', 'escenario', r.jornada);
  res.json(r);
};
exports.reiniciarSimulacion = async (req, res) => {
  if (req.body.confirmar !== true) return res.status(400).json({ error: 'Confirma el reinicio' });
  if (ocupado(res)) return;
  const b = req.body, formato = {
    fechaInicio: b.fecha_inicio || undefined,
    vueltas: b.vueltas !== undefined ? Number(b.vueltas) : b.ida_vuelta === undefined ? undefined : (b.ida_vuelta === true ? 2 : 1),
    diasEntreJornadas: b.dias_entre_jornadas === undefined ? undefined : Number(b.dias_entre_jornadas),
    equipos: Array.isArray(b.equipos) ? b.equipos.map(Number) : undefined,
  };
  let r;
  try { r = await Sim.reiniciar(formato); } catch (err) { if (err.status) return res.status(err.status).json({ error: err.message }); throw err; }
  await Auditoria.registrar(req, 'sim_reiniciar', 'escenario', r.temporada, { anio: r.anio, cantera: r.ingresos });
  res.json({ ok: true, ...r });
};

const RANGOS = { observar: [0, 99], destacada: [0, 99], persistencia: [1, 10], ventana: [1, 10], mejora: [1, 30] };
exports.parametros = async (req, res) => {
  const valor = {};
  for (const [k, [min, max]] of Object.entries(RANGOS)) {
    const n = Number(req.body[k]);
    if (!Number.isInteger(n) || n < min || n > max) return res.status(400).json({ error: `"${k}" debe ser un entero entre ${min} y ${max}` });
    valor[k] = n;
  }
  if (valor.destacada < valor.observar) return res.status(400).json({ error: 'El umbral destacado no puede ser menor que el de observación' });
  await Alertas.guardarParametros(valor);
  await Auditoria.registrar(req, 'parametros_alertas', 'parametros', null, valor);
  res.json({ ok: true });
};

// --- Datos oficiales: equipos y plantillas de Máxima y Primera. Cada cambio queda en la auditoría con el antes y el después. ---
const Datos = require('../models/datos');
const { edadEn } = require('../services/edad');
const POSICIONES = ['POR', 'DEF', 'MED', 'DEL', 'DFC', 'LD', 'LI', 'MCD', 'MC', 'MCO', 'ED', 'EI', 'DC']; // las mismas que admite la base
function validarJugador(b) {
  const d = { nombre: texto(b.nombre, 81), posicion: b.posicion, equipoId: idValido(b.equipo_id) };
  if (d.nombre.length < 3 || d.nombre.length > 80) return { error: 'El nombre debe tener entre 3 y 80 caracteres' };
  if (!POSICIONES.includes(d.posicion)) return { error: 'Posición inválida' };
  if (!d.equipoId) return { error: 'Selecciona un equipo' };
  // Edad opcional: fecha de nacimiento (exacta) o la edad que tenía en una fecha (estimada). Nunca se rellena sola.
  const hoy = new Date().toISOString().slice(0, 10), fecha = (v) => (v ? String(v) : null);
  d.fechaNacimiento = fecha(b.fecha_nacimiento); d.edadFechaRef = fecha(b.edad_fecha_ref);
  d.edad = b.edad === '' || b.edad == null ? null : Number(b.edad);
  try {
    if (d.fechaNacimiento) { const e = edadEn(d.fechaNacimiento, hoy); if (e < 10 || e > 60) return { error: 'La fecha de nacimiento da una edad fuera de 10 a 60 años' }; }
    if ((d.edad == null) !== (d.edadFechaRef == null)) return { error: 'Indica la edad y la fecha en que tenía esa edad, o deja ambas vacías' };
    if (d.edad != null && (!Number.isInteger(d.edad) || d.edad < 14 || d.edad > 60)) return { error: 'La edad debe estar entre 14 y 60' };
    if (d.edadFechaRef) edadEn(d.edadFechaRef, d.edadFechaRef);
    if (d.edadFechaRef > hoy) return { error: 'La fecha de referencia de la edad no puede ser futura' };
  } catch { return { error: 'Fecha inválida (usa AAAA-MM-DD, no futura)' }; }
  return { d };
}
async function equipoDeMaxima(res, id) {
  if (await Datos.equipo(id)) return true;
  res.status(400).json({ error: 'El equipo no pertenece a la liga barrial' });
  return false;
}

exports.datosEquipos = async (req, res) => res.json(await Datos.equipos());
exports.datosPlantilla = async (req, res) => {
  const id = idValido(req.params.id);
  if (!id || !(await Datos.equipo(id))) return res.status(404).json({ error: 'No existe' });
  res.json(await Datos.plantilla(id));
};
exports.guardarEquipo = async (req, res) => {
  const id = idValido(req.params.id), nombre = texto(req.body.nombre, 81), sigla = texto(req.body.sigla, 11).toUpperCase();
  if (nombre.length < 3 || nombre.length > 80) return res.status(400).json({ error: 'El nombre debe tener entre 3 y 80 caracteres' });
  if (sigla.length < 2 || sigla.length > 10) return res.status(400).json({ error: 'La sigla debe tener entre 2 y 10 caracteres' });
  const antes = id && await Datos.equipo(id);
  if (!antes) return res.status(404).json({ error: 'No existe' });
  const e = await Datos.guardarEquipo(id, { nombre, sigla });
  await Auditoria.registrar(req, 'equipo_editado', 'equipo', id, { antes, despues: e });
  res.json(e);
};
exports.crearJugador = async (req, res) => {
  const { d, error } = validarJugador(req.body);
  if (error) return res.status(400).json({ error });
  if (!(await equipoDeMaxima(res, d.equipoId))) return;
  const j = await Datos.crearJugador(d);
  await Auditoria.registrar(req, 'jugador_creado', 'jugador', j.id, { despues: j });
  res.status(201).json(j);
};
exports.guardarJugador = async (req, res) => {
  const id = idValido(req.params.id);
  const { d, error } = validarJugador(req.body);
  if (error) return res.status(400).json({ error });
  const antes = id && await Datos.jugador(id);
  if (!antes) return res.status(404).json({ error: 'No existe' });
  if (!(await equipoDeMaxima(res, d.equipoId))) return;
  const j = await Datos.guardarJugador(id, d);
  await Auditoria.registrar(req, antes.equipo_id === j.equipo_id ? 'jugador_editado' : 'jugador_cambio_equipo', 'jugador', id, { antes, despues: j });
  res.json(j);
};
// Archivar en vez de borrar: sale de la plantilla visible y de las próximas temporadas simuladas, pero conserva todo su historial
exports.archivarJugador = async (req, res) => {
  const id = idValido(req.params.id);
  if (typeof req.body.archivado !== 'boolean') return res.status(400).json({ error: 'Indica si se archiva o se reactiva' });
  const j = id && await Datos.archivar(id, req.body.archivado);
  if (!j) return res.status(404).json({ error: 'No existe' });
  await Auditoria.registrar(req, j.archivado ? 'jugador_archivado' : 'jugador_reactivado', 'jugador', id);
  res.json(j);
};

// --- Panel de control y modo carrera ---
exports.tablero = async (req, res) => {
  const [t, e, cantera] = await Promise.all([Datos.tablero(), Sim.cargar(), Sim.cantera(true)]);
  const lider = (d) => (e.jornada ? resumen(e.mundo, d).clasificacion[0] ?? null : null);
  res.json({ ...t, en_vivo: require('../services/eventos').conectados(),
    simulacion: { temporada: e.temporada, anio: Sim.anioDe(e.temporada), jornada: e.jornada, total: e.mundo.calendario.length, lider: lider('maxima'), lider_primera: lider('primera') },
    cantera: { total: cantera.length, por_estrellas: [1, 2, 3, 4, 5].map((s) => cantera.filter((c) => c.estrellas === s).length), jugadores: cantera } });
};
// Plan de avance hasta un año: se muestra antes de confirmar
exports.planHasta = async (req, res) => {
  const p = await Sim.plan(Number(req.query.anio));
  p.error ? res.status(400).json(p) : res.json(p);
};
exports.hasta = async (req, res) => {
  if (req.body.confirmar !== true) return res.status(400).json({ error: 'Confirma el proceso' });
  const anio = Number(req.body.anio);
  const r = await Sim.iniciarHasta(anio);
  if (r.ocupado) return res.status(409).json({ error: 'Ya hay una simulación en curso' });
  if (r.error) return res.status(400).json(r);
  await Auditoria.registrar(req, 'sim_hasta', 'escenario', r.plan.actual.temporada, { desde: r.plan.actual.anio, hasta: anio, jornadas: r.plan.jornadas });
  res.status(202).json(r);
};
exports.progreso = (req, res) => res.json(Sim.progreso());

// --- Calendario de la temporada simulada (administración): todos los equipos y partidos ---
const nombres = (m) => ({ equipo: new Map(m.equipos.map((x) => [x.id, x])), jugador: new Map(m.jugadores.map((j) => [j.id, j.nombre])) });
// Un lado del partido; en el playoff aún sin cruces, su descripción ("1.º de Primera")
const ladoDe = (equipo) => (id, desc) => ({ id, nombre: equipo.get(id)?.nombre ?? desc ?? '—', logo: equipo.get(id)?.logo ?? null });
// Datos comunes de cada partido del calendario: división (Máxima, Primera o playoff), día (sábado o domingo) y serie
const cruceDe = (j, p) => ({ division: p.division ?? 'maxima', fecha: p.fecha ?? j.fecha, serie: p.serie ?? null, ida: p.ida ?? null });
const tablas = (m, equipo) => Object.fromEntries(['maxima', 'primera'].map((d) => [d, m.partidos.length ? resumen(m, d).clasificacion.map((x) => ({ ...x, logo: equipo.get(x.equipo_id)?.logo ?? null })) : []]));
exports.temporadasSim = async (req, res) => res.json([...await Sim.listaTemporadas(), ...(await Sim.programadas()).map(({ temporada, anio, calendario }) =>
  ({ temporada, anio, jornadas: calendario.length, programada: true }))]);
exports.calendarioSim = async (req, res) => {
  const actual = await Sim.cargar(), n = req.query.temporada ? Number(req.query.temporada) : actual.temporada;
  const t = Number.isInteger(n) && await Sim.temporada(n);
  if (!t) { // temporada futura: calendario PROGRAMADO, el mismo que se jugará si no cambia el formato ni los equipos
    const prog = (await Sim.programadas()).find((x) => x.temporada === n);
    if (!prog) return res.status(404).json({ error: 'Esa temporada no existe' });
    const equipo = new Map(actual.mundo.equipos.map((x) => [x.id, x]));
    const lado = ladoDe(equipo), div = prog.formato.divisiones ?? { maxima: prog.formato.equipos, primera: [] };
    return res.json({ temporada: n, anio: prog.anio, programada: true, cerrada: false, campeon: null, jornada: 0, total: prog.calendario.length,
      formato: { fecha_inicio: prog.formato.fechaInicio, vueltas: prog.formato.vueltas, dias_entre_jornadas: prog.formato.diasEntreJornadas, equipos: prog.formato.equipos.length,
        maxima: div.maxima.length, primera: div.primera.length },
      etiqueta: 'Calendario programado de una temporada futura: los ascensos y descensos del playoff todavía no se conocen; si cambian, cambian los cruces.',
      equipos: prog.formato.equipos.map((id) => ({ ...lado(id), division: div.primera.includes(id) ? 'primera' : 'maxima' })), clasificacion: [], clasificaciones: { maxima: [], primera: [] }, playoff: [],
      jornadas: prog.calendario.map((j) => ({ numero: j.numero, fecha: j.fecha, playoff: Boolean(j.playoff), partidos: j.partidos.map((p, i) => ({ indice: i, ...cruceDe(j, p), local: lado(p.local, p.desc_local), visita: lado(p.visita, p.desc_visita), estado: 'programado', marcador: null })) })) });
  }
  if (!t.mundo) return res.json({ temporada: n, anio: t.anio, cerrada: true, campeon: t.campeon, sin_detalle: true });
  const m = t.mundo, { equipo } = nombres(m), jugado = new Map(m.partidos.map((p) => [`${p.jornada}|${p.local}`, p]));
  const lado = ladoDe(equipo), cl = tablas(m, equipo);
  const terminada = t.jornada >= m.calendario.length;
  res.json({
    temporada: n, anio: t.anio, actual: n === actual.temporada, cerrada: t.cerrada, campeon: t.campeon, jornada: t.jornada, total: m.calendario.length,
    campeon_primera: terminada ? cl.primera[0]?.equipo ?? null : null,
    formato: { fecha_inicio: m.fechaInicio, vueltas: m.vueltas ?? (m.idaVuelta === false ? 1 : 2), dias_entre_jornadas: m.diasEntreJornadas ?? 7, equipos: m.equipos.length,
      maxima: m.divisiones?.maxima.length ?? m.equipos.length, primera: m.divisiones?.primera.length ?? 0 },
    etiqueta: 'Resultados, eventos y estadísticas generados por el simulador; no corresponden al torneo oficial.',
    equipos: m.equipos.map(({ id, division }) => ({ ...lado(id), division: division ?? 'maxima' })),
    jornadas: m.calendario.map((j) => ({ numero: j.numero, fecha: j.fecha, playoff: Boolean(j.playoff), partidos: j.partidos.map((p, i) => {
      const r = p.local != null && jugado.get(`${j.numero}|${p.local}`);
      return { indice: i, ...cruceDe(j, p), local: lado(p.local, p.desc_local), visita: lado(p.visita, p.desc_visita), estado: r ? 'simulado' : 'pendiente', marcador: r ? [r.goles_local, r.goles_visita] : null };
    }) })),
    clasificacion: cl.maxima, clasificaciones: cl, playoff: Sim.playoffDe(m),
  });
};
exports.partidoSim = async (req, res) => {
  const [n, jornada, indice] = ['temporada', 'jornada', 'indice'].map((k) => Number(req.query[k]));
  let t = [n, jornada, indice].every(Number.isInteger) && await Sim.temporada(n);
  if (t === null) { // temporada futura: partido del calendario programado
    const prog = (await Sim.programadas()).find((x) => x.temporada === n);
    if (prog) t = { anio: prog.anio, programada: true, mundo: { calendario: prog.calendario, partidos: [], jugadores: [], equipos: (await Sim.cargar()).mundo.equipos } };
  }
  const cruce = t?.mundo?.calendario[jornada - 1]?.partidos[indice];
  if (!cruce) return res.status(404).json({ error: 'Ese partido no existe' });
  const m = t.mundo, { equipo, jugador } = nombres(m), dia = m.calendario[jornada - 1];
  const p = cruce.local != null && m.partidos.find((x) => x.jornada === jornada && x.local === cruce.local);
  const lado = ladoDe(equipo);
  res.json({
    temporada: n, anio: t.anio, jornada, ...cruceDe(dia, cruce), playoff: Boolean(dia.playoff), local: lado(cruce.local, cruce.desc_local), visita: lado(cruce.visita, cruce.desc_visita), estado: p ? 'simulado' : t.programada ? 'programado' : 'pendiente', ...Sim.estadioDe(await Sim.estadios(m), cruce.local),
    etiqueta: 'Partido simulado: resultado y eventos generados, no oficiales.',
    marcador: p ? [p.goles_local, p.goles_visita] : null,
    eventos: p ? p.eventos.map((ev) => ({ minuto: ev.minuto, tipo: ev.tipo, equipo: equipo.get(ev.equipo)?.nombre ?? null,
      jugador: jugador.get(ev.jugador ?? ev.sale) ?? null, asistencia: ev.asistente ? jugador.get(ev.asistente) ?? null : null, entra: ev.entra ? jugador.get(ev.entra) ?? null : null })) : [],
  });
};

// Resumen de una temporada simulada cerrada: campeón de cada categoría, playoff y jóvenes promesas (solo con edad conocida)
exports.resumenTemporada = async (req, res) => {
  const n = Number(req.query.temporada), t = Number.isInteger(n) && await Sim.temporada(n);
  if (!t) return res.status(404).json({ error: 'Esa temporada no existe' });
  const fila = (await Sim.listaTemporadas()).find((x) => x.temporada === n);
  const base = { temporada: n, anio: t.anio, campeon: t.campeon, mejor_promesa: fila?.promesa ?? null };
  if (!t.mundo) return res.json({ ...base, sin_detalle: true });
  const m = t.mundo, equipo = new Map(m.equipos.map((e) => [e.id, e]));
  const campeon = (d) => {
    const c = m.partidos.length ? resumen(m, d).clasificacion[0] : null;
    if (!c) return null;
    const goleador = m.jugadores.filter((j) => j.equipo_id === c.equipo_id).map((j) => ({ nombre: j.nombre, goles: m.estadisticas[j.id].goles }))
      .sort((a, b) => b.goles - a.goles)[0];
    return { ...c, logo: equipo.get(c.equipo_id)?.logo ?? null, goleador: goleador?.goles ? goleador : null };
  };
  const promesas = require('../services/scouting').jugadores(m).filter((j) => j.indice != null && j.edad != null && j.edad <= 21).slice(0, 12)
    .map((j) => ({ id: j.id, nombre: j.nombre, posicion: j.posicion, edad: j.edad, estrellas: j.estrellas, indice: j.indice, estado: j.estado,
      minutos: j.estadisticas.minutos, goles: j.estadisticas.goles, equipo: j.equipo, logo: equipo.get(j.equipo_id)?.logo ?? null, division: equipo.get(j.equipo_id)?.division ?? 'maxima' }));
  res.json({ ...base, campeones: { maxima: campeon('maxima'), primera: campeon('primera') }, playoff: Sim.playoffDe(m), promesas });
};
