// MODEL del portal público: solo las columnas publicables y solo equipos de la liga barrial. Nunca cédula ni cuenta.
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;
const LIGA = "e.liga_id = (SELECT id FROM ligas WHERE nombre = 'Liga Deportiva Barrial Pomasqui')";
const JUGADOR = `SELECT j.id, j.nombre, j.posicion, j.edad, to_char(j.fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, to_char(j.edad_fecha_ref, 'YYYY-MM-DD') AS edad_fecha_ref, j.revisar, j.origen, e.id AS equipo_id, e.nombre AS equipo, e.logo, g.goles
  FROM jugadores j JOIN equipos e ON e.id = j.equipo_id LEFT JOIN goleadores g ON g.codigo = j.codigo_liga AND g.equipo_id = j.equipo_id WHERE ${LIGA} AND j.origen <> 'simulado'`; // la cantera ficticia no es de la liga real

// Partidos de la liga real (importados). El código de la liga solo sirve para enlazar con la nómina: nunca sale de aquí.
const PARTIDO = `SELECT p.id, p.etapa, p.numero, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, p.hora, coalesce(c.nombre, p.cancha) AS cancha, p.goles_local, p.goles_visita,
  l.categoria, l.id AS local_id, l.nombre AS local, l.logo AS local_logo, v.id AS visita_id, v.nombre AS visita, v.logo AS visita_logo,
  (pe.id IS NOT NULL) AS transmision, pe.plataforma, c.descripcion AS cancha_descripcion, CASE WHEN NOT c.archivada THEN c.ubicacion_url END AS ubicacion_url
  FROM liga_partidos p JOIN equipos l ON l.id = p.local_id JOIN equipos v ON v.id = p.visita_id
  LEFT JOIN partido_enlaces pe ON pe.partido_id = p.id AND pe.activo
  LEFT JOIN canchas c ON c.id = p.cancha_id OR (p.cancha_id IS NULL AND c.nombre = p.cancha)`;
exports.partidos = () => q(`${PARTIDO} ORDER BY p.etapa DESC, p.numero, p.fecha, p.hora, p.id`); // Segunda Etapa primero
exports.partido = async (id) => (await q(`${PARTIDO} WHERE p.id = $1`, [id]))[0];
exports.participaciones = (partidoId) => q(
  `SELECT x.equipo_id, x.nombre, x.goles, x.amarillas, x.rojas, j.id AS jugador_id
   FROM liga_partido_jugadores x LEFT JOIN jugadores j ON j.codigo_liga = x.codigo AND j.equipo_id = x.equipo_id
   WHERE x.partido_id = $1 ORDER BY x.nombre`, [partidoId]);
// Totales por jugador según las fichas
exports.totales = () => q(
  `SELECT j.id AS jugador_id, max(x.nombre) AS nombre, e.nombre AS equipo, e.logo, e.categoria, count(*)::int AS partidos,
     sum(x.goles)::int AS goles, sum(x.amarillas)::int AS amarillas, sum(x.rojas)::int AS rojas
   FROM liga_partido_jugadores x JOIN equipos e ON e.id = x.equipo_id
   LEFT JOIN jugadores j ON j.codigo_liga = x.codigo AND j.equipo_id = x.equipo_id
   GROUP BY x.codigo, e.id, j.id`);

exports.equipos = () => q(
  `SELECT e.id, e.nombre, e.sigla, e.logo, e.categoria, to_char(e.fundado, 'YYYY') AS fundado, count(j.id)::int AS jugadores FROM equipos e LEFT JOIN jugadores j ON j.equipo_id = e.id AND NOT j.archivado AND j.origen <> 'simulado'
   WHERE ${LIGA} AND NOT e.archivado GROUP BY e.id ORDER BY e.nombre`);
exports.equipo = async (id) => (await q(`SELECT e.id, e.nombre, e.sigla, e.logo, e.categoria, to_char(e.fundado, 'YYYY') AS fundado FROM equipos e WHERE ${LIGA} AND e.id = $1`, [id]))[0];
exports.plantilla = (equipoId) => q(`${JUGADOR} AND e.id = $1 AND NOT j.archivado ORDER BY j.nombre`, [equipoId]);
exports.jugador = async (id) => (await q(`${JUGADOR} AND j.id = $1`, [id]))[0];
