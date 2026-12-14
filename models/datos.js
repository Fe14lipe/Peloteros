// MODEL: corrección de datos oficiales por la administración (equipos y plantillas de Máxima y Primera). Nunca borra: archiva.
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;
const LIGA = "liga_id = (SELECT id FROM ligas WHERE nombre = 'Liga Deportiva Barrial Pomasqui')";
const JUGADOR = `SELECT id, nombre, posicion, equipo_id, origen, archivado, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, edad,
  to_char(edad_fecha_ref, 'YYYY-MM-DD') AS edad_fecha_ref FROM jugadores`;
const DEVUELVE = "RETURNING id, nombre, posicion, equipo_id, origen, archivado, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, edad, to_char(edad_fecha_ref, 'YYYY-MM-DD') AS edad_fecha_ref";

exports.equipos = () => q(
  `SELECT e.id, e.nombre, e.sigla, e.logo, e.categoria, e.archivado, count(j.id) FILTER (WHERE NOT j.archivado)::int AS activos, count(j.id) FILTER (WHERE j.archivado)::int AS archivados
   FROM equipos e LEFT JOIN jugadores j ON j.equipo_id = e.id AND j.origen <> 'simulado' WHERE e.${LIGA} GROUP BY e.id
   ORDER BY e.archivado, CASE e.categoria WHEN 'maxima' THEN 0 WHEN 'primera' THEN 1 ELSE 2 END, e.nombre`);
exports.equipo = async (id) => (await q(`SELECT id, nombre, sigla FROM equipos WHERE ${LIGA} AND id = $1`, [id]))[0];
exports.guardarEquipo = async (id, { nombre, sigla }) => (await q(
  `UPDATE equipos SET nombre = $2, sigla = $3 WHERE ${LIGA} AND id = $1 RETURNING id, nombre, sigla`, [id, nombre, sigla]))[0];

exports.plantilla = (equipoId) => q(`${JUGADOR} WHERE equipo_id = $1 AND origen <> 'simulado' ORDER BY archivado, nombre`, [equipoId]);
exports.jugador = async (id) => (await q(`${JUGADOR} WHERE id = $1 AND origen <> 'simulado'`, [id]))[0];
exports.crearJugador = async ({ nombre, posicion, equipoId, fechaNacimiento, edad, edadFechaRef }) => (await q(
  `INSERT INTO jugadores (nombre, posicion, equipo_id, origen, fecha_nacimiento, edad, edad_fecha_ref) VALUES ($1, $2, $3, 'manual', $4, $5, $6) ${DEVUELVE}`,
  [nombre, posicion, equipoId, fechaNacimiento, edad, edadFechaRef]))[0];
exports.guardarJugador = async (id, { nombre, posicion, equipoId, fechaNacimiento, edad, edadFechaRef }) => (await q(
  `UPDATE jugadores SET nombre = $2, posicion = $3, equipo_id = $4, fecha_nacimiento = $5, edad = $6, edad_fecha_ref = $7 WHERE id = $1 AND origen <> 'simulado' ${DEVUELVE}`,
  [id, nombre, posicion, equipoId, fechaNacimiento, edad, edadFechaRef]))[0];
exports.archivar = async (id, archivado) => (await q(
  "UPDATE jugadores SET archivado = $2 WHERE id = $1 AND origen <> 'simulado' RETURNING id, nombre, archivado", [id, archivado]))[0];

// Cifras del panel de control de la administración (solo conteos; nada privado de los ojeadores)
exports.tablero = async () => {
  const fila = async (sql) => (await db.query(sql)).rows;
  const [ojeadores, solicitudes, procesos, actividad, novedades, temporadas, real] = await Promise.all([
    fila(`SELECT po.verificacion AS clave, count(*)::int AS n FROM perfiles_ojeador po JOIN usuarios u ON u.id = po.usuario_id WHERE u.estado = 'activo' GROUP BY 1`),
    fila('SELECT estado AS clave, count(*)::int AS n FROM solicitudes_observacion GROUP BY 1'),
    fila('SELECT estado AS clave, count(*)::int AS n FROM procesos GROUP BY 1'),
    fila(`SELECT count(*) FILTER (WHERE accion = 'error_servidor')::int AS errores, count(*) FILTER (WHERE accion = 'login')::int AS ingresos,
            count(*)::int AS acciones FROM auditoria WHERE creado_en > now() - interval '24 hours'`),
    fila(`SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT leida)::int AS sin_leer FROM novedades WHERE creado_en > now() - interval '7 days'`),
    fila('SELECT temporada, campeon, promesa, motivo_vacante FROM sim_temporadas ORDER BY temporada DESC, id DESC LIMIT 10'),
    fila(`SELECT (SELECT count(*)::int FROM liga_partidos WHERE goles_local IS NOT NULL) AS jugados, (SELECT count(*)::int FROM liga_partidos) AS partidos,
            (SELECT count(*)::int FROM jugadores j JOIN equipos e ON e.id = j.equipo_id JOIN ligas l ON l.id = e.liga_id
             WHERE l.nombre = 'Liga Deportiva Barrial Pomasqui' AND j.origen <> 'simulado' AND NOT j.archivado) AS jugadores`),
  ]);
  const mapa = (filas) => Object.fromEntries(filas.map((f) => [f.clave, f.n]));
  return { ojeadores: mapa(ojeadores), solicitudes: mapa(solicitudes), procesos: mapa(procesos), actividad: actividad[0], novedades: novedades[0], temporadas, real: real[0] };
};
