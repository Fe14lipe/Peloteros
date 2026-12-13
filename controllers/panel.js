// CONTROLLER: panel principal del ojeador (búsqueda, recomendaciones, ficha con historial, procesos, novedades,
// comparación con la plantilla del club y costos). Todo lo privado sale de la sesión; el club, de la cuenta.
const Panel = require('../models/panel');
const Novedades = require('../models/novedades');
const Sim = require('../models/simulacion');
const Ojeador = require('../models/ojeadores');
const Solicitud = require('../models/solicitudes');
const Auditoria = require('../models/auditoria');
const talento = require('../services/talento');
const { edadJugador } = require('../services/edad');
const { datosObservables, resumen } = require('../services/simulador');
const { recomendar, CONFIG: REC } = require('../services/recomendacion');
const economia = require('../services/economia');
const liga = require('../config/liga');
const temas = require('../config/temas');

const idValido = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const GRUPOS = ['POR', 'DEF', 'MED', 'DEL'];
const ESTADOS = ['descubierto', 'en_seguimiento', 'preseleccionado', 'observacion_solicitada', 'prueba_coordinada', 'en_pausa', 'cerrado'];
const ASPECTOS = ['puntualidad', 'instrucciones', 'comunicacion', 'colaboracion', 'disciplina'];
const CONTEXTO = 'Las competiciones tienen niveles y contextos distintos: una cifra de fútbol barrial no equivale a la misma cifra en una liga profesional. '
  + 'No se aplica ningún coeficiente de equivalencia y una diferencia de goles no indica por sí sola quién es mejor.';
const LIGA = 'Liga Deportiva Barrial Pomasqui (Máxima)'; // la competición de las nóminas importadas
const r1 = (n) => Math.round(n * 10) / 10;
const por90 = (v, min) => (min > 0 && v != null ? r1((v * 90) / min) : null); // sin minutos conocidos no hay tasa

// Contexto de la temporada simulada en curso: evaluaciones y datos observables (nunca `interno` salvo disponibilidad)
async function contextoSim() {
  const e = await Sim.cargar();
  const m = e.mundo;
  const obs = new Map(datosObservables(m).map((d) => [d.id, d]));
  const evals = e.jornada > 0 ? new Map(talento.evaluar([...obs.values()], { fecha: m.historial.at(-1).fecha }).map((x) => [x.id, x])) : new Map();
  const disp = new Map(m.jugadores.map((j) => [j.id, { lesion: j.interno.lesion, sancion: j.interno.sancion }]));
  const equipos = new Map(m.equipos.map((x) => [x.id, x.nombre]));
  const fecha = m.calendario[Math.max(0, e.jornada - 1)]?.fecha ?? m.fechaInicio; // fecha simulada actual
  return { e, m, obs, evals, disp, equipos, fecha, etiqueta: `Temporada simulada ${e.temporada}`, periodo: e.jornada ? `jornadas 1 a ${e.jornada} de ${m.calendario.length}` : 'sin jornadas jugadas' };
}

const grupoDe = (pos) => talento.CONFIG.grupos[pos] ?? pos;
async function recomendacionPara(u, ctx, id, b, escenarios) {
  const d = ctx.obs.get(id);
  if (!d || !b) return null;
  const ev = ctx.evals.get(id) ?? null;
  const esc = escenarios.find((x) => x.jugador_id === id);
  return recomendar({
    grupo: grupoDe(d.posicion), edad: ev?.edad ?? null, minutos: ctx.e.jornada ? d.minutos : null, evaluacion: ev,
    disponibilidad: ctx.e.jornada ? ctx.disp.get(id) : null, costoTotal: esc ? economia.total(esc) : null,
    observaciones: await Panel.observacionesConducta(u, id),
  }, b);
}

