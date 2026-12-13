// MODEL: observaciones privadas, representantes y solicitudes de observación
const db = require('./db');

const q = async (sql, params) => (await db.query(sql, params)).rows;

exports.observaciones = (usuarioId, ambito, jugadorId) => q(
  'SELECT id, texto, creado_en FROM observaciones WHERE usuario_id = $1 AND ambito = $2 AND jugador_id = $3 ORDER BY id DESC', [usuarioId, ambito, jugadorId]);
exports.anotar = (usuarioId, ambito, jugadorId, texto) => q(
  'INSERT INTO observaciones (usuario_id, ambito, jugador_id, texto) VALUES ($1,$2,$3,$4) RETURNING id', [usuarioId, ambito, jugadorId, texto]);
exports.borrarObservacion = (usuarioId, id) => q('DELETE FROM observaciones WHERE id = $2 AND usuario_id = $1 RETURNING id', [usuarioId, id]);

exports.equipoReal = async (id) => (await q('SELECT id, nombre FROM equipos WHERE id = $1', [id]))[0];
exports.plantilla = (equipoId) => q("SELECT id, nombre FROM jugadores WHERE equipo_id = $1 AND NOT archivado AND origen <> 'simulado' ORDER BY nombre", [equipoId]);
exports.equipos = () => q('SELECT id, nombre FROM equipos ORDER BY nombre');

exports.representantes = () => q(
  `SELECT r.id, r.equipo_id, e.nombre AS equipo, r.nombre, r.cargo, r.contacto, r.activo FROM representantes_equipo r
   JOIN equipos e ON e.id = r.equipo_id ORDER BY e.nombre, r.id`);
exports.crearRepresentante = (d) => q(
  'INSERT INTO representantes_equipo (equipo_id, nombre, cargo, contacto) VALUES ($1,$2,$3,$4) RETURNING id', [d.equipoId, d.nombre, d.cargo, d.contacto]);
exports.activarRepresentante = (id, activo) => q('UPDATE representantes_equipo SET activo = $2 WHERE id = $1 RETURNING id', [id, activo]);

const EVENTOS = `(SELECT json_agg(json_build_object('estado', v.estado, 'actor', v.actor, 'nota', v.nota, 'fecha', v.creado_en) ORDER BY v.id)
  FROM solicitud_eventos v WHERE v.solicitud_id = s.id) AS historial`;
const COLS = `s.id, s.ambito, s.equipo_id, s.equipo, s.jugadores, s.motivo, to_char(s.fecha_propuesta, 'YYYY-MM-DD') AS fecha_propuesta, s.mensaje, s.estado, s.creado_en, ${EVENTOS}`;

exports.deOjeador = (usuarioId) => q(`SELECT ${COLS} FROM solicitudes_observacion s WHERE s.usuario_id = $1 ORDER BY s.id DESC`, [usuarioId]);
exports.todas = () => q(
  `SELECT ${COLS}, u.nombre AS ojeador, u.email,
     (SELECT string_agg(r.nombre || ' (' || r.cargo || ')' || COALESCE(' · ' || r.contacto, ''), '; ')
      FROM representantes_equipo r WHERE r.equipo_id = s.equipo_id AND r.activo) AS representantes -- los equipos simulados son los reales
   FROM solicitudes_observacion s JOIN usuarios u ON u.id = s.usuario_id ORDER BY (s.estado = 'cerrada'), s.id DESC`);

const transaccion = async (fn) => {
  const c = await db.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
};
const evento = (c, solicitudId, estado, usuarioId, actor, nota) => c.query(
  'INSERT INTO solicitud_eventos (solicitud_id, estado, usuario_id, actor, nota) VALUES ($1,$2,$3,$4,$5)', [solicitudId, estado, usuarioId, actor, nota]);

exports.crear = (usuarioId, actor, d) => transaccion(async (c) => {
  const { rows: [s] } = await c.query(
    `INSERT INTO solicitudes_observacion (usuario_id, ambito, equipo_id, equipo, jugadores, motivo, fecha_propuesta, mensaje)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [usuarioId, d.ambito, d.equipoId, d.equipo, JSON.stringify(d.jugadores), d.motivo, d.fecha, d.mensaje]);
  await evento(c, s.id, 'registrada', usuarioId, actor, null);
  return s.id;
});

// `permitido(actual)` decide la transición con la fila bloqueada
exports.avanzar = (id, nuevo, usuarioId, actor, nota, permitido) => transaccion(async (c) => {
  const { rows: [s] } = await c.query('SELECT estado FROM solicitudes_observacion WHERE id = $1 FOR UPDATE', [id]);
  if (!s) return { status: 404, error: 'La solicitud no existe' };
  if (!permitido(s.estado)) return { status: 409, error: `No se puede pasar de "${s.estado}" a "${nuevo}"` };
  await c.query('UPDATE solicitudes_observacion SET estado = $2 WHERE id = $1', [id, nuevo]);
  await evento(c, id, nuevo, usuarioId, actor, nota);
  return { status: 200 };
});
