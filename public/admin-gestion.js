// Gestión del administrador: solicitudes de observación, representantes, simulación, parámetros y auditoría.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tipo, texto = '', clase = '') => Object.assign(document.createElement(tipo), { textContent: texto, className: clase });
  const ESTADOS = ['registrada', 'en_gestion', 'visita_coordinada', 'observacion_realizada', 'cerrada'];
  const NOMBRE = { registrada: 'Solicitud registrada', en_gestion: 'En gestión', visita_coordinada: 'Visita coordinada', observacion_realizada: 'Observación realizada', cerrada: 'Seguimiento cerrado' };
  const fecha = (f) => new Date(f).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });
  let jornada = 0;

  async function api(url, cuerpo, metodo = 'POST') {
    const res = await fetch(url, cuerpo && { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('401'); }
    const d = await res.json();
    $('mensaje').textContent = res.ok ? '' : d.error;
    if (!res.ok) { window.scrollTo(0, 0); throw new Error(d.error); }
    return d;
  }
  const boton = (texto, clase, accion) => {
    const b = el('button', texto, `btn ${clase}`);
    b.addEventListener('click', async () => { b.disabled = true; try { await accion(); await cargar(); } catch { b.disabled = false; } });
    return b;
  };
  function item(titulo, lineas, controles) {
    const d = el('article', '', 'item');
    d.append(el('strong', titulo), ...lineas.filter(Boolean).map((t) => el('div', t)));
    const acc = el('div', '', 'botones'); acc.append(...controles); d.append(acc);
    return d;
  }

  function pintarSolicitud(s) {
    const nota = el('input'); nota.placeholder = 'Nota del paso (opcional)'; nota.maxLength = 300; nota.setAttribute('aria-label', 'Nota del paso');
    const pasar = (estado) => () => api(`/api/admin/solicitudes/${s.id}/estado`, { estado, nota: nota.value });
    const siguiente = ESTADOS[ESTADOS.indexOf(s.estado) + 1];
    return item(`#${s.id} · ${s.equipo}${s.ambito === 'sim' ? ' (simulado)' : ''} · ${NOMBRE[s.estado]}`, [
      `Ojeador: ${s.ojeador} · ${s.email}`,
      `Jugadores: ${s.jugadores.map((j) => j.nombre).join(', ')}`,
      `Motivo: ${s.motivo} · fecha propuesta ${s.fecha_propuesta}`,
      s.mensaje && `Mensaje: ${s.mensaje}`,
      `Representante: ${s.representantes ?? 'ninguno registrado (agrégalo abajo)'}`,
      ...s.historial.map((h) => `${fecha(h.fecha)} — ${NOMBRE[h.estado]} (${h.actor})${h.nota ? `: ${h.nota}` : ''}`),
    ], s.estado === 'cerrada' ? [] : [nota,
      ...(siguiente && siguiente !== 'cerrada' ? [boton(`Pasar a: ${NOMBRE[siguiente]}`, '', pasar(siguiente))] : []),
      boton('Cerrar seguimiento', 'btn-2', pasar('cerrada'))]);
  }

  async function cargar() {
    const [sol, rep, sim, aud] = await Promise.all([api('/api/admin/solicitudes'), api('/api/admin/representantes'), api('/api/admin/simulacion'), api('/api/admin/auditoria')]);
    $('solicitudes').replaceChildren(...(sol.length ? sol.map(pintarSolicitud) : [el('p', 'No hay solicitudes.', 'nota')]));

    const select = $('fRep').equipo_id;
    if (!select.options.length) select.append(new Option('Selecciona…', ''), ...rep.equipos.map((e) => new Option(e.nombre, e.id)));
    $('representantes').replaceChildren(...(rep.representantes.length ? rep.representantes.map((r) => item(`${r.equipo} · ${r.nombre}`,
      [`${r.cargo}${r.contacto ? ` · ${r.contacto}` : ' · sin canal registrado'}${r.activo ? '' : ' · inactivo'}`],
      [boton(r.activo ? 'Desactivar' : 'Activar', 'btn-2', () => api(`/api/admin/representantes/${r.id}/activo`, { activo: !r.activo }))])) : [el('p', 'No hay representantes registrados.', 'nota')]));

    jornada = sim.jornada;
    $('jornada').textContent = sim.total ? `Jornada ${sim.jornada} de ${sim.total} · ${sim.equipos} equipos de Máxima con sus plantillas. Los resultados son generados.` : 'La temporada simulada aún no empieza.';
    $('avanzar').disabled = $('completa').disabled = sim.total !== null && sim.jornada >= sim.total;
    for (const [k, v] of Object.entries(sim.parametros)) if ($('fParam')[k]) $('fParam')[k].value = v;

    const t = el('table');
    t.innerHTML = '<thead><tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>Sobre</th><th>Detalle</th></tr></thead>';
    const cuerpo = t.createTBody();
    for (const a of aud) {
      const fila = cuerpo.insertRow();
      for (const v of [fecha(a.creado_en), a.email ?? 'Administrador', a.accion, a.entidad ? `${a.entidad} ${a.entidad_id ?? ''}` : '',
        a.accion === 'error_servidor' && a.detalle ? `${a.detalle.metodo} ${a.detalle.ruta}: ${a.detalle.mensaje}` : '']) fila.insertCell().textContent = v;
    }
    $('auditoria').replaceChildren(t);
  }

  const datos = (form) => Object.fromEntries(new FormData(form));
  $('fRep').addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/api/admin/representantes', datos(e.target)); e.target.reset(); await cargar(); } catch { /* mensaje arriba */ } });
  $('fParam').addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/api/admin/parametros', datos(e.target)); $('simAviso').textContent = 'Parámetros guardados. Se aplican desde la próxima revisión de alertas.'; await cargar(); } catch { /* mensaje arriba */ } });
  const simular = (completa) => async () => {
    const botones = [$('avanzar'), $('completa'), $('reiniciar')];
    botones.forEach((b) => { b.disabled = true; });
    $('simAviso').textContent = completa ? 'Simulando el resto de la temporada… los resultados se publican al confirmarse.' : `Simulando la jornada ${jornada + 1}… los resultados se publican al confirmarse.`;
    try { const r = await api('/api/admin/simulacion/avanzar', { desde: jornada, completa }); $('simAviso').textContent = `Confirmado: simulado hasta la jornada ${r.jornada} de ${r.total}. Alertas nuevas: ${r.alertas}. Novedades entregadas: ${r.novedades}. El portal ya lo muestra.`; }
    catch { $('simAviso').textContent = ''; }
    $('reiniciar').disabled = false;
    await cargar();
  };
  $('avanzar').addEventListener('click', simular(false));
  $('completa').addEventListener('click', simular(true));
  $('prueba').addEventListener('click', async () => {
    try { const r = await api('/api/admin/novedades/prueba', {}); $('simAviso').textContent = `Evento de prueba publicado para ${r.destinatarios} ojeadores.`; } catch { /* mensaje arriba */ }
  });
  $('reiniciar').addEventListener('click', async () => {
    if (!confirm('¿Empezar una temporada nueva desde la jornada 1? Se descartan los resultados de la temporada en curso y sus alertas (las temporadas ya cerradas se conservan), se usa otra semilla y se toma la plantilla actual de cada equipo. Los datos de la liga real no cambian.')) return;
    try { await api('/api/admin/simulacion/reiniciar', { confirmar: true }); $('simAviso').textContent = 'Nueva temporada simulada creada (jornada 0).'; await cargar(); } catch { /* mensaje arriba */ }
  });

  // --- Equipos y plantillas de Máxima ---
  const POS = { POR: 'Arquero', DEF: 'Defensa', MED: 'Mediocampista', DEL: 'Delantero' };
  const GRUPO = { DFC: 'DEF', LD: 'DEF', LI: 'DEF', MCD: 'MED', MC: 'MED', MCO: 'MED', ED: 'DEL', EI: 'DEL', DC: 'DEL' }; // posiciones detalladas antiguas
  const fJ = $('fJugador'), fE = $('fEquipo');
  let equipos = [];
  function editarJugador(j) {
    fJ.id.value = j?.id ?? '';
    fJ.nombre.value = j?.nombre ?? '';
    fJ.posicion.value = GRUPO[j?.posicion] ?? j?.posicion ?? 'MED';
    fJ.equipo_id.value = j?.equipo_id ?? $('dEquipo').value;
    $('fJugadorTitulo').textContent = j ? `Editar a ${j.nombre}` : 'Agregar jugador';
    $('cancelarJugador').hidden = !j;
    if (j) fJ.nombre.focus();
  }
  async function cargarDatos() {
    equipos = await api('/api/admin/datos/equipos');
    const actual = $('dEquipo').value || equipos[0]?.id;
    const opciones = () => equipos.map((e) => new Option(`${e.nombre} (${e.activos} activos${e.archivados ? `, ${e.archivados} archivados` : ''})`, e.id));
    $('dEquipo').replaceChildren(...opciones());
    fJ.equipo_id.replaceChildren(...equipos.map((e) => new Option(e.nombre, e.id)));
    $('dEquipo').value = actual;
    await cargarPlantilla();
  }
  async function cargarPlantilla() {
    const id = $('dEquipo').value, e = equipos.find((x) => String(x.id) === id);
    if (!e) return;
    fE.nombre.value = e.nombre; fE.sigla.value = e.sigla;
    if (!fJ.id.value) fJ.equipo_id.value = id;
    const jugadores = await api(`/api/admin/datos/equipos/${id}/jugadores`);
    const t = el('table');
    t.innerHTML = '<thead><tr><th>Jugador</th><th>Posición</th><th>Origen</th><th>Estado</th><th></th></tr></thead>';
    const cuerpo = t.createTBody();
    for (const j of jugadores) {
      const fila = cuerpo.insertRow();
      for (const v of [j.nombre, POS[GRUPO[j.posicion] ?? j.posicion], j.origen === 'importado' ? 'Importado de la liga' : 'Agregado a mano', j.archivado ? 'Archivado' : 'Activo']) fila.insertCell().textContent = v;
      const acc = fila.insertCell();
      const editar = el('button', 'Editar', 'btn btn-2'); editar.type = 'button'; editar.addEventListener('click', () => editarJugador(j));
      const archivar = el('button', j.archivado ? 'Reactivar' : 'Archivar', `btn ${j.archivado ? 'btn-2' : 'btn-peligro'}`); archivar.type = 'button';
      archivar.addEventListener('click', async () => {
        if (!j.archivado && !confirm(`¿Archivar a ${j.nombre}?\n\nSaldrá de la plantilla visible en el portal, de las búsquedas y de las próximas temporadas simuladas. Se conservan sus partidos, estadísticas, seguimientos, procesos y novedades, y se puede reactivar.`)) return;
        try { await api(`/api/admin/datos/jugadores/${j.id}/archivo`, { archivado: !j.archivado }); await cargarDatos(); await cargar(); } catch { /* mensaje arriba */ }
      });
      acc.append(editar, ' ', archivar);
    }
    $('plantilla').replaceChildren(jugadores.length ? t : el('p', 'Este equipo no tiene jugadores.', 'nota'));
  }
  $('dEquipo').addEventListener('change', () => { editarJugador(null); cargarPlantilla(); });
  $('cancelarJugador').addEventListener('click', () => editarJugador(null));
  fE.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await api(`/api/admin/datos/equipos/${$('dEquipo').value}`, datos(fE), 'PUT'); $('mensaje').textContent = ''; await cargarDatos(); await cargar(); } catch { /* mensaje arriba */ }
  });
  fJ.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = datos(fJ), previo = d.id && (await api(`/api/admin/datos/equipos/${$('dEquipo').value}/jugadores`)).find((j) => String(j.id) === d.id);
    if (previo && String(previo.equipo_id) !== d.equipo_id && !confirm(`¿Pasar a ${previo.nombre} a otro equipo?\n\nSus partidos de la liga real quedan con su equipo anterior: su perfil dejará de sumarlos. Las temporadas simuladas ya creadas no cambian; la nueva plantilla se usa desde la próxima temporada simulada.`)) return;
    try {
      await api(d.id ? `/api/admin/datos/jugadores/${d.id}` : '/api/admin/datos/jugadores', d, d.id ? 'PUT' : 'POST');
      editarJugador(null); await cargarDatos(); await cargar();
    } catch { /* mensaje arriba */ }
  });

  $('salirAdmin').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/admin/login'; }); // la del portal sigue abierta
  cargar();
  cargarDatos();
})();
