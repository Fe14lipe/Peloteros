const test = require('node:test');
const assert = require('node:assert');
const { edadEn } = require('../services/edad');

test('la edad se calcula en la fecha dada, no con la fecha actual', () => {
  assert.strictEqual(edadEn('2011-11-02', '2027-06-30'), 15);
  assert.strictEqual(edadEn('2011-11-02', '2027-11-02'), 16); // el día del cumpleaños ya cuenta
  assert.strictEqual(edadEn('2011-11-02', '2027-11-01'), 15); // la víspera todavía no
});

test('cumpleaños de 29 de febrero en años no bisiestos', () => {
  assert.strictEqual(edadEn('2008-02-29', '2027-02-28'), 18);
  assert.strictEqual(edadEn('2008-02-29', '2027-03-01'), 19);
  assert.strictEqual(edadEn('2008-02-29', '2028-02-29'), 20);
});

test('rechaza fechas inválidas, inexistentes o anteriores al nacimiento', () => {
  assert.throws(() => edadEn('2010-13-01', '2027-01-01'));
  assert.throws(() => edadEn('2010-02-30', '2027-01-01'));
  assert.throws(() => edadEn('no es fecha', '2027-01-01'));
  assert.throws(() => edadEn('2010-01-01', '2009-12-31'));
});

// ---- Edad según la fecha simulada (temporadas 2026 → 2030) ----
const { edadJugador } = require('../services/edad');
const { evaluar } = require('../services/talento');
const { crearMundoLiga } = require('../services/mundo');
const sim = require('../services/simulador');
const { media } = require('../services/atributos');

test('con fecha de nacimiento, la edad avanza con las temporadas y respeta el cumpleaños', () => {
  for (const [nac, en2026, en2030] of [['2005-03-15', 21, 25], ['2011-03-15', 15, 19], ['1996-03-15', 30, 34]]) {
    assert.deepStrictEqual(edadJugador({ nacimiento: nac }, '2026-06-01'), { valor: en2026, estimada: false });
    assert.strictEqual(edadJugador({ nacimiento: nac }, '2030-03-14').valor, en2030 - 1, 'la víspera del cumpleaños');
    assert.strictEqual(edadJugador({ nacimiento: nac }, '2030-03-15').valor, en2030, 'el día del cumpleaños');
  }
  assert.strictEqual(edadJugador({ nacimiento: '2012-02-29' }, '2030-02-28').valor, 17); // 29 de febrero: cumple el 1 de marzo
  assert.strictEqual(edadJugador({ nacimiento: '2012-02-29' }, '2030-03-01').valor, 18);
});

test('solo con una edad en una fecha de referencia, la edad es estimada; sin datos, desconocida', () => {
  const j = { nacimiento: null, edad_ref: { edad: 21, fecha: '2026-06-01' } };
  assert.deepStrictEqual(edadJugador(j, '2026-06-01'), { valor: 21, estimada: true });
  assert.deepStrictEqual(edadJugador(j, '2030-06-01'), { valor: 25, estimada: true });
  assert.strictEqual(edadJugador(j, '2030-05-31').valor, 24, 'cuenta aniversarios de la fecha de referencia, no un cumpleaños inventado');
  assert.strictEqual(edadJugador({ nacimiento: null, edad_ref: null }, '2030-01-01'), null);
  assert.strictEqual(edadJugador({ nacimiento: null, edad_ref: { edad: 20, fecha: null } }, '2030-01-01'), null);
});

const jug = (id, extra) => ({ id, nombre: `J${id}`, posicion: 'DEL', minutos: 1500, titularidades: 16, goles: 9, asistencias: 3,
  amarillas: 1, rojas: 0, minutos_equipo: 1800, atributos: null, ...extra });

test('joven promesa: con la edad de cada evaluación, deja de serlo al pasar el límite', () => {
  const js = [jug(1, { nacimiento: '2007-08-01' }), jug(2, { nacimiento: null }), jug(3, { nacimiento: null, edad_ref: { edad: 20, fecha: '2026-06-01' } }),
    ...Array.from({ length: 8 }, (_, i) => jug(10 + i, { nacimiento: '1998-01-01', goles: 4 + i }))];
  const en = (fecha) => new Map(evaluar(js, { fecha }).map((e) => [e.id, e]));
  const a2027 = en('2027-06-30'), a2029 = en('2029-06-30');
  assert.strictEqual(a2027.get(1).edad, 19); assert.ok(a2027.get(1).indice != null, '19 años: tiene índice de promesa');
  assert.strictEqual(a2029.get(1).edad, 21); assert.ok(a2029.get(1).indice != null, '21 años: todavía dentro del límite');
  const a2030 = en('2030-08-01');
  assert.strictEqual(a2030.get(1).edad, 23); assert.strictEqual(a2030.get(1).indice, null, '23 años: ya no es promesa');
  assert.ok(a2027.get(1).indice != null, 'la evaluación anterior no cambia');
  for (const ev of [a2027, a2030]) assert.strictEqual(ev.get(2).indice, null, 'sin edad: nunca promesa');
  assert.ok(a2027.get(2).limitaciones.some((l) => l.includes('Edad desconocida')));
  assert.strictEqual(a2027.get(3).edad_estimada, true);
  assert.strictEqual(en('2027-05-31').get(3).edad, 20); assert.ok(en('2027-05-31').get(3).indice != null, 'estimada en 20: dentro del límite');
  assert.strictEqual(a2027.get(3).edad, 21); assert.strictEqual(a2027.get(3).indice, null, 'estimada justo en el límite: no se clasifica, podría tener un año más');
});

test('en la simulación, cumplir años no cambia los atributos de un jugador real ni sus datos de origen', () => {
  const equipos = [1, 2, 3, 4].map((id) => ({ id, nombre: `E${id}` }));
  const jugadores = equipos.flatMap((e) => Array.from({ length: 14 }, (_, i) => ({ id: e.id * 100 + i, nombre: `J${e.id}-${i}`,
    posicion: ['POR', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL', 'DEF', 'MED', 'DEL'][i], equipo_id: e.id })));
  Object.assign(jugadores[9], { fecha_nacimiento: '2009-05-20' });
  Object.assign(jugadores[10], { edad: 21, edad_fecha_ref: '2026-06-01' });
  const origen = JSON.stringify(jugadores);
  for (const anio of [2027, 2030]) {
    const m = crearMundoLiga({ equipos, jugadores, semilla: 'edad', fechaInicio: `${anio}-01-10` });
    const j = m.jugadores.find((x) => x.id === jugadores[9].id), antes = media(j.posicion, j.interno.atributos);
    for (let n = 1; n <= m.calendario.length; n++) sim.simularJornada(m, n);
    assert.strictEqual(media(j.posicion, j.interno.atributos), antes, 'sin potencial latente: la edad no garantiza crecimiento');
    const fin = m.calendario.at(-1).fecha;
    const obs = sim.datosObservables(m), ev = new Map(evaluar(obs, { fecha: fin }).map((e) => [e.id, e]));
    assert.strictEqual(ev.get(jugadores[9].id).edad, edadJugador({ nacimiento: '2009-05-20' }, fin).valor);
    assert.strictEqual(ev.get(jugadores[10].id).edad_estimada, true);
    assert.strictEqual(ev.get(jugadores[0].id).edad, null, 'sin datos: edad desconocida, no inventada');
  }
  assert.strictEqual(JSON.stringify(jugadores), origen, 'los datos originales no se tocan');
});