// --- Búsqueda del club ---
exports.busqueda = async (req, res) => res.json({ busqueda: await Panel.busqueda(req.session.uid), modelo: REC });
exports.guardarBusqueda = async (req, res) => {
  const b = req.body, campos = {};
  const entero = (v) => (v === '' || v == null ? null : Number(v));
  const d = {
    posicion: b.posicion, edad_min: entero(b.edad_min), edad_max: entero(b.edad_max),
    prioridades: Array.isArray(b.prioridades) ? [...new Set(b.prioridades)] : [], minutos_min: entero(b.minutos_min) ?? 0,
    presupuesto: entero(b.presupuesto), moneda: String(b.moneda || 'USD').toUpperCase(), horizonte: b.horizonte,
  };
  if (!GRUPOS.includes(d.posicion)) campos.posicion = 'Elige una posición';
  for (const k of ['edad_min', 'edad_max']) if (d[k] != null && !(Number.isInteger(d[k]) && d[k] >= 14 && d[k] <= 40)) campos[k] = 'Edad entre 14 y 40';
  if (d.edad_min != null && d.edad_max != null && d.edad_min > d.edad_max) campos.edad_max = 'El máximo no puede ser menor que el mínimo';
  if (d.prioridades.some((p) => !['goles', 'asistencias', 'regularidad', 'disciplina'].includes(p))) campos.prioridades = 'Prioridad inválida';
  if (!Number.isInteger(d.minutos_min) || d.minutos_min < 0 || d.minutos_min > 10000) campos.minutos_min = 'Minutos entre 0 y 10000';
  if (d.presupuesto != null && !(Number.isFinite(d.presupuesto) && d.presupuesto >= 0)) campos.presupuesto = 'Presupuesto mayor o igual a 0';
  if (!/^[A-Z]{3}$/.test(d.moneda)) campos.moneda = 'Moneda de 3 letras';
  if (!['inmediata', 'desarrollo'].includes(d.horizonte)) campos.horizonte = 'Elige el horizonte';
  if (Object.keys(campos).length) return res.status(400).json({ error: 'Revisa los campos marcados', campos });
  await Panel.guardarBusqueda(req.session.uid, d);
  await Auditoria.registrar(req, 'ojeador_busqueda', 'usuario', req.session.uid);
  res.json({ ok: true });
};

// Candidatos de la temporada simulada para la búsqueda: ranking por recomendación (nunca obliga a nada)
async function recomendados(u, ctx, b, limite) {
  if (!b || !ctx.e.jornada) return [];
  const escenarios = await Panel.escenarios(u);
  const lista = [];
  for (const j of ctx.m.jugadores) {
    if (grupoDe(j.posicion) !== b.posicion) continue;
    const r = await recomendacionPara(u, ctx, j.id, b, escenarios);
    lista.push({ id: j.id, nombre: j.nombre, equipo: ctx.equipos.get(j.equipo_id), minutos: ctx.obs.get(j.id).minutos, goles: ctx.obs.get(j.id).goles,
      indice: ctx.evals.get(j.id)?.indice ?? null, rendimiento: ctx.evals.get(j.id)?.rendimiento ?? null, confianza: ctx.evals.get(j.id)?.confianza ?? null,
      puntaje: r.puntaje, parcial: r.parcial, conclusion: r.conclusion });
  }
  return lista.sort((a, b2) => (b2.puntaje ?? -1) - (a.puntaje ?? -1)).slice(0, limite);
}
exports.recomendados = async (req, res) => {
  const [b, ctx] = await Promise.all([Panel.busqueda(req.session.uid), contextoSim()]);
  if (!b) return res.json({ busqueda: null, jugadores: [], aviso: 'Configura tu búsqueda para ver recomendaciones.' });
  res.json({ busqueda: b, fuente: ctx.etiqueta, periodo: ctx.periodo, modelo: REC.version, jugadores: await recomendados(req.session.uid, ctx, b, 15),
    aviso: ctx.e.jornada ? null : 'La temporada simulada aún no tiene jornadas: no hay rendimiento que evaluar.' });
};

