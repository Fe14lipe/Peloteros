// Cantera ficticia del modo carrera: ingreso reproducible y crecimiento que nunca supera el potencial
const test = require('node:test');
const assert = require('node:assert');
const { ingreso, pretemporada, ESTRELLAS } = require('../services/cantera');
const { media } = require('../services/atributos');

const equipos = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }));

test('ingreso: de 1 a 3 comunes por equipo más 4 o 5 promesas en parejas de la misma posición, 15 a 17 años', () => {
  const a = ingreso({ equipos, temporada: 2, fechaInicio: '2028-01-10', semilla: 'x', nombresUsados: new Set(['Kevin Tapia Loor']) });
  assert.deepStrictEqual(a, ingreso({ equipos, temporada: 2, fechaInicio: '2028-01-10', semilla: 'x', nombresUsados: new Set(['Kevin Tapia Loor']) })); // reproducible
  for (const e of equipos) { const n = a.filter((j) => j.equipo_id === e.id && j.estrellas <= 3).length; assert.ok(n >= 1 && n <= 3); }
  for (const t of [1, 2, 3, 4, 5]) {
    const p = ingreso({ equipos, temporada: t, fechaInicio: '2028-01-10', semilla: 'x' }).filter((j) => j.estrellas >= 4);
    assert.ok(p.length === 4 || p.length === 5, `camada de ${p.length}`);
    for (const pos of new Set(p.map((j) => j.posicion))) {
      const par = p.filter((j) => j.posicion === pos);
      if (par.length === 2) assert.notStrictEqual(par[0].equipo_id, par[1].equipo_id); // dos opciones de equipos distintos
    }
    assert.ok(new Set(p.map((j) => j.posicion)).size <= 3 && p.filter((j, i) => p.findIndex((x) => x.posicion === j.posicion) === i).length >= 2);
  }
  assert.strictEqual(new Set(a.map((j) => j.nombre)).size, a.length);
  assert.ok(!a.some((j) => j.nombre === 'Kevin Tapia Loor'));
  for (const j of a) {
    assert.ok(j.edad >= 15 && j.edad <= 17, `edad ${j.edad}`);
    const [, , min, max] = ESTRELLAS.find((s) => s[0] === j.estrellas);
    assert.ok(j.potencial >= min && j.potencial <= max);
    assert.ok(media(j.posicion, j.atributos) < j.potencial);
  }
});

test('pretemporada: crece más de joven, nunca baja ni pasa el potencial', () => {
  const atributos = { ritmo: 60, tiro: 60, pase: 60, regate: 60, defensa: 60, fisico: 60 };
  const joven = media('DEL', pretemporada({ posicion: 'DEL', atributos, potencial: 80, edad: 16 }));
  const mayor = media('DEL', pretemporada({ posicion: 'DEL', atributos, potencial: 80, edad: 22 }));
  assert.ok(joven > mayor && mayor > 60);
  assert.ok(media('DEL', pretemporada({ posicion: 'DEL', atributos, potencial: 61, edad: 16 })) <= 61 + 1e-9);
  assert.strictEqual(media('DEL', pretemporada({ posicion: 'DEL', atributos, potencial: 60, edad: 16 })), 60);
  assert.strictEqual(media('DEL', pretemporada({ posicion: 'DEL', atributos, potencial: 90, edad: 28 })), 60); // sin crecimiento a esa edad
});
