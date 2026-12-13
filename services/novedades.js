// NOVEDADES DEPORTIVAS de la temporada simulada (puro). Solo hechos deportivos hipotéticos con consecuencia definida en el motor:
// lesión (cambia disponibilidad), suspensión (afecta partidos), regreso, más participación y actuación destacada.
// Nunca historias personales: a jugadores reales no se les atribuye nada fuera de la cancha.
const talento = require('./talento');
const { datosObservables } = require('./simulador');

// Estado de disponibilidad antes de simular (para detectar regresos y suspensiones nuevas)
const disponibilidad = (m) => new Map(m.jugadores.map((j) => [j.id, { lesion: j.interno.lesion, sancion: j.interno.sancion }]));

function eventosJornada(m, n, antes) {
  const salida = [];
  const partidos = m.partidos.filter((p) => p.jornada === n);
  const fecha = partidos[0]?.fecha ?? null;
  const add = (jugador, tipo, titulo, detalle) => salida.push({ jugador_id: jugador, tipo, jornada: n, fecha, titulo, detalle });
  const minutos = (id, desde, hasta) => m.partidos.filter((p) => p.jornada >= desde && p.jornada <= hasta)
    .reduce((s, p) => s + (p.participaciones.find((x) => x.jugador_id === id)?.minutos ?? 0), 0);
  for (const p of partidos) {
    for (const x of p.participaciones) {
      if (x.lesion) {
        const j = m.jugadores.find((y) => y.id === x.jugador_id);
        add(x.jugador_id, 'lesion', 'Lesión simulada', `Lesión en el partido simulado; baja estimada de ${j.interno.lesion} jornada(s). Revisa el caso: el seguimiento no se cierra solo.`);
      }
      if (x.goles >= 2) add(x.jugador_id, 'actuacion', 'Actuación destacada (simulada)', `${x.goles} goles en ${x.minutos} minutos.`);
    }
  }
  for (const j of m.jugadores) {
    const a = antes.get(j.id) ?? { lesion: 0, sancion: 0 };
    if (j.interno.sancion > 0 && !(a.sancion > 0)) add(j.id, 'suspension', 'Suspensión simulada', `No podrá jugar ${j.interno.sancion} partido(s).`);
    if ((a.lesion > 0 || a.sancion > 0) && j.interno.lesion === 0 && j.interno.sancion === 0) add(j.id, 'regreso', 'Vuelve a estar disponible (simulado)', 'Cumplió su baja y puede ser convocado.');
    if (n >= 6) {
      const recientes = minutos(j.id, n - 2, n), previos = minutos(j.id, n - 5, n - 3);
      if (recientes >= 180 && previos <= 60) add(j.id, 'participacion', 'Aumento de participación (simulado)', `${recientes} minutos en las últimas 3 jornadas, frente a ${previos} en las 3 anteriores.`);
    }
  }
  return salida;
}

// Cierre de temporada: campeón y mejor joven promesa con criterios documentados (o vacante con su motivo)
const CRITERIO = 'Edad conocida de 21 años o menos al cierre, al menos el 50 % de los minutos de su equipo, evaluación consolidada y mayor índice de promesa';
function cierre(m, clasificacion) {
  const fecha = m.historial.at(-1)?.fecha ?? m.fechaInicio;
  const ev = talento.evaluar(datosObservables(m), { fecha });
  const obs = new Map(datosObservables(m).map((d) => [d.id, d]));
  const sinEdad = ev.filter((e) => e.edad == null).length;
  const aptos = ev.filter((e) => e.edad != null && e.edad <= 21 && e.estado === 'consolidada' && e.indice != null
    && obs.get(e.id).minutos >= 0.5 * obs.get(e.id).minutos_equipo).sort((a, b) => b.indice - a.indice);
  const p = aptos[0];
  return {
    campeon_id: clasificacion[0].equipo_id, campeon: clasificacion[0].equipo, criterio: CRITERIO,
    promesa_id: p?.id ?? null, promesa: p?.nombre ?? null,
    promesa_detalle: p ? { indice: p.indice, edad: p.edad, minutos: obs.get(p.id).minutos, confianza: p.confianza } : null,
    motivo_vacante: p ? null : `Ningún jugador cumple los criterios${sinEdad ? ` (${sinEdad} de ${ev.length} jugadores no tienen edad conocida)` : ''}`,
  };
}

module.exports = { disponibilidad, eventosJornada, cierre, CRITERIO };
