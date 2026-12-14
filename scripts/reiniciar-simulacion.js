// Deja la temporada simulada en cero para volver a probar: borra el escenario activo con sus temporadas, copas, cantera
// ficticia, alertas y novedades. Con --ojeadores borra también la actividad de prueba de las cuentas de demostración
// (@example.com): procesos, notas, comparaciones, costos, seguimientos y solicitudes; su «Mi búsqueda» se conserva.
// La liga real, los equipos y los 414 jugadores importados no se tocan. Solo para la base local de desarrollo.
// Uso: npm run sim:reiniciar   |   npm run sim:reiniciar -- --ojeadores
try { process.loadEnvFile(); } catch { /* sin .env */ }
const db = require('../models/db');

const DEMO = "SELECT id FROM usuarios WHERE email LIKE 'ojeador.%@example.com'";

(async () => {
  const remota = Boolean(process.env.DATABASE_URL) || !['localhost', '127.0.0.1', '::1', undefined, ''].includes(process.env.DB_HOST);
  if (process.env.NODE_ENV === 'production' || remota) throw new Error('Solo para la base local: no se ejecuta en producción ni contra una base remota');
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    // Los juveniles de la cantera son filas de `jugadores` creadas por el simulador: se van con su escenario
    const cantera = await c.query(`DELETE FROM jugadores WHERE origen = 'simulado' AND id IN
      (SELECT jugador_id FROM sim_cantera WHERE escenario_id IN (SELECT id FROM sim_escenarios WHERE nombre = 'maxima'))`);
    const esc = await c.query("DELETE FROM sim_escenarios WHERE nombre = 'maxima'"); // en cascada: temporadas, cantera, alertas, novedades
    const borrados = { escenarios: esc.rowCount, juveniles: cantera.rowCount };
    if (process.argv.includes('--ojeadores')) {
      for (const t of ['procesos', 'observaciones', 'comparaciones', 'escenarios_economicos', 'seguimiento_jugadores', 'sim_seguimiento', 'novedades', 'solicitudes_observacion']) {
        borrados[t] = (await c.query(`DELETE FROM ${t} WHERE usuario_id IN (${DEMO})`)).rowCount;
      }
    }
    await c.query('COMMIT');
    console.log('Simulación en cero. Borrado:', borrados);
    console.log('Al arrancar el servidor se crea la temporada 1 desde la jornada 0, con su primera cantera.');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
})().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