// --- Panel principal ---
exports.panel = async (req, res) => {
  const u = req.session.uid;
  const [p, ctx, b, procesos, comparaciones, solicitudes, temporadas, noLeidas, novedades] = await Promise.all([
    Ojeador.perfil(u), contextoSim(), Panel.busqueda(u), Panel.procesos(u), Panel.comparaciones(u), Solicitud.deOjeador(u), Sim.temporadas(),
    Novedades.noLeidas(u), Novedades.listar(u)]);
  const { e, m, evals } = ctx;
  const evs = [...evals.values()];
  const promesas = evs.filter((x) => x.indice != null).sort((a, c) => c.indice - a.indice).slice(0, 5)
    .map((x) => ({ id: x.id, nombre: x.nombre, edad: x.edad, indice: x.indice, estado: x.estado, equipo: ctx.equipos.get(ctx.obs.get(x.id).equipo_id) }));
  const conRend = evs.filter((x) => x.rendimiento != null).sort((a, c) => c.rendimiento - a.rendimiento);
  const lider = promesas[0] ? { ...promesas[0], criterio: 'Mayor índice de promesa hasta ahora' }
    : conRend[0] ? { id: conRend[0].id, nombre: conRend[0].nombre, rendimiento: conRend[0].rendimiento, estado: conRend[0].estado,
      equipo: ctx.equipos.get(ctx.obs.get(conRend[0].id).equipo_id), criterio: 'Mayor rendimiento simulado (sin índice de promesa: no hay edades conocidas)' } : null;
  const cerrada = e.jornada > 0 && e.jornada === m.calendario.length;
  res.json({
    perfil: { nombre: p.nombre, club: p.club_catalogo || p.club, tema: temas[p.club_catalogo] ?? null, es_demo: p.es_demo, descripcion: p.descripcion },
    temporada: { fuente: 'simulada', etiqueta: ctx.etiqueta, aviso: liga.etiquetaSimulado, jornada: e.jornada, total: m.calendario.length,
      estado: e.jornada === 0 ? 'sin comenzar' : cerrada ? 'cerrada' : 'en curso: evaluaciones provisionales' },
    liga_real: 'Liga real: resultados y fichas importados, sin minutos ni edades. No se calculan evaluaciones de talento con esos datos.',
    lider_equipo: e.jornada ? { ...resumen(m).clasificacion[0], provisional: !cerrada } : null,
    lider_talento: lider && { ...lider, provisional: !cerrada },
    promesas, sin_edad: evs.filter((x) => x.edad == null).length, evaluados: evs.length,
    anterior: temporadas.find((t) => t.temporada < e.temporada) ?? null,
    cierre_actual: temporadas.find((t) => t.temporada === e.temporada) ?? null,
    recomendados: await recomendados(u, ctx, b, 5), busqueda: b,
    preseleccion: procesos.filter((x) => ['preseleccionado', 'observacion_solicitada', 'prueba_coordinada'].includes(x.estado)),
    procesos, comparaciones,
    solicitudes: solicitudes.map((s) => ({ id: s.id, equipo: s.equipo, estado: s.estado, jugadores: s.jugadores.map((j) => j.nombre), fecha_propuesta: s.fecha_propuesta })),
    presupuesto: b?.presupuesto != null ? { valor: b.presupuesto, moneda: b.moneda } : null,
    novedades: { no_leidas: noLeidas, ultimas: novedades.slice(0, 5) },
  });
};

