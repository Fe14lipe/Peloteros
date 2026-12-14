// Genera un MUNDO ficticio y reproducible: equipos, jugadores con atributos internos y potencial latente oculto, y calendario.
// Todo es inventado: los nombres son combinaciones al azar y cualquier parecido con personas reales es casual.
const { crearRng } = require('./rng');
const { media, PESOS_MEDIA, atributosDe } = require('./atributos');
const { generar, sumarDias } = require('./calendario');
const { nuevaEstadistica } = require('./simulador');
const liga = require('../config/liga');

const NOMBRES = ['Edison', 'Joel', 'Bryan', 'Kevin', 'Dylan', 'Marlon', 'Anthony', 'Luis', 'Diego', 'Carlos', 'Fabián', 'Henry', 'Jorge', 'Pedro', 'Iván', 'Wilmer', 'Santiago', 'Alex', 'Mateo', 'Nicolás', 'Jhon', 'Cristian', 'Esteban', 'Darwin', 'Byron', 'Washington', 'Patricio', 'Andrés'];
const APELLIDOS = ['Guamán', 'Cevallos', 'Tapia', 'Loor', 'Castro', 'Vera', 'Mora', 'Pinto', 'Soria', 'Yánez', 'Ruiz', 'Salazar', 'Ante', 'Lema', 'Cobo', 'Páez', 'Rea', 'Cuji', 'Paz', 'Quishpe', 'Chiluisa', 'Tipán', 'Pillajo', 'Toapanta', 'Almeida', 'Villacís', 'Naranjo', 'Proaño'];
const CLUBES = ['Los Galácticos', 'Real Barrio', 'Atlético Quebrada', 'Deportivo Loma', 'Unión del Valle', 'Sporting Cantera', 'Juventud Norte', 'Estrella Roja'];
// 20 jugadores: 2 porteros, 7 defensas, 6 medios, 5 delanteros
const PLANTILLA = ['POR', 'POR', 'DFC', 'DFC', 'DFC', 'LD', 'LD', 'LI', 'LI', 'MCD', 'MCD', 'MC', 'MC', 'MCO', 'MCO', 'ED', 'EI', 'DC', 'DC', 'DC'];

const acotar = (n, a, b) => Math.min(b, Math.max(a, n));

function crearMundo({ semilla = 'demo', equipos = 8, fechaInicio = '2026-09-05', idaVuelta = true, diasEntreJornadas = 7 } = {}) {
  if (!Number.isInteger(equipos) || equipos < 2 || equipos > CLUBES.length) throw new Error(`Equipos: entre 2 y ${CLUBES.length}`);
  const rng = crearRng(`${semilla}|mundo`);
  const eq = CLUBES.slice(0, equipos).map((nombre, i) => ({ id: i + 1, nombre, nivel: rng.entre(48, 64) }));
  const jugadores = [];
  const usados = new Set();
  for (const e of eq) {
    for (const posicion of PLANTILLA) {
      const edad = rng.entero(15, 23);
      let nombre; do { nombre = `${rng.elegir(NOMBRES)} ${rng.elegir(APELLIDOS)}`; } while (usados.has(nombre)); usados.add(nombre);
      const base = e.nivel + rng.normal() * 5 + (edad - 19) * 1.2;
      const pesos = PESOS_MEDIA[posicion];
      const atributos = Object.fromEntries(atributosDe(posicion).map((k) => [k, Math.round(acotar(base + (pesos[k] - 1 / 6) * 70 + rng.normal() * 6, 20, 95))]));
      const m = media(posicion, atributos);
      // Potencial latente OCULTO: techo de desarrollo del simulador. Más margen cuanto más joven. No es una predicción sobre nadie.
      const latente = Math.min(99, m + rng.entre(0, 26) * Math.max(0, (24 - edad) / 9));
      jugadores.push({
        id: jugadores.length + 1, nombre, posicion, equipo_id: e.id, ficticio: true,
        nacimiento: sumarDias(fechaInicio, -Math.floor(edad * 365.25 + rng.entero(0, 364))),
        interno: { atributos, latente, forma: 50, fatiga: 0, lesion: 0, sancion: 0, amarillas_acum: 0 },
      });
    }
  }
  return {
    version: 1, liga: { nombre: liga.nombre, ficticia: true }, semilla: String(semilla), fechaInicio, idaVuelta,
    equipos: eq.map(({ id, nombre }) => ({ id, nombre })), jugadores,
    calendario: generar(eq.map((e) => e.id), { idaVuelta, fechaInicio, diasEntreJornadas }),
    jornadaActual: 0, estadisticas: Object.fromEntries(jugadores.map((j) => [j.id, nuevaEstadistica()])),
    jornadasJugadas: {}, partidos: [], historial: [],
  };
}

