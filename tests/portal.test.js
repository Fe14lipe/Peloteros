const test = require('node:test');
const assert = require('node:assert');
const scouting = require('../services/scouting');
const { crearMundo } = require('../services/mundo');
const { simularTemporada } = require('../services/simulador');

// Modelo falso: devuelve filas CON datos sensibles para comprobar que el controlador nunca los reenvía
const fila = { id: 1, nombre: 'Ficticio Uno', posicion: 'DC', edad: 16, cedula: '1710034065', fecha_nacimiento: '2010-01-01', usuario_id: 9, ritmo: 90, revisar: false, origen: 'importado', equipo_id: 2, equipo: 'Equipo', goles: null };
const total = { jugador_id: 1, partidos: 2, goles: 1, amarillas: 0, rojas: 0, codigo: 417 };
const cruce = { id: 3, local_id: 2, visita_id: 4, goles_local: 1, goles_visita: 0 };
require.cache[require.resolve('../models/publico')] = { exports: { totales: async () => [total], partido: async () => cruce,
  participaciones: async () => [{ equipo_id: 2, nombre: 'Ficticio Uno', jugador_id: 1, goles: 1, amarillas: 0, rojas: 0, codigo: 417 }], jugador: async () => fila, equipo: async () => ({ id: 2, nombre: 'Equipo' }), plantilla: async () => [fila] } };
const mundo = simularTemporada(crearMundo({ semilla: 'prueba' }));
require.cache[require.resolve('../models/simulacion')] = { exports: { anioDe: (t) => 2026 + t, cargar: async () => ({ id: 1, temporada: 1, jornada: mundo.jornadaActual, mundo }),
  estadios: async () => new Map(), playoffDe: () => [], estadioDe: () => ({ cancha: null, ubicacion_url: null, cancha_simulada: false }) } };
const P = require('../controllers/publico');

const respuesta = async (fn, params = {}) => { let cuerpo; await fn({ params }, { json: (d) => { cuerpo = d; }, status() { return this; } }); return cuerpo; };
const PRIVADO = /cedula|c[ée]dula|nacimiento|interno|latente|potencial|atributos|usuario|email|indice_promesa|"ritmo"|1710034065/i;

test('portal público: ninguna respuesta filtra datos privados ni internos del simulador', async () => {
  for (const [fn, params] of [[P.jugador, { id: 1 }], [P.equipo, { id: 2 }], [P.simulacion, {}], [P.partido, { jornada: 1, indice: 0 }], [P.partidoReal, { id: 3 }]]) {
    const texto = JSON.stringify(await respuesta(fn, params));
    assert.ok(texto.length > 20 && !PRIVADO.test(texto), `${fn.name}: ${texto.match(PRIVADO)?.[0]}`);
  }
  const j = await respuesta(P.jugador, { id: 1 });
  assert.strictEqual(j.edad, null); // menor: no se publica la edad
  assert.strictEqual(j.goles, null); // sin dato no es cero
});

test('alertas: solo de seguidos o de quien encaja con las preferencias, sin repetir jugador y tipo', () => {
  const todas = scouting.alertas(mundo);
  assert.ok(todas.length > 0);
  const nada = scouting.alertasPara(mundo, { posiciones: [] }, new Set());
  assert.strictEqual(nada.length, 0);
  const seguido = scouting.alertasPara(mundo, { posiciones: [] }, new Set([todas[0].jugador_id]));
  assert.ok(seguido.length >= 1 && seguido.every((a) => a.jugador_id === todas[0].jugador_id));
  const todo = scouting.alertasPara(mundo, { posiciones: ['POR', 'DEF', 'MED', 'DEL'] }, new Set());
  assert.strictEqual(new Set(todo.map((a) => `${a.jugador_id}|${a.tipo}`)).size, todo.length);
});

test('escudos: los 12 equipos apuntan a una imagen web que existe', () => {
  const fs = require('fs'), path = require('path');
  const sql = fs.readFileSync(path.join(__dirname, '../migrations/007_logos_equipos.sql'), 'utf8');
  const rutas = [...sql.matchAll(/SET logo = '(\/img\/logos\/[a-z-]+\.png)'/g)].map((m) => m[1]);
  assert.strictEqual(new Set(rutas).size, 12);
  for (const r of rutas) assert.ok(fs.existsSync(path.join(__dirname, '../public', r)), r);
});

test('lector de la liga: marcador, fecha y lo que hizo cada jugador', () => {
  const web = require('../services/liga-web');
  assert.strictEqual(web.fecha('Domingo - Noviembre 22, 2026'), '2026-11-22');
  const res = web.resultados('<h2>Segunda Etapa &mdash; Jornada: Fecha 10</h2><a class="m-match-card" href="../partido/377/a-vs-b"><span>Equipo A</span><span>EQA</span><div>4 — 6</div><span>Equipo B</span></a>');
  assert.deepStrictEqual(res, [{ etapa: 'Segunda Etapa', numero: 10, id: 377, url: 'partido/377/a-vs-b', local: 'Equipo A', visita: 'Equipo B', golesLocal: 4, golesVisita: 6 }]);
  const f = web.ficha('<p>Fecha</p><p>Domingo - Noviembre 22, 2026</p><table class="m-roster"><tr><td>7</td><td><img src="x.jpg"><a>Jugador F.</a></td><td><span>⚽ x3</span> <span>🟨</span></td></tr></table>');
  assert.deepStrictEqual(f.local, [{ codigo: 7, nombre: 'Jugador F.', goles: 3, amarillas: 1, rojas: 0 }]);
  assert.strictEqual(f.fecha, '2026-11-22');
});
