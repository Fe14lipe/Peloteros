// MOTOR DE EVALUACIÓN DE TALENTO (puro: sin base de datos, para poder probarlo).
// No es inteligencia artificial entrenada ni una predicción validada: es una fórmula explícita y versionada.
// Documentación: docs/ALGORITMO.md
const { edadJugador } = require('./edad');
const { PESOS: PESOS_ATRIBUTOS } = require('../controllers/promesa'); // [ritmo, tiro, pase] por posición, suman 10

// Parámetros VERSIONADOS: cualquier cambio sube la versión y se guarda con cada evaluación.
const CONFIG = {
  version: '1.0.0',
  edadMax: 21,                       // solo hasta 21 años reciben índice de promesa
  umbralMinutosConsolidado: 450,     // 5 partidos de 90': por debajo, la evaluación es provisional
  minutosMinimosEvaluar: 90,         // por debajo de 1 partido no se evalúa con estadísticas
  priorMinutos: 450,                 // fuerza de la media del grupo al ajustar tasas (equivale a 450' de la media)
  minGrupo: 5,                       // jugadores mínimos con minutos para normalizar dentro del grupo
  pesoMinimoDisponible: 0.4,         // si los datos disponibles pesan menos que esto: evaluación insuficiente
  grupos: { POR: 'POR', DFC: 'DEF', LD: 'DEF', LI: 'DEF', MCD: 'MED', MC: 'MED', MCO: 'MED', ED: 'DEL', EI: 'DEL', DC: 'DEL', DEF: 'DEF', MED: 'MED', DEL: 'DEL' },
  pesos: { // peso de cada componente del rendimiento actual, por grupo de posición
    DEL: { produccion: 0.40, regularidad: 0.15, atributos: 0.40, disciplina: 0.05 },
    MED: { produccion: 0.30, regularidad: 0.20, atributos: 0.45, disciplina: 0.05 },
    DEF: { produccion: 0.10, regularidad: 0.30, atributos: 0.55, disciplina: 0.05 },
  },
  mezclaProduccion: { DEL: { goles: 0.7, asist: 0.3 }, MED: { goles: 0.4, asist: 0.6 }, DEF: { goles: 0.4, asist: 0.6 } },
  referenciaAbsoluta: { DEL: 1.0, MED: 0.6, DEF: 0.25 }, // contribuciones por 90' que valen 100 si no se puede normalizar
  z: { centro: 50, escala: 15 },     // puntaje = 50 + 15 × z, acotado a 0–100
  bonoJuventudMax: 10, edadBonoMin: 14, // el bono baja linealmente de 10 (14 años) a 0 (21 años)
  crecimiento: { porAnio: 1.2, edadTope: 23 },       // margen de crecimiento del potencial
  incertidumbre: { base: 2, porAnio: 0.25, porBajaConfianza: 5 }, // semiamplitud del rango del potencial
  confianza: { minutosRef: 900, grupoRef: 8, pesos: { minutos: 0.5, datos: 0.3, grupo: 0.2 } },
};

const r1 = (n) => Math.round(n * 10 + 1e-9) / 10;
const acotar = (n, a, b) => Math.min(b, Math.max(a, n));
const por90 = (x, min) => (min > 0 ? (x * 90) / min : null);

