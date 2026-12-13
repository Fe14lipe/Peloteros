// Nombre de la liga del escenario ACADÉMICO. Configurable; no se equipara a ninguna otra liga ni a una fuente web.
// Para cambiarlo: variable de entorno LIGA_NOMBRE (por ejemplo en .env).
module.exports = {
  nombre: process.env.LIGA_NOMBRE || 'Liga Barrial de Pumas',
  pais: 'Ecuador',
  // La temporada simulada usa equipos y plantillas reales; lo generado (resultados, eventos, estadísticas) se etiqueta así
  // Canal de la radio que transmite partidos de la liga (dado por el autor). Es el canal, no una transmisión concreta.
  canalYoutube: { nombre: 'La Nueva Once Radio Pomasqui', url: 'https://www.youtube.com/@lanuevaonceradiopomasqui5443' },
  etiquetaSimulado: 'Simulación con equipos y plantillas de la liga. Los resultados, eventos y estadísticas de esta temporada son generados y no corresponden al torneo oficial.',
};
