// Formato de temporadas simuladas y calendario: fechas dentro del año, sin cruces repetidos ni equipos contra sí mismos
const test = require('node:test');
const assert = require('node:assert');
const { validarFormato, formatoPorDefecto, jornadasDe, anioDe } = require('../models/simulacion');
const { generar, validar } = require('../services/calendario');
const { calendarioLiga } = require('../services/mundo');

const doce = Array.from({ length: 12 }, (_, i) => i + 1);
const base = { fechaInicio: '2027-01-10', vueltas: 3, diasEntreJornadas: 7, equipos: null }; // 2027-01-10 es domingo
const domingo = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

test('validarFormato: domingos, de 1 a 4 vueltas, dentro del año', () => {
  assert.strictEqual(validarFormato(base, 1, doce), null);
  assert.strictEqual(jornadasDe(12, 3), 33);
  assert.match(validarFormato({ ...base, fechaInicio: '2028-01-09' }, 1, doce), /2027/);
  assert.match(validarFormato({ ...base, fechaInicio: '2027-02-30' }, 1, doce), /inválida/);
  assert.match(validarFormato({ ...base, fechaInicio: '2027-01-13' }, 1, doce), /domingo/);
  assert.match(validarFormato({ ...base, fechaInicio: '2027-06-06' }, 1, doce), /dentro de 2027/); // 33 domingos no caben
  assert.strictEqual(validarFormato({ ...base, fechaInicio: '2027-06-06', vueltas: 1 }, 1, doce), null);
  assert.match(validarFormato({ ...base, vueltas: 5 }, 1, doce), /vueltas/);
  assert.match(validarFormato({ ...base, diasEntreJornadas: 5 }, 1, doce), /domingos/);
  assert.match(validarFormato({ ...base, equipos: [1] }, 1, doce), /2 equipos/);
  assert.match(validarFormato({ ...base, equipos: [1, 1, 2] }, 1, doce), /sin repetir/);
  assert.match(validarFormato({ ...base, equipos: [1, 99] }, 1, doce), /Máxima/);
});

test('cada temporada empieza un domingo de enero distinto y conserva vueltas, días y equipos', () => {
  const inicios = [1, 2, 3, 4, 5, 6].map((t) => formatoPorDefecto(t).fechaInicio);
  for (const [k, f] of inicios.entries()) { assert.ok(domingo(f), f); assert.strictEqual(f.slice(0, 7), `${anioDe(k + 1)}-01`); }
  assert.strictEqual(formatoPorDefecto(1).vueltas, 3);
  const anterior = { fechaInicio: '2028-01-09', vueltas: 2, diasEntreJornadas: 14, equipos: [{ id: 3 }, { id: 4 }, { id: 5 }] };
  assert.deepStrictEqual(formatoPorDefecto(3, anterior), { fechaInicio: formatoPorDefecto(3).fechaInicio, vueltas: 2, diasEntreJornadas: 14, equipos: [3, 4, 5],
    divisiones: { maxima: [3, 4, 5], primera: [] } }); // sin divisiones guardadas: todos en Máxima
  assert.strictEqual(formatoPorDefecto(3, { ...anterior, vueltas: undefined, idaVuelta: false }).vueltas, 1); // temporadas antiguas
});

test('3 vueltas: 33 jornadas los domingos, cada pareja 3 veces (2 y 1 de local), cruces distintos cada temporada', () => {
  const f = (t) => ({ ...formatoPorDefecto(t), equipos: doce });
  const a = calendarioLiga(doce, 'maxima', f(1)), b = calendarioLiga(doce, 'maxima-2', f(2));
  for (const cal of [a, b]) {
    assert.strictEqual(cal.length, 33);
    assert.deepStrictEqual(validar(cal, doce, { vueltas: 3 }), []);
    assert.ok(cal.every((j) => domingo(j.fecha)));
  }
  assert.deepStrictEqual(a, calendarioLiga(doce, 'maxima', f(1))); // reproducible
  const primera = (cal) => cal[0].partidos.map((p) => `${p.local}-${p.visita}`).join();
  assert.notStrictEqual(primera(a), primera(b));
});