// Temporada SIMULADA con los equipos y plantillas reales: cada entidad conserva el id de origen (equipos.id, jugadores.id)
// y el mundo guarda una INSTANTÁNEA de nombre, posición y equipo, así que cambios posteriores no alteran esta temporada.
// Solo los atributos internos son sintéticos (parámetros del escenario, generados por semilla): no evalúan a nadie de verdad.
// Sin edad conocida no hay edad, ni desarrollo, ni potencial latente por encima de su nivel. Con edad real tampoco hay
// potencial latente: cumplir años no sube sus atributos.
// Calendario de una temporada de la liga simulada: el orden de los equipos se baraja con la semilla de la temporada, así
// cada temporada tiene otros cruces por jornada y otra localía. Es puro: la vista previa y la temporada real coinciden.
function calendarioLiga(ids, semilla, { vueltas, idaVuelta = true, fechaInicio, diasEntreJornadas = 7 }) {
  const rng = crearRng(`${semilla}|calendario`), resto = [...ids].sort((a, b) => a - b), orden = [];
  while (resto.length) orden.push(resto.splice(rng.entero(0, resto.length - 1), 1)[0]);
  return generar(orden, { vueltas, idaVuelta, fechaInicio, diasEntreJornadas });
}

// Temporada con DOS divisiones (Máxima y Primera) en el mismo fin de semana, y al final el PLAYOFF de ascenso y descenso:
// 3 series a ida y vuelta, 1.º de Primera vs último de Máxima, 2.º vs penúltimo, 3.º vs antepenúltimo. La ida es en la
// cancha del equipo de Primera. Los cruces del playoff quedan "por definir" hasta que terminan las dos ligas.
// Cada jornada es un fin de semana (su fecha es el domingo): los partidos se reparten entre sábado y domingo.
const SERIES_PLAYOFF = 3;
const etiquetaPos = (n, div) => `${n}.º de ${div === 'maxima' ? 'Máxima' : 'Primera'}`;
function calendarioTemporada(divisiones, semilla, formato) {
  const ligas = Object.entries(divisiones).filter(([, ids]) => ids.length >= 2)
    // Máxima conserva la semilla de siempre; Primera tiene la suya
    .map(([div, ids]) => [div, calendarioLiga(ids, div === 'maxima' ? semilla : `${semilla}|${div}`, formato)]);
  const largo = Math.max(0, ...ligas.map(([, c]) => c.length));
  const dias = formato.diasEntreJornadas ?? 7;
  const jornadas = Array.from({ length: largo }, (_, i) => ({ numero: i + 1, fecha: sumarDias(formato.fechaInicio, i * dias),
    partidos: ligas.flatMap(([div, c]) => (c[i]?.partidos ?? []).map((p) => ({ ...p, division: div }))) }));
  const nMax = divisiones.maxima?.length ?? 0, series = Math.min(SERIES_PLAYOFF, nMax, divisiones.primera?.length ?? 0);
  if (series && nMax > series) {
    for (const ida of [true, false]) {
      jornadas.push({ numero: jornadas.length + 1, fecha: sumarDias(formato.fechaInicio, jornadas.length * dias), playoff: true,
        partidos: Array.from({ length: series }, (_, k) => {
          const pri = etiquetaPos(k + 1, 'primera'), max = etiquetaPos(nMax - k, 'maxima');
          return { local: null, visita: null, division: 'playoff', serie: k + 1, ida, desc_local: ida ? pri : max, desc_visita: ida ? max : pri };
        }) });
    }
  }
  for (const j of jornadas) j.partidos.forEach((p, k) => { p.fecha = k % 2 ? j.fecha : sumarDias(j.fecha, -1); }); // sábado o domingo
  return jornadas;
}

