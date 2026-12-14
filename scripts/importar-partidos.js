// Importa calendario, resultados y fichas de una categoría de la liga y actualiza su tabla y sus goleadores.
// Uso: npm run importar:partidos               (Máxima)
//      npm run importar:partidos -- primera    (Primera)
// Se puede repetir: reemplaza solo lo importado de esa categoría.
// No toca jugadores, equipos ni cuentas.
try { process.loadEnvFile(); } catch { /* sin .env */ }
const db = require('../models/db');
const web = require('../services/liga-web');
const { leerTablas } = require('./scrape-liga');

const RAIZ = 'https://pomasqui.sadcaftorneos.com';
const bajar = async (ruta) => {
  const r = await fetch(`${RAIZ}/${ruta}`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${ruta}: HTTP ${r.status}`);
  return r.text();
};
const clave = (p) => `${p.etapa}|${p.numero}|${p.local}|${p.visita}`;

async function main() {
  const cat = process.argv[2] ?? 'maxima';
  if (!['maxima', 'primera'].includes(cat)) throw new Error(`Categoría desconocida: ${cat}`);
  const [fx, res, prox, tablas] = await Promise.all([
    bajar(`${cat}/fixture`).then(web.fixture), bajar(`${cat}/resultados`).then(web.resultados),
    bajar(`${cat}/proxima-fecha`).then(web.proxima), leerTablas(cat),
  ]);
  if (fx.length < 30 || res.length < 30) throw new Error(`Lectura incompleta: ${fx.length} en el fixture, ${res.length} resultados (¿cambió el sitio?)`);

  const partidos = new Map(fx.map((p) => [clave(p), { ...p }]));
  for (const p of [...res, ...prox]) partidos.set(clave(p), { ...partidos.get(clave(p)), ...p });

  // Fichas: de una en una y con pausa, para no cargar el sitio
  let sinFicha = 0, descuadres = 0;
  for (const p of partidos.values()) {
    if (!p.url) continue;
    try {
      const f = web.ficha(await bajar(p.url));
      Object.assign(p, { fecha: f.fecha, hora: f.hora, cancha: f.cancha, jugadores: [f.local, f.visita] });
      const goles = f.local.concat(f.visita).reduce((n, j) => n + j.goles, 0);
      if (goles !== p.golesLocal + p.golesVisita) descuadres++;
    } catch (e) { sinFicha++; console.warn('Sin ficha:', p.url, e.message); }
    await new Promise((r) => setTimeout(r, 150));
  }

  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query("SELECT e.id, e.nombre FROM equipos e JOIN ligas l ON l.id = e.liga_id WHERE l.nombre = 'Liga Deportiva Barrial Pomasqui' AND e.categoria = $1", [cat]);
    const id = new Map(rows.map((e) => [e.nombre, e.id]));
    const fuera = new Set();
    // Se actualiza cada partido en su sitio (no se borran): así conservan sus enlaces de transmisión y sus visitas.
    // Los que la liga ya no publica se eliminan al final.
    const vistos = [];
    let guardados = 0;
    for (const p of partidos.values()) {
      const l = id.get(p.local), v = id.get(p.visita);
      if (!l || !v) { if (!l) fuera.add(p.local); if (!v) fuera.add(p.visita); continue; } // equipos que ya no están en la categoría
      const { rows: [nuevo] } = await c.query(
        `INSERT INTO liga_partidos (etapa, numero, local_id, visita_id, fecha, hora, cancha, goles_local, goles_visita)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (etapa, numero, local_id, visita_id) DO UPDATE SET fecha = $5, hora = $6, cancha = $7, goles_local = $8, goles_visita = $9
         RETURNING id`,
        [p.etapa, p.numero, l, v, p.fecha ?? null, p.hora ?? null, p.cancha ?? null, p.golesLocal ?? null, p.golesVisita ?? null]);
      guardados++;
      vistos.push(nuevo.id);
      await c.query('DELETE FROM liga_partido_jugadores WHERE partido_id = $1', [nuevo.id]); // la ficha se vuelve a cargar entera
      for (const [i, lista] of (p.jugadores ?? []).entries()) {
        for (const j of lista) {
          await c.query(`INSERT INTO liga_partido_jugadores (partido_id, equipo_id, codigo, nombre, goles, amarillas, rojas)
                         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [nuevo.id, i ? v : l, j.codigo, j.nombre, j.goles, j.amarillas, j.rojas]);
        }
      }
    }
    // solo los de esta categoría (por su equipo local): la otra categoría no se toca
    await c.query('DELETE FROM liga_partidos p USING equipos e WHERE e.id = p.local_id AND e.categoria = $2 AND NOT (p.id = ANY($1))', [vistos, cat]);
    await c.query('INSERT INTO canchas (nombre) SELECT DISTINCT cancha FROM liga_partidos WHERE cancha IS NOT NULL ON CONFLICT (nombre) DO NOTHING');
    for (const t of tablas.posiciones) {
      if (!id.has(t.nombre)) continue;
      await c.query(`INSERT INTO posiciones (equipo_id, etapa, pj, pg, pe, pp, gf, gc, pts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (equipo_id, etapa) DO UPDATE SET pj = $3, pg = $4, pe = $5, pp = $6, gf = $7, gc = $8, pts = $9`,
      [id.get(t.nombre), t.etapa, t.pj, t.pg, t.pe, t.pp, t.gf, t.gc, t.pts]);
    }
    const goleadores = tablas.goleadores.filter((g) => id.has(g.equipo));
    await c.query('DELETE FROM goleadores g USING equipos e WHERE e.id = g.equipo_id AND e.categoria = $1', [cat]);
    for (const g of goleadores) {
      await c.query('INSERT INTO goleadores (codigo, nombre, equipo_id, goles) VALUES ($1,$2,$3,$4)', [g.codigo, g.nombre.trim(), id.get(g.equipo), g.goles]);
    }
    await c.query('COMMIT');
    console.log(`${cat} · partidos: ${guardados} · sin ficha: ${sinFicha} · fichas cuyos goles no suman el marcador: ${descuadres} · goleadores: ${goleadores.length}`);
    if (fuera.size) console.log('Omitidos (equipos que no están en la categoría):', [...fuera].join(', '));
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

main().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
