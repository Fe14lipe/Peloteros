// MODEL: corrección de datos oficiales por la administración (equipos y plantillas de Máxima). Nunca borra: archiva.
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;
const LIGA = "liga_id = (SELECT id FROM ligas WHERE nombre = 'Liga Deportiva Barrial Pomasqui')";
const JUGADOR = 'SELECT id, nombre, posicion, equipo_id, origen, archivado FROM jugadores';

exports.equipos = () => q(
  `SELECT e.id, e.nombre, e.sigla, e.logo, count(j.id) FILTER (WHERE NOT j.archivado)::int AS activos, count(j.id) FILTER (WHERE j.archivado)::int AS archivados
   FROM equipos e LEFT JOIN jugadores j ON j.equipo_id = e.id WHERE e.${LIGA} GROUP BY e.id ORDER BY e.nombre`);
exports.equipo = async (id) => (await q(`SELECT id, nombre, sigla FROM equipos WHERE ${LIGA} AND id = $1`, [id]))[0];
exports.guardarEquipo = async (id, { nombre, sigla }) => (await q(
  `UPDATE equipos SET nombre = $2, sigla = $3 WHERE ${LIGA} AND id = $1 RETURNING id, nombre, sigla`, [id, nombre, sigla]))[0];

exports.plantilla = (equipoId) => q(`${JUGADOR} WHERE equipo_id = $1 ORDER BY archivado, nombre`, [equipoId]);
exports.jugador = async (id) => (await q(`${JUGADOR} WHERE id = $1`, [id]))[0];
exports.crearJugador = async ({ nombre, posicion, equipoId }) => (await q(
  `INSERT INTO jugadores (nombre, posicion, equipo_id, origen) VALUES ($1, $2, $3, 'manual') RETURNING id, nombre, posicion, equipo_id, origen, archivado`,
  [nombre, posicion, equipoId]))[0];
exports.guardarJugador = async (id, { nombre, posicion, equipoId }) => (await q(
  `UPDATE jugadores SET nombre = $2, posicion = $3, equipo_id = $4 WHERE id = $1 RETURNING id, nombre, posicion, equipo_id, origen, archivado`,
  [id, nombre, posicion, equipoId]))[0];
exports.archivar = async (id, archivado) => (await q(
  'UPDATE jugadores SET archivado = $2 WHERE id = $1 RETURNING id, nombre, archivado', [id, archivado]))[0];
