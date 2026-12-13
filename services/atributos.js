// ATRIBUTOS (0–99) y MEDIA GENERAL por posición. Modelo propio; no replica fórmulas de ningún videojuego.
// Media(posición) = Σ peso_i × atributo_i, con los pesos de cada posición sumando 1.
const ATRIBUTOS_CAMPO = ['ritmo', 'tiro', 'pase', 'regate', 'defensa', 'fisico'];
const ATRIBUTOS_PORTERO = ['reflejos', 'estirada', 'colocacion', 'juego_aereo', 'saque', 'velocidad'];

const GRUPOS = { POR: 'POR', DFC: 'DEF', LD: 'DEF', LI: 'DEF', MCD: 'MED', MC: 'MED', MCO: 'MED', ED: 'DEL', EI: 'DEL', DC: 'DEL', DEF: 'DEF', MED: 'MED', DEL: 'DEL' };

const PESOS_MEDIA = {
  //        ritmo  tiro  pase  regate defensa físico
  DC:  { ritmo: 0.15, tiro: 0.30, pase: 0.10, regate: 0.25, defensa: 0.02, fisico: 0.18 },
  ED:  { ritmo: 0.25, tiro: 0.18, pase: 0.12, regate: 0.27, defensa: 0.03, fisico: 0.15 },
  EI:  { ritmo: 0.25, tiro: 0.18, pase: 0.12, regate: 0.27, defensa: 0.03, fisico: 0.15 },
  MCO: { ritmo: 0.10, tiro: 0.17, pase: 0.28, regate: 0.25, defensa: 0.05, fisico: 0.15 },
  MC:  { ritmo: 0.10, tiro: 0.10, pase: 0.28, regate: 0.17, defensa: 0.15, fisico: 0.20 },
  MCD: { ritmo: 0.08, tiro: 0.05, pase: 0.20, regate: 0.10, defensa: 0.32, fisico: 0.25 },
  DFC: { ritmo: 0.10, tiro: 0.02, pase: 0.08, regate: 0.05, defensa: 0.45, fisico: 0.30 },
  LD:  { ritmo: 0.20, tiro: 0.05, pase: 0.15, regate: 0.12, defensa: 0.28, fisico: 0.20 },
  LI:  { ritmo: 0.20, tiro: 0.05, pase: 0.15, regate: 0.12, defensa: 0.28, fisico: 0.20 },
  //         reflejos estirada colocación juego aéreo saque velocidad
  POR: { reflejos: 0.30, estirada: 0.25, colocacion: 0.20, juego_aereo: 0.10, saque: 0.10, velocidad: 0.05 },
};
// La liga solo publica la posición general: se usa la típica de cada grupo
Object.assign(PESOS_MEDIA, { DEF: PESOS_MEDIA.DFC, MED: PESOS_MEDIA.MC, DEL: PESOS_MEDIA.DC });

const atributosDe = (posicion) => (posicion === 'POR' ? ATRIBUTOS_PORTERO : ATRIBUTOS_CAMPO);

// Media interna del simulador. `atributos` debe traer todos los atributos de la posición, entre 0 y 99.
function media(posicion, atributos) {
  const pesos = PESOS_MEDIA[posicion];
  if (!pesos) throw new Error(`Posición desconocida: ${posicion}`);
  let total = 0;
  for (const [nombre, peso] of Object.entries(pesos)) {
    const v = atributos?.[nombre];
    if (!Number.isFinite(v) || v < 0 || v > 99) throw new Error(`Atributo inválido ${nombre}=${v} para ${posicion}`);
    total += peso * v;
  }
  return total;
}

module.exports = { ATRIBUTOS_CAMPO, ATRIBUTOS_PORTERO, GRUPOS, PESOS_MEDIA, atributosDe, media };