// --- Ficha del jugador: datos, evaluación simulada, recomendación, historial y lo privado del ojeador ---
exports.ficha = async (req, res) => {
  const u = req.session.uid, id = idValido(req.params.id);
  const j = id && await Panel.jugadorReal(id);
  if (!j) return res.status(404).json({ error: 'El jugador no existe' });
  const [ctx, b, escenarios, real, cerradas, privado] = await Promise.all([contextoSim(), Panel.busqueda(u), Panel.escenarios(u),
    Panel.estadisticasReales(id), Sim.estadisticasCerradas(id), Panel.privado(u, id)]);
  const enSim = ctx.obs.get(id), ev = ctx.evals.get(id) ?? null;
  const k = j.origen === 'simulado' ? (await Sim.cantera()).find((x) => x.id === id) : null; // cantera FICTICIA (sin potencial)
  // Edad según la fecha: la cantera ficticia vive en el calendario simulado; un jugador real, en el de hoy.
  // Datos de edad: los actuales del jugador (nunca se modifican para simular el paso del tiempo).
  const datosEdad = k ? ctx.m.jugadores.find((x) => x.id === id) ?? { nacimiento: null }
    : { nacimiento: j.fecha_nacimiento, edad_ref: j.edad != null && j.edad_fecha_ref ? { edad: j.edad, fecha: j.edad_fecha_ref } : null };
  const edadA = (fecha) => { const x = edadJugador(datosEdad, fecha); return x && { valor: x.valor, estimada: x.estimada, fecha }; };
  const edadHoy = edadA(k ? ctx.fecha : new Date().toISOString().slice(0, 10));
  const edadTxt = (x) => (x ? `${x.estimada ? '≈' : ''}${x.valor} años${x.estimada ? ' (estimada)' : ''}` : 'edad desconocida');
  const historial = k
    ? [{ clase: 'simulado', titulo: `Cantera ficticia de ${j.equipo} desde ${Sim.anioDe(k.temporada_ingreso)} · ${'★'.repeat(k.estrellas)}`, detalle: 'Juvenil inventado por el simulador: no existe en la liga real.' },
      ...k.historial.map((h) => ({ clase: 'simulado', titulo: `${h.anio} · ${h.edad} años · media ${h.media_inicio} → ${h.media}`, detalle: `${h.pj} partidos, ${h.minutos} min, ${h.goles} goles, ${h.asistencias} asistencias (simulado).` }))]
    : [{ clase: 'real', titulo: `Equipo actual: ${j.equipo}`, detalle: 'Según la nómina importada de la liga. No se conocen equipos ni fechas anteriores.' }];
  if (real.fichas) historial.push({ clase: 'real', titulo: `Liga real · ${LIGA} (${real.etapas})`, desde: real.desde, hasta: real.hasta,
    detalle: `${real.fichas} fichas de partido con registro, ${real.goles} goles, ${real.amarillas} amarillas, ${real.rojas} rojas. La liga no publica minutos.` });
  for (const t of cerradas) historial.push({ clase: 'simulado', titulo: `Temporada simulada ${t.temporada} (cerrada, ${t.jornadas} jornadas) · ${edadTxt(t.fin && edadA(t.fin))}${t.fin ? ` al ${t.fin}` : ''}`,
    detalle: `${t.s.pj} partidos, ${t.s.minutos} min, ${t.s.goles} goles, ${t.s.asistencias} asistencias, ${t.s.amarillas} amarillas, ${t.s.rojas} rojas, ${t.s.lesiones} lesiones simuladas.` });
  if (enSim && ctx.e.jornada) {
    const s = ctx.m.estadisticas[id], d = ctx.disp.get(id);
    historial.push({ clase: 'simulado', titulo: `${ctx.etiqueta} (en curso, ${ctx.periodo}) · ${edadTxt(edadA(ctx.fecha))} al ${ctx.fecha}`,
      detalle: `${s.pj} partidos, ${s.minutos} min, ${s.goles} goles, ${s.asistencias} asistencias, ${s.amarillas} amarillas, ${s.rojas} rojas.`
        + `${d.lesion ? ` Lesionado (simulado): ${d.lesion} jornada(s) de baja.` : ''}${d.sancion ? ` Suspendido (simulado): ${d.sancion} partido(s).` : ''}` });
  }
  if (privado.proceso) for (const x of privado.proceso.eventos) historial.push({ clase: 'proceso', titulo: `Proceso: ${x.estado.replace(/_/g, ' ')}`, detalle: x.nota, desde: x.fecha });
  for (const o of privado.observaciones) historial.push({ clase: 'observacion', titulo: o.aspecto ? `Observación: ${o.aspecto} (${o.naturaleza})` : 'Nota privada', detalle: o.texto, desde: o.fecha_observacion ?? o.creado_en });
  for (const s of privado.solicitudes) historial.push({ clase: 'proceso', titulo: `Solicitud de observación n.º ${s.id}: ${s.estado.replace(/_/g, ' ')}`, desde: s.creado_en });
  const esc = escenarios.find((x) => x.jugador_id === id) ?? null;
  res.json({
    jugador: { id: j.id, nombre: j.nombre, posicion: j.posicion, grupo: grupoDe(j.posicion), edad: edadHoy?.valor ?? null, edad_estimada: edadHoy?.estimada ?? false, edad_fecha: edadHoy?.fecha ?? null,
      edad_ficticia: Boolean(k), equipo: j.equipo, equipo_id: j.equipo_id, logo: j.logo,
      cantera: k ? { estrellas: k.estrellas, media: k.media, desde: Sim.anioDe(k.temporada_ingreso) } : null },
    sim: enSim ? {
      etiqueta: ctx.etiqueta, periodo: ctx.periodo, aviso: liga.etiquetaSimulado, fecha: ctx.fecha, edad: edadA(ctx.fecha),
      estadisticas: ctx.e.jornada ? ctx.m.estadisticas[id] : null, disponibilidad: ctx.e.jornada ? ctx.disp.get(id) : null,
      evaluacion: ev && { estado: ev.estado, motivo_estado: ev.motivo_estado, rendimiento: ev.rendimiento, indice: ev.indice, potencial: ev.potencial,
        confianza: ev.confianza, componentes: ev.componentes, limitaciones: ev.limitaciones, modelo: ev.modelo },
    } : null,
    recomendacion: b ? await recomendacionPara(u, ctx, id, b, escenarios) : null,
    historial, privado, escenario: esc && { ...esc, total: economia.total(esc) },
  });
};

