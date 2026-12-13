// MODEL: temporada simulada con los equipos y plantillas reales de Máxima. El mundo guarda una instantánea (con ids de origen):
// los datos reales no se modifican. Avanzar es transaccional: dos peticiones a la vez no simulan dos veces la misma jornada.
const db = require('./db');
const { crearMundoLiga } = require('../services/mundo');
const { simularJornada } = require('../services/simulador');
const Alertas = require('./alertas');

const NOMBRE = 'maxima', SEMILLA = 'maxima';

// Instantánea de equipos y plantillas de la liga real en este momento
async function mundoNuevo() {
  const { rows: equipos } = await db.query(
    `SELECT e.id, e.nombre, e.logo FROM equipos e JOIN ligas l ON l.id = e.liga_id
     WHERE l.nombre = 'Liga Deportiva Barrial Pomasqui' ORDER BY e.id`);
  const { rows: jugadores } = await db.query('SELECT id, nombre, posicion, equipo_id FROM jugadores WHERE equipo_id = ANY($1) ORDER BY id', [equipos.map((e) => e.id)]);
  return crearMundoLiga({ equipos, jugadores, semilla: SEMILLA });
}

const leer = async () => (await db.query('SELECT id, jornada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado', [NOMBRE])).rows[0];

// Si todavía no existe, se crea en la jornada 0 (sin resultados ni estadísticas)
exports.cargar = async () => {
  const e = await leer();
  if (e) return e;
  await db.query('INSERT INTO sim_escenarios (nombre, semilla, mundo) VALUES ($1,$2,$3) ON CONFLICT (nombre) DO NOTHING',
    [NOMBRE, SEMILLA, JSON.stringify(await mundoNuevo())]);
  return leer();
};

// `desde`: la jornada ya jugada que ve quien pide avanzar; si no coincide, no se simula nada (idempotencia).
// `completa`: simula todas las jornadas que faltan.
exports.avanzar = async (desde = null, completa = false) => {
  await exports.cargar();
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows: [e] } = await c.query('SELECT id, jornada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado FOR UPDATE', [NOMBRE]);
    const total = e.mundo.calendario.length;
    if ((desde !== null && desde !== e.jornada) || e.jornada >= total) {
      await c.query('ROLLBACK');
      return { avanzo: false, jornada: e.jornada, total };
    }
    do simularJornada(e.mundo, e.mundo.jornadaActual + 1); while (completa && e.mundo.jornadaActual < total);
    await c.query('UPDATE sim_escenarios SET mundo = $2, jornada = $3, actualizado_en = now() WHERE id = $1', [e.id, JSON.stringify(e.mundo), e.mundo.jornadaActual]);
    await c.query('COMMIT');
    // Tras simular: algoritmo de detección y alertas según las preferencias de cada ojeador (no duplica)
    const alertas = await Alertas.sincronizar({ id: e.id, jornada: e.mundo.jornadaActual, mundo: e.mundo });
    return { avanzo: true, jornada: e.mundo.jornadaActual, total, alertas };
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
};

// Nueva temporada desde la jornada 1, con una instantánea actual de las plantillas. Los seguimientos se conservan (ids de origen).
exports.reiniciar = async () => {
  await exports.cargar();
  const { rows: [e] } = await db.query('UPDATE sim_escenarios SET mundo = $2, jornada = 0, actualizado_en = now() WHERE nombre = $1 AND NOT archivado RETURNING id',
    [NOMBRE, JSON.stringify(await mundoNuevo())]);
  if (e) await Alertas.borrarDeEscenario(e.id); // las alertas describen jornadas que ya no existen
};

exports.seguidos = async (usuarioId, escenarioId) => new Set((await db.query(
  'SELECT jugador_id FROM sim_seguimiento WHERE usuario_id = $1 AND escenario_id = $2', [usuarioId, escenarioId])).rows.map((r) => r.jugador_id));

exports.seguir = (usuarioId, escenarioId, jugadorId) => db.query(
  'INSERT INTO sim_seguimiento (usuario_id, escenario_id, jugador_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [usuarioId, escenarioId, jugadorId]);

exports.dejar = (usuarioId, escenarioId, jugadorId) => db.query(
  'DELETE FROM sim_seguimiento WHERE usuario_id = $1 AND escenario_id = $2 AND jugador_id = $3', [usuarioId, escenarioId, jugadorId]);
