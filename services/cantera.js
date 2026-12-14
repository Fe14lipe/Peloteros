// CANTERA FICTICIA del modo carrera: juveniles INVENTADOS (nombres al azar, edad y potencial del escenario) que entran a los
// equipos de la temporada simulada y crecen temporada tras temporada. Nunca son jugadores reales ni se mezclan con la liga real.
// Las estrellas (1–5) son la valoración de la cantera al ingresar y no cambian; el potencial es el techo de desarrollo.
const { crearRng } = require('./rng');
const { media, atributosDe, PESOS_MEDIA } = require('./atributos');
const { tasaEdad } = require('./evolucion');
const { edadEn } = require('./edad');
const { NOMBRES, APELLIDOS } = require('./mundo');

const acotar = (n, a, b) => Math.min(b, Math.max(a, n));
// Probabilidad de cada valoración y rango de potencial que le corresponde
const ESTRELLAS = [[1, 0.35, 55, 62], [2, 0.30, 62, 69], [3, 0.20, 69, 76], [4, 0.11, 76, 83], [5, 0.04, 83, 90]];
const POSICIONES = [['POR', 0.1], ['DEF', 0.3], ['MED', 0.35], ['DEL', 0.25]];
const JORNADAS_PRETEMPORADA = 8; // entre temporadas el juvenil sigue entrenando: crecimiento equivalente a 8 jornadas

// Atributos de la posición cuya media ponderada es exactamente `objetivo` (salvo los topes 20–95)
function atributosConMedia(posicion, objetivo, rng) {
  const pesos = PESOS_MEDIA[posicion];
  const a = Object.fromEntries(atributosDe(posicion).map((k) => [k, acotar(objetivo + (pesos[k] - 1 / 6) * 60 + rng.normal() * 5, 0, 99)]));
  const ajuste = objetivo - media(posicion, a);
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Math.round(acotar(v + ajuste, 20, 95))]));
}

const COMUNES = ESTRELLAS.filter((x) => x[0] <= 3);
// Juveniles que ingresan al empezar la temporada, de 15 a 17 años: de 1 a 3 comunes (1 a 3 estrellas) por equipo, más una
// camada de 4 o 5 PROMESAS (4 o 5 estrellas) repartida en PAREJAS de la misma posición en equipos distintos, para compararlas.
function ingreso({ equipos, temporada, fechaInicio, semilla, nombresUsados = new Set() }) {
  const rng = crearRng(`${semilla}|cantera|${temporada}`);
  const usados = new Set([...nombresUsados].map((n) => n.toLowerCase()));
  const plan = [];
  for (const e of equipos) {
    const cuantos = rng.ponderado([1, 2, 3], (n) => ({ 1: 0.5, 2: 0.35, 3: 0.15 })[n]);
    for (let i = 0; i < cuantos; i++) plan.push({ e, estrella: rng.ponderado(COMUNES, (x) => x[1]), posicion: rng.ponderado(POSICIONES, (x) => x[1])[0] });
  }
  if (equipos.length >= 2) {
    const camada = rng.entero(4, 5), resto = ['DEF', 'MED', 'DEL'], posiciones = [0, 1, 2].map(() => resto.splice(rng.entero(0, resto.length - 1), 1)[0]);
    for (let k = 0; k < camada; k += 2) {
      const libres = [...equipos];
      for (let i = k; i < Math.min(k + 2, camada); i++) {
        const e = libres.splice(rng.entero(0, libres.length - 1), 1)[0];
        plan.push({ e, estrella: ESTRELLAS[rng.prob(0.25) ? 4 : 3], posicion: posiciones[k / 2] });
      }
    }
  }
  const nuevos = [];
  for (const { e, estrella, posicion } of plan) {
    {
      const [estrellas, , pmin, pmax] = estrella;
      const potencial = rng.entero(pmin, pmax);
      const edad = rng.entero(15, 17);
      // Más joven = más lejos de su techo
      const inicial = Math.max(42, potencial - (12 + (17 - edad) * 3 + rng.entero(0, 6)));
      let nombre;
      do { nombre = `${rng.elegir(NOMBRES)} ${rng.elegir(APELLIDOS)} ${rng.elegir(APELLIDOS)}`; } while (usados.has(nombre.toLowerCase()));
      usados.add(nombre.toLowerCase());
      const [y, m, d] = fechaInicio.split('-').map(Number);
      const nacimiento = new Date(Date.UTC(y - edad - 1, m - 1, d) + rng.entero(1, 364) * 86400000).toISOString().slice(0, 10);
      nuevos.push({ nombre, posicion, equipo_id: e.id, nacimiento, edad: edadEn(nacimiento, fechaInicio), estrellas, potencial,
        atributos: atributosConMedia(posicion, inicial, rng) });
    }
  }
  return nuevos;
}

// Crecimiento de pretemporada (siempre ≥ 0 y sin pasar el potencial): las mismas reglas por edad que el motor, sin partidos
function pretemporada({ posicion, atributos, potencial, edad }) {
  const m = media(posicion, atributos), margen = Math.max(0, potencial - m);
  const delta = Math.min(margen, tasaEdad(edad) * JORNADAS_PRETEMPORADA * Math.min(1, margen / 15));
  return Object.fromEntries(Object.entries(atributos).map(([k, v]) => [k, Math.min(99, v + delta)]));
}

module.exports = { ingreso, pretemporada, atributosConMedia, ESTRELLAS };