// --- Procesos ---
exports.procesos = async (req, res) => res.json(await Panel.procesos(req.session.uid));
exports.cambiarProceso = async (req, res) => {
  const id = idValido(req.params.id), estado = req.body.estado, nota = texto(req.body.justificacion, 400) || null;
  if (!id || !ESTADOS.includes(estado)) return res.status(400).json({ error: 'Estado inválido' });
  if (estado === 'preseleccionado' && (!nota || nota.length < 5)) return res.status(400).json({ error: 'Escribe la justificación de la preselección' });
  if (!(await Panel.cambiarProceso(req.session.uid, id, estado, nota))) return res.status(404).json({ error: 'El jugador no existe' });
  await Auditoria.registrar(req, 'proceso_' + estado, 'jugador', id);
  res.json({ ok: true, aviso: estado === 'preseleccionado' ? 'Preseleccionado. Esto no es un fichaje ni compromete presupuesto.' : null });
};

// --- Novedades ---
exports.novedades = async (req, res) => {
  const despues = idValido(req.query.despues) ?? 0;
  res.json({ no_leidas: await Novedades.noLeidas(req.session.uid), novedades: await Novedades.listar(req.session.uid, despues) });
};
exports.leerNovedades = async (req, res) => {
  await Novedades.marcarLeidas(req.session.uid, req.body.id != null ? idValido(req.body.id) : null);
  res.json({ ok: true });
};

// --- Observación estructurada (hecho u opinión, con fuente, fecha y verificación). No cambia el índice de talento. ---
exports.observar = async (req, res) => {
  const id = idValido(req.params.id), b = req.body, campos = {};
  if (!id || !(await Panel.jugadorReal(id))) return res.status(404).json({ error: 'El jugador no existe' });
  const d = {
    jugador_id: id, ambito: b.ambito === 'real' ? 'real' : 'sim', texto: texto(b.texto, 600), aspecto: b.aspecto || null,
    valoracion: b.valoracion === '' || b.valoracion == null ? null : Number(b.valoracion), naturaleza: b.naturaleza === 'hecho' ? 'hecho' : 'opinion',
    fuente: texto(b.fuente, 120) || null, fecha: b.fecha || null,
    verificacion: ['no_verificada', 'presenciada', 'confirmada_equipo'].includes(b.verificacion) ? b.verificacion : 'no_verificada',
  };
  if (!d.texto) campos.texto = 'Describe lo observado';
  if (d.aspecto && !ASPECTOS.includes(d.aspecto)) campos.aspecto = 'Aspecto inválido';
  if (d.valoracion != null && !(Number.isInteger(d.valoracion) && d.valoracion >= 1 && d.valoracion <= 5)) campos.valoracion = 'Valoración de 1 a 5';
  if (d.valoracion != null && !d.aspecto) campos.aspecto = 'Una valoración necesita un aspecto';
  if (d.fecha && !(/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) && !Number.isNaN(Date.parse(d.fecha)))) campos.fecha = 'Fecha inválida';
  if (d.aspecto && !d.fuente) campos.fuente = 'Indica la fuente (p. ej. «Presencié la prueba del 12/03»)';
  if (Object.keys(campos).length) return res.status(400).json({ error: 'Revisa los campos marcados', campos });
  await Panel.anotar(req.session.uid, d);
  res.status(201).json({ ok: true });
};

