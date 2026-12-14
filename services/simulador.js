// SIMULADOR de temporada con jugadores FICTICIOS. Puro y reproducible: misma semilla + misma configuración = mismos resultados.
// Los goles se modelan con Poisson a partir de la fuerza ofensiva y defensiva de las alineaciones (supuestos del simulador,
// NO datos científicos). Documentación: docs/SIMULADOR.md
const { crearRng } = require('./rng');
const { media, GRUPOS } = require('./atributos');
const evo = require('./evolucion');
const talento = require('./talento');

const CONFIG = {
  golesBase: 1.35,        // media de goles por equipo y partido cuando ambos están igualados
  sensibilidad: 0.045,    // cada punto de diferencia entre ataque y defensa multiplica λ por e^0,045
  ventajaLocal: 1.12,
  lambdaMin: 0.25, lambdaMax: 4,
  pAutogol: 0.03, pAsistencia: 0.65,
  pLesion: 0.012,         // por jugador y partido; crece con la fatiga
  pAmarilla: { POR: 0.03, DEF: 0.16, MED: 0.14, DEL: 0.08 },
  pRoja: 0.008,
  sustitucionesMax: 3,
  duracionLesion: { media: 2, min: 1, max: 8 }, // jornadas
  sancion: { rojaMin: 1, rojaMax: 2, amarillasPorSancion: 3 },
  formacion: { POR: 1, DEF: 4, MED: 4, DEL: 2 }, // 4-4-2
  pesoGol: { DEL: 1, MED: 0.35, DEF: 0.08, POR: 0 },
  pesoAsistencia: { DEL: 0.6, MED: 1, DEF: 0.25, POR: 0.01 },
};

const prom = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 40);
const nuevaEstadistica = () => ({ pj: 0, minutos: 0, titularidades: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0, autogoles: 0 });
const disponible = (j) => !(j.interno.lesion > 0) && !(j.interno.sancion > 0);

// ---- Alineación 4-4-2: los mejores disponibles de cada grupo según su media efectiva (forma y fatiga incluidas)
function alinear(jugadores, c = CONFIG) {
  const libres = jugadores.filter(disponible).sort((a, b) => evo.efectiva(b) - evo.efectiva(a) || a.id - b.id);
  const titulares = [];
  for (const [grupo, n] of Object.entries(c.formacion)) titulares.push(...libres.filter((j) => GRUPOS[j.posicion] === grupo).slice(0, n));
  // si falta gente en un grupo (muchas lesiones), se completa con los mejores restantes de campo
  const ids = new Set(titulares.map((j) => j.id));
  for (const j of libres) { if (titulares.length >= 11) break; if (!ids.has(j.id) && j.posicion !== 'POR') { titulares.push(j); ids.add(j.id); } }
  return { titulares, banca: libres.filter((j) => !ids.has(j.id)) };
}

function fuerza(titulares) {
  const val = (g) => titulares.filter((j) => GRUPOS[j.posicion] === g).map(evo.efectiva);
  const portero = val('POR')[0] ?? 30; // sin portero disponible, un jugador de campo lo reemplaza muy mal
  return { ofensiva: 0.5 * prom(val('DEL')) + 0.35 * prom(val('MED')) + 0.15 * prom(val('DEF')),
    defensiva: 0.4 * portero + 0.35 * prom(val('DEF')) + 0.25 * prom(val('MED')) };
}

const lambdaGoles = (of, defRival, local, c = CONFIG) => Math.min(c.lambdaMax, Math.max(c.lambdaMin,
  c.golesBase * Math.exp(c.sensibilidad * (of - defRival)) * (local ? c.ventajaLocal : 1)));

