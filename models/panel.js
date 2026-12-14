// MODEL: datos PRIVADOS del panel del ojeador. Toda consulta filtra por el usuario de la sesión: nadie lee lo de otro cambiando un id.
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;
const uno = async (sql, params) => (await q(sql, params))[0] ?? null;

// --- Búsqueda / necesidad del club ---
exports.busqueda = (u) => uno(
  `SELECT posicion, edad_min, edad_max, prioridades, minutos_min, presupuesto::float AS presupuesto, moneda, horizonte, actualizado_en FROM busquedas WHERE usuario_id = $1`, [u]);
exports.guardarBusqueda = (u, b) => q(
  `INSERT INTO busquedas (usuario_id, posicion, edad_min, edad_max, prioridades, minutos_min, presupuesto, moneda, horizonte)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
   ON CONFLICT (usuario_id) DO UPDATE SET posicion = $2, edad_min = $3, edad_max = $4, prioridades = $5, minutos_min = $6, presupuesto = $7,
     moneda = $8, horizonte = $9, actualizado_en = now()`,
  [u, b.posicion, b.edad_min, b.edad_max, b.prioridades, b.minutos_min, b.presupuesto, b.moneda, b.horizonte]);

// --- Procesos de scouting (preselección no es fichaje) ---
exports.procesos = (u) => q(
  `SELECT p.id, p.jugador_id, j.nombre AS jugador, e.nombre AS equipo, j.posicion, p.estado, p.justificacion, p.actualizado_en
   FROM procesos p JOIN jugadores j ON j.id = p.jugador_id JOIN equipos e ON e.id = j.equipo_id WHERE p.usuario_id = $1 ORDER BY p.actualizado_en DESC`, [u]);
exports.proceso = (u, jugadorId) => uno(
  `SELECT p.id, p.estado, p.justificacion, p.actualizado_en,
          COALESCE((SELECT json_agg(json_build_object('estado', x.estado, 'nota', x.nota, 'fecha', x.creado_en) ORDER BY x.id) FROM proceso_eventos x WHERE x.proceso_id = p.id), '[]') AS eventos
   FROM procesos p WHERE p.usuario_id = $1 AND p.jugador_id = $2`, [u, jugadorId]);
exports.cambiarProceso = async (u, jugadorId, estado, nota) => {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows: [p] } = await c.query(
      `INSERT INTO procesos (usuario_id, jugador_id, estado, justificacion) SELECT $1, j.id, $3, $4 FROM jugadores j WHERE j.id = $2
       ON CONFLICT (usuario_id, jugador_id) DO UPDATE SET estado = $3, justificacion = COALESCE($4, procesos.justificacion), actualizado_en = now()
       RETURNING id`, [u, jugadorId, estado, nota]);
    if (p) await c.query('INSERT INTO proceso_eventos (proceso_id, estado, nota) VALUES ($1,$2,$3)', [p.id, estado, nota]);
    await c.query('COMMIT');
    return p ?? null;
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
};

// --- Plantilla profesional del club del ojeador (solo la de SU club) ---
exports.clubDe = (u) => uno('SELECT c.id, c.nombre FROM perfiles_ojeador po JOIN clubes c ON c.id = po.club_id WHERE po.usuario_id = $1', [u]);
exports.plantilla = (clubId) => q(
  `SELECT id, nombre, posicion, funcion, edad, competicion, temporada, periodo, partidos, minutos, titularidades, goles, asistencias, fuente, ficticio
   FROM plantilla_club p WHERE club_id = $1
     -- Con plantilla real importada se ocultan los referentes ficticios y las temporadas anteriores
     AND CASE WHEN EXISTS (SELECT 1 FROM plantilla_club r WHERE r.club_id = $1 AND NOT r.ficticio)
       THEN NOT ficticio AND temporada = (SELECT max(temporada) FROM plantilla_club r WHERE r.club_id = $1 AND NOT r.ficticio) ELSE true END
   ORDER BY posicion, nombre`, [clubId]);

// --- Escenarios económicos ---
exports.escenarios = (u) => q(
  `SELECT id, jugador_id, plantilla_id, costo_incorporacion::float AS costo_incorporacion, remuneracion_mensual::float AS remuneracion_mensual,
          meses, otros_costos::float AS otros_costos, moneda, tipo, comprometido, actualizado_en FROM escenarios_economicos WHERE usuario_id = $1`, [u]);