// Evalúa a todos los jugadores de una temporada. `jugadores`: [{ id, nombre, posicion, nacimiento, minutos, titularidades,
// goles, asistencias, amarillas, rojas, minutos_equipo, atributos: { ritmo, tiro, pase } }]. Un dato desconocido es null, NO cero.
function evaluar(jugadores, { fecha, config = CONFIG } = {}) {
  if (!fecha) throw new Error('Falta la fecha de evaluación');
  const C = config;
  const base = jugadores.map((j) => ({ j, grupo: C.grupos[j.posicion], edad: edadJugador(j, fecha) }));

  // 1. Medias por grupo (ponderadas por minutos) para ajustar muestras pequeñas
  const medias = {};
  for (const g of ['DEL', 'MED', 'DEF']) {
    const del = base.filter((b) => b.grupo === g && b.j.minutos > 0 && b.j.goles != null && b.j.asistencias != null);
    const min = del.reduce((s, b) => s + b.j.minutos, 0);
    medias[g] = min > 0
      ? { goles: (del.reduce((s, b) => s + b.j.goles, 0) * 90) / min, asist: (del.reduce((s, b) => s + b.j.asistencias, 0) * 90) / min, n: del.length }
      : { goles: 0, asist: 0, n: 0 };
  }

  // 2. Tasas por 90' ajustadas y producción ofensiva (antes de normalizar)
  const filas = base.map((b) => {
    const { j, grupo } = b;
    const f = { ...b, ajuste: null, prod: null };
    if (grupo && grupo !== 'POR' && j.minutos > 0 && j.goles != null && j.asistencias != null) {
      const m = medias[grupo], P = C.priorMinutos;
      const aj = (x, mu) => (90 * x + P * mu) / (j.minutos + P); // promedio entre lo observado y la media del grupo
      const g = aj(j.goles, m.goles), a = aj(j.asistencias, m.asist), mz = C.mezclaProduccion[grupo];
      f.ajuste = { goles90_obs: r1(por90(j.goles, j.minutos)), goles90_aj: Math.round(g * 100) / 100, asist90_obs: r1(por90(j.asistencias, j.minutos)), asist90_aj: Math.round(a * 100) / 100, minutos_prior: P };
      f.prod = mz.goles * g + mz.asist * a;
    }
    return f;
  });

  // 3. Normalización dentro del grupo comparable
  const estad = {};
  for (const g of ['DEL', 'MED', 'DEF']) {
    const v = filas.filter((f) => f.grupo === g && f.prod != null).map((f) => f.prod);
    const mu = v.reduce((s, x) => s + x, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mu) ** 2, 0) / (v.length || 1));
    estad[g] = { n: v.length, mu, sd, usable: v.length >= C.minGrupo && sd > 1e-9 };
    // La regularidad también se compara dentro del grupo: si no, quienes casi siempre juegan por su puesto (p. ej. defensas)
    // quedarían por encima solo por jugar mucho. Con minutos jugados / minutos del equipo.
    const rv = filas.filter((f) => f.grupo === g && f.j.minutos_equipo > 0 && f.j.minutos != null).map((f) => f.j.minutos / f.j.minutos_equipo);
    const rmu = rv.reduce((s, x) => s + x, 0) / (rv.length || 1);
    const rsd = Math.sqrt(rv.reduce((s, x) => s + (x - rmu) ** 2, 0) / (rv.length || 1));
    estad[g].reg = { n: rv.length, mu: rmu, sd: rsd, usable: rv.length >= C.minGrupo && rsd > 1e-9 };
  }

  return filas.map((f) => resultado(f, estad, C, fecha));
}

