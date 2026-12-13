// MODEL: temporada simulada con los equipos y plantillas reales de Máxima. El mundo guarda una instantánea (con ids de origen):
// los datos reales no se modifican. Avanzar es transaccional: dos peticiones a la vez no simulan dos veces la misma jornada.
const db = require('./db');
const { crearMundoLiga } = require('../services/mundo');
const { simularJornada, resumen } = require('../services/simulador');
const nov = require('../services/novedades');
const Alertas = require('./alertas');
const Novedades = require('./novedades');

const Cantera = require('../services/cantera');
const { media } = require('../services/atributos');
const { edadEn } = require('../services/edad');

const NOMBRE = 'maxima';
// Año de cada temporada simulada: la 1 se juega en 2027 (su fecha de inicio de siempre), la 2 en 2028…
const anioDe = (temporada) => 2026 + temporada;
const inicioDe = (temporada) => `${anioDe(temporada)}-01-10`;
exports.anioDe = anioDe;
const semillaDe = (temporada) => (temporada === 1 ? 'maxima' : `maxima-${temporada}`); // otra semilla por temporada: resultados distintos

const equiposMaxima = async (c = db) => (await c.query(
  `SELECT e.id, e.nombre, e.logo FROM equipos e JOIN ligas l ON l.id = e.liga_id
   WHERE l.nombre = 'Liga Deportiva Barrial Pomasqui' ORDER BY e.id`)).rows;

// Instantánea de equipos y plantillas de la liga real en este momento, más la cantera FICTICIA con los atributos
// que conserva de temporadas anteriores (fecha de nacimiento y potencial del escenario: con ellos sí hay desarrollo).
async function mundoNuevo(semilla, temporada, c = db) {
  const equipos = await equiposMaxima(c);
  const { rows: jugadores } = await c.query(
    `SELECT j.id, j.nombre, j.posicion, j.equipo_id, to_char(k.nacimiento, 'YYYY-MM-DD') AS nacimiento, k.atributos, k.potencial, k.estrellas, k.temporada_ingreso
     FROM jugadores j LEFT JOIN sim_cantera k ON k.jugador_id = j.id WHERE j.equipo_id = ANY($1) AND NOT j.archivado ORDER BY j.id`, [equipos.map((e) => e.id)]);
  const m = crearMundoLiga({ equipos, jugadores, semilla, fechaInicio: inicioDe(temporada) });
  const cantera = new Map(jugadores.filter((j) => j.potencial != null).map((j) => [j.id, j]));
  for (const j of m.jugadores) {
    const k = cantera.get(j.id);
    if (!k) continue;
    Object.assign(j, { nacimiento: k.nacimiento, ficticio: true, cantera: { estrellas: k.estrellas, temporada_ingreso: k.temporada_ingreso } });
    Object.assign(j.interno, { atributos: k.atributos, latente: k.potencial });
  }
  return Object.assign(m, { temporada, anio: anioDe(temporada) });
}

