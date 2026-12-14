// Panel de administración: una sección a la vez (#resumen, #equipos, #equipo/ID, #jugadores/ID, #canchas, #partidos, #temporadas, #ojeadores, #solicitudes, #auditoria).
// Todo se valida y se autoriza en el servidor; aquí solo se pinta lo que devuelve la API.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fecha = (f) => (f ? new Date(f).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const POS = { POR: 'Arquero', DEF: 'Defensa', MED: 'Mediocampista', DEL: 'Delantero' };
  const GRUPO = { DFC: 'DEF', LD: 'DEF', LI: 'DEF', MCD: 'MED', MC: 'MED', MCO: 'MED', ED: 'DEL', EI: 'DEL', DC: 'DEL' };
  const posicion = (p) => esc(POS[GRUPO[p] ?? p] ?? p ?? '—');

  async function api(url, cuerpo, metodo = 'POST') {
    const res = await fetch(url, cuerpo && { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('Sesión cerrada'); }
    const d = res.status === 204 ? {} : await res.json();
    if (!res.ok) throw new Error(d.error || 'No se pudo completar');
    return d;
  }
  const aviso = (t, ok = false) => { $('mensaje').textContent = t; $('mensaje').style.color = ok ? 'var(--exito)' : ''; if (t) window.scrollTo(0, 0); };

  const iniciales = (n) => esc(String(n).split(/\s+/).filter((p) => /^[A-Za-zÁÉÍÓÚÑ]/.test(p)).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?');
  const escudo = (nombre, logo, t = '') => (logo ? `<img class="escudo ${t}" src="${esc(logo)}" alt="" loading="lazy">` : `<span class="escudo ${t}" aria-hidden="true">${iniciales(nombre)}</span>`);
  const vacio = (t) => `<p class="vacio">${t}</p>`;
  const kpi = (valor, titulo, extra = '') => `<div class="kpi"><span>${titulo}</span><b class="${/^[\d/º.,—-]+$/.test(String(valor)) ? '' : 'txt'}">${valor}</b>${extra ? `<small>${extra}</small>` : ''}</div>`;
  const caja = (titulo, html, extra = '') => `<section class="caja">${titulo ? `<h2>${titulo}${extra}</h2>` : ''}${html}</section>`;
  const cabecera = (titulo, botones = '', volver = null) => `<div class="cab">${volver ? `<a class="btn btn-2" href="#${volver[0]}">← ${esc(volver[1])}</a>` : ''}<h1>${titulo}</h1>${botones}</div>`;
  function tabla(cols, filas, vacia = 'Sin registros.') {
    if (!filas.length) return vacio(vacia);
    return `<div class="tabla"><table><thead><tr>${cols.map(([t, n]) => `<th${n ? ' class="n"' : ''}>${t}</th>`).join('')}</tr></thead><tbody>${
      filas.map((f) => `<tr>${f.map((v, i) => `<td${cols[i][1] ? ' class="n"' : ''}>${v ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  // --- Diálogo de formulario reutilizable: campos → objeto; devuelve lo que responda `enviar` ---
  function formulario(titulo, campos, enviar, textoBoton = 'Guardar') {
    const f = $('formDialogo');
    f.innerHTML = `<h2>${esc(titulo)}</h2><p class="mensaje" role="alert"></p>${campos.map((c) => {
      if (c.tipo === 'nota') return `<p class="nota">${c.html}</p>`;
      const attrs = `name="${c.nombre}" ${c.requerido ? 'required' : ''} ${c.max ? `maxlength="${c.max}"` : ''}`;
      const control = c.opciones ? `<select ${attrs}>${c.opciones.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(c.valor ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
        : `<input ${attrs} type="${c.tipo ?? 'text'}" value="${esc(c.valor ?? '')}" ${c.ayuda ? `placeholder="${esc(c.ayuda)}"` : ''}>`;
      return `<label class="campo">${esc(c.etiqueta)}${control}</label>`;
    }).join('')}<div class="acciones-form"><button class="btn btn-2" type="button" value="cancelar">Cancelar</button><button class="btn" type="submit">${esc(textoBoton)}</button></div>`;
    f.querySelector('[value="cancelar"]').onclick = () => $('dialogo').close();
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const b = f.querySelector('[type="submit"]'); b.disabled = true;
      try { await enviar(Object.fromEntries(new FormData(f))); $('dialogo').close(); pintar(); }
      catch (e) { f.querySelector('.mensaje').textContent = e.message; }
      b.disabled = false;
    };
    $('dialogo').showModal();
    f.querySelector('input, select')?.focus();
  }
  // Acciones en botones con data-accion: se registran por vista y se resuelven aquí
  let acciones = {};
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-accion]');
    if (!b || !acciones[b.dataset.accion]) return;
    ev.preventDefault();
    b.disabled = true;
    try { await acciones[b.dataset.accion](b.dataset.id, b); } catch (e) { aviso(e.message); }
    b.disabled = false;
  });

  // --- Datos compartidos ---
  const equiposCache = { lista: null };
  const equipos = async () => (equiposCache.lista ??= await api('/api/admin/datos/equipos'));
  const refrescarEquipos = () => { equiposCache.lista = null; };
  // Equipos agrupados por categoría: Máxima y Primera nunca se mezclan en la misma rejilla
  const CATEGORIAS = [['maxima', 'Máxima'], ['primera', 'Primera']];
  const tarjetaEq = (e, ruta) => `<a class="tarjeta-eq${e.archivado ? ' archivado' : ''}" href="#${ruta}/${e.id}" data-nombre="${esc(e.nombre.toLowerCase())}">${escudo(e.nombre, e.logo)}<span><strong>${esc(e.nombre)}</strong><small>${e.activos} jugadores${e.archivado ? ' · archivado' : ''}</small></span></a>`;
  const filtroEquipos = (lista, ruta) => `<input class="buscar" id="buscar" type="search" placeholder="Buscar equipo" aria-label="Buscar equipo">`
    + CATEGORIAS.map(([k, t]) => [t, lista.filter((e) => (e.categoria ?? 'maxima') === k)]).filter(([, l]) => l.length)
      .map(([t, l]) => `<h3 class="grupo-cat">${t} <span class="nota">· ${l.filter((e) => !e.archivado).length} equipos</span></h3><div class="rejilla" data-rejilla style="margin-top:8px">${l.map((e) => tarjetaEq(e, ruta)).join('')}</div>`).join('');
  const activarBuscador = () => {
    const b = $('buscar'); if (!b) return;
    b.oninput = () => { const t = b.value.trim().toLowerCase(); document.querySelectorAll('[data-rejilla] > [data-nombre], #filas > tr[data-nombre]').forEach((x) => { x.hidden = t && !x.dataset.nombre.includes(t); }); };
  };
  const formEquipo = (e) => formulario(e ? `Editar ${e.nombre}` : 'Agregar equipo', [
    { nombre: 'nombre', etiqueta: 'Nombre', valor: e?.nombre, requerido: true, max: 80 },
    { nombre: 'sigla', etiqueta: 'Sigla (2 a 4 letras)', valor: e?.sigla, requerido: true, max: 4 },
    ...(e ? [] : [{ nombre: 'categoria', etiqueta: 'Categoría', valor: 'maxima', opciones: CATEGORIAS }, { nombre: 'fundado', etiqueta: 'Fecha de fundación (opcional)', tipo: 'date' }]),
  ], async (d) => { await api(e ? `/api/admin/datos/equipos/${e.id}` : '/api/admin/datos/equipos', d, e ? 'PUT' : 'POST'); refrescarEquipos(); aviso(e ? 'Equipo guardado.' : 'Equipo agregado.', true); });

  // --- Gráficos sencillos en SVG (sin librerías) ---
  function graficoPuntos(evol) {
    if (!evol.length) return vacio('Todavía no hay partidos jugados en esta competición.');
    const W = 640, H = 200, m = { l: 34, r: 12, t: 12, b: 28 }, max = Math.max(3, ...evol.map((e) => e.puntos));
    const x = (i) => m.l + (evol.length === 1 ? (W - m.l - m.r) / 2 : (i * (W - m.l - m.r)) / (evol.length - 1));
    const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    const color = { G: 'var(--acento)', E: 'var(--info)', P: 'var(--error)' };
    const marcas = [0, Math.round(max / 2), max];
    const cada = Math.ceil(evol.length / 10);
    return `<div class="grafico"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Puntos acumulados por jornada: ${evol.map((e) => `${e.etiqueta} ${e.puntos}`).join(', ')}">
      ${marcas.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--borde)" stroke-dasharray="3 4"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
      <polyline fill="none" stroke="var(--acento)" stroke-width="2.5" points="${evol.map((e, i) => `${x(i)},${y(e.puntos)}`).join(' ')}"/>
      ${evol.map((e, i) => `<circle cx="${x(i)}" cy="${y(e.puntos)}" r="4.5" fill="${color[e.resultado]}" stroke="var(--fondo)" stroke-width="1.5"><title>${esc(e.etiqueta)}${e.fecha ? ` · ${esc(e.fecha)}` : ''}: ${e.resultado === 'G' ? 'ganó' : e.resultado === 'E' ? 'empató' : 'perdió'} · ${e.puntos} pts</title></circle>`).join('')}
      ${evol.map((e, i) => (i % cada === 0 || i === evol.length - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(e.etiqueta)}</text>` : '')).join('')}
    </svg><div class="leyenda"><span><i style="background:var(--acento)"></i>Ganado</span><span><i style="background:var(--info)"></i>Empatado</span><span><i style="background:var(--error)"></i>Perdido</span><span>Línea: puntos acumulados</span></div></div>`;
  }
  function graficoMeses(meses) {
    if (!meses.length) return vacio('Aún no hay visitas registradas. Se cuentan desde que se activó el registro: aperturas de la página del equipo y de sus partidos en el portal, y clics en “Ver transmisión”.');
    const W = 640, H = 190, m = { l: 30, r: 10, t: 18, b: 26 }, total = (x) => x.equipo + x.partidos + x.transmisiones;
    const max = Math.max(1, ...meses.map(total)), ancho = (W - m.l - m.r) / meses.length;
    const y = (v) => (v / max) * (H - m.t - m.b);
    const capas = [['equipo', 'var(--acento)'], ['partidos', 'var(--info)'], ['transmisiones', 'var(--aviso)']];
    const nombreMes = (k) => new Date(`${k}-01T12:00`).toLocaleDateString('es-EC', { month: 'short', year: '2-digit' });
    return `<div class="grafico"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visitas por mes: ${meses.map((x) => `${nombreMes(x.mes)} ${total(x)}`).join(', ')}">
      <line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="var(--borde)"/>
      ${meses.map((x, i) => { let base = H - m.b; const bw = Math.min(ancho * 0.64, 56), bx = m.l + i * ancho + (ancho - bw) / 2;
        return capas.map(([k, c]) => { const h = y(x[k]); base -= h; return h ? `<rect x="${bx}" y="${base}" width="${bw}" height="${h}" fill="${c}" rx="2"><title>${nombreMes(x.mes)}: ${x[k]} ${k === 'equipo' ? 'visitas a la página del equipo' : k === 'partidos' ? 'visitas a páginas de sus partidos' : 'clics en Ver transmisión'}</title></rect>` : ''; }).join('')
          + `<text x="${bx + bw / 2}" y="${base - 4}" text-anchor="middle">${total(x)}</text><text x="${bx + bw / 2}" y="${H - 8}" text-anchor="middle">${nombreMes(x.mes)}</text>`; }).join('')}
    </svg><div class="leyenda"><span><i style="background:var(--acento)"></i>Página del equipo</span><span><i style="background:var(--info)"></i>Páginas de sus partidos</span><span><i style="background:var(--aviso)"></i>Clics en “Ver transmisión”</span></div></div>`;
  }
  const marcador = (m) => (m ? `${m[0]} - ${m[1]}` : 'vs');
  const partidoMini = (p) => (p ? `<div class="partido-mini">${escudo(p.local.nombre ?? p.local, p.local.logo ?? p.local_logo, 'p')}<span>${esc(p.local.nombre ?? p.local)}</span><span class="marcador">${marcador(p.marcador)}</span>${escudo(p.visita.nombre ?? p.visita, p.visita.logo ?? p.visita_logo, 'p')}<span>${esc(p.visita.nombre ?? p.visita)}</span></div><p class="nota">${esc(p.pie)}</p>` : '');
  // Normaliza un partido real del API al formato de partidoMini
  const real = (p) => p && ({ local: { nombre: p.local, logo: p.local_logo }, visita: { nombre: p.visita, logo: p.visita_logo }, marcador: p.goles_local != null ? [p.goles_local, p.goles_visita] : null,
    pie: [`${p.etapa} · Fecha ${p.numero}`, p.fecha, p.hora, p.cancha].filter(Boolean).join(' · ') });

  // ===================== Vistas =====================
  const VISTAS = {
    async resumen() {
      const [d, eq] = await Promise.all([api('/api/admin/tablero'), equipos()]);
      const s = d.simulacion, sol = d.solicitudes, abiertas = ['registrada', 'en_gestion', 'visita_coordinada', 'observacion_realizada'].reduce((n, k) => n + (sol[k] ?? 0), 0);
      const acc = (h, ico, t, n) => `<a class="acceso" href="${h}"><span class="ico" aria-hidden="true">${ico}</span>${n != null ? `<b>${n}</b>` : ''}<span>${t}</span></a>`;
      return cabecera('Panel de administración')
        + `<div class="kpis">${kpi(`${d.real.jugados}/${d.real.partidos}`, 'Liga real', 'partidos con resultado')}${kpi(`${s.jornada}/${s.total}`, `Simulación ${s.anio}`, s.lider ? `Máxima: ${esc(s.lider.equipo)}${s.lider_primera ? ` · Primera: ${esc(s.lider_primera.equipo)}` : ''}` : 'Sin partidos')}${kpi(d.ojeadores.sin_verificar ?? 0, 'Ojeadores por revisar')}${kpi(abiertas, 'Solicitudes abiertas')}${kpi(d.actividad.errores, 'Errores (24 h)')}</div>`
        + `<div class="accesos">${acc('#equipos', '🛡', 'Equipos', eq.filter((e) => !e.archivado).length)}${acc('#jugadores', '👟', 'Jugadores', d.real.jugadores)}${acc('#canchas', '📍', 'Canchas')}${acc('#partidos', '▶', 'Partidos y enlaces')}${acc('#temporadas', '🏆', 'Temporadas')}${acc('/admin/calendario', '📅', 'Calendario y simulación')}${acc('#ojeadores', '🔍', 'Ojeadores')}${acc('#solicitudes', '✉', 'Solicitudes', abiertas)}${acc('#auditoria', '🧾', 'Auditoría')}${acc('/admin/gestion', '⚙', 'Control de simulación y cantera')}</div>`;
    },

    async equipos() {
      const lista = await equipos();
      acciones = { nuevoEquipo: () => formEquipo(null) };
      return cabecera('Equipos', '<button class="btn" data-accion="nuevoEquipo">+ Agregar equipo</button>') + filtroEquipos(lista, 'equipo');
    },

    async equipo(id, modo = 'real') {
      const d = await api(`/api/admin/equipos/${id}/tablero?modo=${modo === 'sim' ? 'sim' : 'real'}`), e = d.equipo, sim = d.modo === 'sim';
      const lista = await equipos(), eq = lista.find((x) => x.id === e.id);
      acciones = {
        editar: () => formEquipo(eq),
        archivar: async () => {
          if (!e.archivado && !confirm(`¿Archivar ${e.nombre}?\n\nDeja de aparecer en el portal y no participa en las próximas temporadas simuladas. Se conservan sus jugadores, partidos, posiciones, temporadas y copas. Se puede reactivar.`)) return;
          await api(`/api/admin/datos/equipos/${e.id}/archivo`, { archivado: !e.archivado }); refrescarEquipos(); aviso(e.archivado ? 'Equipo reactivado.' : 'Equipo archivado.', true); pintar();
        },
        modo: (m) => { location.hash = `equipo/${e.id}${m === 'sim' ? '/sim' : ''}`; },
      };
      const r = d.resumen, copas = d.copas.simuladas;
      const cab = `<a class="btn btn-2" href="#equipos" style="margin-bottom:10px">← Todos los equipos</a>
        <div class="cabecera-eq">${escudo(e.nombre, e.logo, 'g')}<div class="datos"><h1>${esc(e.nombre)}</h1><p class="nota">${esc(e.sigla)}${e.fundado ? ` · fundado en ${esc(e.fundado)}` : ''}${e.archivado ? ' · <span class="etiqueta no">Archivado</span>' : ''}</p>
          <div class="modo" role="group" aria-label="Competición"><button data-accion="modo" data-id="real" aria-pressed="${!sim}">Liga real</button><button data-accion="modo" data-id="sim" aria-pressed="${sim}">Simulación</button></div></div>
          <div class="botones"><button class="btn btn-2" data-accion="editar">Editar equipo</button><a class="btn btn-2" href="#jugadores/${e.id}">Plantilla</a><button class="btn ${e.archivado ? 'btn-2' : 'btn-peligro'}" data-accion="archivar">${e.archivado ? 'Reactivar' : 'Archivar'}</button></div></div>
        <p class="nota">${sim ? '<span class="etiqueta sim" title="Simulado" aria-label="Simulado">S</span> ' : '<span class="etiqueta ok">Datos oficiales importados</span> '}${esc(d.etiqueta)}</p>`;
      if (sim && !d.participa) return cab + vacio('Este equipo no participa en la temporada simulada actual.') + bloquesComunes(d);
      const kpis = `<div class="kpis">${kpi(d.activos, 'Jugadores', sim ? 'en la temporada simulada' : 'activos')}${kpi(r ? `${r.posicion}º` : '—', 'Posición', r ? `de ${r.de} · ${r.pts} pts` : 'Sin tabla')}${kpi(r ? r.pj : 0, 'Partidos', r ? `${r.g} G · ${r.e} E · ${r.p} P` : '')}${kpi(copas.length, 'Copas simuladas', copas.length ? copas.map((c) => c.anio).join(', ') : 'Ninguna todavía')}</div>`;
      const partidos = `<div class="dos">${caja('Último partido', d.ultimo ? partidoMini(sim ? { ...d.ultimo, pie: `Jornada ${d.ultimo.jornada} · ${d.ultimo.fecha}` } : real(d.ultimo)) : vacio('Sin partidos jugados.'))}
        ${caja('Próximo partido', d.proximo ? partidoMini(sim ? { ...d.proximo, pie: `Jornada ${d.proximo.jornada} · ${d.proximo.fecha}` } : real(d.proximo)) : vacio(sim ? 'La temporada simulada terminó.' : 'No hay un próximo partido publicado.'), ` <a class="nota" href="${sim ? '/admin/calendario' : '#partidos'}">· ${sim ? 'calendario' : 'todos'}</a>`)}</div>`;
      const evol = caja(`Evolución por jornada ${sim ? '<span class="etiqueta sim" title="Simulado" aria-label="Simulado">S</span>' : ''}`, graficoPuntos(d.evolucion));
      const top = (l) => l.slice(0, 10);
      const jug = sim
        ? tabla([['Jugador'], ['Pos.'], ['PJ', 1], ['Min.', 1], ['Goles', 1], ['Asist.', 1], ['TA', 1], ['TR', 1]], top(d.jugadores).map((j) => [`${esc(j.nombre)}${j.cantera ? ` <span class="etiqueta sim" title="Cantera ficticia">${'★'.repeat(j.cantera)}</span>` : ''}`, posicion(j.posicion), j.pj, j.minutos, j.goles, j.asistencias, j.amarillas, j.rojas]), 'Sin jugadores en la temporada simulada.')
        : tabla([['Jugador'], ['Pos.'], ['Fichas', 1], ['Goles', 1], ['TA', 1], ['TR', 1]], top(d.jugadores.filter((j) => !j.archivado)).map((j) => [esc(j.nombre), posicion(j.posicion), j.fichas, j.goles, j.amarillas, j.rojas]), 'Sin jugadores activos.')
          + '<p class="nota">Fichas = partidos en los que la liga registró su ficha. La liga no publica minutos ni asistencias.</p>';
      return cab + kpis + partidos + evol + caja(`Estadísticas de jugadores ${sim ? '<span class="etiqueta sim" title="Simulado" aria-label="Simulado">S</span>' : ''}`, `${jug}<p class="pie-caja"><a href="#jugadores/${e.id}">Plantilla completa (${d.activos}) →</a></p>`, ' <span class="nota">· los 10 primeros</span>') + bloquesComunes(d);
    },

    async jugadores(id) {
      if (!id) {
        return cabecera('Jugadores', '', null) + '<p class="nota">Elige un equipo para ver y gestionar su plantilla.</p>' + filtroEquipos(await equipos(), 'jugadores');
      }
      const [lista, jugadores] = await Promise.all([equipos(), api(`/api/admin/datos/equipos/${id}/jugadores`)]);
      const e = lista.find((x) => x.id === Number(id));
      if (!e) throw new Error('El equipo no existe');
      const opcionesEquipo = lista.filter((x) => !x.archivado || x.id === e.id).map((x) => [x.id, x.nombre]);
      const formJugador = (j) => formulario(j ? `Editar a ${j.nombre}` : `Agregar jugador a ${e.nombre}`, [
        { nombre: 'nombre', etiqueta: 'Nombre', valor: j?.nombre, requerido: true, max: 80 },
        { nombre: 'posicion', etiqueta: 'Posición', valor: GRUPO[j?.posicion] ?? j?.posicion ?? 'MED', opciones: Object.entries(POS) },
        { nombre: 'equipo_id', etiqueta: j ? 'Equipo (cámbialo para transferirlo)' : 'Equipo', valor: j?.equipo_id ?? e.id, opciones: opcionesEquipo },
        { tipo: 'nota', html: 'Edad (opcional). Déjala vacía si no se conoce: el jugador aparecerá con «Edad desconocida».' },
        { nombre: 'fecha_nacimiento', etiqueta: 'Fecha de nacimiento (edad exacta)', tipo: 'date', valor: j?.fecha_nacimiento },
        { nombre: 'edad', etiqueta: 'O edad conocida (estimada)', tipo: 'number', valor: j?.edad },
        { nombre: 'edad_fecha_ref', etiqueta: 'Fecha en que tenía esa edad', tipo: 'date', valor: j?.edad_fecha_ref },
      ], async (d) => {
        if (j && String(j.equipo_id) !== d.equipo_id && !confirm(`¿Pasar a ${j.nombre} a otro equipo?\n\nSus partidos de la liga real quedan con su equipo anterior: su perfil dejará de sumarlos. Las temporadas simuladas ya creadas no cambian.`)) throw new Error('Cambio de equipo cancelado');
        await api(j ? `/api/admin/datos/jugadores/${j.id}` : '/api/admin/datos/jugadores', d, j ? 'PUT' : 'POST');
        refrescarEquipos(); aviso(j ? 'Jugador guardado.' : 'Jugador agregado.', true);
      });
      const porId = new Map(jugadores.map((j) => [String(j.id), j]));
      acciones = {
        nuevo: () => formJugador(null),
        editar: (jid) => formJugador(porId.get(jid)),
        archivar: async (jid) => {
          const j = porId.get(jid);
          if (!j.archivado && !confirm(`¿Archivar a ${j.nombre}?\n\nSale de la plantilla visible, de las búsquedas y de las próximas temporadas simuladas. Se conservan sus partidos, estadísticas, seguimientos y procesos. Se puede reactivar.`)) return;
          await api(`/api/admin/datos/jugadores/${j.id}/archivo`, { archivado: !j.archivado }); refrescarEquipos(); pintar();
        },
      };
      const filas = jugadores.map((j) => `<tr data-nombre="${esc(j.nombre.toLowerCase())}"><td>${esc(j.nombre)}</td><td>${posicion(j.posicion)}</td><td>${j.origen === 'importado' ? 'Importado de la liga' : 'Agregado a mano'}</td><td>${j.archivado ? '<span class="etiqueta no">Archivado</span>' : '<span class="etiqueta ok">Activo</span>'}</td>
        <td><button class="btn btn-2" data-accion="editar" data-id="${j.id}">Editar</button> <button class="btn ${j.archivado ? 'btn-2' : 'btn-peligro'}" data-accion="archivar" data-id="${j.id}">${j.archivado ? 'Reactivar' : 'Archivar'}</button></td></tr>`).join('');
      return `<div class="cab"><a class="btn btn-2" href="#jugadores">← Equipos</a>${escudo(e.nombre, e.logo)}<h1>${esc(e.nombre)}</h1><a class="btn btn-2" href="#equipo/${e.id}">Dashboard</a><button class="btn" data-accion="nuevo">+ Agregar jugador</button></div>
        <p class="nota">${e.activos} activos${e.archivados ? ` · ${e.archivados} archivados` : ''}</p>
        <input class="buscar" id="buscar" type="search" placeholder="Buscar jugador" aria-label="Buscar jugador">
        ${jugadores.length ? `<div class="tabla" style="margin-top:12px"><table><thead><tr><th>Jugador</th><th>Posición</th><th>Origen</th><th>Estado</th><th></th></tr></thead><tbody id="filas">${filas}</tbody></table></div>` : vacio('Este equipo no tiene jugadores.')}`;
    },

    async canchas() {
      const lista = await api('/api/admin/canchas'), porId = new Map(lista.map((c) => [String(c.id), c]));
      const formCancha = (c) => formulario(c ? `Editar ${c.nombre}` : 'Agregar cancha', [
        { nombre: 'nombre', etiqueta: 'Nombre (el que usa la liga en su calendario)', valor: c?.nombre, requerido: true, max: 40 },
        { nombre: 'descripcion', etiqueta: 'Descripción o dirección (opcional)', valor: c?.descripcion, max: 120 },
        { nombre: 'ubicacion_url', etiqueta: 'Enlace de ubicación (opcional)', tipo: 'url', valor: c?.ubicacion_url, ayuda: 'https://maps.app.goo.gl/…' },
        { tipo: 'nota', html: 'Se admiten enlaces https de Google Maps, OpenStreetMap, Waze o Apple Maps. Sin enlace, el portal muestra “Ubicación no disponible”.' },
      ], (d) => api(c ? `/api/admin/canchas/${c.id}` : '/api/admin/canchas', d, c ? 'PUT' : 'POST').then(() => aviso('Cancha guardada.', true)));
      acciones = {
        nueva: () => formCancha(null),
        editar: (id) => formCancha(porId.get(id)),
        archivar: async (id) => {
          const c = porId.get(id);
          if (!c.archivada && !confirm(`¿Archivar ${c.nombre}?\n\nEl portal dejará de mostrar su ubicación. Sus ${c.partidos} partidos conservan el nombre de la cancha. Se puede reactivar.`)) return;
          await api(`/api/admin/canchas/${c.id}/archivo`, { archivada: !c.archivada }); pintar();
        },
      };
      return cabecera('Canchas', '<button class="btn" data-accion="nueva">+ Agregar cancha</button>')
        + caja('', tabla([['Cancha'], ['Descripción'], ['Ubicación'], ['Partidos', 1], ['Estado'], ['']], lista.map((c) => [esc(c.nombre), esc(c.descripcion ?? '—'),
          c.ubicacion_url ? `<a href="${esc(c.ubicacion_url)}" target="_blank" rel="noopener noreferrer">Ver ubicación</a>` : '<span class="nota">Ubicación no disponible</span>', `${c.partidos} reales${c.simulados ? `<br><span class="nota">${c.simulados} simulados (${c.temporada_sim})</span>` : ''}`,
          c.archivada ? '<span class="etiqueta no">Archivada</span>' : '<span class="etiqueta ok">Activa</span>',
          `<button class="btn btn-2" data-accion="editar" data-id="${c.id}">Editar</button> <button class="btn ${c.archivada ? 'btn-2' : 'btn-peligro'}" data-accion="archivar" data-id="${c.id}">${c.archivada ? 'Reactivar' : 'Archivar'}</button>`]), 'No hay canchas registradas.'));
    },

    async partidos(equipoId) {
      const [lista, eq, canchas] = await Promise.all([api(`/api/admin/partidos${equipoId ? `?equipo=${equipoId}` : ''}`), equipos(), api('/api/admin/canchas')]);
      const porId = new Map(lista.map((p) => [String(p.id), p]));
      acciones = {
        enlace: (id) => { const p = porId.get(id); formulario(`Transmisión: ${p.local} vs ${p.visita}`, [
          { nombre: 'url', etiqueta: 'Enlace de YouTube o Facebook', tipo: 'url', valor: p.enlace, requerido: true, ayuda: 'https://www.youtube.com/watch?v=…' },
          { tipo: 'nota', html: 'Se valida en el servidor. El portal mostrará “Ver transmisión” y abrirá este enlace; no se comprueba si está en vivo.' },
        ], (d) => api(`/api/admin/partidos/${p.id}/enlace`, d, 'PUT').then(() => aviso('Enlace guardado.', true))); },
        cancha: (id) => { const p = porId.get(id); formulario(`Cancha: ${p.local} vs ${p.visita}`, [
          { nombre: 'cancha_id', etiqueta: 'Cancha', valor: p.cancha_id ?? '', opciones: [['', p.cancha_liga ? `Según la liga: ${p.cancha_liga}` : 'Sin cancha (la liga no la publicó)'],
            ...canchas.filter((c) => !c.archivada).map((c) => [c.id, `${c.nombre}${c.ubicacion_url ? '' : ' · sin ubicación'}`])] },
          { tipo: 'nota', html: 'El portal y el panel del ojeador muestran esta cancha y su botón “Ver ubicación”. Las canchas se crean y editan en la sección Canchas.' },
        ], (d) => api(`/api/admin/partidos/${p.id}/cancha`, { cancha_id: d.cancha_id || null }, 'PUT').then(() => aviso('Cancha asignada.', true))); },
        activar: async (id) => {
          const p = porId.get(id);
          if (p.enlace_activo && !confirm('¿Desactivar este enlace?\n\nEl portal mostrará “Transmisión no disponible”. El enlace y sus clics se conservan y se puede reactivar.')) return;
          await api(`/api/admin/partidos/${p.id}/enlace/activo`, { activo: !p.enlace_activo }); pintar();
        },
      };
      const sel = `<select id="fEquipo" aria-label="Filtrar por equipo" style="max-width:280px"><option value="">Todos los equipos</option>${eq.map((e) => `<option value="${e.id}" ${String(e.id) === String(equipoId ?? '') ? 'selected' : ''}>${esc(e.nombre)}</option>`).join('')}</select>`;
      return cabecera('Partidos y enlaces', sel)
        + '<p class="nota">Partidos de la liga real. “Visitas” = aperturas de la página del partido en el portal; “Clics” = pulsaciones en “Ver transmisión” (no significa que se haya visto el video).</p>'
        + caja('', tabla([['Partido'], ['Fecha'], ['Cancha'], ['Transmisión'], ['Visitas', 1], ['Clics', 1], ['']], lista.map((p) => [
          `<span class="partido-mini">${escudo(p.local, p.local_logo, 'p')}${esc(p.local)} <span class="marcador">${p.goles_local != null ? `${p.goles_local}-${p.goles_visita}` : 'vs'}</span> ${escudo(p.visita, p.visita_logo, 'p')}${esc(p.visita)}</span>`,
          `${esc(p.fecha ?? 'Sin fecha')}<br><small class="nota">${esc(p.etapa)} · F${p.numero}</small>`,
          `${esc(p.cancha ?? 'Sin cancha')}${p.cancha_id ? ' <span class="etiqueta ok">elegida</span>' : ''}<br><small class="nota">${p.ubicacion_url ? 'con ubicación' : 'Ubicación no disponible'}</small> <button class="btn btn-2" data-accion="cancha" data-id="${p.id}">Cambiar</button>`,
          p.enlace ? `<span class="etiqueta ${p.enlace_activo ? 'ok' : 'no'}">${p.plataforma === 'youtube' ? 'YouTube' : 'Facebook'}${p.enlace_activo ? '' : ' · inactivo'}</span>` : '<span class="nota">Transmisión no disponible</span>',
          p.visitas, p.clics,
          `<button class="btn btn-2" data-accion="enlace" data-id="${p.id}">${p.enlace ? 'Cambiar enlace' : '+ Enlace'}</button>${p.enlace ? ` <button class="btn ${p.enlace_activo ? 'btn-peligro' : 'btn-2'}" data-accion="activar" data-id="${p.id}">${p.enlace_activo ? 'Desactivar' : 'Activar'}</button>` : ''}`]), 'No hay partidos importados.').replace('<table>', '<table class="ancha">'));
    },

    async temporadas() {
      const [sim, d] = await Promise.all([api('/api/admin/simulacion/temporadas'), api('/api/admin/tablero')]);
      acciones = {};
      return cabecera('Temporadas', '<a class="btn" href="/admin/calendario">Calendario y simulación</a>')
        + caja('Liga real <span class="etiqueta ok">Oficial</span>', tabla([['Temporada'], ['Partidos'], ['Campeón'], ['']], [[`2026 · Máxima (Segunda Etapa en juego)`, `${d.real.jugados} de ${d.real.partidos} con resultado`, '<span class="nota">Sin campeón registrado</span>', '<a href="#partidos">Partidos</a>']]))
        + caja('Temporadas simuladas <span class="etiqueta sim" title="Simulado" aria-label="Simulado">S</span>', tabla([['Año'], ['Estado'], ['Jornadas', 1], ['Campeón'], ['Mejor joven promesa'], ['']], sim.map((t) => [
          `${t.anio} <small class="nota">(T${t.temporada})</small>`, t.en_curso ? `En curso · jornada ${t.jugadas}` : `Cerrada ${t.cerrada_en ? new Date(t.cerrada_en).toLocaleDateString('es-EC') : ''}`, t.jornadas,
          t.campeon ? `🏆 ${esc(t.campeon)}` : '—', esc(t.promesa ?? '—'), t.con_detalle ? `<a href="/admin/calendario?temporada=${t.temporada}">Ver</a>` : '']), 'Aún no hay temporadas simuladas.'))
        + '<p class="nota">Cada temporada simulada cerrada suma una copa simulada a su campeón (se ve en el dashboard del equipo). No son títulos oficiales.</p>';
    },

    async ojeadores() {
      const lista = await api('/api/admin/ojeadores');
      const EST = { sin_verificar: ['Por revisar', ''], verificado: ['Verificado', 'ok'], rechazado: ['Rechazado', 'no'], suspendido: ['Suspendido', 'no'] };
      const decidir = (decision, pregunta) => async (id) => {
        const o = lista.find((x) => String(x.id) === id);
        if (pregunta && !confirm(pregunta.replace('{n}', o.nombre))) return;
        await api(`/api/admin/ojeadores/${id}/verificar`, { decision }); aviso(`${o.nombre}: ${EST[decision][0].toLowerCase()}.`, true); pintar();
      };
      acciones = { verificar: decidir('verificado'), rechazar: decidir('rechazado', '¿Rechazar a {n}? No podrá usar las herramientas de scouting.'), suspender: decidir('suspendido', '¿Suspender a {n}? Perderá el acceso a las herramientas hasta que lo verifiques de nuevo. Sus datos se conservan.') };
      return cabecera('Ojeadores', '<a class="btn btn-2" href="/admin/cuentas">Ver fichas completas</a>')
        + caja('', tabla([['Ojeador'], ['Club'], ['Correo'], ['Estado'], ['']], lista.map((o) => [`${esc(o.nombre)}${o.es_demo ? ' <span class="etiqueta sim">Demo</span>' : ''}`, esc(o.club ?? '—'),
          `${esc(o.email)}${o.email_verificado ? '' : ' <span class="etiqueta no">correo sin confirmar</span>'}`, `<span class="etiqueta ${EST[o.verificacion]?.[1] ?? ''}">${EST[o.verificacion]?.[0] ?? esc(o.verificacion)}</span>`,
          [o.verificacion !== 'verificado' && `<button class="btn" data-accion="verificar" data-id="${o.id}">Verificar</button>`,
            o.verificacion === 'sin_verificar' && `<button class="btn btn-peligro" data-accion="rechazar" data-id="${o.id}">Rechazar</button>`,
            o.verificacion === 'verificado' && `<button class="btn btn-peligro" data-accion="suspender" data-id="${o.id}">Suspender</button>`].filter(Boolean).join(' ')]), 'No hay ojeadores registrados.'));
    },

    async solicitudes() {
      const lista = await api('/api/admin/solicitudes');
      const ORDEN = ['registrada', 'en_gestion', 'visita_coordinada', 'observacion_realizada', 'cerrada'];
      const NOMBRE = { registrada: 'Registrada', en_gestion: 'En gestión', visita_coordinada: 'Visita coordinada', observacion_realizada: 'Observación realizada', cerrada: 'Cerrada' };
      acciones = {
        pasar: async (dato) => {
          const [id, estado] = dato.split(':');
          if (estado === 'cerrada' && !confirm('¿Cerrar esta solicitud? Queda en el historial y el ojeador recibe la novedad.')) return;
          await api(`/api/admin/solicitudes/${id}/estado`, { estado, nota: $(`nota${id}`)?.value ?? '' }); pintar();
        },
      };
      const abiertas = lista.filter((s) => s.estado !== 'cerrada');
      const pinta = (s) => {
        const sig = ORDEN[ORDEN.indexOf(s.estado) + 1];
        return `<article class="item"><strong>#${s.id} · ${esc(s.equipo)}${s.ambito === 'sim' ? ' <span class="etiqueta sim" title="Simulado" aria-label="Simulado">S</span>' : ''} · <span class="etiqueta">${NOMBRE[s.estado]}</span></strong>
          <span>Ojeador: ${esc(s.ojeador)} · Jugadores: ${esc(s.jugadores.map((j) => j.nombre).join(', '))}</span>
          <span class="nota">Motivo: ${esc(s.motivo)} · fecha propuesta ${esc(s.fecha_propuesta)}${s.mensaje ? ` · “${esc(s.mensaje)}”` : ''}</span>
          <span class="nota">${s.representantes ? `Representante registrado: ${esc(s.representantes)} (la gestión con el equipo se hace fuera de la plataforma)` : 'Sin canal configurado con el equipo: la solicitud está registrada para gestión administrativa. No se ha enviado ningún mensaje.'}</span>
          ${s.estado === 'cerrada' ? '' : `<div class="botones"><input id="nota${s.id}" maxlength="300" placeholder="Nota del paso (opcional)" aria-label="Nota del paso">${sig && sig !== 'cerrada' ? `<button class="btn" data-accion="pasar" data-id="${s.id}:${sig}">Pasar a: ${NOMBRE[sig]}</button>` : ''}<button class="btn btn-2" data-accion="pasar" data-id="${s.id}:cerrada">Cerrar</button></div>`}</article>`;
      };
      return cabecera('Solicitudes de observación', '<a class="btn btn-2" href="/admin/gestion#representantes">Representantes</a>')
        + caja(`Abiertas (${abiertas.length})`, abiertas.length ? abiertas.map(pinta).join('') : vacio('No hay solicitudes abiertas.'))
        + (lista.length > abiertas.length ? caja('Cerradas', lista.filter((s) => s.estado === 'cerrada').map(pinta).join('')) : '');
    },

    async auditoria() {
      const lista = await api('/api/admin/auditoria?limite=150');
      acciones = {};
      const nombre = (a) => a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
      return cabecera('Auditoría') + '<p class="nota">Últimas 150 acciones registradas en el servidor.</p>'
        + caja('', tabla([['Cuándo'], ['Quién'], ['Qué'], ['Sobre']], lista.map((a) => [fecha(a.creado_en), esc(a.email ?? 'Sin cuenta asociada'),
          a.accion === 'error_servidor' ? `<span class="etiqueta no">Error</span> ${esc(a.detalle ? `${a.detalle.metodo} ${a.detalle.ruta}` : '')}` : esc(nombre(a.accion)),
          a.entidad ? `${esc(a.entidad)} #${esc(a.entidad_id ?? '')}` : '']), 'Sin acciones registradas.'));
    },
  };

  // Bloques que no dependen de la competición: actividad en la plataforma, comentarios y copas
  function bloquesComunes(d) {
    const top = d.actividad.top;
    return `<div class="dos">${caja('Visitas por mes <span class="etiqueta">Plataforma</span>', graficoMeses(d.actividad.meses))}
      ${caja('Partidos más visitados', top.length ? tabla([['Partido'], ['Visitas', 1], ['Clics', 1]], top.map((p) => [`${esc(p.local)} ${p.goles_local != null ? `${p.goles_local}-${p.goles_visita}` : 'vs'} ${esc(p.visita)}<br><small class="nota">${esc(p.fecha ?? '')}</small>`, p.visitas, p.clics]))
        + '<p class="nota">Clic = alguien pulsó “Ver transmisión”; no indica que haya visto el video.</p>' : vacio('Todavía no hay visitas a sus partidos.'))}</div>
      <div class="dos">${caja('Copas', `<div class="copas">${d.copas.simuladas.map((c) => `<span class="etiqueta sim">🏆 ${c.anio} · S</span>`).join('') || '<span class="nota">Ninguna copa simulada todavía.</span>'}</div><p class="nota" style="margin-top:8px">Títulos oficiales: sin registros (la liga no publica un historial de campeones).</p>`)}
      ${caja('Comentarios del público', vacio('El portal aún no permite comentarios sobre equipos o partidos, así que no hay comentarios que mostrar.'))}</div>`;
  }

  // ===================== Navegación =====================
  const MENU = [['resumen', '⌂', 'Inicio'], ['equipos', '🛡', 'Equipos'], ['jugadores', '👟', 'Jugadores'], ['canchas', '📍', 'Canchas'], ['partidos', '▶', 'Partidos y enlaces'],
    ['temporadas', '🏆', 'Temporadas'], ['ojeadores', '🔍', 'Ojeadores'], ['solicitudes', '✉', 'Solicitudes'], ['auditoria', '🧾', 'Auditoría']];
  const leer = () => { const [v = 'resumen', ...args] = location.hash.slice(1).split('/'); return { v: VISTAS[v] ? v : 'resumen', args }; };
  let turno = 0;
  async function pintar() {
    const { v, args } = leer(), mio = ++turno, activa = v === 'equipo' ? 'equipos' : v;
    $('menu').innerHTML = MENU.map(([k, ico, t]) => `<a href="#${k}" ${k === activa ? 'aria-current="page"' : ''}><span class="ico" aria-hidden="true">${ico}</span>${t}</a>`).join('')
      + '<hr><a href="/admin/calendario"><span class="ico" aria-hidden="true">📅</span>Calendario</a><a href="/admin/gestion"><span class="ico" aria-hidden="true">⚙</span>Control de simulación</a>';
    try {
      const html = await VISTAS[v](...args);
      if (mio !== turno) return;
      $('vista').innerHTML = html;
      document.title = `${MENU.find(([k]) => k === activa)?.[2] ?? 'Panel'} · Administración · Peloteros`;
      activarBuscador();
    } catch (e) {
      if (mio !== turno) return;
      $('vista').innerHTML = vacio(esc(e.message));
    }
  }
  document.addEventListener('change', (ev) => { if (ev.target.id === 'fEquipo') location.hash = ev.target.value ? `partidos/${ev.target.value}` : 'partidos'; });
  window.addEventListener('hashchange', () => { aviso(''); window.scrollTo(0, 0); pintar(); });
  // En vivo: otra pestaña de administración cambió datos → se vuelve a consultar sin cerrar formularios abiertos
  const vivo = new EventSource('/api/eventos');
  vivo.addEventListener('torneo', () => { refrescarEquipos(); if (!$('dialogo').open) pintar(); });
  $('salir').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/admin/login'; }); // la sesión del portal sigue abierta
  pintar();
})();