function resultado({ j, grupo, edad: e, ajuste, prod }, estad, C, fecha) {
  const edad = e?.valor ?? null;
  const out = {
    id: j.id, nombre: j.nombre, posicion: j.posicion, grupo, edad, edad_estimada: e?.estimada ?? false, minutos: j.minutos ?? 0, fecha_evaluacion: fecha,
    modelo: C.version, estado: null, motivo_estado: null, rendimiento: null, indice: null, potencial: null, confianza: null,
    componentes: [], faltantes: [], ajuste_muestra: ajuste, normalizacion: null, bono_juventud: null, comparacion: null, destaca_por: null, limitaciones: [],
  };
  if (!grupo) { out.estado = 'insuficiente'; out.motivo_estado = 'Posición desconocida'; return out; }
  if (grupo === 'POR') {
    out.estado = 'insuficiente'; out.motivo_estado = 'Evaluación insuficiente: no hay métricas específicas de portero (paradas, goles evitados)';
    return out;
  }

  // Componentes (0–100). null = no disponible.
  const est = estad[grupo];
  const valores = { produccion: null, regularidad: null, atributos: null, disciplina: null };
  if (prod != null) {
    if (est.usable) {
      valores.produccion = acotar(C.z.centro + (C.z.escala * (prod - est.mu)) / est.sd, 0, 100);
      out.normalizacion = 'grupo';
    } else {
      valores.produccion = acotar((100 * prod) / C.referenciaAbsoluta[grupo], 0, 100);
      out.normalizacion = 'absoluta';
      out.limitaciones.push(`Grupo comparable pequeño o sin variación (${est.n} jugadores con minutos): se usó una escala absoluta de referencia`);
    }
    out.comparacion = { grupo, jugadores_comparados: est.n };
  }
  if (j.minutos_equipo > 0 && j.minutos != null) {
    const frac = j.minutos / j.minutos_equipo, rg = est.reg;
    valores.regularidad = rg.usable ? acotar(C.z.centro + (C.z.escala * (frac - rg.mu)) / rg.sd, 0, 100) : acotar(100 * frac, 0, 100);
  }
  const at = j.atributos || {};
  const [wr, wt, wp] = PESOS_ATRIBUTOS[j.posicion] ?? [];
  const aportes = [['ritmo', wr], ['tiro', wt], ['pase', wp]].filter(([k]) => at[k] != null);
  if (aportes.length) valores.atributos = aportes.reduce((s, [k, w]) => s + at[k] * w, 0) / aportes.reduce((s, [, w]) => s + w, 0);
  if (j.minutos > 0 && j.amarillas != null && j.rojas != null) valores.disciplina = acotar(100 - 20 * por90(j.amarillas, j.minutos) - 60 * por90(j.rojas, j.minutos), 0, 100);

  const pesos = C.pesos[grupo];
  const disponibles = Object.keys(pesos).filter((k) => valores[k] != null);
  out.faltantes = Object.keys(pesos).filter((k) => valores[k] == null);
  const pesoDisp = disponibles.reduce((s, k) => s + pesos[k], 0);
  if (!(j.minutos >= C.minutosMinimosEvaluar) && valores.atributos == null) {
    out.estado = 'insuficiente'; out.motivo_estado = 'Evaluación insuficiente: menos de un partido registrado y sin atributos evaluados'; return out;
  }
  if (pesoDisp < C.pesoMinimoDisponible) {
    out.estado = 'insuficiente'; out.motivo_estado = 'Evaluación insuficiente: faltan demasiados datos'; return out;
  }

  out.componentes = disponibles.map((k) => {
    const pesoEf = pesos[k] / pesoDisp;
    return { componente: k, valor: r1(valores[k]), peso_configurado: pesos[k], peso_efectivo: Math.round(pesoEf * 1000) / 1000, aporte: r1(valores[k] * pesoEf) };
  });
  const rend = out.componentes.reduce((s, c) => s + c.valor * c.peso_efectivo, 0);
  out.rendimiento = r1(rend);
  const lider = [...out.componentes].sort((a, b) => (b.valor - 50) * b.peso_efectivo - (a.valor - 50) * a.peso_efectivo)[0];
  out.destaca_por = (lider.valor - 50) * lider.peso_efectivo > 0 ? lider.componente : null;
  if (out.faltantes.length) out.limitaciones.push(`Datos faltantes (no se tratan como cero): ${out.faltantes.join(', ')}`);

  // Confianza en los datos (separada de la puntuación deportiva)
  const k = C.confianza;
  const conf = k.pesos.minutos * Math.min(1, (j.minutos ?? 0) / k.minutosRef) + k.pesos.datos * pesoDisp
    + k.pesos.grupo * (out.normalizacion === 'grupo' ? Math.min(1, est.n / k.grupoRef) : 0);
  out.confianza = { valor: Math.round(conf * 100) / 100, nivel: conf < 0.4 ? 'baja' : conf < 0.7 ? 'media' : 'alta' };

  out.estado = (j.minutos ?? 0) >= C.umbralMinutosConsolidado ? 'consolidada' : 'provisional';
  if (out.estado === 'provisional') out.limitaciones.push(`Evaluación provisional: menos de ${C.umbralMinutosConsolidado} minutos`);
  if (ajuste && j.minutos < C.priorMinutos * 2) out.limitaciones.push('Las tasas por 90 minutos se acercaron a la media del grupo por la poca participación (ver ajuste de muestra)');

  // Índice de promesa y potencial: solo hasta la edad máxima
  if (edad == null) {
    out.limitaciones.push('Edad desconocida: se muestra el rendimiento actual, sin índice de promesa ni potencial');
  } else if (e.estimada && edad === C.edadMax) {
    // ponytail: con edad estimada en el límite podría tener ya un año más; se excluye para no clasificarlo de más
    out.limitaciones.push(`Edad estimada (${edad}) en el límite de ${C.edadMax} años y sin fecha de nacimiento: sin índice de promesa`);
  } else if (edad <= C.edadMax) {
    const bono = C.bonoJuventudMax * acotar((C.edadMax - edad) / (C.edadMax - C.edadBonoMin), 0, 1);
    out.bono_juventud = r1(bono);
    out.indice = r1(Math.min(100, rend + bono));
    const margen = C.crecimiento.porAnio * Math.max(0, C.crecimiento.edadTope - edad);
    const centro = Math.min(99, rend + margen);
    const u = C.incertidumbre.base + C.incertidumbre.porAnio * Math.max(0, C.crecimiento.edadTope - edad) + C.incertidumbre.porBajaConfianza * (1 - conf);
    out.potencial = { central: r1(centro), minimo: r1(acotar(centro - u, 0, 99)), maximo: r1(acotar(centro + u, 0, 99)), semiamplitud: r1(u), tipo: 'rango heurístico de incertidumbre (no es un intervalo de confianza estadístico)' };
  } else {
    out.limitaciones.push(`Mayor de ${C.edadMax} años: se muestra el rendimiento actual, sin índice de promesa ni potencial`);
  }
  out.limitaciones.push('Proyección ilustrativa del modelo: no garantiza resultados ni fichajes');
  return out;
}

// Método BASE para comparar: ranking simple por goles (ignora posición, edad y minutos)
const rankingBase = (jugadores) => [...jugadores].sort((a, b) => (b.goles ?? 0) - (a.goles ?? 0) || String(a.nombre).localeCompare(b.nombre));

// Método PROPUESTO: solo evaluaciones consolidadas de jugadores con índice, de mayor a menor (empate: el más joven)
const rankingPropuesto = (resultados) => resultados.filter((r) => r.estado === 'consolidada' && r.indice != null)
  .sort((a, b) => b.indice - a.indice || a.edad - b.edad || String(a.nombre).localeCompare(b.nombre));

module.exports = { CONFIG, evaluar, rankingBase, rankingPropuesto };
