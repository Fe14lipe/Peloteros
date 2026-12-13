// Avanza el escenario SIMULADO guardado en PostgreSQL.
// Uso: npm run simular            (una jornada)
//      npm run simular -- 6       (seis jornadas)
//      npm run simular -- --reiniciar
try { process.loadEnvFile(); } catch { /* sin .env */ }
const db = require('../models/db');
const Sim = require('../models/simulacion');

(async () => {
  const arg = process.argv[2];
  if (arg === '--reiniciar') { await Sim.reiniciar(); console.log('Temporada nueva: jornada 0 con las plantillas actuales.'); return; }
  const n = arg === undefined ? 1 : Number(arg);
  if (!Number.isInteger(n) || n < 1) throw new Error('Indica un número de jornadas (o --reiniciar)');
  for (let i = 0; i < n; i++) {
    const r = await Sim.avanzar();
    if (!r.avanzo) { console.log(`La temporada terminó en la jornada ${r.jornada}.`); break; }
    console.log(`Jornada ${r.jornada}/${r.total} simulada (equipos reales, resultados generados)`);
  }
})().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
