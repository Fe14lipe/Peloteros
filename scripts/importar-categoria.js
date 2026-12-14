// Importa los equipos y las nóminas de una categoría de la Liga Barrial de Pomasqui desde su web pública.
// Uso: npm run importar:categoria -- primera      (se puede repetir: actualiza por nombre de equipo y por código de la liga)
// Los equipos de Primera son los 10 del documento «base_de_datos_primera.docx» (la web publica además a Chelsea JR, que no está en él).
// Solo nombre, código, posición general, etiqueta (JUV/FOR) y estado. Sin edad, cédula, atributos ni estadísticas.
try { process.loadEnvFile(); } catch { /* sin .env */ }
const db = require('../models/db');

const RAIZ = 'https://pomasqui.sadcaftorneos.com';
// id del equipo en la web → escudo en public/img/logos (copias de logo_equipos_primera/)
const CATEGORIAS = {
  primera: { 7: 'atletico-fenix', 14: 'mapoca', 17: 'zeus', 37: 'chelsea', 18: 'monterrey', 15: 'san-gregorio', 31: 'holligans', 20: 'palmeras', 11: 'santos-laguna', 8: 'universidad-catolica' },
};
const MESES = { Enero: 1, Febrero: 2, Marzo: 3, Abril: 4, Mayo: 5, Junio: 6, Julio: 7, Agosto: 8, Septiembre: 9, Octubre: 10, Noviembre: 11, Diciembre: 12 };
const POS = { Arquero: 'POR', Defensa: 'DEF', Mediocampista: 'MED', Delantero: 'DEL' };
const texto = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '|')
  .replace(/&amp;/g, '&').replace(/&#\d+;/g, '').replace(/\s+/g, ' ').replace(/(\s*\|\s*)+/g, '|');
const bajar = async (ruta) => {
  const r = await fetch(`${RAIZ}/${ruta}`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${ruta}: HTTP ${r.status}`);
  return r.text();
};

// Página de un equipo → datos básicos y nómina
function leerEquipo(t, categoria) {
  const nombre = t.match(new RegExp(`\\|${categoria.toUpperCase()}\\|([^|]+)\\|Fundado en`))?.[1]?.trim();
  const f = t.match(/Fundado en (\w+) (\d+), (\d{4})/);
  const sigla = t.match(/abreviatura es\|([A-Z0-9]{2,5})\|/)?.[1] ?? null;
  const nomina = t.slice(t.indexOf('Nómina del equipo'));
  const jugadores = [...nomina.matchAll(/\|(?:DEL|DEF|MED|ARQ)\|([^|]+)\|(?:\*(JUV|FOR)\|)?(\d{3,5})\|(Arquero|Defensa|Mediocampista|Delantero)\|[^|]+\|([A-Za-z ]+)(?=\|)/g)]
    .map(([, n, etiqueta, codigo, pos, estado]) => ({ nombre: n.trim(), etiqueta: etiqueta ?? null, codigo: Number(codigo), posicion: POS[pos], estado: estado.trim().toUpperCase().replace(/\s+/g, '_') }));
  return { nombre, sigla, fundado: f ? `${f[3]}-${String(MESES[f[1]]).padStart(2, '0')}-${f[2].padStart(2, '0')}` : null, jugadores };
}

async function main() {
  const categoria = process.argv[2] ?? 'primera';
  const lista = CATEGORIAS[categoria];
  if (!lista) throw new Error(`Categoría desconocida: ${categoria} (disponibles: ${Object.keys(CATEGORIAS).join(', ')})`);
  // La web enlaza cada equipo como ../equipo/<id>/<nombre>
  const rutas = new Map([...(await bajar(`${categoria}/equipos`)).matchAll(/href="\.\.\/(equipo\/(\d+)\/[^"]+)"/g)].map((m) => [m[2], m[1]]));
  const equipos = [];
  for (const [id, logo] of Object.entries(lista)) {
    if (!rutas.has(id)) throw new Error(`El equipo ${id} ya no figura en ${categoria}/equipos (¿cambió el sitio?)`);
    const e = leerEquipo(texto(await bajar(rutas.get(id))), categoria);
    if (!e.nombre || e.jugadores.length < 11) throw new Error(`Equipo ${id}: lectura incompleta (${e.nombre ?? 'sin nombre'}, ${e.jugadores.length} jugadores)`);
    equipos.push({ ...e, logo: `/img/logos/${logo}.png` });
    await new Promise((r) => setTimeout(r, 150)); // sin cargar el sitio
  }
  const codigos = equipos.flatMap((e) => e.jugadores.map((j) => j.codigo));
  if (new Set(codigos).size !== codigos.length) throw new Error('Hay códigos de jugador repetidos en la web');

  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows: [liga] } = await c.query("SELECT id FROM ligas WHERE nombre = 'Liga Deportiva Barrial Pomasqui'");
    const { rows: [imp] } = await c.query('INSERT INTO importaciones (fuente, archivo, total, nota) VALUES ($1,$2,$3,$4) RETURNING id',
      [`Web de la liga (${RAIZ}), categoría ${categoria.toUpperCase()}; equipos según «base_de_datos_primera.docx»`, null, codigos.length,
        'Solo nombre, código, posición general y etiqueta. Sin edad, cédula, atributos ni estadísticas.']);
    let nuevos = 0, actualizados = 0, conservados = 0;
    for (const e of equipos) {
      const { rows: [eq] } = await c.query(
        `INSERT INTO equipos (nombre, sigla, fundado, liga_id, logo, categoria) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (liga_id, nombre) DO UPDATE SET sigla = EXCLUDED.sigla, fundado = EXCLUDED.fundado, logo = EXCLUDED.logo, categoria = EXCLUDED.categoria
         RETURNING id`, [e.nombre, e.sigla ?? e.nombre.slice(0, 3).toUpperCase(), e.fundado, liga.id, e.logo, categoria]);
      for (const j of e.jugadores) {
        // disponible = false: no consta que el jugador quiera ser observado hasta que reclame su perfil
        const r = await c.query(
          `INSERT INTO jugadores (nombre, posicion, equipo_id, disponible, origen, codigo_liga, etiqueta_liga, estado_liga, revisar, importacion_id)
           VALUES ($1,$2,$3,false,'importado',$4,$5,$6,false,$7)
           ON CONFLICT (codigo_liga) WHERE codigo_liga IS NOT NULL
           DO UPDATE SET nombre = EXCLUDED.nombre, posicion = EXCLUDED.posicion, equipo_id = EXCLUDED.equipo_id, etiqueta_liga = EXCLUDED.etiqueta_liga,
             estado_liga = EXCLUDED.estado_liga, importacion_id = EXCLUDED.importacion_id
           WHERE jugadores.origen = 'importado' -- lo corregido a mano desde la aplicación no se sobrescribe
           RETURNING (xmax = 0) AS nuevo`, [j.nombre, j.posicion, eq.id, j.codigo, j.etiqueta, j.estado, imp.id]);
        if (!r.rows.length) conservados++; else if (r.rows[0].nuevo) nuevos++; else actualizados++;
      }
    }
    await c.query('COMMIT');
    console.log(`${categoria}: ${equipos.length} equipos (${equipos.map((e) => `${e.nombre} ${e.jugadores.length}`).join(', ')})`);
    console.log(`Jugadores: ${nuevos} nuevos, ${actualizados} actualizados${conservados ? `, ${conservados} editados a mano (sin cambios)` : ''}.`);
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

module.exports = { leerEquipo };
if (require.main === module) main().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