// Juveniles ficticios que ingresan a cada equipo al empezar la temporada `temporada`
async function ingresarCantera(c, escenarioId, temporada) {
  const usados = new Set((await c.query('SELECT nombre FROM jugadores')).rows.map((r) => r.nombre));
  const nuevos = Cantera.ingreso({ equipos: await equiposMaxima(c), temporada, fechaInicio: inicioDe(temporada), semilla: NOMBRE, nombresUsados: usados });
  for (const n of nuevos) {
    const { rows: [j] } = await c.query(
      "INSERT INTO jugadores (nombre, posicion, equipo_id, origen, edad) VALUES ($1, $2, $3, 'simulado', $4) RETURNING id", [n.nombre, n.posicion, n.equipo_id, n.edad]);
    await c.query('INSERT INTO sim_cantera (jugador_id, escenario_id, temporada_ingreso, nacimiento, estrellas, potencial, atributos) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [j.id, escenarioId, temporada, n.nacimiento, n.estrellas, n.potencial, JSON.stringify(n.atributos)]);
  }
  return nuevos.length;
}

// Fin de temporada para la cantera: guarda su línea de la temporada, suma la pretemporada y actualiza la edad
async function cerrarCantera(c, e) {
  const { rows } = await c.query('SELECT jugador_id, atributos FROM sim_cantera WHERE escenario_id = $1', [e.id]);
  const inicio = new Map(rows.map((r) => [r.jugador_id, r.atributos]));
  const siguiente = inicioDe(e.temporada + 1);
  for (const j of e.mundo.jugadores.filter((x) => x.cantera && inicio.has(x.id))) {
    const s = e.mundo.estadisticas[j.id];
    const linea = { temporada: e.temporada, anio: anioDe(e.temporada), edad: edadEn(j.nacimiento, e.mundo.fechaInicio), equipo_id: j.equipo_id,
      media_inicio: Math.round(media(j.posicion, inicio.get(j.id))), media: Math.round(media(j.posicion, j.interno.atributos)),
      jornadas: e.mundo.jornadaActual, pj: s.pj, minutos: s.minutos, goles: s.goles, asistencias: s.asistencias };
    const edad = edadEn(j.nacimiento, siguiente);
    const atributos = Cantera.pretemporada({ posicion: j.posicion, atributos: j.interno.atributos, potencial: j.interno.latente, edad });
    await c.query('UPDATE sim_cantera SET atributos = $2, historial = historial || $3::jsonb WHERE jugador_id = $1', [j.id, JSON.stringify(atributos), JSON.stringify([linea])]);
    await c.query('UPDATE jugadores SET edad = $2 WHERE id = $1', [j.id, edad]);
  }
}

const leer = async () => (await db.query('SELECT id, jornada, temporada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado', [NOMBRE])).rows[0];

// Si todavía no existe, se crea en la jornada 0 (sin resultados ni estadísticas)
exports.cargar = async () => {
  const e = await leer();
  if (e && (e.jornada > 0 || (await db.query('SELECT 1 FROM sim_cantera WHERE escenario_id = $1 LIMIT 1', [e.id])).rowCount)) return e;
  if (e) { // temporada creada antes del modo carrera y sin jugar todavía: recibe su primera cantera
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      const { rows: [x] } = await c.query('SELECT id, jornada, temporada FROM sim_escenarios WHERE id = $1 FOR UPDATE', [e.id]);
      if (x.jornada === 0 && !(await c.query('SELECT 1 FROM sim_cantera WHERE escenario_id = $1 LIMIT 1', [x.id])).rowCount) {
        await ingresarCantera(c, x.id, x.temporada);
        await c.query('UPDATE sim_escenarios SET mundo = $2 WHERE id = $1', [x.id, JSON.stringify(await mundoNuevo(semillaDe(x.temporada), x.temporada, c))]);
      }
      await c.query('COMMIT');
    } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
    return leer();
  }
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows: [n] } = await c.query("INSERT INTO sim_escenarios (nombre, semilla, mundo) VALUES ($1, $2, '{}') ON CONFLICT (nombre) DO NOTHING RETURNING id", [NOMBRE, semillaDe(1)]);
    if (n) {
      await ingresarCantera(c, n.id, 1);
      await c.query('UPDATE sim_escenarios SET mundo = $2 WHERE id = $1', [n.id, JSON.stringify(await mundoNuevo(semillaDe(1), 1, c))]);
    }
    await c.query('COMMIT');
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  return leer();
};

