// MODEL: alertas persistentes del escenario simulado y parámetros del algoritmo
const db = require('./db');
const scouting = require('../services/scouting');

const q = async (sql, params) => (await db.query(sql, params)).rows;

exports.parametros = async () => ({ ...scouting.ALERTAS, ...(await q("SELECT valor FROM parametros WHERE clave = 'alertas'"))[0]?.valor });
exports.guardarParametros = (valor) => q(
  `INSERT INTO parametros (clave, valor) VALUES ('alertas', $1)
   ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_en = now()`, [JSON.stringify(valor)]);

// Calcula las señales con el algoritmo y guarda las nuevas para cada ojeador verificado (o solo para uno).
// Es idempotente: la restricción UNIQUE impide repetirlas.
exports.sincronizar = async (escenario, usuarioId = null) => {
  if (!escenario || escenario.jornada === 0) return 0;
  const ojeadores = await q(
    `SELECT po.usuario_id AS id, po.posiciones, po.interes_edad_min, po.interes_edad_max,
            ARRAY(SELECT jugador_id FROM sim_seguimiento s WHERE s.usuario_id = po.usuario_id AND s.escenario_id = $1) AS seguidos
     FROM perfiles_ojeador po JOIN usuarios u ON u.id = po.usuario_id
     WHERE po.verificacion = 'verificado' AND u.estado = 'activo' AND ($2::int IS NULL OR po.usuario_id = $2)`, [escenario.id, usuarioId]);
  const config = await exports.parametros();
  let nuevas = 0;
  for (const o of ojeadores) {
    const filas = scouting.alertasPara(escenario.mundo, o, new Set(o.seguidos), config);
    if (!filas.length) continue;
    nuevas += (await db.query(
      `INSERT INTO sim_alertas (usuario_id, escenario_id, jugador_id, tipo, jornada, jugador, equipo, motivo, indice)
       SELECT $1, $2, x.jugador_id, x.tipo, x.desde_jornada, x.nombre, x.equipo, x.motivo, x.indice
       FROM jsonb_to_recordset($3::jsonb) AS x(jugador_id int, tipo text, desde_jornada int, nombre text, equipo text, motivo text, indice numeric)
       ON CONFLICT DO NOTHING`, [o.id, escenario.id, JSON.stringify(filas)])).rowCount;
  }
  return nuevas;
};

exports.listar = (usuarioId) => q(
  `SELECT a.id, a.jugador_id, a.tipo, a.jornada, a.jugador, a.equipo, a.motivo, a.indice::float AS indice, a.vista, a.creado_en
   FROM sim_alertas a JOIN sim_escenarios e ON e.id = a.escenario_id AND NOT e.archivado
   WHERE a.usuario_id = $1 ORDER BY a.vista, a.jornada DESC, a.indice DESC NULLS LAST, a.id`, [usuarioId]);
exports.marcarVistas = (usuarioId) => q('UPDATE sim_alertas SET vista = true WHERE usuario_id = $1 AND NOT vista', [usuarioId]);
exports.borrarDeEscenario = (escenarioId) => q('DELETE FROM sim_alertas WHERE escenario_id = $1', [escenarioId]);