// ---- Un partido
function simularPartido(equipoLocal, equipoVisita, rng, c = CONFIG) {
  const lados = [equipoLocal, equipoVisita].map((e) => ({ ...e, ...alinear(e.jugadores, c) }));
  const part = new Map(); // jugador_id -> { jugador, equipo, titular, entrada, salida, lesion }
  const eventos = [];
  for (const l of lados) for (const j of l.titulares) part.set(j.id, { jugador: j, equipo: l.id, titular: true, entrada: 0, salida: 90, lesion: false, roja: false, amarilla: false });

  // Sustituciones planificadas y bajas (lesión o expulsión); las bajas por lesión se reemplazan si quedan cambios
  for (const l of lados) {
    l.usados = 0; l.banca = [...l.banca];
    const reemplazoPara = (sale, minuto) => {
      if (l.usados >= c.sustitucionesMax || minuto >= 90) return null;
      const g = GRUPOS[sale.jugador.posicion];
      return l.banca.find((b) => GRUPOS[b.posicion] === g) ?? l.banca.find((b) => b.posicion !== 'POR') ?? null;
    };
    // `obligatorio`: una lesión saca al jugador aunque no haya reemplazo; un cambio táctico solo ocurre si hay con quién
    const cambiar = (saleId, minuto, motivo, obligatorio) => {
      const sale = part.get(saleId);
      const cand = reemplazoPara(sale, minuto);
      if (!cand && !obligatorio) return null;
      sale.salida = minuto;
      if (!cand) return null; // se queda con un jugador menos (ya consta el evento de lesión)
      l.banca.splice(l.banca.indexOf(cand), 1); l.usados++;
      part.set(cand.id, { jugador: cand, equipo: l.id, titular: false, entrada: minuto, salida: 90, lesion: false, roja: false, amarilla: false });
      eventos.push({ minuto, tipo: 'sustitucion', equipo: l.id, sale: saleId, entra: cand.id, motivo });
      return cand.id;
    };
    // 1) lesiones y expulsiones primero (cola: el suplente que entra por una lesión también puede sufrirlas)
    const cola = [...part.values()].filter((p) => p.equipo === l.id);
    for (let i = 0; i < cola.length; i++) {
      const p = cola[i];
      if (rng.prob(c.pLesion * (1 + p.jugador.interno.fatiga / 100))) {
        const m = rng.entero(p.entrada + 1, p.salida);
        p.lesion = true; eventos.push({ minuto: m, tipo: 'lesion', equipo: l.id, jugador: p.jugador.id });
        const nuevo = cambiar(p.jugador.id, m, 'lesion', true);
        if (nuevo !== null) cola.push(part.get(nuevo));
      } else if (rng.prob(c.pRoja)) {
        const m = rng.entero(p.entrada + 1, p.salida);
        p.roja = true; p.salida = m; eventos.push({ minuto: m, tipo: 'roja', equipo: l.id, jugador: p.jugador.id });
        // el expulsado no vuelve y el equipo no lo reemplaza
      }
    }
    // 2) cambios tácticos con los cupos que quedan: salen los más cansados que siguen en el campo (nunca el portero)
    const minutos = Array.from({ length: rng.entero(0, c.sustitucionesMax - l.usados) }, () => rng.entero(50, 85)).sort((a, b) => a - b);
    for (const m of minutos) {
      const campo = [...part.values()].filter((p) => p.equipo === l.id && p.salida === 90 && p.entrada < m && p.jugador.posicion !== 'POR' && !p.lesion && !p.roja);
      const sale = rng.ponderado(campo, (p) => 10 + p.jugador.interno.fatiga);
      if (sale) cambiar(sale.jugador.id, m, 'tactico', false);
    }
    // 3) amarillas, con los minutos ya definitivos de cada jugador
    for (const p of [...part.values()].filter((q) => q.equipo === l.id)) {
      if (p.entrada < p.salida && rng.prob(c.pAmarilla[GRUPOS[p.jugador.posicion]])) {
        p.amarilla = true; eventos.push({ minuto: rng.entero(p.entrada + 1, p.salida), tipo: 'amarilla', equipo: l.id, jugador: p.jugador.id });
      }
    }
  }

  const enCampo = (equipoId, minuto) => [...part.values()].filter((p) => p.equipo === equipoId && p.entrada < minuto && minuto <= p.salida).map((p) => p.jugador);
  const marcador = { [equipoLocal.id]: 0, [equipoVisita.id]: 0 };
  const f = lados.map((l) => fuerza(l.titulares));
  const goles = [0, 1].map((i) => rng.poisson(lambdaGoles(f[i].ofensiva, f[1 - i].defensiva, i === 0, c)));
  for (const i of [0, 1]) {
    const atac = lados[i], rival = lados[1 - i];
    const minutos = Array.from({ length: goles[i] }, () => rng.entero(1, 90)).sort((a, b) => a - b);
    for (const m of minutos) {
      const defensores = enCampo(rival.id, m).filter((j) => j.posicion !== 'POR');
      if (defensores.length && rng.prob(c.pAutogol)) {
        eventos.push({ minuto: m, tipo: 'autogol', equipo: atac.id, jugador: rng.elegir(defensores).id });
        marcador[atac.id]++; continue;
      }
      const campo = enCampo(atac.id, m);
      const autor = rng.ponderado(campo, (j) => c.pesoGol[GRUPOS[j.posicion]] * (j.interno.atributos.tiro ?? 30) ** 2 / 2500);
      if (!autor) continue; // sin goleador posible (equipo reducido): no cuenta el gol, el marcador sale de los eventos
      const asist = rng.prob(c.pAsistencia)
        ? rng.ponderado(campo.filter((j) => j.id !== autor.id), (j) => c.pesoAsistencia[GRUPOS[j.posicion]] * (j.interno.atributos.pase ?? 30) ** 2 / 2500)
        : null;
      eventos.push({ minuto: m, tipo: 'gol', equipo: atac.id, jugador: autor.id, asistente: asist?.id ?? null });
      marcador[atac.id]++;
    }
  }
  eventos.sort((a, b) => a.minuto - b.minuto || (a.tipo < b.tipo ? -1 : 1));

  const cuenta = (tipo, campo, id) => eventos.filter((e) => e.tipo === tipo && e[campo] === id).length;
  const participaciones = [...part.values()].map((p) => ({
    jugador_id: p.jugador.id, equipo_id: p.equipo, titular: p.titular, entrada: p.entrada, salida: p.salida, minutos: p.salida - p.entrada,
    goles: cuenta('gol', 'jugador', p.jugador.id), asistencias: cuenta('gol', 'asistente', p.jugador.id), autogoles: cuenta('autogol', 'jugador', p.jugador.id),
    amarillas: p.amarilla ? 1 : 0, rojas: p.roja ? 1 : 0, lesion: p.lesion,
  }));
  return { local: equipoLocal.id, visita: equipoVisita.id, goles_local: marcador[equipoLocal.id], goles_visita: marcador[equipoVisita.id], eventos, participaciones };
}