test('calendario: cada pareja se cruza una vez por vuelta, nadie juega contra sí mismo ni dos veces por jornada', () => {
  for (const n of [12, 11, 2]) {
    const equipos = doce.slice(0, n);
    const cal = generar(equipos, { idaVuelta: true, fechaInicio: '2027-01-10', diasEntreJornadas: 7 });
    assert.strictEqual(cal.length, jornadasDe(n, true));
    const cruces = new Set();
    for (const j of cal) {
      const hoy = j.partidos.flatMap((p) => [p.local, p.visita]);
      assert.strictEqual(new Set(hoy).size, hoy.length, 'un equipo juega dos veces en la jornada');
      for (const p of j.partidos) {
        assert.notStrictEqual(p.local, p.visita);
        const clave = `${p.local}-${p.visita}`;
        assert.ok(!cruces.has(clave), `partido repetido ${clave}`);
        cruces.add(clave);
      }
    }
    assert.strictEqual(cruces.size, n * (n - 1)); // ida y vuelta: cada orden local/visita exactamente una vez
  }
});

test('dos divisiones: 33 + 27 jornadas, sábado y domingo, y playoff de 3 series que decide quién sube y quién baja', () => {
  const { crearMundoLiga } = require('../services/mundo');
  const sim = require('../services/simulador');
  const pos = ['POR', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL', 'POR', 'DEF', 'MED', 'DEL'];
  const equipos = [...Array(22)].map((_, i) => ({ id: i + 1, nombre: `E${i + 1}`, division: i < 12 ? 'maxima' : 'primera' }));
  const jugadores = equipos.flatMap((e) => pos.map((p, k) => ({ id: e.id * 100 + k, nombre: `J${e.id}-${k}`, posicion: p, equipo_id: e.id })));
  const m = crearMundoLiga({ equipos, jugadores, semilla: 'prueba', fechaInicio: '2027-01-31', vueltas: 3, diasEntreJornadas: 7 });
  assert.strictEqual(m.calendario.length, 35); // 33 de Máxima + 2 del playoff (Primera termina en la 27)
  const dias = new Set(m.calendario.flatMap((j) => j.partidos.map((p) => new Date(`${p.fecha}T00:00:00Z`).getUTCDay())));
  assert.deepStrictEqual([...dias].sort(), [0, 6]); // solo sábados y domingos
  assert.ok(m.calendario[33].partidos.every((p) => p.local === null && p.desc_local)); // playoff por definir
  sim.simularTemporada(m);
  const max = sim.tabla(m, 'maxima'), pri = sim.tabla(m, 'primera');
  assert.ok(max.every((t) => t.pj === 33) && pri.every((t) => t.pj === 27)); // el playoff no suma en la tabla
  assert.strictEqual(m.playoff.length, 3);
  m.playoff.forEach((s, k) => {
    assert.strictEqual(s.primera, pri[k].equipo_id);
    assert.strictEqual(s.maxima, max[11 - k].equipo_id);
    assert.ok([s.primera, s.maxima].includes(s.ganador));
    if (s.global[0] === s.global[1]) assert.ok(s.penales && s.penales[0] !== s.penales[1]);
  });
  const d = sim.divisionesSiguientes(m);
  assert.strictEqual(d.maxima.length, 12); assert.strictEqual(d.primera.length, 10);
  for (const s of m.playoff) assert.ok(d.maxima.includes(s.ganador) && d.primera.includes(s.ganador === s.primera ? s.maxima : s.primera));
  const goles = m.partidos.reduce((n, p) => n + p.goles_local + p.goles_visita, 0);
  assert.strictEqual(goles, Object.values(m.estadisticas).reduce((n, x) => n + x.goles + x.autogoles, 0));
});
