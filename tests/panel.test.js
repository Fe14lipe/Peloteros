const test = require('node:test');
const assert = require('node:assert/strict');
const { recomendar } = require('../services/recomendacion');
const economia = require('../services/economia');
const nov = require('../services/novedades');
const { crearMundoLiga } = require('../services/mundo');
const sim = require('../services/simulador');

const busqueda = { posicion: 'DEL', edad_min: 16, edad_max: 21, prioridades: ['goles'], minutos_min: 450, presupuesto: null, horizonte: 'desarrollo' };
const ev = (o = {}) => ({ rendimiento: 72, indice: 74, confianza: { valor: 0.8, nivel: 'alta' }, componentes: [{ componente: 'produccion', valor: 80 }], ...o });

test('recomendación: lo ausente no cuenta como cero y se avisa', () => {
  const r = recomendar({ grupo: 'DEL', edad: null, minutos: 900, evaluacion: ev({ indice: null }), disponibilidad: { lesion: 0, sancion: 0 }, costoTotal: null, observaciones: [] }, busqueda);
  assert.equal(r.componentes.find((c) => c.componente === 'potencial').valor, null);
  assert.equal(r.componentes.find((c) => c.componente === 'potencial').peso_efectivo, 0);
  assert.equal(r.componentes.find((c) => c.componente === 'economia').aporte, null);
  assert.ok(r.motivos.some((m) => m.includes('Edad desconocida')));
  assert.ok(r.motivos.some((m) => m.includes('Información económica insuficiente')));
  const suma = r.componentes.reduce((s, c) => s + c.peso_efectivo, 0);
  assert.ok(Math.abs(suma - 1) < 0.01, 'los pesos disponibles se renormalizan');
  assert.equal(r.version, '1.0.0');
});

test('recomendación: posición distinta = encaje limitado aunque sea prometedor', () => {
  const r = recomendar({ grupo: 'DEF', edad: 18, minutos: 900, evaluacion: ev(), disponibilidad: { lesion: 0, sancion: 0 }, costoTotal: null, observaciones: [] }, busqueda);
  assert.equal(r.conclusion, 'Encaje limitado para esta búsqueda');
});

test('recomendación: sin evaluación requiere más evidencia y es parcial', () => {
  const r = recomendar({ grupo: 'DEL', edad: null, minutos: null, evaluacion: null, disponibilidad: null, costoTotal: null, observaciones: [] }, busqueda);
  assert.equal(r.parcial, true);
  assert.equal(r.conclusion, 'Requiere más evidencia');
});

test('recomendación: fuera del presupuesto y conductas con peso 0 visibles', () => {
  const b = { ...busqueda, presupuesto: 1000 };
  const r = recomendar({ grupo: 'DEL', edad: 18, minutos: 900, evaluacion: ev(), disponibilidad: { lesion: 0, sancion: 0 }, costoTotal: 5000, observaciones: [{ valoracion: 5 }] }, b);
  assert.equal(r.conclusion, 'Fuera del presupuesto configurado');
  const o = r.componentes.find((c) => c.componente === 'observaciones');
  assert.equal(o.valor, 100);
  assert.equal(o.peso_efectivo, 0);
  assert.ok(r.motivos.some((m) => m.includes('no influyen')));
});

test('recomendación: candidato completo y dentro del presupuesto', () => {
  const r = recomendar({ grupo: 'DEL', edad: 18, minutos: 900, evaluacion: ev(), disponibilidad: { lesion: 0, sancion: 0 }, costoTotal: 100, observaciones: [] }, { ...busqueda, presupuesto: 10000 });
  assert.equal(r.parcial, false);
  assert.match(r.conclusion, /^Recomendado para (prueba|observación)$/);
});

test('economía: total, validación y comparación con el mismo horizonte', () => {
  assert.equal(economia.total({ costo_incorporacion: 1000, remuneracion_mensual: 500, meses: 12, otros_costos: 250 }), 7250);
  assert.ok(economia.validar({ costo_incorporacion: -1, remuneracion_mensual: 0, meses: 12 }).errores.costo_incorporacion);
  assert.ok(economia.validar({ costo_incorporacion: 0, remuneracion_mensual: 0, meses: 0 }).errores.meses);
  assert.ok(economia.validar({ costo_incorporacion: '', remuneracion_mensual: 10, meses: 3 }).errores.costo_incorporacion, 'vacío no es cero');
  const a = { costo_incorporacion: 0, remuneracion_mensual: 100, meses: 12, otros_costos: 0, moneda: 'USD', comprometido: false };
  assert.equal(economia.comparar([{ nombre: 'A', escenario: a }, { nombre: 'B', escenario: null }]).mensaje, 'Información económica insuficiente');
  assert.equal(economia.comparar([{ nombre: 'A', escenario: a }, { nombre: 'B', escenario: { ...a, meses: 6 } }]).suficiente, false);
  const c = economia.comparar([{ nombre: 'A', escenario: a }, { nombre: 'B', escenario: { ...a, comprometido: true } }]);
  assert.equal(c.alternativas[1].evitable, 0, 'un costo comprometido no es un ahorro');
});

test('novedades: solo hechos deportivos con consecuencia y cierre sin edades = premio vacante', () => {
  const equipos = [1, 2, 3, 4].map((id) => ({ id, nombre: `Equipo ${id}`, logo: null }));
  const pos = ['POR', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL', 'DEL', 'DEF', 'MED', 'DEL', 'POR'];
  const jugadores = equipos.flatMap((e) => pos.map((p, i) => ({ id: e.id * 100 + i, nombre: `J${e.id}-${i}`, posicion: p, equipo_id: e.id })));
  const m = crearMundoLiga({ equipos, jugadores, semilla: 'prueba-novedades' });
  const eventos = [];
  while (m.jornadaActual < m.calendario.length) {
    const n = m.jornadaActual + 1, antes = nov.disponibilidad(m);
    sim.simularJornada(m, n);
    eventos.push(...nov.eventosJornada(m, n, antes));
  }
  assert.ok(eventos.length > 0);
  assert.ok(eventos.every((e) => ['lesion', 'suspension', 'regreso', 'participacion', 'actuacion'].includes(e.tipo)));
  assert.ok(!eventos.some((e) => /accidente|fiesta|pelea|tránsito|conflicto/i.test(e.titulo + e.detalle)));
  for (const e of eventos.filter((x) => x.tipo === 'lesion')) assert.ok(m.partidos.some((p) => p.jornada === e.jornada && p.participaciones.some((x) => x.jugador_id === e.jugador_id && x.lesion)));
  const claves = eventos.map((e) => `${e.jornada}:${e.tipo}:${e.jugador_id}`);
  assert.equal(new Set(claves).size, claves.length, 'sin duplicados');
  const c = nov.cierre(m, sim.resumen(m).clasificacion);
  assert.equal(c.promesa_id, null);
  assert.match(c.motivo_vacante, /no tienen edad conocida/);
  assert.ok(c.campeon);
});
