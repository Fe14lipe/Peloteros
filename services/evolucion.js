// EVOLUCIÓN de jugadores FICTICIOS del simulador. Escala temporal: una jornada ≈ una semana.
// Se mantienen SEPARADOS cuatro estados:
//   · desarrollo permanente de atributos  → cambia despacio y nunca baja en este modelo
//   · forma temporal (0–100, neutra 50)   → sube o baja con las actuaciones y vuelve sola a 50
//   · fatiga (0–100)                      → sube con los minutos y baja con el descanso
//   · lesiones                            → indisponibilidad por jornadas (ver simulador)
// El potencial latente solo condiciona el MARGEN de desarrollo interno; ninguna alerta ni informe lo lee.
const { edadEn } = require('./edad');
const { media } = require('./atributos');

const CONFIG = {
  desarrollo: {
    tasaMaxima: 0.30,       // puntos de media por jornada para ≤ 16 años (si hay margen y plena participación)
    bajaPorAnio: 0.04,      // la tasa baja esto por cada año por encima de 16
    tasaMinima: 0.02,
    edadSinCrecimiento: 27, // desde aquí no hay desarrollo en este modelo
    margenPleno: 15,        // con 15 o más puntos de margen se desarrolla a tasa completa; con menos, proporcionalmente
    maxPorJornada: 0.6,     // tope absoluto: una sola actuación no produce saltos
    participacionMinima: 0.6, // entrenar sin jugar aporta el 60 %; jugar 90' aporta el 100 %
    lesionado: 0.3,         // un lesionado se desarrolla al 30 %
    ruido: 0.3,             // variación aleatoria acotada: ×(1 ± 0.3)
  },
  fatiga: { persistencia: 0.75, porPartido: 30, descanso: 0.6, lesionado: 0.5 },
  forma: { alcance: 0.35, retornoNeutro: 0.2, base: 50, porGol: 12, porAsistencia: 7, porVictoria: 4, porDerrota: -4, porRoja: -15, porMinutos: 5, min: 20, max: 90 },
  efecto: { pesoForma: 0.1, pesoFatiga: 0.08 }, // puntos de media: forma ±4 y fatiga hasta −8
};

const acotar = (n, a, b) => Math.min(b, Math.max(a, n));

const tasaEdad = (edad, c = CONFIG.desarrollo) => (edad >= c.edadSinCrecimiento ? 0
  : acotar(c.tasaMaxima - c.bajaPorAnio * Math.max(0, edad - 16), c.tasaMinima, c.tasaMaxima));

// Incremento PERMANENTE de la media en una jornada (en puntos). Siempre en [0, maxPorJornada] y nunca supera el margen.
function desarrollo({ edad, media: m, latente, minutos, fatiga, lesionado }, rng, c = CONFIG.desarrollo) {
  const margen = Math.max(0, latente - m);
  if (margen <= 0 || edad == null) return 0; // sin edad conocida no se modela desarrollo
  const fMargen = Math.min(1, margen / c.margenPleno);
  const fPart = c.participacionMinima + (1 - c.participacionMinima) * Math.min(1, minutos / 90);
  const fFis = lesionado ? c.lesionado : 1 - fatiga / 200;
  const ruido = 1 + rng.entre(-c.ruido, c.ruido);
  return acotar(tasaEdad(edad, c) * fMargen * fPart * fFis * ruido, 0, Math.min(c.maxPorJornada, margen));
}

// El desarrollo se reparte por igual entre los atributos: como los pesos suman 1, la media sube exactamente `delta`
function aplicarDesarrollo(interno, delta) {
  for (const k of Object.keys(interno.atributos)) interno.atributos[k] = Math.min(99, interno.atributos[k] + delta);
}

const actualizarFatiga = (fatiga, minutos, lesionado, c = CONFIG.fatiga) => acotar(
  lesionado ? fatiga * c.lesionado : minutos > 0 ? fatiga * c.persistencia + (minutos / 90) * c.porPartido : fatiga * c.descanso, 0, 100);

// `parte` = { minutos, goles, asistencias, resultado: 'victoria'|'empate'|'derrota', roja }
function actualizarForma(forma, parte, c = CONFIG.forma) {
  if (!parte || !(parte.minutos > 0)) return forma + c.retornoNeutro * (c.base - forma);
  const r = acotar(c.base + c.porGol * parte.goles + c.porAsistencia * parte.asistencias
    + (parte.resultado === 'victoria' ? c.porVictoria : parte.resultado === 'derrota' ? c.porDerrota : 0)
    + (parte.roja ? c.porRoja : 0) + c.porMinutos * (parte.minutos / 90), c.min, c.max);
  return acotar(forma + c.alcance * (r - forma), 0, 100);
}

// Media que cuenta en el partido: la interna ± forma y fatiga (es lo que usa el motor, no lo que ve el ojeador)
// (un solo parámetro a propósito: se usa con .map(), que pasaría el índice como segundo argumento)
const efectiva = (j) => media(j.posicion, j.interno.atributos) + (j.interno.forma - 50) * CONFIG.efecto.pesoForma - j.interno.fatiga * CONFIG.efecto.pesoFatiga;

const edadDe = (j, fecha) => (j.nacimiento ? edadEn(j.nacimiento, fecha) : null);

module.exports = { CONFIG, tasaEdad, desarrollo, aplicarDesarrollo, actualizarFatiga, actualizarForma, efectiva, edadDe };
