// Alertas persistentes, informes, observaciones privadas y solicitudes del ojeador. Usa $, esc, api, J y POS definidos en la página.
(() => {
  const TIPO = { promesa_destacada: 'Promesa destacada', en_progresion: 'En progresión', para_observar: 'Para observar' };
  const ESTADO = { registrada: 'Solicitud registrada', en_gestion: 'En gestión', visita_coordinada: 'Visita coordinada', observacion_realizada: 'Observación realizada', cerrada: 'Seguimiento cerrado' };
  const fecha = (f) => new Date(f).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });
  const enviar = (url, cuerpo, errEl, method = 'POST') => api(url, { method, headers: J, body: JSON.stringify(cuerpo ?? {}) }, errEl);

  async function alertas() {
    const { alertas: lista, resumen } = await api('/api/ojeador/alertas');
    $('alResumen').innerHTML = resumen.jugadores
      ? `<strong>${resumen.jugadores} ${resumen.jugadores === 1 ? 'jugador' : 'jugadores'} para observar en ${resumen.equipos.length} ${resumen.equipos.length === 1 ? 'equipo' : 'equipos'}.</strong> <button class="linea" id="alVistas">Marcar como vistas</button>`
      : lista.length ? '<p class="nota">Sin alertas nuevas. Este es tu historial.</p>' : `<div class="vacio">Sin alertas</div>
        <details class="ayuda"><summary>Ver detalles</summary><ul><li>Aparecen cuando una jornada simulada detecta jugadores que sigues o que encajan con tus <a href="#busqueda">preferencias</a>.</li></ul></details>`;
    const porEquipo = Map.groupBy ? Map.groupBy(lista, (a) => a.equipo) : lista.reduce((m, a) => m.set(a.equipo, [...(m.get(a.equipo) ?? []), a]), new Map());
    $('alertas').innerHTML = [...porEquipo].map(([equipo, as]) => `<details class="item" ${as.some((a) => !a.vista) ? 'open' : ''}><summary>${esc(equipo)} · ${as.length} ${as.length === 1 ? 'señal' : 'señales'}</summary>
      ${as.map((a) => `<div class="item"><input type="checkbox" data-sim-comparar="${a.jugador_id}" aria-label="Comparar a ${esc(a.jugador)}">
        <span class="t ${esc(a.tipo)}">${TIPO[a.tipo] ?? esc(a.tipo)}</span>${a.vista ? '' : ' <strong>Nueva</strong>'} <button class="enlace" data-ficha="${a.jugador_id}">${esc(a.jugador)}</button> · índice ${a.indice ?? 'sin dato'}
        <details class="ayuda" style="margin-top:4px"><summary>Por qué se generó</summary><ul><li>Jornada ${a.jornada}: ${esc(a.motivo)}</li><li>Señal calculada con actuaciones simuladas; el índice es una estimación, no una certeza.</li><li><button class="enlace" data-al-ver="${a.jugador_id}">Ver su evolución por jornada</button></li></ul></details></div>`).join('')}</details>`).join('')
      + (lista.length ? '<p class="nota">Para comparar dos jugadores, usa el <a href="#comparador">comparador</a>.</p>' : '');
  }

  // --- Observaciones privadas (ambito: 'real' | 'sim') ---
  async function observaciones(destino, ambito, id) {
    const url = `/api/ojeador/observaciones/${ambito}/${id}`;
    const lista = await api(url);
    destino.innerHTML = `<h3>Mis observaciones privadas</h3>
      ${lista.map((o) => `<div class="item">${esc(o.texto)}<div>${fecha(o.creado_en)} <button class="enlace" data-obs-borrar="${o.id}">Borrar</button></div></div>`).join('') || '<p class="nota">Sin observaciones.</p>'}
      <form><label class="campo">Nueva observación<textarea maxlength="600" rows="2" required></textarea></label><button class="linea">Guardar observación</button><p class="err" role="status"></p></form>`;
    destino.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await enviar(url, { texto: destino.querySelector('textarea').value }, destino.querySelector('.err'));
      await observaciones(destino, ambito, id);
    });
    destino.querySelectorAll('[data-obs-borrar]').forEach((b) => b.addEventListener('click', async () => {
      await enviar(`/api/ojeador/observaciones/${b.dataset.obsBorrar}`, {}, undefined, 'DELETE');
      await observaciones(destino, ambito, id);
    }));
  }

  // --- Informe y comparación de jugadores reales ---
  const filas = (js, nombre, valor) => `<tr><th scope="row">${nombre}</th>${js.map((j) => `<td>${valor(j)}</td>`).join('')}</tr>`;
  const sin = '<span class="sin">Sin dato</span>';
  const ficha = (js) => `<div class="tabla"><table><thead><tr><th></th>${js.map((j) => `<th>${esc(j.nombre)}</th>`).join('')}</tr></thead><tbody>
    ${filas(js, 'Equipo', (j) => esc(j.equipo))}${filas(js, 'Posición', (j) => esc(POS[j.posicion] || j.posicion))}${filas(js, 'Edad', (j) => j.edad ?? sin)}
    ${filas(js, 'Índice de promesa', (j) => (j.evaluado ? j.promesa : 'Sin evaluar'))}
    ${filas(js, 'Componentes', (j) => (j.componentes.length ? `${j.componentes.map((c) => `${c.componente} ${c.valor} (peso ${c.peso} %)`).join('<br>')}<br>bono de juventud ${j.bono_juventud}` : 'Faltan edad, atributos o posición específica'))}
    ${filas(js, 'Participación', () => 'Sin minutos registrados en la liga real')}
    ${filas(js, 'Confianza', (j) => (j.evaluado ? 'Baja: sin partidos que la respalden' : 'No aplica'))}
    ${filas(js, 'Origen de los datos', (j) => esc(j.etiqueta_datos))}</tbody></table></div>`;

  async function informe(ids) {
    const js = await Promise.all(ids.map((id) => api(`/api/ojeador/jugadores/${id}`, undefined, $('errBuscar'))));
    const s = $('informe');
    s.innerHTML = `<h2>${js.length > 1 ? 'Comparación' : 'Informe del jugador'}</h2>${ficha(js)}<div id="obsReal"></div><p><button class="linea" id="cerrarInforme">Cerrar</button></p>`;
    s.hidden = false;
    $('cerrarInforme').addEventListener('click', () => { s.hidden = true; });
    if (js.length === 1) await observaciones($('obsReal'), 'real', js[0].id);
    s.focus(); s.scrollIntoView();
  }

  // --- Solicitudes de observación ---
  let equipos = { real: [], sim: [] };
  const f = () => $('fSol');
  async function plantilla() {
    const { ambito, equipo_id: equipo } = f();
    const lista = equipo.value ? await api(`/api/ojeador/solicitudes/equipos/${ambito.value}/${equipo.value}`) : [];
    $('solJugadores').innerHTML = lista.map((j) => `<label class="casilla"><input type="checkbox" value="${j.id}"> ${esc(j.nombre)}</label>`).join('') || '<span class="nota">Elige un equipo.</span>';
  }
  function opcionesEquipo() {
    f().equipo_id.innerHTML = `<option value="">Selecciona…</option>${equipos[f().ambito.value].map((e) => `<option value="${e.id}">${esc(e.nombre)}</option>`).join('')}`;
    return plantilla();
  }
  async function solicitudes() {
    const lista = await api('/api/ojeador/solicitudes');
    $('solicitudes').innerHTML = lista.map((s) => `<div class="item"><strong>${esc(s.equipo)}</strong>${s.ambito === 'sim' ? ' (simulado)' : ''} · <span class="t">${ESTADO[s.estado]}</span>
      <div>${s.jugadores.map((j) => esc(j.nombre)).join(', ')} · ${esc(s.motivo)} · fecha propuesta ${esc(s.fecha_propuesta)}</div>
      <details class="ayuda" style="margin-top:4px"><summary>Historial</summary><ul>${s.historial.map((h) => `<li>${fecha(h.fecha)} — ${ESTADO[h.estado]} (${esc(h.actor)})${h.nota ? `: ${esc(h.nota)}` : ''}</li>`).join('')}</ul></details></div>`).join('') || '<div class="vacio">Aún no hay solicitudes</div>';
  }

  let listo = false;
  function preparar() {
    if (listo) return;
    listo = true;
    f().ambito.addEventListener('change', opcionesEquipo);
    f().equipo_id.addEventListener('change', plantilla);
    f().fecha.min = new Date().toLocaleDateString('en-CA');
    Formularios.enviar(f(), () => '/api/ojeador/solicitudes',
      () => ({ ambito: f().ambito.value, equipo_id: f().equipo_id.value, jugadores: [...$('solJugadores').querySelectorAll('input:checked')].map((c) => Number(c.value)), motivo: f().motivo.value, fecha: f().fecha.value, mensaje: f().mensaje.value }),
      async (d) => { f().reset(); await opcionesEquipo(); f().querySelector('.mensaje').textContent = d.mensaje; f().querySelector('.mensaje').classList.add('ok'); await solicitudes(); });
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      try {
        if (b.dataset.informe) await informe([b.dataset.informe]);
        else if (b.dataset.alVer) await window.verSimulado(b.dataset.alVer);
        else if (b.id === 'alVistas') { await enviar('/api/ojeador/alertas/vistas'); await alertas(); }
        else if (b.id === 'compararReal') {
          const ids = [...new Set([...document.querySelectorAll('[data-comparar-real]:checked')].map((c) => c.dataset.compararReal))];
          if (ids.length !== 2) { $('errBuscar').textContent = 'Marca exactamente dos jugadores para compararlos.'; return; }
          await informe(ids);
        }
      } catch { /* el error ya se muestra junto a la sección */ }
    });
  }

  window.observaciones = observaciones;
  window.tablaReal = async (ids) => ficha(await Promise.all(ids.map((id) => api(`/api/ojeador/jugadores/${id}`))));
  window.cargarGestion = async () => {
    preparar();
    equipos = await api('/api/ojeador/solicitudes/equipos');
    await Promise.all([alertas(), solicitudes(), opcionesEquipo()]);
  };
})();
