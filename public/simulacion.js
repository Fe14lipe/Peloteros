// Panel del escenario SIMULADO dentro de /ojeador. Usa $, esc, api, J y POS definidos en la página.
(() => {
  const num = (v) => (v == null ? '<span class="sin">sin dato</span>' : String(v).replace('.', ','));
  const nivel = (c) => (c ? `${c.nivel} (${Math.round(c.valor * 100)} %)` : '<span class="sin">sin dato</span>');
  let datos = null;
  const elegidos = new Set(); // para comparar dos jugadores

  const boton = (j) => `<button class="${j.siguiendo ? 'linea' : ''}" data-sim-seguir="${j.id}" data-sigue="${j.siguiendo ? 1 : 0}">${j.siguiendo ? 'Dejar de seguir' : 'Seguir'}</button>`;

  function pintar() {
    const d = datos;
    $('simEstado').textContent = d.jornada ? `Jornada ${d.jornada} de ${d.total} · plantillas de la liga con actuaciones simuladas` : 'El escenario está en la jornada 0. La administración todavía no ha simulado ninguna jornada.';
    if (!d.jornada) { $('simCuerpo').innerHTML = ''; return; }
    const filtro = $('simFiltro').value;
    const lista = d.jugadores.filter((j) => (filtro === 'todos' ? true : filtro === 'sigo' ? j.siguiendo : j.coincide)).slice(0, 25);
    $('simCuerpo').innerHTML = `<h3>Jugadores (actuaciones simuladas)</h3>
      <table><thead><tr><th>Comparar</th><th>Jugador</th><th>Posición</th><th>Edad</th><th>Min.</th><th>Índice</th><th></th></tr></thead><tbody>
      ${lista.map((j) => `<tr><td><input type="checkbox" data-sim-comparar="${j.id}" aria-label="Comparar a ${esc(j.nombre)}" ${elegidos.has(j.id) ? 'checked' : ''}></td>
        <td><button class="enlace" data-sim-ver="${j.id}">${esc(j.nombre)}</button><br><span class="nota">${esc(j.equipo)}</span></td>
        <td>${esc(POS[j.posicion] || j.posicion)}</td><td>${num(j.edad)}</td><td>${j.estadisticas.minutos}</td>
        <td>${j.indice == null ? '<span class="sin">Sin índice</span>' : num(j.indice)}${j.estado === 'provisional' ? ' <span class="nota">provisional</span>' : ''}</td><td>${boton(j)}</td></tr>`).join('') || '<tr><td colspan="7" class="sin">Nada que mostrar con este filtro.</td></tr>'}
      </tbody></table>
      ${[['maxima', 'Máxima'], ['primera', 'Primera']].filter(([k]) => d.clasificaciones?.[k]?.length).map(([k, t]) => `<details><summary>Clasificación simulada · ${t}</summary><table><thead><tr><th>Equipo</th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>DG</th><th>Pts</th></tr></thead><tbody>
      ${d.clasificaciones[k].map((x) => `<tr><td>${esc(x.equipo)}</td><td>${x.pj}</td><td>${x.g}</td><td>${x.e}</td><td>${x.p}</td><td>${x.dg}</td><td>${x.pts}</td></tr>`).join('')}</tbody></table></details>`).join('')}`;
  }

  async function cargar() {
    datos = await api('/api/ojeador/simulacion', undefined, $('simError'));
    window.seguidosSim?.(datos.jugadores.filter((j) => j.siguiendo));
    pintar();
  }

  const filas = (js, etiqueta, valor) => `<tr><th scope="row">${etiqueta}</th>${js.map((j) => `<td>${valor(j)}</td>`).join('')}</tr>`;
  const tablaComparar = (js) => `<table><thead><tr><th></th>${js.map((j) => `<th>${esc(j.nombre)}</th>`).join('')}</tr></thead><tbody>
    ${filas(js, 'Posición', (j) => esc(POS[j.posicion] || j.posicion))}${filas(js, 'Edad', (j) => num(j.edad))}${filas(js, 'Minutos', (j) => j.estadisticas.minutos)}
    ${filas(js, 'Goles / asistencias', (j) => `${j.estadisticas.goles} / ${j.estadisticas.asistencias}`)}${filas(js, 'Rendimiento', (j) => num(j.rendimiento))}
    ${filas(js, 'Índice de promesa', (j) => num(j.indice))}${filas(js, 'Potencial estimado', (j) => (j.potencial ? `${num(j.potencial.minimo)} a ${num(j.potencial.maximo)}` : '<span class="sin">sin dato</span>'))}
    ${filas(js, 'Confianza en los datos', (j) => nivel(j.confianza))}</tbody></table>`;

  function abrir(titulo, html) {
    $('simDetalle').innerHTML = `<h3 tabindex="-1">${titulo}</h3>${html}<p><button class="linea" data-sim-cerrar>Cerrar</button></p>`;
    $('simDetalle').hidden = false;
    $('simDetalle').querySelector('h3').focus();
  }

  async function ver(id) {
    const j = await api(`/api/ojeador/simulacion/jugadores/${id}`, undefined, $('simError'));
    abrir(`${esc(j.nombre)} <span class="nota">${esc(j.equipo)} · temporada simulada</span>`, `${tablaComparar([j])}
      <div id="obsSim"></div>
      ${j.componentes.length ? `<p class="nota">Componentes: ${j.componentes.map((c) => `${c.componente} ${num(c.valor)} (peso ${Math.round(c.peso_efectivo * 100)} %)`).join(' · ')}</p>` : ''}
      <ul class="nota">${[j.motivo_estado, ...j.limitaciones].filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <h3>Evolución por jornada</h3><table><thead><tr><th>Jornada</th><th>Min.</th><th>Goles</th><th>Asist.</th><th>Rendimiento</th><th>Índice</th></tr></thead><tbody>
      ${j.evolucion.map((h) => `<tr><td>${h.jornada}</td><td>${h.minutos}</td><td>${h.goles}</td><td>${h.asistencias}</td><td>${num(h.rendimiento)}</td><td>${num(h.indice)}</td></tr>`).join('')}</tbody></table>`);
    window.observaciones($('obsSim'), 'sim', id);
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.simVer) await ver(b.dataset.simVer);
      else if (b.dataset.simSeguir) {
        await api(`/api/ojeador/simulacion/seguimiento/${b.dataset.simSeguir}`, { method: b.dataset.sigue === '1' ? 'DELETE' : 'POST', headers: J, body: '{}' }, $('simError'));
        await cargar();
      } else if (b.hasAttribute('data-sim-cerrar')) $('simDetalle').hidden = true;
      else if (b.id === 'simComparar') {
        if (elegidos.size !== 2) { $('simError').textContent = 'Marca exactamente dos jugadores para compararlos.'; return; }
        $('simError').textContent = '';
        abrir('Comparación de jugadores', tablaComparar(datos.jugadores.filter((j) => elegidos.has(j.id))));
      }
    } catch { /* el mensaje ya se muestra en #simError */ }
  });
  document.addEventListener('change', (e) => {
    const c = e.target.dataset?.simComparar;
    if (c) { if (e.target.checked) elegidos.add(Number(c)); else elegidos.delete(Number(c)); }
    if (e.target.id === 'simFiltro') pintar();
  });

  window.cargarSimulacion = cargar;
  window.verSimulado = async (id) => { location.hash = 'descubrir/sim'; await ver(id); $('simDetalle').scrollIntoView(); };
  window.tablaSim = async (ids) => tablaComparar(await Promise.all(ids.map((id) => api(`/api/ojeador/simulacion/jugadores/${id}`))));
})();