// ---- Vista OBSERVABLE: lo único que pueden leer las evaluaciones y los informes. Nunca incluye `interno` ni el potencial latente.
function datosObservables(mundo) {
  return mundo.jugadores.map((j) => {
    const s = mundo.estadisticas[j.id];
    return { id: j.id, nombre: j.nombre, posicion: j.posicion, nacimiento: j.nacimiento, edad_ref: j.edad_ref ?? null, equipo_id: j.equipo_id,
      minutos: s.minutos, titularidades: s.titularidades, goles: s.goles, asistencias: s.asistencias, amarillas: s.amarillas, rojas: s.rojas,
      minutos_equipo: (mundo.jornadasJugadas[j.equipo_id] || 0) * 90, atributos: null, estrellas: j.cantera?.estrellas ?? null };
  });
}

// ---- Tabla de una división (los mundos antiguos, sin divisiones, son todos de Máxima). El playoff no suma en la tabla.
const divisionDe = (e) => e.division ?? 'maxima';
function tabla(mundo, division = 'maxima') {
  const t = Object.fromEntries(mundo.equipos.filter((e) => divisionDe(e) === division)
    .map((e) => [e.id, { equipo_id: e.id, equipo: e.nombre, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 }]));
  for (const p of mundo.partidos.filter((x) => (x.division ?? 'maxima') === division)) {
    for (const [id, gf, gc] of [[p.local, p.goles_local, p.goles_visita], [p.visita, p.goles_visita, p.goles_local]]) {
      const f = t[id]; if (!f) continue;
      f.pj++; f.gf += gf; f.gc += gc;
      if (gf > gc) { f.g++; f.pts += 3; } else if (gf === gc) { f.e++; f.pts += 1; } else f.p++;
    }
  }
  return Object.values(t).map((x) => ({ ...x, dg: x.gf - x.gc }))
    .sort((a, b) => b.pts - a.pts || b.dg - a.dg || b.gf - a.gf || a.equipo.localeCompare(b.equipo));
}