// --- Plantilla del club, comparación y costos ---
exports.plantilla = async (req, res) => {
  const club = await Panel.clubDe(req.session.uid);
  if (!club) return res.json({ club: null, jugadores: [] });
  res.json({ club, jugadores: await Panel.plantilla(club.id) });
};

exports.comparar = async (req, res) => {
  const u = req.session.uid, id = idValido(req.params.id);
  const refIds = String(req.query.ref ?? '').split(',').filter(Boolean).map(idValido);
  const j = id && await Panel.jugadorReal(id);
  if (!j) return res.status(404).json({ error: 'El jugador no existe' });
  if (refIds.includes(null) || refIds.length > 4) return res.status(400).json({ error: 'Elige de 1 a 4 jugadores de tu plantilla' });
  const club = await Panel.clubDe(u);
  const plantilla = club ? await Panel.plantilla(club.id) : [];
  const refs = refIds.map((r) => plantilla.find((x) => x.id === r));
  if (refs.includes(undefined)) return res.status(404).json({ error: 'Ese jugador no está en la plantilla de tu club' }); // ni otro club ni ids inventados
  const [ctx, real, escenarios] = await Promise.all([contextoSim(), Panel.estadisticasReales(id), Panel.escenarios(u)]);
  const s = ctx.e.jornada ? ctx.m.estadisticas[id] : null, ev = ctx.evals.get(id), d = ctx.obs.get(id), disp = ctx.disp.get(id);
  const columnas = [];
  // Edad en la fecha de cada periodo: la simulada al día de la temporada; la real, hoy. Sin datos: null ("Desconocida").
  const datosReal = { nacimiento: j.fecha_nacimiento, edad_ref: j.edad != null && j.edad_fecha_ref ? { edad: j.edad, fecha: j.edad_fecha_ref } : null };
  const edadSim = edadJugador(ctx.m.jugadores.find((x) => x.id === id), ctx.fecha)?.valor ?? null;
  if (s) columnas.push({ tipo: 'candidato', nombre: j.nombre, etiqueta: `Candidato · ${ctx.etiqueta}`, fuente: 'Simulación con la plantilla real (actuaciones generadas)',
    edad: edadSim, posicion: j.posicion, funcion: null, competicion: `${LIGA} (simulada)`, temporada: ctx.etiqueta, periodo: ctx.periodo,
    partidos: s.pj, minutos: s.minutos, titularidades: s.titularidades, goles: s.goles, asistencias: s.asistencias,
    goles90: por90(s.goles, s.minutos), asist90: por90(s.asistencias, s.minutos),
    regularidad: d.minutos_equipo ? Math.round((100 * s.minutos) / d.minutos_equipo) : null,
    disponibilidad: disp.lesion ? `Lesionado (${disp.lesion} jornada/s)` : disp.sancion ? `Suspendido (${disp.sancion} partido/s)` : 'Disponible',
    evaluacion: ev?.rendimiento ?? null, confianza: ev?.confianza?.nivel ?? null });
  if (real.fichas) columnas.push({ tipo: 'candidato', nombre: j.nombre, etiqueta: 'Candidato · liga real', fuente: 'Fichas de partido importadas de la liga',
    edad: j.origen === 'simulado' ? null : edadJugador(datosReal, new Date().toISOString().slice(0, 10))?.valor ?? null, posicion: j.posicion, competicion: LIGA, temporada: 'Liga real', periodo: real.etapas,
    partidos: null, nota_partidos: `${real.fichas} fichas con registro (no confirma que jugara ni cuántos minutos)`, minutos: null, titularidades: null,
    goles: real.goles, asistencias: null, goles90: null, asist90: null, regularidad: null, disponibilidad: null, evaluacion: null, confianza: null });
  for (const r of refs) columnas.push({ tipo: 'plantilla', id: r.id, nombre: r.nombre, etiqueta: r.ficticio ? 'Referente FICTICIO de desarrollo' : `Plantilla de ${club.nombre}`,
    fuente: r.fuente, edad: r.edad, posicion: r.posicion, funcion: r.funcion, competicion: r.competicion, temporada: r.temporada, periodo: r.periodo,
    partidos: r.partidos, minutos: r.minutos, titularidades: r.titularidades, goles: r.goles, asistencias: r.asistencias,
    goles90: por90(r.goles, r.minutos), asist90: por90(r.asistencias, r.minutos), regularidad: null, disponibilidad: null,
    evaluacion: null, confianza: null, ficticio: r.ficticio });
  const conTotal = (x) => x && { ...x, total: economia.total(x) };
  const alternativas = [{ nombre: j.nombre, escenario: conTotal(escenarios.find((x) => x.jugador_id === id)) },
    ...refs.map((r) => ({ nombre: r.nombre, escenario: conTotal(escenarios.find((x) => x.plantilla_id === r.id)) }))];
  res.json({
    club, columnas, contexto: CONTEXTO,
    avisos: [
      'Las tasas por 90 minutos solo se calculan cuando hay minutos registrados.',
      'Las apariciones en fichas de la liga real no equivalen a partidos completos.',
      ...(refs.some((r) => r.ficticio) ? ['Hay referentes FICTICIOS de desarrollo: no son futbolistas reales. Importa la plantilla real con su fuente para una comparación útil.'] : []),
    ],
    economia: economia.comparar(alternativas),
  });
};

