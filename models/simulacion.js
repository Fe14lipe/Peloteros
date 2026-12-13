// MODEL: temporada simulada con los equipos y plantillas reales de Máxima. El mundo guarda una instantánea (con ids de origen):
// los datos reales no se modifican. Avanzar es transaccional: dos peticiones a la vez no simulan dos veces la misma jornada.
const db = require('./db');
const { crearMundoLiga } = require('../services/mundo');
const { simularJornada, resumen } = require('../services/simulador');
const nov = require('../services/novedades');
const Alertas = require('./alertas');
const Novedades = require('./novedades');

const NOMBRE = 'maxima';
const semillaDe = (temporada) => (temporada === 1 ? 'maxima' : `maxima-${temporada}`); // otra semilla por temporada: resultados distintos

// Instantánea de equipos y plantillas de la liga real en este momento
async function mundoNuevo(semilla) {
  const { rows: equipos } = await db.query(
    `SELECT e.id, e.nombre, e.logo FROM equipos e JOIN ligas l ON l.id = e.liga_id
     WHERE l.nombre = 'Liga Deportiva Barrial Pomasqui' ORDER BY e.id`);
  const { rows: jugadores } = await db.query('SELECT id, nombre, posicion, equipo_id FROM jugadores WHERE equipo_id = ANY($1) AND NOT archivado ORDER BY id', [equipos.map((e) => e.id)]);
  return crearMundoLiga({ equipos, jugadores, semilla });
}

const leer = async () => (await db.query('SELECT id, jornada, temporada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado', [NOMBRE])).rows[0];

// Si todavía no existe, se crea en la jornada 0 (sin resultados ni estadísticas)
exports.cargar = async () => {
  const e = await leer();
  if (e) return e;
  await db.query('INSERT INTO sim_escenarios (nombre, semilla, mundo) VALUES ($1,$2,$3) ON CONFLICT (nombre) DO NOTHING',
    [NOMBRE, semillaDe(1), JSON.stringify(await mundoNuevo(semillaDe(1)))]);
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

// Nueva temporada desde la jornada 1, con otra semilla y una instantánea actual de las plantillas.
// Seguimientos, procesos y temporadas cerradas se conservan (ids de origen).
exports.reiniciar = async () => {
  const actual = await exports.cargar();
  const temporada = actual.temporada + 1;
  const { rows: [e] } = await db.query(
    'UPDATE sim_escenarios SET mundo = $2, jornada = 0, temporada = $3, semilla = $4, actualizado_en = now() WHERE nombre = $1 AND NOT archivado RETURNING id',
    [NOMBRE, JSON.stringify(await mundoNuevo(semillaDe(temporada))), temporada, semillaDe(temporada)]);
  if (e) await Alertas.borrarDeEscenario(e.id); // las alertas describen jornadas que ya no existen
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