exports.guardarEscenario = (u, destino, d) => q(
  `INSERT INTO escenarios_economicos (usuario_id, jugador_id, plantilla_id, costo_incorporacion, remuneracion_mensual, meses, otros_costos, moneda, tipo, comprometido)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
   ON CONFLICT (usuario_id, ${destino.jugador_id ? 'jugador_id) WHERE jugador_id' : 'plantilla_id) WHERE plantilla_id'} IS NOT NULL
   DO UPDATE SET costo_incorporacion = $4, remuneracion_mensual = $5, meses = $6, otros_costos = $7, moneda = $8, tipo = $9, comprometido = $10, actualizado_en = now()`,
  [u, destino.jugador_id ?? null, destino.plantilla_id ?? null, d.costo_incorporacion, d.remuneracion_mensual, d.meses, d.otros_costos, d.moneda, d.tipo, d.comprometido]);

// --- Comparaciones guardadas ---
exports.guardarComparacion = (u, jugadorId, referentes) => q(
  'INSERT INTO comparaciones (usuario_id, jugador_id, referentes) VALUES ($1,$2,$3) RETURNING id', [u, jugadorId, referentes]);
exports.comparaciones = (u) => q(
  `SELECT c.id, c.jugador_id, j.nombre AS jugador, c.creado_en,
          (SELECT string_agg(r.nombre, ', ') FROM plantilla_club r WHERE r.id = ANY(c.referentes)) AS referentes
   FROM comparaciones c JOIN jugadores j ON j.id = c.jugador_id WHERE c.usuario_id = $1 ORDER BY c.id DESC LIMIT 5`, [u]);

// --- Historial: lo que se sabe de la liga real (fichas importadas; sin minutos) ---
exports.jugadorReal = (id) => uno(
  `SELECT j.id, j.nombre, j.posicion, j.edad, j.origen, e.id AS equipo_id, e.nombre AS equipo, e.logo,
          to_char(j.fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, to_char(j.edad_fecha_ref, 'YYYY-MM-DD') AS edad_fecha_ref
   FROM jugadores j JOIN equipos e ON e.id = j.equipo_id WHERE j.id = $1`, [id]);
exports.estadisticasReales = (id) => uno(
  `SELECT count(*)::int AS fichas, COALESCE(sum(x.goles), 0)::int AS goles, COALESCE(sum(x.amarillas), 0)::int AS amarillas, COALESCE(sum(x.rojas), 0)::int AS rojas,
          min(p.fecha) AS desde, max(p.fecha) AS hasta, string_agg(DISTINCT p.etapa, ', ') AS etapas
   FROM jugadores j JOIN liga_partido_jugadores x ON x.codigo = j.codigo_liga AND x.equipo_id = j.equipo_id JOIN liga_partidos p ON p.id = x.partido_id
   WHERE j.id = $1`, [id]);

// Lo PRIVADO del ojeador sobre un jugador: solo sus propias filas
exports.privado = async (u, id) => ({
  sigue_real: Boolean(await uno('SELECT 1 FROM seguimiento_jugadores WHERE usuario_id = $1 AND jugador_id = $2', [u, id])),
  sigue_sim: Boolean(await uno('SELECT 1 FROM sim_seguimiento s JOIN sim_escenarios e ON e.id = s.escenario_id AND NOT e.archivado WHERE s.usuario_id = $1 AND s.jugador_id = $2', [u, id])),
  observaciones: await q(
    `SELECT id, ambito, texto, aspecto, valoracion, naturaleza, fuente, fecha_observacion, verificacion, creado_en
     FROM observaciones WHERE usuario_id = $1 AND jugador_id = $2 ORDER BY id DESC`, [u, id]),
  solicitudes: await q(
    `SELECT id, ambito, estado, fecha_propuesta, creado_en FROM solicitudes_observacion
     WHERE usuario_id = $1 AND jugadores @> jsonb_build_array(jsonb_build_object('id', $2::int)) ORDER BY id DESC`, [u, id]),
  proceso: await exports.proceso(u, id),
});

// Observación estructurada (o nota libre si no lleva aspecto)
exports.anotar = (u, d) => q(
  `INSERT INTO observaciones (usuario_id, ambito, jugador_id, texto, aspecto, valoracion, naturaleza, fuente, fecha_observacion, verificacion)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
  [u, d.ambito, d.jugador_id, d.texto, d.aspecto, d.valoracion, d.naturaleza, d.fuente, d.fecha, d.verificacion]);
exports.observacionesConducta = (u, id) => q(
  'SELECT aspecto, valoracion FROM observaciones WHERE usuario_id = $1 AND jugador_id = $2 AND aspecto IS NOT NULL AND valoracion IS NOT NULL', [u, id]);
