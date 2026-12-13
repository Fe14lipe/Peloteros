// Importa la plantilla profesional de un club desde un CSV con FUENTE identificada (para la comparación del ojeador).
// Uso: npm run importar:plantilla -- "Barcelona SC" plantilla.csv "Fuente: sitio oficial, consultado 2026-12-01"
// Columnas (con encabezado, separadas por coma o punto y coma):
//   nombre,posicion,funcion,edad,competicion,temporada,periodo,partidos,minutos,titularidades,goles,asistencias
// posicion: POR, DEF, MED o DEL. Un dato desconocido se deja vacío (se guarda como NULL, nunca como 0). Idempotente por nombre y temporada.
try { process.loadEnvFile(); } catch { /* sin .env */ }
const fs = require('node:fs');
const db = require('../models/db');

const [club, archivo, fuente] = process.argv.slice(2);
const NUM = ['edad', 'partidos', 'minutos', 'titularidades', 'goles', 'asistencias'];

(async () => {
  if (!club || !archivo || !fuente || fuente.trim().length < 8) throw new Error('Uso: npm run importar:plantilla -- "<club>" <archivo.csv> "<fuente identificada>"');
  const { rows: [c] } = await db.query('SELECT id FROM clubes WHERE nombre = $1', [club]);
  if (!c) throw new Error(`No existe el club «${club}» en el catálogo`);
  const lineas = fs.readFileSync(archivo, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = lineas[0].includes(';') ? ';' : ',';
  const cab = lineas[0].split(sep).map((x) => x.trim().toLowerCase());
  let n = 0;
  for (const [i, l] of lineas.slice(1).entries()) {
    const f = Object.fromEntries(l.split(sep).map((x, k) => [cab[k], x.trim()]));
    for (const k of NUM) {
      f[k] = f[k] === '' || f[k] == null ? null : Number(f[k]);
      if (f[k] != null && !(Number.isInteger(f[k]) && f[k] >= 0)) throw new Error(`Fila ${i + 2}: «${k}» debe ser un entero no negativo o vacío`);
    }
    if (!f.nombre || !['POR', 'DEF', 'MED', 'DEL'].includes(f.posicion) || !f.competicion || !f.temporada) throw new Error(`Fila ${i + 2}: faltan nombre, posición válida, competición o temporada`);
    await db.query(
      `INSERT INTO plantilla_club (club_id, nombre, posicion, funcion, edad, competicion, temporada, periodo, partidos, minutos, titularidades, goles, asistencias, fuente, ficticio)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,false)
       ON CONFLICT (club_id, nombre, temporada) DO UPDATE SET posicion = $3, funcion = $4, edad = $5, competicion = $6, periodo = $8, partidos = $9,
         minutos = $10, titularidades = $11, goles = $12, asistencias = $13, fuente = $14, ficticio = false`,
      [c.id, f.nombre, f.posicion, f.funcion || null, f.edad, f.competicion, f.temporada, f.periodo || null, f.partidos, f.minutos, f.titularidades, f.goles, f.asistencias, fuente.trim()]);
    n++;
  }
  console.log(`${n} jugadores importados para ${club}. Fuente: ${fuente.trim()}`);
})().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
