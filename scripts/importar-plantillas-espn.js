// Importa las plantillas REALES de los clubes de los ojeadores desde la API pública de ESPN (LigaPro Ecuador), con su fuente.
// Uso: npm run importar:plantillas -- [temporada]   (por defecto, el año actual). Idempotente por club, nombre y temporada.
// ESPN publica partidos, suplencias, goles, asistencias y tarjetas de la LigaPro, NO los minutos: quedan vacíos (NULL), y el
// comparador no calcula tasas por 90 sin minutos. La edad se calcula con la fecha de nacimiento publicada, al día de la importación.
try { process.loadEnvFile(); } catch { /* sin .env */ }
const db = require('../models/db');
const { edadEn } = require('../services/edad');

const CLUBES = { 'Liga de Quito (LDU)': 4816, 'Independiente del Valle': 17086, 'Barcelona SC': 2686, Emelec: 2668, Aucas: 6017 }; // ids de equipo en ESPN
const POS = { G: 'POR', D: 'DEF', M: 'MED', F: 'DEL' };
const temporada = process.argv[2] ?? String(new Date().getFullYear());
const hoy = new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD en la hora local
const dato = (p, nombre) => {
  for (const c of p.statistics?.splits?.categories ?? []) for (const s of c.stats) if (s.name === nombre) return Number.isFinite(s.value) ? Math.round(s.value) : null;
  return null;
};

(async () => {
  if (!/^\d{4}$/.test(temporada)) throw new Error('La temporada debe ser un año, por ejemplo 2026');
  for (const [club, espn] of Object.entries(CLUBES)) {
    const { rows: [c] } = await db.query('SELECT id FROM clubes WHERE nombre = $1', [club]);
    if (!c) { console.log(`Sin club «${club}» en el catálogo: se omite`); continue; }
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/ecu.1/teams/${espn}/roster?season=${temporada}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Peloteros (proyecto académico)' } });
    if (!r.ok) throw new Error(`${club}: ESPN respondió ${r.status}`);
    const d = await r.json();
    const fuente = `ESPN, ${d.season?.displayName ?? `LigaPro ${temporada}`} (${url.replace(/\?.*/, '')}), consultado el ${hoy}`;
    let n = 0;
    for (const p of d.athletes ?? []) {
      const posicion = POS[p.position?.abbreviation];
      if (!posicion || !p.displayName) continue;
      const nac = p.dateOfBirth?.slice(0, 10);
      let edad = null;
      try { edad = nac ? edadEn(nac, hoy) : null; } catch { /* fecha inválida: edad desconocida */ }
      if (edad != null && (edad < 14 || edad > 50)) edad = null;
      const partidos = dato(p, 'appearances'), suplente = dato(p, 'subIns');
      await db.query(
        `INSERT INTO plantilla_club (club_id, nombre, posicion, funcion, edad, competicion, temporada, periodo, partidos, minutos, titularidades, goles, asistencias, fuente, ficticio)
         VALUES ($1,$2,$3,NULL,$4,'LigaPro Ecuador (Serie A)',$5,$6,$7,NULL,$8,$9,$10,$11,false)
         ON CONFLICT (club_id, nombre, temporada) DO UPDATE SET posicion = $3, edad = $4, periodo = $6, partidos = $7, titularidades = $8, goles = $9,
           asistencias = $10, fuente = $11, ficticio = false`,
        [c.id, p.displayName.slice(0, 80), posicion, edad, temporada, 'Todas las fases publicadas por ESPN', partidos,
          partidos != null && suplente != null ? Math.max(0, partidos - suplente) : null, dato(p, 'totalGoals'), dato(p, 'goalAssists'), fuente.slice(0, 200)]);
      n++;
    }
    console.log(`${club}: ${n} jugadores (${temporada})`);
  }
})().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
