// CALENDARIO todos contra todos (método del círculo). Con un número impar de equipos, uno descansa cada jornada.
// Fechas ISO "AAAA-MM-DD". Es una función pura: la misma entrada da siempre el mismo calendario.
const sumarDias = (iso, dias) => {
  const [y, m, d] = iso.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, d + dias));
  return f.toISOString().slice(0, 10);
};

// Vueltas: cuántas veces se enfrentan todos contra todos (1 = solo ida, 2 = ida y vuelta, 3…), alternando la localía.
const vueltasDe = ({ vueltas, idaVuelta = true } = {}) => vueltas ?? (idaVuelta ? 2 : 1);

function generar(equipos, { idaVuelta = true, vueltas, fechaInicio, diasEntreJornadas = 7 } = {}) {
  const v = vueltasDe({ vueltas, idaVuelta });
  if (!Number.isInteger(v) || v < 1 || v > 4) throw new Error('Las vueltas deben ser de 1 a 4');
  if (!Array.isArray(equipos) || equipos.length < 2) throw new Error('Se necesitan al menos 2 equipos');
  if (new Set(equipos).size !== equipos.length) throw new Error('Hay equipos repetidos');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fechaInicio))) throw new Error('Falta la fecha de inicio (AAAA-MM-DD)');
  if (!Number.isInteger(diasEntreJornadas) || diasEntreJornadas < 1) throw new Error('Los días entre jornadas deben ser un entero positivo');

  // Se trabaja con posiciones 0..n-1; con número impar se añade una posición "fantasma" y quien le toque descansa
  const total = equipos.length, n = total % 2 ? total + 1 : total, rondas = n - 1;
  const ida = [];
  let rot = Array.from({ length: n }, (_, i) => i);
  for (let r = 0; r < rondas; r++) {
    const partidos = [];
    for (let i = 0; i < n / 2; i++) {
      const a = rot[i], b = rot[n - 1 - i];
      if (a >= total || b >= total) continue; // descanso
      // localía repartida (regla de Berger): en una sola vuelta la diferencia entre equipos es de 1 partido como máximo (0 si son impares)
      const aLocal = (a + b) % 2 === 0 ? a < b : a > b;
      partidos.push(aLocal ? { local: equipos[a], visita: equipos[b] } : { local: equipos[b], visita: equipos[a] });
    }
    ida.push(partidos);
    rot = [rot[0], rot[n - 1], ...rot.slice(1, n - 1)]; // el primero queda fijo y el resto gira
  }
  const vuelta = ida.map((p) => p.map(({ local, visita }) => ({ local: visita, visita: local })));
  const todas = Array.from({ length: v }, (_, k) => (k % 2 ? vuelta : ida)).flat();
  return todas.map((partidos, i) => ({ numero: i + 1, fecha: sumarDias(fechaInicio, i * diasEntreJornadas), partidos }));
}

// Comprobación independiente del calendario (también la usan las pruebas)
function validar(calendario, equipos, { idaVuelta = true, vueltas } = {}) {
  const v = vueltasDe({ vueltas, idaVuelta });
  const errores = [];
  const vistos = new Map();
  let anterior = '';
  for (const j of calendario) {
    if (j.fecha <= anterior) errores.push(`La jornada ${j.numero} no es posterior a la anterior`);
    anterior = j.fecha;
    const juegan = new Set();
    for (const { local, visita } of j.partidos) {
      if (local === visita) errores.push(`Un equipo juega contra sí mismo (${local})`);
      for (const e of [local, visita]) {
        if (juegan.has(e)) errores.push(`El equipo ${e} juega dos veces en la jornada ${j.numero}`);
        juegan.add(e);
      }
      const k = `${local}>${visita}`;
      vistos.set(k, (vistos.get(k) || 0) + 1);
    }
  }
  for (const a of equipos) for (const b of equipos) {
    if (a === b) continue;
    const veces = vistos.get(`${a}>${b}`) || 0, total = veces + (vistos.get(`${b}>${a}`) || 0);
    // cada pareja se cruza `v` veces; con un número par de vueltas, la mitad en cada cancha, y con impar, como mucho 1 de diferencia
    if (total !== v || veces < Math.floor(v / 2) || veces > Math.ceil(v / 2)) errores.push(`Cruce incorrecto ${a} vs ${b}: ${veces}`);
  }
  return errores;
}

module.exports = { generar, validar, sumarDias, vueltasDe };