function crearMundoLiga({ equipos, jugadores, semilla = 'maxima', fechaInicio = '2027-01-10', idaVuelta = true, vueltas, diasEntreJornadas = 7 }) {
  if (!Array.isArray(equipos) || equipos.length < 2) throw new Error('Se necesitan al menos 2 equipos');
  const rng = crearRng(`${semilla}|liga`);
  // Nivel de cada plantilla en el escenario: Primera arranca algo por debajo de Máxima (supuesto del simulador)
  const nivel = new Map(equipos.map((e) => [e.id, e.division === 'primera' ? rng.entre(44, 56) : rng.entre(50, 62)]));
  const divisiones = { maxima: equipos.filter((e) => e.division !== 'primera').map((e) => e.id), primera: equipos.filter((e) => e.division === 'primera').map((e) => e.id) };
  const ids = new Set(equipos.map((e) => e.id));
  const js = jugadores.filter((j) => ids.has(j.equipo_id) && PESOS_MEDIA[j.posicion]).map((j) => {
    const r = crearRng(`${semilla}|jugador|${j.id}`);
    const base = nivel.get(j.equipo_id) + r.normal() * 6;
    const pesos = PESOS_MEDIA[j.posicion];
    const atributos = Object.fromEntries(atributosDe(j.posicion).map((k) => [k, Math.round(acotar(base + (pesos[k] - 1 / 6) * 70 + r.normal() * 6, 20, 95))]));
    return { id: j.id, origen_id: j.id, nombre: j.nombre, posicion: j.posicion, equipo_id: j.equipo_id, origen_equipo_id: j.equipo_id,
      // Edad solo si la liga o la administración la registró: fecha de nacimiento (exacta) o edad en una fecha (estimada)
      nacimiento: j.fecha_nacimiento ?? null, edad_ref: j.edad != null && j.edad_fecha_ref ? { edad: j.edad, fecha: j.edad_fecha_ref } : null,
      interno: { atributos, latente: media(j.posicion, atributos), forma: 50, fatiga: 0, lesion: 0, sancion: 0, amarillas_acum: 0, sintetico: true } };
  });
  return {
    version: 3, liga: { nombre: 'Liga Deportiva Barrial Pomasqui', ficticia: false, atributos: 'sinteticos' }, semilla: String(semilla), fechaInicio, idaVuelta, vueltas: vueltas ?? (idaVuelta ? 2 : 1),
    equipos: equipos.map((e) => ({ id: e.id, origen_id: e.id, nombre: e.nombre, logo: e.logo ?? null, division: e.division === 'primera' ? 'primera' : 'maxima' })), jugadores: js,
    divisiones, playoff: [],
    calendario: calendarioTemporada(divisiones, semilla, { vueltas, idaVuelta, fechaInicio, diasEntreJornadas }),
    jornadaActual: 0, estadisticas: Object.fromEntries(js.map((j) => [j.id, nuevaEstadistica()])),
    jornadasJugadas: {}, partidos: [], historial: [],
  };
}

module.exports = { crearMundo, crearMundoLiga, calendarioLiga, calendarioTemporada, NOMBRES, APELLIDOS };