// `desde`: la jornada ya jugada que ve quien pide avanzar; si no coincide, no se simula nada (idempotencia).
// `completa`: simula todas las jornadas que faltan. Cada jornada deja sus novedades deportivas; la última cierra la temporada.
exports.avanzar = async (desde = null, completa = false) => {
  await exports.cargar();
  const c = await db.connect();
  let e, eventos = [];
  try {
    await c.query('BEGIN');
    ({ rows: [e] } = await c.query('SELECT id, jornada, temporada, semilla, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado FOR UPDATE', [NOMBRE]));
    const total = e.mundo.calendario.length;
    if ((desde !== null && desde !== e.jornada) || e.jornada >= total) {
      await c.query('ROLLBACK');
      return { avanzo: false, jornada: e.jornada, total };
    }
    do {
      const n = e.mundo.jornadaActual + 1, antes = nov.disponibilidad(e.mundo);
      simularJornada(e.mundo, n);
      eventos.push(...nov.eventosJornada(e.mundo, n, antes));
    } while (completa && e.mundo.jornadaActual < total);
    await c.query('UPDATE sim_escenarios SET mundo = $2, jornada = $3, actualizado_en = now() WHERE id = $1', [e.id, JSON.stringify(e.mundo), e.mundo.jornadaActual]);
    if (e.mundo.jornadaActual === total) {
      const cierre = nov.cierre(e.mundo, resumen(e.mundo).clasificacion);
      const stats = Object.fromEntries(e.mundo.jugadores.map((j) => [j.id, { ...e.mundo.estadisticas[j.id], equipo_id: j.equipo_id,
        lesiones: e.mundo.partidos.reduce((s, p) => s + p.participaciones.filter((x) => x.jugador_id === j.id && x.lesion).length, 0) }]));
      await c.query(
        `INSERT INTO sim_temporadas (escenario_id, temporada, semilla, estadisticas, jornadas, campeon_id, campeon, promesa_id, promesa, promesa_detalle, criterio, motivo_vacante)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (escenario_id, semilla) DO NOTHING`,
        [e.id, e.temporada, e.semilla, JSON.stringify(stats), total, cierre.campeon_id, cierre.campeon, cierre.promesa_id, cierre.promesa,
          cierre.promesa_detalle && JSON.stringify(cierre.promesa_detalle), cierre.criterio, cierre.motivo_vacante]);
    }
    await c.query('COMMIT');
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  // Tras simular: alertas según preferencias (no duplica) y novedades para quienes siguen a cada jugador
  const alertas = await Alertas.sincronizar({ id: e.id, jornada: e.mundo.jornadaActual, mundo: e.mundo });
  const novedades = await Novedades.desdeSimulacion(e.id, e.temporada, eventos);
  return { avanzo: true, jornada: e.mundo.jornadaActual, total: e.mundo.calendario.length, alertas, novedades };
};

// Nueva temporada (un año después) desde la jornada 1, con otra semilla y una instantánea actual de las plantillas.
// La cantera ficticia guarda su temporada, crece en pretemporada, cumple años y llegan juveniles nuevos.
// Seguimientos, procesos y temporadas cerradas se conservan (ids de origen).
exports.reiniciar = async () => {
  await exports.cargar();
  const c = await db.connect();
  let e, temporada, ingresos;
  try {
    await c.query('BEGIN');
    ({ rows: [e] } = await c.query('SELECT id, temporada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado FOR UPDATE', [NOMBRE]));
    await cerrarCantera(c, e);
    temporada = e.temporada + 1;
    ingresos = await ingresarCantera(c, e.id, temporada);
    await c.query('UPDATE sim_escenarios SET mundo = $2, jornada = 0, temporada = $3, semilla = $4, actualizado_en = now() WHERE id = $1',
      [e.id, JSON.stringify(await mundoNuevo(semillaDe(temporada), temporada, c)), temporada, semillaDe(temporada)]);
    await c.query('COMMIT');
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  await Alertas.borrarDeEscenario(e.id); // las alertas describen jornadas que ya no existen
  return { temporada, anio: anioDe(temporada), ingresos };
};

// Modo carrera: simula `cantidad` temporadas completas seguidas (si la actual terminó, empieza la siguiente).
// ponytail: candado en memoria de un solo proceso; con varias instancias usar pg_advisory_lock.
let enCurso = false;
exports.carrera = async (cantidad) => {
  if (enCurso) return null;
  enCurso = true;
  try {
    let r;
    for (let i = 0; i < cantidad; i++) {
      let e = await exports.cargar();
      if (e.jornada >= e.mundo.calendario.length) { await exports.reiniciar(); e = await leer(); }
      r = await exports.avanzar(e.jornada, true);
    }
    const fin = await leer();
    return { ...r, temporada: fin.temporada, anio: anioDe(fin.temporada) };
  } finally { enCurso = false; }
};

// Cantera ficticia: estado actual (media en vivo del mundo) e historial por temporada. `conPotencial` solo para administración.
exports.cantera = async (conPotencial = false) => {
  const e = await exports.cargar();
  const { rows } = await db.query(
    `SELECT k.jugador_id AS id, j.nombre, j.posicion, j.edad, j.equipo_id, e.nombre AS equipo, e.logo, k.estrellas, k.potencial, k.temporada_ingreso, k.historial
     FROM sim_cantera k JOIN jugadores j ON j.id = k.jugador_id JOIN equipos e ON e.id = j.equipo_id WHERE k.escenario_id = $1 AND NOT j.archivado`, [e.id]);
  const vivo = new Map(e.mundo.jugadores.map((j) => [j.id, j]));
  return rows.map((r) => {
    const j = vivo.get(r.id), s = e.mundo.estadisticas[r.id];
    return { ...r, potencial: conPotencial ? r.potencial : undefined, media: j ? Math.round(media(j.posicion, j.interno.atributos)) : null,
      temporada: { temporada: e.temporada, anio: anioDe(e.temporada), pj: s?.pj ?? 0, minutos: s?.minutos ?? 0, goles: s?.goles ?? 0, asistencias: s?.asistencias ?? 0 } };
  }).sort((a, b) => (b.media ?? 0) - (a.media ?? 0) || b.estrellas - a.estrellas);
};

exports.temporadas = async () => (await db.query(
  `SELECT t.id, t.temporada, t.jornadas, t.campeon, t.promesa_id, t.promesa, t.promesa_detalle, t.criterio, t.motivo_vacante, t.cerrada_en
   FROM sim_temporadas t JOIN sim_escenarios e ON e.id = t.escenario_id AND NOT e.archivado ORDER BY t.temporada DESC`)).rows;
exports.estadisticasCerradas = async (jugadorId) => (await db.query(
  `SELECT t.temporada, t.jornadas, t.estadisticas -> $1::text AS s FROM sim_temporadas t JOIN sim_escenarios e ON e.id = t.escenario_id AND NOT e.archivado
   WHERE t.estadisticas ? $1::text ORDER BY t.temporada`, [jugadorId])).rows;

exports.seguidos = async (usuarioId, escenarioId) => new Set((await db.query(
  'SELECT jugador_id FROM sim_seguimiento WHERE usuario_id = $1 AND escenario_id = $2', [usuarioId, escenarioId])).rows.map((r) => r.jugador_id));

exports.seguir = (usuarioId, escenarioId, jugadorId) => db.query(
  'INSERT INTO sim_seguimiento (usuario_id, escenario_id, jugador_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [usuarioId, escenarioId, jugadorId]);

exports.dejar = (usuarioId, escenarioId, jugadorId) => db.query(
  'DELETE FROM sim_seguimiento WHERE usuario_id = $1 AND escenario_id = $2 AND jugador_id = $3', [usuarioId, escenarioId, jugadorId]);
