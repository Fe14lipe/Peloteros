// MODEL: datos importados de la Liga Barrial de Pomasqui (ver scripts/scrape-liga.js)
const db = require('./db');

const q = async (sql) => (await db.query(sql)).rows;

// `categoria` opcional ('maxima' o 'primera'): sin ella vienen las dos, cada fila con la suya
exports.posiciones = (etapa, categoria = null) => db.query(
  `SELECT e.id AS equipo_id, e.logo, e.nombre, e.sigla, e.categoria, p.pj, p.pg, p.pe, p.pp, p.gf, p.gc, p.gf - p.gc AS dg, p.pts
   FROM posiciones p JOIN equipos e ON e.id = p.equipo_id
   WHERE p.etapa = $1 AND ($2::text IS NULL OR e.categoria = $2) ORDER BY p.pts DESC, dg DESC, p.gf DESC`, [etapa, categoria]).then((r) => r.rows);

exports.goleadores = () => q(
  `SELECT g.codigo, g.nombre, g.goles, e.nombre AS equipo, e.sigla, e.id AS equipo_id, e.logo, e.categoria, j.id AS jugador_id
   FROM goleadores g JOIN equipos e ON e.id = g.equipo_id
   LEFT JOIN jugadores j ON j.codigo_liga = g.codigo AND j.equipo_id = g.equipo_id ORDER BY g.goles DESC, g.nombre`);
