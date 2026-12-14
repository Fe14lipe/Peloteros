// MODEL de la administración por secciones: equipos (alta y archivo), canchas, enlaces de transmisión, visitas y tablero de cada equipo.
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;
const uno = async (sql, params) => (await q(sql, params))[0];
const LIGA = "(SELECT id FROM ligas WHERE nombre = 'Liga Deportiva Barrial Pomasqui')";

// --- Equipos ---
exports.crearEquipo = ({ nombre, sigla, fundado, categoria }) => uno(
  `INSERT INTO equipos (nombre, sigla, fundado, liga_id, categoria) VALUES ($1, $2, $3, ${LIGA}, $4) RETURNING id, nombre, sigla, categoria, archivado`, [nombre, sigla, fundado, categoria]);
exports.archivarEquipo = (id, archivado) => uno(
  `UPDATE equipos SET archivado = $2 WHERE id = $1 AND liga_id = ${LIGA} RETURNING id, nombre, archivado`, [id, archivado]);
exports.equipo = (id) => uno(
  `SELECT id, nombre, sigla, logo, categoria, archivado, to_char(fundado, 'YYYY') AS fundado FROM equipos WHERE id = $1 AND liga_id = ${LIGA}`, [id]);
exports.nombreUsado = async (nombre, salvo = 0) => Boolean(await uno('SELECT 1 FROM equipos WHERE lower(nombre) = lower($1) AND id <> $2', [nombre, salvo]));

// --- Canchas. Un partido usa la cancha que eligió la administración (cancha_id) o, si no hay, la que publica la liga (por nombre) ---
const USA = '(p.cancha_id = c.id OR (p.cancha_id IS NULL AND p.cancha = c.nombre))';
exports.canchas = () => q(
  `SELECT c.id, c.nombre, c.descripcion, c.ubicacion_url, c.archivada, count(p.id)::int AS partidos
   FROM canchas c LEFT JOIN liga_partidos p ON ${USA} GROUP BY c.id ORDER BY c.archivada, c.nombre`);
exports.cancha = (id) => uno(`SELECT c.*, (SELECT count(*)::int FROM liga_partidos p WHERE ${USA}) AS partidos,
  (SELECT count(*)::int FROM liga_partidos p WHERE p.cancha_id IS NULL AND p.cancha = c.nombre) AS por_nombre FROM canchas c WHERE c.id = $1`, [id]);
exports.asignarCancha = (partidoId, canchaId) => uno('UPDATE liga_partidos SET cancha_id = $2 WHERE id = $1 RETURNING id, cancha, cancha_id', [partidoId, canchaId]);
exports.crearCancha = (d) => uno('INSERT INTO canchas (nombre, descripcion, ubicacion_url) VALUES ($1, $2, $3) RETURNING *', [d.nombre, d.descripcion, d.ubicacion_url]);
exports.guardarCancha = (id, d) => uno('UPDATE canchas SET nombre = $2, descripcion = $3, ubicacion_url = $4 WHERE id = $1 RETURNING *', [id, d.nombre, d.descripcion, d.ubicacion_url]);
exports.archivarCancha = (id, archivada) => uno('UPDATE canchas SET archivada = $2 WHERE id = $1 RETURNING id, nombre, archivada', [id, archivada]);
exports.canchaUsada = async (nombre, salvo) => Boolean(await uno('SELECT 1 FROM canchas WHERE lower(nombre) = lower($1) AND id <> $2', [nombre, salvo]));

// --- Partidos de la liga real con su enlace de transmisión y su actividad ---
exports.partidos = (equipoId) => q(
  `SELECT p.id, p.etapa, p.numero, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, p.hora, coalesce(cn.nombre, p.cancha) AS cancha, p.cancha AS cancha_liga, p.cancha_id,
     cn.ubicacion_url, p.goles_local, p.goles_visita,
     p.local_id, l.nombre AS local, l.logo AS local_logo, p.visita_id, v.nombre AS visita, v.logo AS visita_logo,
     pe.url AS enlace, pe.plataforma, pe.activo AS enlace_activo,
     (SELECT count(*)::int FROM visitas x WHERE x.partido_id = p.id AND x.tipo = 'partido') AS visitas,
     (SELECT count(*)::int FROM visitas x WHERE x.partido_id = p.id AND x.tipo = 'transmision') AS clics
   FROM liga_partidos p JOIN equipos l ON l.id = p.local_id JOIN equipos v ON v.id = p.visita_id
   LEFT JOIN partido_enlaces pe ON pe.partido_id = p.id
   LEFT JOIN canchas cn ON cn.id = p.cancha_id OR (p.cancha_id IS NULL AND cn.nombre = p.cancha)
   WHERE $1::int IS NULL OR $1 IN (p.local_id, p.visita_id)
   ORDER BY p.fecha NULLS LAST, p.hora, p.id`, [equipoId ?? null]);
