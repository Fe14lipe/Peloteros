// ESCENARIO ECONÓMICO (puro). Costo total = incorporación + remuneración mensual × meses + otros costos.
// No estima valores de mercado, salarios ni rentabilidad: solo calcula con las cifras que alguien cargó.
const CAMPOS = ['costo_incorporacion', 'remuneracion_mensual', 'otros_costos'];

// Devuelve { errores } o { datos } normalizados
function validar(e) {
  const errores = {};
  const d = { moneda: String(e.moneda ?? 'USD').toUpperCase(), tipo: e.tipo === 'documentado' ? 'documentado' : 'supuesto', comprometido: e.comprometido === true };
  for (const k of CAMPOS) {
    const v = e[k] === '' || e[k] == null ? (k === 'otros_costos' ? 0 : NaN) : Number(e[k]);
    if (!Number.isFinite(v) || v < 0) errores[k] = 'Debe ser un número mayor o igual a 0';
    else d[k] = Math.round(v * 100) / 100;
  }
  const meses = Number(e.meses);
  if (!Number.isInteger(meses) || meses < 1 || meses > 120) errores.meses = 'Entre 1 y 120 meses';
  else d.meses = meses;
  if (!/^[A-Z]{3}$/.test(d.moneda)) errores.moneda = 'Código de moneda de 3 letras (p. ej. USD)';
  return Object.keys(errores).length ? { errores } : { datos: d };
}

const total = (e) => Math.round((Number(e.costo_incorporacion) + Number(e.remuneracion_mensual) * e.meses + Number(e.otros_costos)) * 100) / 100;

// Compara alternativas con el MISMO horizonte y moneda. Un costo ya comprometido no se cuenta como evitable (no es un ahorro).
function comparar(alternativas) {
  const conDatos = alternativas.filter((a) => a.escenario);
  if (conDatos.length < alternativas.length) return { suficiente: false, mensaje: 'Información económica insuficiente', alternativas };
  const meses = new Set(conDatos.map((a) => a.escenario.meses)), monedas = new Set(conDatos.map((a) => a.escenario.moneda));
  if (meses.size > 1) return { suficiente: false, mensaje: 'Los escenarios tienen horizontes distintos: usa la misma duración en meses para compararlos', alternativas };
  if (monedas.size > 1) return { suficiente: false, mensaje: 'Los escenarios usan monedas distintas', alternativas };
  return {
    suficiente: true, meses: [...meses][0], moneda: [...monedas][0],
    alternativas: conDatos.map((a) => ({ ...a, total: total(a.escenario), evitable: a.escenario.comprometido ? 0 : total(a.escenario) })),
  };
}

module.exports = { validar, total, comparar };