// ---- Playoff: los cruces salen de las tablas finales de las dos divisiones (se definen al llegar a la jornada de ida)
function resolverPlayoff(mundo) {
  const max = tabla(mundo, 'maxima'), pri = tabla(mundo, 'primera');
  for (const j of mundo.calendario.filter((x) => x.playoff)) {
    for (const p of j.partidos) {
      const a = pri[p.serie - 1].equipo_id, b = max[max.length - p.serie].equipo_id;
      Object.assign(p, p.ida ? { local: a, visita: b } : { local: b, visita: a });
    }
  }
}
// Global de cada serie tras la vuelta; si empatan, penales (5 tiros y muerte súbita, 75 % de acierto)
function cerrarPlayoff(mundo) {
  const jugados = mundo.partidos.filter((p) => p.division === 'playoff');
  const series = [...new Set(jugados.map((p) => p.serie))].sort((a, b) => a - b);
  mundo.playoff = series.map((s) => {
    const ida = jugados.find((p) => p.serie === s && p.ida), vuelta = jugados.find((p) => p.serie === s && !p.ida);
    const primera = ida.local, maxima = ida.visita;
    const gPri = ida.goles_local + vuelta.goles_visita, gMax = ida.goles_visita + vuelta.goles_local;
    let penales = null, ganador = gPri > gMax ? primera : gMax > gPri ? maxima : null;
    if (!ganador) {
      const rng = crearRng(`${mundo.semilla}|playoff|s${s}|penales`), tiro = () => (rng.siguiente() < 0.75 ? 1 : 0);
      let a = 0, b = 0;
      for (let i = 0; i < 5; i++) { a += tiro(); b += tiro(); }
      for (let i = 0; a === b && i < 30; i++) { a += tiro(); b += tiro(); }
      if (a === b) a++; // tras 30 rondas de muerte súbita
      penales = [a, b]; ganador = a > b ? primera : maxima; // [Primera, Máxima]
    }
    return { serie: s, primera, maxima, global: [gPri, gMax], penales, ganador, asciende: ganador === primera };
  });
}
// División de cada equipo en la temporada SIGUIENTE: el ganador de cada serie juega en Máxima
function divisionesSiguientes(mundo) {
  const d = { maxima: [...(mundo.divisiones?.maxima ?? mundo.equipos.map((e) => e.id))], primera: [...(mundo.divisiones?.primera ?? [])] };
  for (const s of mundo.playoff ?? []) {
    if (!s.asciende) continue;
    d.maxima = d.maxima.filter((id) => id !== s.maxima).concat(s.primera);
    d.primera = d.primera.filter((id) => id !== s.primera).concat(s.maxima);
  }
  return d;
}

