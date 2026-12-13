// RECOMENDACIÓN EXPLICABLE (pura). Componentes separados, pesos versionados y configurables; lo ausente se excluye y se
// renormaliza (nunca cuenta como cero). La conclusión orienta la observación: la decisión final es del ojeador.
// Documentación: docs/PANEL_OJEADOR.md
const CONFIG = {
  version: '1.0.0',
  pesos: {
    desarrollo: { encaje: 0.30, rendimiento: 0.20, potencial: 0.20, datos: 0.10, disponibilidad: 0.10, economia: 0.10, observaciones: 0 },
    inmediata: { encaje: 0.30, rendimiento: 0.35, potencial: 0.05, datos: 0.10, disponibilidad: 0.10, economia: 0.10, observaciones: 0 },
  },
  pesoMinimo: 0.6,           // con menos peso disponible la recomendación es parcial
  pesoImportante: 0.2,       // falta un componente con este peso o más: recomendación parcial (como mucho, «para observación»)
  imprescindibles: ['encaje', 'rendimiento'],
  umbral: { prueba: 70, observacion: 55, encaje: 50, confianza: 40 },
};

const NOMBRES = { encaje: 'encaje', rendimiento: 'rendimiento observado', potencial: 'potencial estimado', datos: 'suficiencia de datos', disponibilidad: 'disponibilidad', economia: 'viabilidad económica', observaciones: 'observaciones' };
const r1 = (n) => Math.round(n * 10) / 10;
const media = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);
const ASPECTOS_PRIORIDAD = { goles: 'produccion', asistencias: 'produccion', regularidad: 'regularidad', disciplina: 'disciplina' };

// c: { grupo, edad, minutos, evaluacion: salida de talento (o null), disponibilidad: { lesion, sancion } (o null),
//      costoTotal (o null), observaciones: [{ valoracion }] }   b: búsqueda del club
function recomendar(c, b, config = CONFIG) {
  const motivos = [];
  const ev = c.evaluacion;
  const comp = (k) => ev?.componentes?.find((x) => x.componente === k)?.valor ?? null;

  // Encaje: posición, edad, participación mínima y prioridades (solo los criterios con dato)
  const sub = [];
  sub.push(['posición', c.grupo === b.posicion ? 100 : 0]);
  if (c.grupo !== b.posicion) motivos.push('Juega en otra posición que la solicitada: puede ser prometedor sin encajar en esta búsqueda');
  if (b.edad_min != null || b.edad_max != null) {
    if (c.edad == null) motivos.push('Edad desconocida: no se puede comprobar el rango de edad de la búsqueda (no se penaliza)');
    else sub.push(['edad', (b.edad_min == null || c.edad >= b.edad_min) && (b.edad_max == null || c.edad <= b.edad_max) ? 100 : 0]);
  }
  if (b.minutos_min > 0) {
    if (c.minutos == null) motivos.push('Sin minutos registrados: no se puede comprobar la participación mínima');
    else sub.push(['participación', Math.min(100, (100 * c.minutos) / b.minutos_min)]);
  }
  for (const p of b.prioridades ?? []) {
    const v = comp(ASPECTOS_PRIORIDAD[p]);
    if (v == null) motivos.push(`Prioridad «${p}» sin dato suficiente`);
    else sub.push([p, v]);
  }
  const valores = {
    encaje: media(sub.map(([, v]) => v)),
    rendimiento: ev?.rendimiento ?? null,
    potencial: ev?.indice ?? null,
    datos: ev?.confianza ? ev.confianza.valor * 100 : null,
    disponibilidad: c.disponibilidad ? Math.max(0, 100 - 20 * (c.disponibilidad.lesion || 0) - 25 * (c.disponibilidad.sancion || 0)) : null,
    economia: c.costoTotal != null && b.presupuesto != null && b.presupuesto > 0
      ? (c.costoTotal <= b.presupuesto ? 100 - (50 * c.costoTotal) / b.presupuesto : 0) : null,
    observaciones: c.observaciones?.length ? r1(((media(c.observaciones.map((o) => o.valoracion)) - 1) / 4) * 100) : null,
  };
  if (valores.potencial == null) motivos.push('Sin índice de promesa (edad desconocida, mayor de 21 o datos insuficientes)');
  if (valores.economia == null) motivos.push('Información económica insuficiente: se evalúa solo el aspecto deportivo');

  const pesos = config.pesos[b.horizonte] ?? config.pesos.desarrollo;
  const usados = Object.keys(pesos).filter((k) => valores[k] != null && pesos[k] > 0);
  const pesoDisp = usados.reduce((s, k) => s + pesos[k], 0);
  const componentes = Object.keys(pesos).map((k) => ({
    componente: k, valor: valores[k] == null ? null : r1(valores[k]), peso: pesos[k],
    peso_efectivo: usados.includes(k) ? Math.round((pesos[k] / pesoDisp) * 1000) / 1000 : 0,
    aporte: usados.includes(k) ? r1((valores[k] * pesos[k]) / pesoDisp) : null,
  }));
  const faltantes = Object.keys(pesos).filter((k) => valores[k] == null && pesos[k] > 0);
  const sinBase = config.imprescindibles.some((k) => valores[k] == null);
  const parcial = sinBase || pesoDisp < config.pesoMinimo || faltantes.some((k) => pesos[k] >= config.pesoImportante);
  if (parcial) motivos.push(`Recomendación parcial: faltan ${faltantes.map((k) => NOMBRES[k]).join(', ')}. Sin esos datos no se recomienda una prueba`);
  const puntaje = usados.length ? r1(componentes.reduce((s, x) => s + (x.aporte ?? 0), 0)) : null;
  if (valores.observaciones != null && pesos.observaciones === 0) motivos.push('Las observaciones de conducta se muestran pero no influyen en el puntaje (peso 0)');

  const U = config.umbral;
  let conclusion;
  if (valores.economia === 0) conclusion = 'Fuera del presupuesto configurado';
  else if (c.grupo !== b.posicion || (valores.encaje != null && valores.encaje < U.encaje)) conclusion = 'Encaje limitado para esta búsqueda';
  else if (sinBase || puntaje == null || (valores.datos ?? 0) < U.confianza) conclusion = 'Requiere más evidencia';
  else if (!parcial && puntaje >= U.prueba) conclusion = 'Recomendado para prueba';
  else if (puntaje >= U.observacion) conclusion = 'Recomendado para observación';
  else conclusion = 'Requiere más evidencia';

  return { version: config.version, horizonte: b.horizonte, puntaje, parcial, conclusion, componentes, faltantes,
    encaje_detalle: sub.map(([k, v]) => ({ criterio: k, valor: r1(v) })), motivos };
}

module.exports = { CONFIG, recomendar };
