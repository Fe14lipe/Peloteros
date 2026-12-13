// Formato de temporadas simuladas y calendario: fechas dentro del año, sin cruces repetidos ni equipos contra sí mismos
const test = require('node:test');
const assert = require('node:assert');
const { validarFormato, formatoPorDefecto, jornadasDe, anioDe } = require('../models/simulacion');
const { generar } = require('../services/calendario');

const doce = Array.from({ length: 12 }, (_, i) => i + 1);
const base = { fechaInicio: '2027-01-10', idaVuelta: true, diasEntreJornadas: 7, equipos: null };

test('validarFormato acepta el formato por defecto y rechaza fechas fuera del año o temporadas que no caben', () => {
  assert.strictEqual(validarFormato(base, 1, doce), null);
  assert.match(validarFormato({ ...base, fechaInicio: '2028-01-10' }, 1, doce), /2027/);
  assert.match(validarFormato({ ...base, fechaInicio: '2027-02-30' }, 1, doce), /inválida/);
  assert.match(validarFormato({ ...base, fechaInicio: '2027-09-01' }, 1, doce), /dentro de 2027/); // 22 jornadas semanales no caben
  assert.strictEqual(validarFormato({ ...base, fechaInicio: '2027-09-01', idaVuelta: false }, 1, doce), null);
  assert.match(validarFormato({ ...base, equipos: [1] }, 1, doce), /2 equipos/);
  assert.match(validarFormato({ ...base, equipos: [1, 1, 2] }, 1, doce), /sin repetir/);
  assert.match(validarFormato({ ...base, equipos: [1, 99] }, 1, doce), /Máxima/);
  assert.match(validarFormato({ ...base, diasEntreJornadas: 0 }, 1, doce), /días/);
});

test('la temporada siguiente repite el formato un año después', () => {
  const anterior = { fechaInicio: '2028-02-29', idaVuelta: false, diasEntreJornadas: 5, equipos: [{ id: 3 }, { id: 4 }, { id: 5 }] };
  assert.deepStrictEqual(formatoPorDefecto(3, anterior), { fechaInicio: '2029-02-28', idaVuelta: false, diasEntreJornadas: 5, equipos: [3, 4, 5] });
  assert.strictEqual(formatoPorDefecto(2).fechaInicio, `${anioDe(2)}-01-10`);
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