// ---- Una jornada, en el orden definido
function simularJornada(mundo, n, c = CONFIG) {
  if (!Number.isInteger(n) || n !== mundo.jornadaActual + 1) throw new Error(`La próxima jornada a simular es la ${mundo.jornadaActual + 1}, no la ${n}`);
  const jornada = mundo.calendario[n - 1];
  if (!jornada) throw new Error('La temporada ya terminó');
  if (jornada.playoff && jornada.partidos.some((p) => p.local == null)) resolverPlayoff(mundo);
  const porId = new Map(mundo.jugadores.map((j) => [j.id, j]));
  const plantilla = (eid) => mundo.jugadores.filter((j) => j.equipo_id === eid);

  // 1. Disponibilidad y sanciones al inicio de la jornada
  const indispuestos = mundo.jugadores.filter((j) => !disponible(j)).map((j) => j.id);

  // 2-4. Alineaciones, partidos, eventos y minutos (cada partido con su propia semilla derivada)
  const partidos = jornada.partidos.map((p, i) => {
    const rng = crearRng(`${mundo.semilla}|j${n}|p${i}`);
    const r = simularPartido({ id: p.local, jugadores: plantilla(p.local) }, { id: p.visita, jugadores: plantilla(p.visita) }, rng, c);
    return { ...r, jornada: n, fecha: p.fecha ?? jornada.fecha, division: p.division ?? 'maxima', ...(p.serie ? { serie: p.serie, ida: p.ida } : {}), estado: 'jugado' };
  });

  // 5. Estadísticas acumuladas
  const jugo = new Map(); // jugador_id -> { participacion, resultado }
  for (const pt of partidos) {
    for (const part of pt.participaciones) {
      const pro = part.equipo_id === pt.local ? pt.goles_local : pt.goles_visita, con = part.equipo_id === pt.local ? pt.goles_visita : pt.goles_local;
      jugo.set(part.jugador_id, { part, resultado: pro > con ? 'victoria' : pro < con ? 'derrota' : 'empate' });
      const s = mundo.estadisticas[part.jugador_id];
      s.pj += part.minutos > 0 ? 1 : 0; s.minutos += part.minutos; s.titularidades += part.titular ? 1 : 0;
      s.goles += part.goles; s.asistencias += part.asistencias; s.autogoles += part.autogoles; s.amarillas += part.amarillas; s.rojas += part.rojas;
    }
    for (const e of [pt.local, pt.visita]) mundo.jornadasJugadas[e] = (mundo.jornadasJugadas[e] || 0) + 1;
  }

  // 6. Sanciones, lesiones, fatiga, forma y desarrollo
  const rng = crearRng(`${mundo.semilla}|j${n}|evolucion`);
  for (const j of mundo.jugadores) {
    const it = j.interno, d = jugo.get(j.id), minutos = d?.part.minutos ?? 0;
    if (indispuestos.includes(j.id)) { it.lesion = Math.max(0, it.lesion - 1); it.sancion = Math.max(0, it.sancion - 1); }
    if (d?.part.rojas) it.sancion = rng.entero(c.sancion.rojaMin, c.sancion.rojaMax);
    if (d?.part.amarillas && ++it.amarillas_acum >= c.sancion.amarillasPorSancion) { it.sancion = Math.max(it.sancion, 1); it.amarillas_acum = 0; }
    if (d?.part.lesion) {
      const u = rng.siguiente();
      it.lesion = Math.min(c.duracionLesion.max, Math.max(c.duracionLesion.min, 1 + Math.floor(-Math.log(1 - u) * c.duracionLesion.media)));
    }
    const lesionado = it.lesion > 0;
    it.fatiga = evo.actualizarFatiga(it.fatiga, minutos, lesionado);
    it.forma = evo.actualizarForma(it.forma, d && { minutos, goles: d.part.goles, asistencias: d.part.asistencias, resultado: d.resultado, roja: d.part.rojas > 0 });
    const delta = evo.desarrollo({ edad: evo.edadDe(j, jornada.fecha), media: media(j.posicion, it.atributos), latente: it.latente, minutos, fatiga: it.fatiga, lesionado }, rng);
    evo.aplicarDesarrollo(it, delta);
  }

  mundo.partidos.push(...partidos);
  mundo.jornadaActual = n;
  if (jornada.playoff && jornada.partidos.every((p) => !p.ida)) cerrarPlayoff(mundo);

  // 7. Evaluaciones observables (solo estadísticas; sin atributos ocultos) → historial para ver cuándo apareció cada promesa
  const evals = talento.evaluar(datosObservables(mundo), { fecha: jornada.fecha });
  mundo.historial.push({ jornada: n, fecha: jornada.fecha, evaluaciones: Object.fromEntries(evals.map((e) => [e.id, {
    estado: e.estado, rendimiento: e.rendimiento, indice: e.indice, confianza: e.confianza?.valor ?? null, minutos: e.minutos }])) });
  // 8-9. Informes de seguimiento y alertas: etapa siguiente (usarán mundo.historial, nunca `interno`)
  return partidos;
}

function simularTemporada(mundo, c = CONFIG) {
  while (mundo.jornadaActual < mundo.calendario.length) simularJornada(mundo, mundo.jornadaActual + 1, c);
  return mundo;
}

// Resumen de UNA división (por defecto Máxima): tabla, campeón y líderes de sus jugadores
function resumen(mundo, division = 'maxima') {
  const clasificacion = tabla(mundo, division);
  const deLaDivision = new Set(clasificacion.map((t) => t.equipo_id));
  const jugadores = mundo.jugadores.filter((j) => deLaDivision.has(j.equipo_id));
  const top = (campo) => jugadores.map((j) => ({ id: j.id, nombre: j.nombre, equipo_id: j.equipo_id, valor: mundo.estadisticas[j.id][campo] }))
    .filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor || a.nombre.localeCompare(b.nombre)).slice(0, 5);
  const ultima = mundo.historial.at(-1);
  const promesas = ultima ? jugadores.map((j) => ({ id: j.id, nombre: j.nombre, posicion: j.posicion, ...ultima.evaluaciones[j.id] }))
    .filter((x) => x.estado === 'consolidada' && x.indice != null).sort((a, b) => b.indice - a.indice).slice(0, 5) : [];
  return { campeon: clasificacion[0], clasificacion, goleadores: top('goles'), asistentes: top('asistencias'), amarillas: top('amarillas'), rojas: top('rojas'), promesas };
}

module.exports = { CONFIG, simularPartido, simularJornada, simularTemporada, datosObservables, resumen, tabla, divisionesSiguientes, alinear, nuevaEstadistica };
