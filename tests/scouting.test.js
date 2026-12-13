const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo } = require('../services/mundo');
const sim = require('../services/simulador');
const scouting = require('../services/scouting');

const temporada = sim.simularTemporada(crearMundo({ semilla: 'demo' }));

test('guardar y recargar entre jornadas (como en la base) no cambia el resultado', () => {
  let m = crearMundo({ semilla: 'demo' });
  while (m.jornadaActual < m.calendario.length) {
    m = JSON.parse(JSON.stringify(m));
    sim.simularJornada(m, m.jornadaActual + 1);
  }
  assert.deepEqual(scouting.jugadores(m), scouting.jugadores(temporada));
  assert.deepEqual(scouting.alertas(m), scouting.alertas(temporada));
});

test('nada de lo que ve el ojeador incluye datos internos ni potencial latente', () => {
  const salida = JSON.stringify([scouting.jugadores(temporada), scouting.detalle(temporada, 3), scouting.alertas(temporada)]);
  assert.doesNotMatch(salida, /"(interno|latente|fatiga|forma|nacimiento|semilla)"/);
});

test('alertas: sin duplicados, marcadas como simuladas; las de promesa solo con índice', () => {
  const a = scouting.alertas(temporada);
  assert.ok(a.length > 0);
  assert.equal(new Set(a.map((x) => `${x.jugador_id}|${x.tipo}`)).size, a.length);
  assert.ok(a.every((x) => x.motivo.startsWith('Actuaciones simuladas:') && x.desde_jornada >= 1));
  assert.ok(a.filter((x) => x.tipo !== 'en_progresion').every((x) => x.indice != null));
  const destacadas = new Set(a.filter((x) => x.tipo === 'promesa_destacada').map((x) => x.jugador_id));
  assert.ok(a.filter((x) => x.tipo === 'para_observar').every((x) => !destacadas.has(x.jugador_id)));
});

test('sin jornadas jugadas no hay alertas', () => {
  assert.deepEqual(scouting.alertas(crearMundo({ semilla: 'demo' })), []);
});

test('el detalle trae la evolución por jornada y sus goles acumulados cuadran', () => {
  const d = scouting.detalle(temporada, scouting.jugadores(temporada)[0].id);
  assert.equal(d.evolucion.length, temporada.calendario.length);
  assert.equal(d.evolucion.at(-1).goles, d.estadisticas.goles);
  assert.equal(scouting.detalle(temporada, 9999), null);
});

// --- Temporada con los equipos y plantillas de la liga (sin edades conocidas) ---
const { crearMundoLiga } = require('../services/mundo');
const equiposLiga = [{ id: 2, nombre: 'Equipo B', logo: '/img/logos/b.png' }, { id: 5, nombre: 'Equipo E', logo: null }, { id: 9, nombre: 'Equipo I', logo: null }];
const jugadoresLiga = equiposLiga.flatMap((e) => ['POR', 'POR', ...Array(6).fill('DEF'), ...Array(6).fill('MED'), ...Array(4).fill('DEL')]
  .map((posicion, i) => ({ id: e.id * 100 + i, nombre: `Jugador ${e.id}-${i}`, posicion, equipo_id: e.id })));
jugadoresLiga.push({ id: 999, nombre: 'De otro equipo', posicion: 'DEL', equipo_id: 77 });

test('liga: usa los ids de origen, una instantánea de la plantilla y empieza en cero', () => {
  const m = crearMundoLiga({ equipos: equiposLiga, jugadores: jugadoresLiga, semilla: 't' });
  assert.deepEqual(m.equipos.map((e) => [e.id, e.origen_id, e.logo]), [[2, 2, '/img/logos/b.png'], [5, 5, null], [9, 9, null]]);
  assert.equal(m.jugadores.length, 54); // el de otro equipo no entra
  assert.ok(m.jugadores.every((j) => j.id === j.origen_id && j.equipo_id === j.origen_equipo_id && j.nacimiento === null && j.interno.sintetico));
  assert.equal(m.calendario.length, 6); // 3 equipos, ida y vuelta: sale del número de participantes
  assert.equal(m.partidos.length, 0);
  assert.ok(Object.values(m.estadisticas).every((s) => Object.values(s).every((v) => v === 0)));
  jugadoresLiga[0].nombre = 'Cambiado después';
  assert.equal(m.jugadores[0].nombre, 'Jugador 2-0'); // el cambio posterior no altera la temporada
});

test('liga: sin edad conocida nadie recibe índice de promesa, pero sí rendimiento y alertas de progresión', () => {
  const m = sim.simularTemporada(crearMundoLiga({ equipos: equiposLiga, jugadores: jugadoresLiga, semilla: 't' }));
  const js = scouting.jugadores(m);
  assert.ok(js.every((j) => j.edad === null && j.indice === null && j.potencial === null));
  assert.ok(js.some((j) => j.rendimiento != null));
  assert.ok(scouting.alertas(m).every((a) => a.tipo === 'en_progresion' && m.jugadores.some((j) => j.id === a.jugador_id)));
  const goles = m.partidos.reduce((n, p) => n + p.goles_local + p.goles_visita, 0);
  const st = Object.values(m.estadisticas);
  assert.equal(st.reduce((n, s) => n + s.goles + s.autogoles, 0), goles);
  // un jugador sin edad no se filtra como joven por un rango de edad
  assert.equal(scouting.coincide({ posiciones: ['DEL'], interes_edad_min: 15, interes_edad_max: 21 }, { grupo: 'DEL', edad: null }), false);
});
