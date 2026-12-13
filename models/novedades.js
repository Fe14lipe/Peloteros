// MODEL: centro de novedades del ojeador. Cada novedad nace de un evento guardado y su `clave` impide duplicados.
const db = require('./db');

const Eventos = require('../services/eventos');

const q = async (sql, params) => (await db.query(sql, params)).rows;
// Inserta y avisa en vivo SOLO a los destinatarios (el aviso no lleva datos: cada uno vuelve a pedir lo suyo con su sesión)
const insertar = async (sql, params) => {
  const filas = await q(`${sql} RETURNING id, usuario_id`, params);
  Eventos.emitir('novedades', filas.map((f) => f.usuario_id));
  return filas;
};

// Eventos de una o varias jornadas simuladas → a quienes siguen al jugador en el escenario o tienen un proceso abierto con él.
// También copia como novedad cada alerta nueva de ese escenario.
exports.desdeSimulacion = async (escenarioId, temporada, eventos) => {
  let n = 0;
  if (eventos.length) {
    n += (await insertar(
      `INSERT INTO novedades (usuario_id, escenario_id, jugador_id, fuente, tipo, jornada, fecha, titulo, detalle, clave)
       SELECT d.usuario_id, $1, x.jugador_id, 'simulada', x.tipo, x.jornada, x.fecha::date, x.titulo,
              'Temporada simulada ' || $2 || ', jornada ' || x.jornada || '. ' || x.detalle,
              'sim:' || $1 || ':' || $2 || ':' || x.jornada || ':' || x.tipo || ':' || x.jugador_id
       FROM jsonb_to_recordset($3::jsonb) AS x(jugador_id int, tipo text, jornada int, fecha text, titulo text, detalle text)
       JOIN LATERAL (
         SELECT s.usuario_id FROM sim_seguimiento s WHERE s.escenario_id = $1 AND s.jugador_id = x.jugador_id
         UNION SELECT p.usuario_id FROM procesos p WHERE p.jugador_id = x.jugador_id AND p.estado <> 'cerrado'
       ) d ON true
       ON CONFLICT (usuario_id, clave) DO NOTHING`, [escenarioId, temporada, JSON.stringify(eventos)])).length;
  }
  n += (await insertar(
    `INSERT INTO novedades (usuario_id, escenario_id, jugador_id, fuente, tipo, jornada, titulo, detalle, clave)
     SELECT a.usuario_id, a.escenario_id, a.jugador_id, 'simulada', 'alerta', a.jornada,
            'Alerta de talento: ' || CASE a.tipo WHEN 'promesa_destacada' THEN 'promesa destacada' WHEN 'en_progresion' THEN 'en progresión' ELSE 'para observar' END, a.motivo, 'alerta:' || a.id
     FROM sim_alertas a WHERE a.escenario_id = $1
     ON CONFLICT (usuario_id, clave) DO NOTHING`, [escenarioId])).length;
  return n;
};

// Novedad de una observación completada (la marca la administración al avanzar una solicitud)
exports.deSolicitud = (solicitudId, estado, nota) => insertar(
  `INSERT INTO novedades (usuario_id, jugador_id, fuente, tipo, fecha, titulo, detalle, clave)
   SELECT s.usuario_id, (x->>'id')::int, 'observacion', 'solicitud', CURRENT_DATE, $2::text,
          left('Solicitud de observación n.º ' || s.id || ' (' || s.equipo || ')' || COALESCE('. ' || $4::text, ''), 300), 'solicitud:' || s.id || ':' || $3::text || ':' || (x->>'id')
   FROM solicitudes_observacion s, jsonb_array_elements(s.jugadores) x WHERE s.id = $1
   ON CONFLICT (usuario_id, clave) DO NOTHING`,
  [solicitudId, estado === 'observacion_realizada' ? 'Observación realizada' : 'Visita coordinada', estado, nota]);

// Evento de PRUEBA etiquetado, publicado por la administración para demostrar las notificaciones
exports.prueba = (clave) => insertar(
  `INSERT INTO novedades (usuario_id, fuente, tipo, fecha, titulo, detalle, clave)
   SELECT po.usuario_id, 'prueba', 'prueba', CURRENT_DATE, 'Evento de prueba (administración)',
          'Notificación de demostración: no describe a ningún jugador ni ningún hecho real.', $1
   FROM perfiles_ojeador po JOIN usuarios u ON u.id = po.usuario_id WHERE po.verificacion = 'verificado' AND u.estado = 'activo'
   ON CONFLICT (usuario_id, clave) DO NOTHING`, [clave]);

exports.listar = (usuarioId, despuesDe = 0) => q(
  `SELECT n.id, n.fuente, n.tipo, n.jornada, n.fecha, n.titulo, n.detalle, n.leida, n.creado_en, n.jugador_id,
          j.nombre AS jugador, e.nombre AS equipo, p.estado AS proceso
   FROM novedades n LEFT JOIN jugadores j ON j.id = n.jugador_id LEFT JOIN equipos e ON e.id = j.equipo_id
   LEFT JOIN procesos p ON p.usuario_id = n.usuario_id AND p.jugador_id = n.jugador_id
   WHERE n.usuario_id = $1 AND n.id > $2 ORDER BY n.id DESC LIMIT 60`, [usuarioId, despuesDe]);
exports.noLeidas = async (usuarioId) => (await q('SELECT count(*)::int AS n FROM novedades WHERE usuario_id = $1 AND NOT leida', [usuarioId]))[0].n;
exports.marcarLeidas = (usuarioId, id = null) => q(
  'UPDATE novedades SET leida = true WHERE usuario_id = $1 AND NOT leida AND ($2::bigint IS NULL OR id = $2) RETURNING id', [usuarioId, id]);