exports.guardarComparacion = async (req, res) => {
  const u = req.session.uid, id = idValido(req.body.jugador_id);
  const refs = Array.isArray(req.body.referentes) ? [...new Set(req.body.referentes.map(idValido))] : [];
  const club = await Panel.clubDe(u);
  const propios = new Set((club ? await Panel.plantilla(club.id) : []).map((x) => x.id));
  if (!id || !(await Panel.jugadorReal(id)) || !refs.length || refs.length > 4 || refs.some((r) => !propios.has(r))) return res.status(400).json({ error: 'Comparación inválida' });
  await Panel.guardarComparacion(u, id, refs);
  res.status(201).json({ ok: true });
};

exports.guardarEscenario = async (req, res) => {
  const u = req.session.uid;
  const jugadorId = req.body.jugador_id != null ? idValido(req.body.jugador_id) : null, plantillaId = req.body.plantilla_id != null ? idValido(req.body.plantilla_id) : null;
  if (Boolean(jugadorId) === Boolean(plantillaId)) return res.status(400).json({ error: 'Indica un candidato o un jugador de tu plantilla' });
  if (jugadorId && !(await Panel.jugadorReal(jugadorId))) return res.status(404).json({ error: 'El jugador no existe' });
  if (plantillaId) {
    const club = await Panel.clubDe(u);
    if (!club || !(await Panel.plantilla(club.id)).some((x) => x.id === plantillaId)) return res.status(404).json({ error: 'Ese jugador no está en tu plantilla' });
  }
  const v = economia.validar(req.body);
  if (v.errores) return res.status(400).json({ error: 'Revisa los campos marcados', campos: v.errores });
  await Panel.guardarEscenario(u, { jugador_id: jugadorId, plantilla_id: plantillaId }, v.datos);
  res.json({ ok: true, total: economia.total(v.datos), moneda: v.datos.moneda, aviso: 'Escenario guardado: no reserva ni gasta presupuesto.' });
};

// --- Administración: evento de prueba etiquetado ---
exports.eventoPrueba = async (req, res) => {
  const filas = await Novedades.prueba(`prueba:${Date.now()}`);
  await Auditoria.registrar(req, 'novedad_prueba', 'novedades', filas.length);
  res.status(201).json({ ok: true, destinatarios: filas.length });
};
