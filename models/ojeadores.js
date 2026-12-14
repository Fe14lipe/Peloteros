// MODEL: perfil del ojeador, preferencias, búsqueda de jugadores y seguimiento (consultas parametrizadas)
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;

exports.perfil = async (usuarioId) => (await q(
  `SELECT u.id, u.nombre, u.email, u.estado, po.club, c.nombre AS club_catalogo, po.verificacion, po.nota_verificacion, COALESCE(date_part('year', age(u.fecha_nacimiento))::int, po.edad) AS edad, po.experiencia_anios,
          po.cargo, po.descripcion, po.posiciones, po.interes_edad_min, po.interes_edad_max, po.zona, po.es_demo, po.acreditacion
   FROM usuarios u JOIN perfiles_ojeador po ON po.usuario_id = u.id LEFT JOIN clubes c ON c.id = po.club_id WHERE u.id = $1`, [usuarioId]))[0];

exports.guardarPreferencias = (usuarioId, { posiciones, edadMin, edadMax, zona }) => q(
  `UPDATE perfiles_ojeador SET posiciones = $2, interes_edad_min = $3, interes_edad_max = $4, zona = $5 WHERE usuario_id = $1 RETURNING usuario_id`,
  [usuarioId, posiciones, edadMin, edadMax, zona]);

exports.equiposConJugadores = () => q(
  `SELECT e.id, e.nombre, e.logo, e.categoria, (SELECT count(*)::int FROM jugadores j WHERE j.equipo_id = e.id AND NOT j.archivado AND j.origen <> 'simulado') AS jugadores
   FROM equipos e WHERE NOT e.archivado AND EXISTS (SELECT 1 FROM jugadores j WHERE j.equipo_id = e.id AND j.origen <> 'simulado')
   ORDER BY CASE e.categoria WHEN 'maxima' THEN 0 WHEN 'primera' THEN 1 ELSE 2 END, e.nombre`);

const cols = (u) => `j.id, j.nombre, j.posicion, j.edad, j.ritmo, j.tiro, j.pase, j.origen, j.etiqueta_liga, j.revisar, e.id AS equipo_id, e.nombre AS equipo, e.sigla,
  EXISTS (SELECT 1 FROM seguimiento_jugadores s WHERE s.jugador_id = j.id AND s.usuario_id = ${u}) AS siguiendo`;
// NUNCA se devuelven: cédula, código interno ni cuenta vinculada. El ojeador solo ve datos deportivos básicos.

exports.buscar = async (usuarioId, { texto, equipoId, grupo, limite, desplazamiento }) => {
  const cond = [], p = [];
  if (texto) { p.push(`%${texto.replace(/[\\%_]/g, '\\$&')}%`); cond.push(`j.nombre ILIKE $${p.length}`); }
  if (equipoId) { p.push(equipoId); cond.push(`j.equipo_id = $${p.length}`); }
  if (grupo) { p.push(grupo); cond.push(`j.posicion IN (SELECT unnest(CASE $${p.length}::text WHEN 'POR' THEN ARRAY['POR'] WHEN 'DEF' THEN ARRAY['DEF','DFC','LD','LI']
    WHEN 'MED' THEN ARRAY['MED','MCD','MC','MCO'] ELSE ARRAY['DEL','ED','EI','DC'] END))`); }
  cond.push("NOT j.archivado AND j.origen <> 'simulado'");
  const donde = `WHERE ${cond.join(' AND ')}`;
  const from = `FROM jugadores j JOIN equipos e ON e.id = j.equipo_id ${donde}`;
  const total = (await q(`SELECT count(*)::int AS n ${from}`, p))[0].n;
  const filas = await q(`SELECT ${cols('$' + (p.length + 1))} ${from} ORDER BY j.nombre LIMIT ${limite} OFFSET ${desplazamiento}`, [...p, usuarioId]);
  return { total, filas };
};

exports.jugador = async (usuarioId, id) => (await q(
  `SELECT ${cols('$1')} FROM jugadores j JOIN equipos e ON e.id = j.equipo_id WHERE j.id = $2 AND j.origen <> 'simulado'`, [usuarioId, id]))[0];

exports.seguir = (usuarioId, jugadorId) => q(
  `INSERT INTO seguimiento_jugadores (usuario_id, jugador_id) SELECT $1, j.id FROM jugadores j WHERE j.id = $2 AND j.origen <> 'simulado' ON CONFLICT DO NOTHING RETURNING jugador_id`, [usuarioId, jugadorId]);

exports.dejar = (usuarioId, jugadorId) => q('DELETE FROM seguimiento_jugadores WHERE usuario_id = $1 AND jugador_id = $2 RETURNING jugador_id', [usuarioId, jugadorId]);

exports.seguimiento = (usuarioId) => q(
  `SELECT ${cols('$1')}, s.nivel, s.creado_en FROM seguimiento_jugadores s JOIN jugadores j ON j.id = s.jugador_id JOIN equipos e ON e.id = j.equipo_id
   WHERE s.usuario_id = $1 ORDER BY s.creado_en DESC`, [usuarioId]);
