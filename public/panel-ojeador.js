// Panel principal del ojeador: resumen, búsqueda, recomendaciones, ficha (historial, proceso, observaciones, comparación y costos)
// y centro de novedades. Usa $, esc, api, J y POS de la página. Todo dato privado viene del servidor filtrado por la sesión.
(() => {
  const ESTADO = { descubierto: 'Descubierto', en_seguimiento: 'En seguimiento', preseleccionado: 'Preseleccionado', observacion_solicitada: 'Observación solicitada',
    prueba_coordinada: 'Prueba coordinada', en_pausa: 'En pausa', cerrado: 'Proceso cerrado' };
  const COMP = { encaje: 'Encaje con la búsqueda', rendimiento: 'Rendimiento observado', potencial: 'Potencial estimado', datos: 'Suficiencia de datos',
    disponibilidad: 'Disponibilidad', economia: 'Viabilidad económica', observaciones: 'Observaciones de conducta' };
  const ASPECTO = { puntualidad: 'Puntualidad en una prueba', instrucciones: 'Cumplimiento de instrucciones', comunicacion: 'Comunicación en cancha', colaboracion: 'Colaboración observada', disciplina: 'Disciplina deportiva' };
  const CLASE = { real: 'Real', simulado: 'S', proceso: 'Proceso (privado)', observacion: 'Observación (privada)' };
  const sin = (t = 'Sin dato') => `<span class="sin">${t}</span>`;
  const n = (v) => (v == null ? sin() : esc(String(v).replace('.', ',')));
  const fecha = (f) => (f ? new Date(f).toLocaleDateString('es-EC', { dateStyle: 'medium', timeZone: 'UTC' }) : '');
  const dinero = (v, m) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: m }).format(v);
  const barra = (v) => (v == null ? sin() : `<div class="barra" role="img" aria-label="${v} de 100"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></div> ${n(v)}`);
  const enviar = (url, cuerpo, errEl, method = 'POST') => api(url, { method, headers: J, body: JSON.stringify(cuerpo ?? {}) }, errEl);
  let actual = null; // id del jugador abierto en la ficha

  // ---------- Resumen ----------
  async function panel() {
    const d = await api('/api/ojeador/panel');
    document.documentElement.dataset.tema = d.perfil.tema ?? '';
    $('insignia').hidden = !d.perfil.club;
    $('insignia').innerHTML = `${esc(d.perfil.club)} <span>${d.perfil.es_demo ? 'demo' : 'club'}</span>`;
    badge(d.novedades.no_leidas);
    const t = d.temporada;
    const tarjeta = (titulo, cuerpo) => `<article class="tarj"><h3>${titulo}</h3>${cuerpo}</article>`;
    const jug = (x) => `<button class="enlace" data-ficha="${x.id}">${esc(x.nombre)}</button> · ${esc(x.equipo ?? '')}`;
    $('resTemporada').innerHTML = `
      <p><strong>${esc(t.etiqueta)}</strong> · jornada ${t.jornada} de ${t.total} · ${esc(t.estado)}</p>
      <div class="tarjetas">
        ${tarjeta('Líder provisional de la temporada', d.lider_talento ? `${jug(d.lider_talento)}<p class="nota">${esc(d.lider_talento.criterio)}${d.lider_talento.provisional ? ' · provisional' : ' · final'}: ${d.lider_talento.indice != null ? `índice ${n(d.lider_talento.indice)}` : `rendimiento ${n(d.lider_talento.rendimiento)}`}</p>`
          : '<p class="nota">Sin jornadas simuladas.</p>')}
        ${tarjeta('Primer lugar (simulado)', d.lider_equipo ? `${esc(d.lider_equipo.equipo)} · ${d.lider_equipo.pts} pts<p class="nota">${d.lider_equipo.provisional ? 'Provisional' : 'Campeón de la temporada simulada'}</p>` : '<p class="nota">Sin jornadas simuladas.</p>')}
        ${tarjeta('Posibles jóvenes promesas', d.promesas.length ? `<ol>${d.promesas.map((x) => `<li>${jug(x)} · ${x.edad} años · índice ${n(x.indice)} (${esc(x.estado)})</li>`).join('')}</ol>`
          : `<p class="nota">Ninguna por ahora.</p>${d.evaluados ? `<details class="ayuda"><summary>Por qué</summary><ul><li>${d.sin_edad} de ${d.evaluados} jugadores no tienen edad conocida y no reciben índice de promesa. No se inventan edades.</li></ul></details>` : ''}`)}
        ${tarjeta('Mejor joven promesa de la temporada anterior', d.anterior ? (d.anterior.promesa ? `<button class="enlace" data-ficha="${d.anterior.promesa_id}">${esc(d.anterior.promesa)}</button> · temporada simulada ${d.anterior.temporada}<p class="nota">${esc(d.anterior.criterio)}</p>`
          : `<p class="nota">Temporada simulada ${d.anterior.temporada}: premio vacante. ${esc(d.anterior.motivo_vacante)}.</p>`) : '<p class="nota">Aún no hay una temporada anterior cerrada.</p>')}
      </div>
      ${d.cierre_actual ? `<p class="nota">Temporada simulada ${d.cierre_actual.temporada} cerrada. Campeón: ${esc(d.cierre_actual.campeon)}. Mejor joven promesa: ${d.cierre_actual.promesa ? esc(d.cierre_actual.promesa) : `vacante (${esc(d.cierre_actual.motivo_vacante)})`}.</p>` : ''}
      <details class="ayuda"><summary>Ver detalles</summary><ul><li>${esc(t.aviso)}</li><li>${esc(d.liga_real)}</li><li>El premio a la mejor joven promesa solo se otorga al cerrar una temporada.</li></ul></details>`;
    $('resPreseleccion').innerHTML = d.preseleccion.length ? `<div class="tabla"><table><thead><tr><th>Jugador</th><th>Equipo</th><th>Estado</th><th>Justificación</th></tr></thead><tbody>${d.preseleccion.map((p) => `<tr><td><button class="enlace" data-ficha="${p.jugador_id}">${esc(p.jugador)}</button></td><td>${esc(p.equipo)}</td><td>${ESTADO[p.estado]}</td><td>${esc(p.justificacion ?? '')}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="vacio">Nadie preseleccionado. Hazlo desde la ficha de un jugador.</div>';
    $('resComparaciones').innerHTML = d.comparaciones.length ? `<ul>${d.comparaciones.map((c) => `<li><button class="enlace" data-ficha="${c.jugador_id}">${esc(c.jugador)}</button> frente a ${esc(c.referentes)} · ${fecha(c.creado_en)}</li>`).join('')}</ul>` : '<div class="vacio">Sin comparaciones guardadas.</div>';
    $('resPresupuesto').innerHTML = d.presupuesto ? `Presupuesto configurado: <strong>${dinero(d.presupuesto.valor, d.presupuesto.moneda)}</strong>. Preseleccionar no lo gasta.` : 'Presupuesto no configurado.';
    $('resNovedades').innerHTML = d.novedades.ultimas.length ? `<ul class="alertas">${d.novedades.ultimas.slice(0, 3).map((x) => `<li class="item">${esc(x.titulo)}${x.jugador ? ` · ${x.jugador_id ? `<button class="enlace" data-ficha="${x.jugador_id}">${esc(x.jugador)}</button>` : esc(x.jugador)}` : ''}</li>`).join('')}</ul>`
      : '<div class="vacio">Sin novedades</div>';
    if (d.busqueda) llenarBusqueda(d.busqueda);
    pintarRecomendados(d.recomendados, d.busqueda);
  }

  // ---------- Búsqueda y recomendados ----------
  const fb = () => $('fBusqueda');
  function llenarBusqueda(b) {
    const f = fb();
    f.posicion.value = b.posicion; f.edad_min.value = b.edad_min ?? ''; f.edad_max.value = b.edad_max ?? ''; f.minutos_min.value = b.minutos_min;
    f.presupuesto.value = b.presupuesto ?? ''; f.moneda.value = b.moneda; f.horizonte.value = b.horizonte;
    f.querySelectorAll('[name=prioridad]').forEach((c) => { c.checked = b.prioridades.includes(c.value); });
  }
  function pintarRecomendados(lista, b) {
    $('recomendados').innerHTML = !b ? '<div class="vacio">Configura tu búsqueda para ver candidatos.</div>'
      : lista.length ? `<table><thead><tr><th>Jugador</th><th>Equipo</th><th>Minutos</th><th>Recomendación</th><th>Conclusión</th></tr></thead><tbody>
        ${lista.map((x) => `<tr><td><button class="enlace" data-ficha="${x.id}">${esc(x.nombre)}</button></td><td>${esc(x.equipo)}</td><td>${x.minutos}</td>
          <td>${barra(x.puntaje)}${x.parcial ? ' <span class="t">parcial</span>' : ''}</td><td>${esc(x.conclusion)}</td></tr>`).join('')}</tbody></table>
        <p class="nota">Ordenado por la recomendación (modelo multicriterio). La decisión es tuya.</p>`
      : '<div class="vacio">Sin candidatos todavía: la temporada simulada no tiene jornadas o nadie juega en esa posición.</div>';
  }

  // ---------- Ficha ----------
  async function ficha(id) {
    const mismo = actual === Number(id);
    const abiertos = mismo ? new Set([...$('ficha').querySelectorAll('details[open][data-k]')].map((x) => x.dataset.k)) : new Set(['proceso']);
    actual = Number(id);
    const d = await api(`/api/ojeador/ficha/${id}`);
    const j = d.jugador, s = d.sim, r = d.recomendacion, pv = d.privado;
    const ev = s?.evaluacion;
    $('ficha').innerHTML = `
      <button class="linea volver" id="cerrarFicha">← Volver</button>
      <div class="perfil-jugador">
        <div class="perfil-retrato" role="img" aria-label="Fotografía no disponible">
          <span class="perfil-iniciales" aria-hidden="true">${esc(j.nombre.trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase())}</span>
          <span class="perfil-foto-leyenda">Fotografía no disponible</span>
        </div>
        <div class="perfil-contenido">
          <div class="perfil-etiqueta">INFORME DEL JUGADOR <span>· PELOTEROS SCOUTING</span></div>
          <div class="perfil-identidad">
            <div><p class="perfil-posicion">${esc(POS[j.posicion] || j.posicion)}</p><h2>${esc(j.nombre)}</h2>
              <p class="perfil-equipo">${j.logo ? `<img src="${esc(j.logo)}" alt="Escudo de ${esc(j.equipo)}">` : ''}${esc(j.equipo)} · ${j.edad != null ? `<span title="${esc(j.edad_ficticia ? `Edad del escenario ficticio al ${j.edad_fecha}` : j.edad_estimada ? 'Estimada: se conoce su edad en una fecha, no su cumpleaños (puede diferir en un año)' : `Edad al ${j.edad_fecha}`)}">${j.edad_estimada ? '≈' : ''}${n(j.edad)} años${j.edad_estimada ? ' (estimada)' : ''}${j.edad_ficticia ? ' <span class="demo" title="Ficticia" aria-label="Ficticia">F</span>' : ''}</span>` : sin('Edad desconocida')}</p></div>
            <div class="perfil-indice" title="${esc(ev?.indice != null ? 'Calculado con actuaciones simuladas' : ev?.motivo_estado || 'Sin evaluación: faltan datos')}"><strong>${ev?.indice != null ? n(ev.indice) : '—'}</strong><span>Índice de promesa</span><span class="demo" title="Simulado" aria-label="Simulado">S</span></div>
          </div>
          ${j.cantera ? `<p><span class="t" title="Juvenil inventado por el simulador">Cantera F ${'★'.repeat(j.cantera.estrellas)}${'☆'.repeat(5 - j.cantera.estrellas)} · media ${n(j.cantera.media)}</span></p>` : ''}
          ${pv.proceso ? `<p><span class="t">${esc(ESTADO[pv.proceso.estado] || pv.proceso.estado)}</span></p>` : ''}
          <p class="perfil-titulo-metricas">${s ? esc(s.etiqueta) : 'Temporada simulada'} <span class="demo" title="Simulado" aria-label="Simulado">S</span>${s?.fecha ? ` · al ${esc(s.fecha)}: ${s.edad ? `${s.edad.estimada ? '≈' : ''}${n(s.edad.valor)} años` : 'edad desconocida'}` : ''}</p>
          <div class="perfil-metricas" aria-label="Estadísticas de la temporada simulada">
            ${[['Partidos', s?.estadisticas?.pj], ['Minutos', s?.estadisticas?.minutos], ['Goles', s?.estadisticas?.goles], ['Asistencias', s?.estadisticas?.asistencias], ['Amarillas', s?.estadisticas?.amarillas], ['Rojas', s?.estadisticas?.rojas]].map(([label, valor]) => `<div><span>${label}</span><strong>${valor == null ? '—' : n(valor)}</strong></div>`).join('')}
          </div>
          <p class="perfil-fuente">${s?.estadisticas ? 'Estadísticas generadas en la temporada simulada.' : 'Sin estadísticas simuladas disponibles.'} Los datos desconocidos se indican con —.</p>
        </div>
      </div>
      <details class="plegable" data-k="evaluacion"><summary>Evaluación y recomendación</summary>
      <div class="dos">
        <div>
          <h3>${s ? esc(s.etiqueta) : 'Temporada simulada'} <span class="demo" title="Simulado" aria-label="Simulado">S</span></h3>
          ${s?.estadisticas ? `<p>${s.estadisticas.pj} partidos · ${s.estadisticas.minutos} min · ${s.estadisticas.goles} goles · ${s.estadisticas.asistencias} asistencias · ${s.estadisticas.amarillas} amarillas · ${s.estadisticas.rojas} rojas</p>
            <p>${s.disponibilidad.lesion ? `Lesionado (simulado): ${s.disponibilidad.lesion} jornada(s)` : s.disponibilidad.sancion ? `Suspendido (simulado): ${s.disponibilidad.sancion} partido(s)` : 'Disponible'}</p>` : '<p class="nota">Sin jornadas simuladas.</p>'}
          ${ev ? `<p>Evaluación <strong>${esc(ev.estado)}</strong>${ev.motivo_estado ? ` (${esc(ev.motivo_estado)})` : ''} · rendimiento ${n(ev.rendimiento)} · índice de promesa ${ev.indice != null ? n(ev.indice) : sin('sin índice')} · confianza ${ev.confianza ? esc(ev.confianza.nivel) : sin()}</p>
            ${ev.componentes.length ? `<p class="nota">${ev.componentes.map((c) => `${esc(c.componente)} ${n(c.valor)} × ${Math.round(c.peso_efectivo * 100)} %`).join(' · ')}. Modelo ${esc(ev.modelo)}.</p>` : ''}
            ${ev.limitaciones.map((l) => `<p class="nota">${esc(l)}</p>`).join('')}` : ''}
          ${s ? `<p class="nota">${esc(s.aviso)}</p>` : ''}
        </div>
        <div>
          <h3>Recomendación para tu búsqueda</h3>
          ${r ? `<p><strong>${esc(r.conclusion)}</strong>${r.parcial ? ' <span class="t">recomendación parcial</span>' : ''} · puntaje ${n(r.puntaje)} · modelo ${esc(r.version)} (${esc(r.horizonte)})</p>
            <table><thead><tr><th>Componente</th><th>Valor</th><th>Peso</th><th>Aporte</th></tr></thead><tbody>
            ${r.componentes.map((c) => `<tr><td>${COMP[c.componente]}</td><td>${c.valor == null ? sin('No disponible (no penaliza)') : barra(c.valor)}</td><td>${Math.round(c.peso_efectivo * 100)} % <span class="nota">(config. ${Math.round(c.peso * 100)} %)</span></td><td>${n(c.aporte)}</td></tr>`).join('')}
            </tbody></table>
            ${r.encaje_detalle.length ? `<p class="nota">Encaje: ${r.encaje_detalle.map((x) => `${esc(x.criterio)} ${n(x.valor)}`).join(' · ')}</p>` : ''}
            ${r.motivos.map((m) => `<p class="nota">• ${esc(m)}</p>`).join('')}
            <p class="nota">Orienta la observación; la decisión final es tuya.</p>` : '<p class="nota">Configura <a href="#busqueda">tu búsqueda</a> para calcularla.</p>'}
        </div>
      </div>
      </details>

      <details class="plegable" data-k="proceso"><summary>Proceso de scouting${pv.proceso ? ` · ${esc(ESTADO[pv.proceso.estado] || pv.proceso.estado)}` : ''}</summary>
      <form id="fProceso" class="fila" style="margin-top:10px">
        <select name="estado" aria-label="Estado del proceso">${Object.entries(ESTADO).map(([k, v]) => `<option value="${k}" ${pv.proceso?.estado === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <input name="justificacion" maxlength="400" placeholder="Justificación (obligatoria para preseleccionar)" value="${esc(pv.proceso?.justificacion ?? '')}" style="flex:1;min-width:200px">
        <button>Actualizar</button>
        <button type="button" class="linea" id="irSolicitud">Solicitar observación</button>
      </form>
      <p class="err" id="errProceso" role="status"></p>
      <p class="nota">Preseleccionar no es fichar ni compromete presupuesto. Los contactos con el equipo los gestiona la administración.</p>
      </details>

      <details class="plegable" data-k="comparar"><summary>Comparar con la plantilla de mi club</summary>
      <div id="plantillaSel"></div>
      <div id="comparacion"></div>
      </details>

      <details class="plegable" data-k="economia"><summary>Escenario económico</summary>
      ${formEconomico('jugador_id', j.id, d.escenario)}
      </details>

      <details class="plegable" data-k="observacion"><summary>Observación estructurada</summary>
      <form id="fObs" style="margin-top:10px">
        <div class="fila">
          <select name="aspecto" aria-label="Aspecto"><option value="">Nota libre (sin aspecto)</option>${Object.entries(ASPECTO).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
          <select name="valoracion" aria-label="Valoración"><option value="">Sin valoración</option>${[1, 2, 3, 4, 5].map((v) => `<option>${v}</option>`).join('')}</select>
          <select name="naturaleza" aria-label="Naturaleza"><option value="hecho">Hecho observado</option><option value="opinion">Opinión</option></select>
          <select name="verificacion" aria-label="Verificación"><option value="presenciada">Presenciada por mí</option><option value="confirmada_equipo">Confirmada por el equipo</option><option value="no_verificada">No verificada</option></select>
          <input name="fecha" type="date" aria-label="Fecha de la observación">
          <input name="fuente" maxlength="120" placeholder="Fuente (p. ej. prueba del 12/03)">
        </div>
        <label class="campo">Descripción<textarea name="texto" maxlength="600" rows="2" required></textarea></label>
        <button class="linea">Guardar observación</button><p class="err" role="status"></p>
      </form>
      <details class="ayuda"><summary>Ver detalles</summary><ul><li>Solo hechos deportivos y conductas observadas en cancha o en una prueba. No registres rumores ni vida privada.</li><li>Estas observaciones no cambian el índice de talento; en la recomendación pesan 0 % salvo que se configure otro peso, y siempre se muestran.</li></ul></details>
      </details>

      <details class="plegable" data-k="historial"><summary>Historial</summary>
      <ol class="linea-tiempo" style="margin-top:10px">${d.historial.map((h) => `<li><span class="t">${CLASE[h.clase]}</span> <strong>${esc(h.titulo)}</strong>${h.desde ? ` · ${fecha(h.desde)}${h.hasta ? ` a ${fecha(h.hasta)}` : ''}` : ''}${h.detalle ? `<div class="nota">${esc(h.detalle)}</div>` : ''}</li>`).join('')}</ol>
      <p class="nota">Lo marcado como privado solo lo ves tú. Seguimiento: liga real ${pv.sigue_real ? 'sí' : 'no'} · simulación ${pv.sigue_sim ? 'sí' : 'no'}.</p>
      </details>`;
    $('ficha').querySelectorAll('details[data-k]').forEach((x) => { x.open = abiertos.has(x.dataset.k); });
    $('ficha').hidden = false;
    if (!mismo) $('ficha').focus({ preventScroll: true });
    await selectorPlantilla(j.grupo);
  }

  function formEconomico(campo, id, e) {
    return `<form class="fEco fila" data-campo="${campo}" data-id="${id}">
      <label class="chk">Incorporación <input name="costo_incorporacion" type="number" min="0" step="0.01" required value="${e?.costo_incorporacion ?? ''}"></label>
      <label class="chk">Mensual <input name="remuneracion_mensual" type="number" min="0" step="0.01" required value="${e?.remuneracion_mensual ?? ''}"></label>
      <label class="chk">Meses <input name="meses" type="number" min="1" max="120" required value="${e?.meses ?? 12}"></label>
      <label class="chk">Otros <input name="otros_costos" type="number" min="0" step="0.01" value="${e?.otros_costos ?? 0}"></label>
      <label class="chk">Moneda <input name="moneda" maxlength="3" required value="${esc(e?.moneda ?? 'USD')}" style="width:64px"></label>
      <select name="tipo" aria-label="Tipo de cifra"><option value="supuesto">Supuesto de demostración</option><option value="documentado" ${e?.tipo === 'documentado' ? 'selected' : ''}>Cifra documentada</option></select>
      <label class="chk"><input type="checkbox" name="comprometido" ${e?.comprometido ? 'checked' : ''}> Costo ya comprometido</label>
      <button class="linea">Calcular y guardar</button>
      <span class="resultado">${e ? `Total: <strong>${dinero(e.total ?? 0, e.moneda)}</strong> (${e.tipo === 'documentado' ? 'documentado' : 'supuesto'})` : 'Información económica insuficiente'}</span>
      <span class="err" role="status"></span></form>`;
  }

  async function selectorPlantilla(grupo) {
    const p = await api('/api/ojeador/plantilla');
    // Los de más partidos primero; se marcan los dos primeros para no comparar con toda la línea a la vez
    const propios = p.jugadores.filter((x) => x.posicion === grupo).sort((x, y) => (y.partidos ?? -1) - (x.partidos ?? -1));
    $('plantillaSel').innerHTML = !p.club ? '<p class="nota">Tu cuenta no tiene club asignado.</p>'
      : propios.length ? `<p class="nota">Jugadores de ${esc(p.club.nombre)} en una posición equivalente (${esc(POS[grupo] || grupo)}):</p>
        <div class="fila">${propios.map((x, i) => `<label class="chk"><input type="checkbox" data-ref="${x.id}"${i < 2 ? ' checked' : ''}> ${esc(x.nombre)}${x.partidos != null ? ` <span class="nota">${x.partidos} PJ · ${x.goles ?? 0} G</span>` : ''}${x.ficticio ? ' <span class="t" title="Referente ficticio">F</span>' : ''}</label>`).join('')}
        <button class="linea" id="comparar">Comparar</button></div>`
        : `<p class="nota">No hay jugadores de ${esc(p.club.nombre)} cargados para esa posición. Importa la plantilla con su fuente (CSV).</p>`;
  }

  async function comparar(guardar) {
    const refs = [...document.querySelectorAll('[data-ref]:checked')].map((c) => c.dataset.ref);
    if (!refs.length) { $('comparacion').innerHTML = '<p class="err">Marca al menos un jugador de tu plantilla.</p>'; return; }
    const d = await api(`/api/ojeador/comparar/${actual}?ref=${refs.join(',')}`);
    if (guardar) await enviar('/api/ojeador/comparaciones', { jugador_id: actual, referentes: refs.map(Number) });
    const c = d.columnas;
    const fila = (t, f) => `<tr><th scope="row">${t}</th>${c.map((x) => `<td>${f(x)}</td>`).join('')}</tr>`;
    const eco = d.economia;
    $('comparacion').innerHTML = `
      <div class="aviso"><strong>Contexto:</strong> ${esc(d.contexto)}</div>
      <div class="tabla"><table><thead><tr><th></th>${c.map((x) => `<th>${esc(x.nombre)}<div class="nota">${esc(x.etiqueta)}</div></th>`).join('')}</tr></thead><tbody>
        ${fila('Edad', (x) => (x.edad != null ? x.edad : sin('Desconocida')))}
        ${fila('Posición / función', (x) => `${esc(POS[x.posicion] || x.posicion)}${x.funcion ? ` · ${esc(x.funcion)}` : ''}`)}
        ${fila('Competición', (x) => esc(x.competicion))}
        ${fila('Temporada y periodo', (x) => `${esc(x.temporada)}${x.periodo ? ` · ${esc(x.periodo)}` : ''}`)}
        ${fila('Partidos', (x) => (x.partidos != null ? x.partidos : sin(x.nota_partidos ?? 'Sin dato')))}
        ${fila('Minutos', (x) => n(x.minutos))}
        ${fila('Titularidades', (x) => n(x.titularidades))}
        ${fila('Goles', (x) => n(x.goles))}
        ${fila('Asistencias', (x) => n(x.asistencias))}
        ${fila('Goles por 90', (x) => (x.goles90 != null ? n(x.goles90) : sin('Sin minutos: no se calcula')))}
        ${fila('Asistencias por 90', (x) => (x.asist90 != null ? n(x.asist90) : sin('Sin minutos: no se calcula')))}
        ${fila('Regularidad (% de minutos del equipo)', (x) => (x.regularidad != null ? `${x.regularidad} %` : sin()))}
        ${fila('Disponibilidad', (x) => (x.disponibilidad ? esc(x.disponibilidad) : sin()))}
        ${fila('Evaluación Peloteros / confianza', (x) => (x.evaluacion != null ? `${n(x.evaluacion)} · ${esc(x.confianza ?? '')}` : sin('No evaluado')))}
        ${fila('Fuente', (x) => `<span class="nota">${esc(x.fuente)}</span>`)}
      </tbody></table></div>
      ${d.avisos.map((a) => `<p class="nota">• ${esc(a)}</p>`).join('')}
      <h3>Costos con el mismo horizonte</h3>
      ${eco.suficiente ? `<table><thead><tr><th>Alternativa</th><th>Costo total (${eco.meses} meses)</th><th>Evitable</th><th>Tipo</th></tr></thead><tbody>
        ${eco.alternativas.map((a) => `<tr><td>${esc(a.nombre)}</td><td>${dinero(a.total, eco.moneda)}</td><td>${a.escenario.comprometido ? 'No: ya comprometido' : dinero(a.evitable, eco.moneda)}</td><td>${a.escenario.tipo === 'documentado' ? 'Documentado' : 'Supuesto'}</td></tr>`).join('')}</tbody></table>
        <p class="nota">Un costo ya comprometido del jugador actual no se cuenta como ahorro al incorporar a otro.</p>`
        : `<p class="nota"><strong>${esc(eco.mensaje)}</strong>. Lo deportivo se evalúa por separado. Carga un escenario para cada alternativa:</p>`}
      ${c.filter((x) => x.tipo === 'plantilla').map((x) => `<p class="nota">${esc(x.nombre)}:</p>${formEconomico('plantilla_id', x.id, eco.alternativas.find((a) => a.nombre === x.nombre)?.escenario)}`).join('')}
      <p><button class="linea" id="guardarComp">Guardar esta comparación</button></p>`;
  }

  // ---------- Novedades ----------
  let ultimo = 0;
  function badge(nl) { $('nBadge').textContent = nl; $('nBadge').hidden = !nl; $('campana').setAttribute('aria-label', `Novedades: ${nl} sin leer`); }
  function toast(x) {
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status');
    t.innerHTML = `<strong>${esc(x.titulo)}</strong>${x.jugador ? `<div>${esc(x.jugador)} · ${esc(x.equipo ?? '')}</div>` : ''}`;
    $('toasts').append(t); setTimeout(() => t.remove(), 6000);
  }
  async function novedades(primera) {
    const d = await api(`/api/ojeador/novedades?despues=${primera ? 0 : ultimo}`);
    if (!primera) d.novedades.filter((x) => !x.leida).slice(0, 3).forEach(toast);
    if (d.novedades.length) ultimo = Math.max(ultimo, ...d.novedades.map((x) => x.id));
    badge(d.no_leidas);
    if (primera || !$('bNovedades').hidden) await listaNovedades();
  }
  const FUENTE = { simulada: 'Temporada simulada', real: 'Liga real', observacion: 'Observación', prueba: 'Evento de prueba' };
  async function listaNovedades() {
    const d = await api('/api/ojeador/novedades');
    $('listaNovedades').innerHTML = d.novedades.length ? d.novedades.map((x) => `<div class="item${x.leida ? '' : ' nueva'}">
      <span class="t">${FUENTE[x.fuente]}</span> <strong>${esc(x.titulo)}</strong>${x.leida ? '' : ' <strong>Nueva</strong>'}
      <div>${x.jornada ? `Jornada ${x.jornada}` : fecha(x.fecha ?? x.creado_en)}${x.jugador ? ` · <button class="enlace" data-ficha="${x.jugador_id}">${esc(x.jugador)}</button> · ${esc(x.equipo)}` : ''}</div>
      ${x.detalle ? `<div class="nota">${esc(x.detalle)}</div>` : ''}
      ${x.jugador_id ? `<div class="fila">${x.proceso ? `<span class="nota">Proceso: ${ESTADO[x.proceso]}</span>` : ''}
        <button class="linea" data-accion="en_seguimiento" data-jugador="${x.jugador_id}">Mantener seguimiento</button>
        <button class="linea" data-accion="en_pausa" data-jugador="${x.jugador_id}">Pausar</button>
        <button class="linea" data-accion="cerrado" data-jugador="${x.jugador_id}">Cerrar</button></div>` : ''}
      ${x.leida ? '' : `<button class="enlace" data-leer="${x.id}">Marcar como leída</button>`}</div>`).join('')
      : '<div class="vacio">Sin novedades</div>';
  }

  // ---------- Eventos ----------
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.ficha) { if (location.hash === `#ficha/${b.dataset.ficha}`) await ficha(b.dataset.ficha); else location.hash = `ficha/${b.dataset.ficha}`; }
      else if (b.id === 'cerrarFicha') location.hash = window.hashPrevio || 'inicio';
      else if (b.id === 'comparar') await comparar(false);
      else if (b.id === 'guardarComp') { await comparar(true); b.textContent = 'Comparación guardada'; await panel(); }
      else if (b.id === 'campana') location.hash = 'alertas';
      else if (b.dataset.leer) { await enviar('/api/ojeador/novedades/leidas', { id: Number(b.dataset.leer) }); await novedades(true); }
      else if (b.id === 'leerTodas') { await enviar('/api/ojeador/novedades/leidas', {}); await novedades(true); }
      else if (b.dataset.accion) {
        await enviar(`/api/ojeador/procesos/${b.dataset.jugador}`, { estado: b.dataset.accion, justificacion: 'Decisión tras una novedad' }, undefined, 'PUT');
        await Promise.all([listaNovedades(), panel()]);
        b.closest('.item')?.insertAdjacentHTML('beforeend', `<p class="ok" role="status">Proceso actualizado: ${ESTADO[b.dataset.accion]}.</p>`);
      } else if (b.id === 'irSolicitud') {
        const f = $('fSol'), j = (await api(`/api/ojeador/ficha/${actual}`)).jugador;
        location.hash = 'solicitudes'; $('dSol').open = true;
        f.ambito.value = 'sim'; f.ambito.dispatchEvent(new Event('change'));
        setTimeout(() => { f.equipo_id.value = j.equipo_id; f.equipo_id.dispatchEvent(new Event('change')); }, 300);
        setTimeout(() => { const c = $('solJugadores').querySelector(`input[value="${j.id}"]`); if (c) c.checked = true; f.motivo.value ||= `Observar a ${j.nombre}`; f.fecha.focus(); }, 900);
      }
    } catch { /* el error ya se muestra */ }
  });

  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (f.id === 'fBusqueda') {
      e.preventDefault();
      const c = { posicion: f.posicion.value, edad_min: f.edad_min.value, edad_max: f.edad_max.value, minutos_min: f.minutos_min.value || 0,
        presupuesto: f.presupuesto.value, moneda: f.moneda.value, horizonte: f.horizonte.value,
        prioridades: [...f.querySelectorAll('[name=prioridad]:checked')].map((x) => x.value) };
      try { await enviar('/api/ojeador/busqueda', c, $('errBusqueda'), 'PUT'); $('errBusqueda').innerHTML = '<span class="ok">Búsqueda guardada.</span>'; await panel(); } catch { /* mostrado */ }
    } else if (f.id === 'fProceso') {
      e.preventDefault();
      try {
        const r = await enviar(`/api/ojeador/procesos/${actual}`, { estado: f.estado.value, justificacion: f.justificacion.value }, $('errProceso'), 'PUT');
        await ficha(actual); if (r.aviso) $('errProceso').innerHTML = `<span class="ok">${esc(r.aviso)}</span>`; await panel();
      } catch { /* mostrado */ }
    } else if (f.id === 'fObs') {
      e.preventDefault();
      const c = Object.fromEntries(new FormData(f));
      try { await enviar(`/api/ojeador/ficha/${actual}/observaciones`, c, f.querySelector('.err')); await ficha(actual); } catch { /* mostrado */ }
    } else if (f.classList.contains('fEco')) {
      e.preventDefault();
      const c = Object.fromEntries(new FormData(f));
      c.comprometido = f.comprometido.checked; c[f.dataset.campo] = Number(f.dataset.id);
      try {
        const r = await enviar('/api/ojeador/escenarios', c, f.querySelector('.err'), 'PUT');
        f.querySelector('.resultado').innerHTML = `Total: <strong>${dinero(r.total, r.moneda)}</strong> · ${esc(r.aviso)}`;
        if ($('comparacion').innerHTML && f.dataset.campo === 'plantilla_id') await comparar(false);
      } catch { /* mostrado */ }
    }
  });

  window.abrirFicha = ficha;
  window.cargarPanel = async () => {
    await Promise.all([panel(), novedades(true)]);
    // En vivo (SSE): el aviso no trae datos; se vuelven a pedir con esta sesión. Solo se refresca el resumen: la ficha,
    // la comparación y los formularios abiertos no se tocan (se ofrece actualizarlos).
    const vivo = new EventSource('/api/eventos');
    vivo.addEventListener('novedades', () => { novedades(false).catch(() => {}); panel().catch(() => {}); window.cargarInicio?.(); });
    vivo.addEventListener('torneo', () => {
      panel().catch(() => {});
      window.cargarPartidos?.();
      window.cargarInicio?.();
      if (!$('ficha').hidden && actual && !$('ficha').querySelector('.hay-cambios')) {
        $('ficha').insertAdjacentHTML('afterbegin', `<p class="aviso hay-cambios" role="status">Hay datos nuevos del torneo. <button class="linea" data-ficha="${actual}">Actualizar ficha</button></p>`);
      }
    });
    // Alternativa si la conexión en vivo cae: sondeo cada 30 s hasta que EventSource reconecte solo
    setInterval(() => { if (vivo.readyState !== EventSource.OPEN) novedades(false).catch(() => {}); }, 30000);
  };
})();