exports.partido = (id) => uno('SELECT p.id, p.local_id, p.visita_id, p.cancha_id FROM liga_partidos p WHERE p.id = $1', [id]);
exports.enlace = (partidoId) => uno('SELECT * FROM partido_enlaces WHERE partido_id = $1', [partidoId]);
exports.guardarEnlace = (partidoId, { plataforma, url }) => uno(
  `INSERT INTO partido_enlaces (partido_id, plataforma, url) VALUES ($1, $2, $3)
   ON CONFLICT (partido_id) DO UPDATE SET plataforma = $2, url = $3, activo = true, editado_en = now() RETURNING *`, [partidoId, plataforma, url]);
exports.activarEnlace = (partidoId, activo) => uno('UPDATE partido_enlaces SET activo = $2, editado_en = now() WHERE partido_id = $1 RETURNING *', [partidoId, activo]);
exports.enlaceActivo = (partidoId) => uno(
  `SELECT pe.url, p.local_id, p.visita_id FROM partido_enlaces pe JOIN liga_partidos p ON p.id = pe.partido_id WHERE pe.partido_id = $1 AND pe.activo`, [partidoId]);

// --- Visitas: sin datos personales. tipo 'equipo' | 'partido' | 'transmision' (clic en el enlace, no implica que se haya visto) ---
exports.registrarVisita = (tipo, equipoId, partidoId) => db.query('INSERT INTO visitas (tipo, equipo_id, partido_id) VALUES ($1, $2, $3)', [tipo, equipoId, partidoId]);
exports.equipoPublico = (id) => uno(`SELECT id FROM equipos WHERE id = $1 AND liga_id = ${LIGA} AND NOT archivado`, [id]);
// Actividad de un equipo: su página, las páginas de sus partidos y los clics en sus transmisiones, por mes (últimos 12)
exports.actividad = async (equipoId) => {
  const meses = await q(
    `SELECT to_char(date_trunc('month', x.creado_en), 'YYYY-MM') AS mes,
       count(*) FILTER (WHERE x.tipo = 'equipo')::int AS equipo, count(*) FILTER (WHERE x.tipo = 'partido')::int AS partidos,
       count(*) FILTER (WHERE x.tipo = 'transmision')::int AS transmisiones
     FROM visitas x LEFT JOIN liga_partidos p ON p.id = x.partido_id
     WHERE (x.equipo_id = $1 OR $1 IN (p.local_id, p.visita_id)) AND x.creado_en >= date_trunc('month', now()) - interval '11 months'
     GROUP BY 1 ORDER BY 1`, [equipoId]);
  const top = await q(
    `SELECT p.id, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, l.nombre AS local, v.nombre AS visita, p.goles_local, p.goles_visita,
       count(*) FILTER (WHERE x.tipo = 'partido')::int AS visitas, count(*) FILTER (WHERE x.tipo = 'transmision')::int AS clics
     FROM visitas x JOIN liga_partidos p ON p.id = x.partido_id JOIN equipos l ON l.id = p.local_id JOIN equipos v ON v.id = p.visita_id
     WHERE $1 IN (p.local_id, p.visita_id) GROUP BY p.id, l.nombre, v.nombre ORDER BY count(*) DESC, p.fecha DESC LIMIT 5`, [equipoId]);
  return { meses, top };
};

// --- Datos reales del equipo ---
exports.plantillaReal = (equipoId) => q(
  `SELECT j.id, j.nombre, j.posicion, j.archivado, j.origen, coalesce(g.goles, 0)::int AS goles,
     count(f.partido_id)::int AS fichas, coalesce(sum(f.amarillas), 0)::int AS amarillas, coalesce(sum(f.rojas), 0)::int AS rojas
   FROM jugadores j
   LEFT JOIN goleadores g ON g.codigo = j.codigo_liga AND g.equipo_id = j.equipo_id
   LEFT JOIN liga_partido_jugadores f ON f.codigo = j.codigo_liga AND f.equipo_id = j.equipo_id
   WHERE j.equipo_id = $1 AND j.origen <> 'simulado' GROUP BY j.id, g.goles ORDER BY j.archivado, goles DESC, j.nombre`, [equipoId]);

// Copas: campeonatos de temporadas simuladas cerradas (una por temporada, aunque se intente cerrar dos veces)
exports.copasSimuladas = (equipoId) => q(
  `SELECT DISTINCT ON (t.temporada) t.temporada FROM sim_temporadas t JOIN sim_escenarios s ON s.id = t.escenario_id AND NOT s.archivado
   WHERE t.campeon_id = $1 ORDER BY t.temporada, t.id`, [equipoId]);
