// Portal público. Dos competiciones que nunca se mezclan: la liga REAL (datos importados) y la temporada SIMULADA, que usa los
// mismos equipos y jugadores (mismos ids) con resultados generados. Y dos categorías, Máxima y Primera, que se ven por separado.
// Rutas: #[sim/][maxima|primera/]seccion, #equipo/ID, #jugador/ID. La categoría se conserva al navegar si la ruta no la nombra.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const dato = (v) => (v == null ? '<span class="nota">Sin dato</span>' : esc(v)); // lo ausente nunca se muestra como cero
  const cache = new Map();
  const api = (url) => cache.get(url) ?? cache.set(url, fetch(url).then(async (r) => {
    const d = await r.json();
    if (!r.ok) { cache.delete(url); throw new Error(d.error); }
    return d;
  })).get(url);

  const SECCIONES = { inicio: 'Inicio', equipos: 'Equipos', posiciones: 'Posiciones', proxima: 'Próxima fecha', goleadores: 'Goleadores',
    resultados: 'Resultados', fixture: 'Fixture', sancionados: 'Sancionados', estadisticas: 'Estadísticas' };

  // --- Piezas ---
  const iniciales = (n) => esc(String(n).split(/\s+/).map((p) => p[0]).join('').slice(0, 3).toUpperCase());
  // Sin logo asignado: marcador neutral, nunca el escudo de otro
  const escudo = (nombre, logo, tam = '') => (logo
    ? `<span class="escudo ${tam}"><img src="${esc(logo)}" alt="${esc(nombre)}"></span>`
    : `<span class="escudo neutro ${tam}" role="img" aria-label="${esc(nombre)} (sin escudo)">${iniciales(nombre)}</span>`);
  const equipoLink = (ruta, nombre, logo) => `<a class="con-escudo" href="#${ruta}">${escudo(nombre, logo)}<span>${esc(nombre)}</span></a>`;
  const caja = (titulo, cuerpo) => `<section class="caja">${titulo ? `<h2>${titulo}</h2>` : ''}${cuerpo}</section>`;
  const vacio = (texto, extra = '') => `<div class="vacio"><p>${texto}</p>${extra}</div>`;
  // columnas: [titulo, clase]
  const tabla = (columnas, filas) => (filas.length
    ? `<div class="tabla"><table><thead><tr>${columnas.map(([c, k = '']) => `<th class="${k}">${c}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr>${f.map((v, i) => `<td class="${columnas[i][1] ?? ''}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : vacio('Todavía no hay datos.'));
  const esTexto = (v) => /\p{L}{4,}/u.test(String(v).replace(/<[^>]*>/g, ''));
  const cifras = (lista) => `<div class="cifras">${lista.map(([v, t]) => `<div class="cifra"><b${esTexto(v) ? ' class="txt"' : ''}>${v}</b><span>${t}</span></div>`).join('')}</div>`;
  const N = 'num', O = 'num oculta-movil';
  // Cantera FICTICIA del modo carrera: se marca siempre para no confundirla con jugadores reales
  const estrellas = (n) => `<span class="estrellas" aria-label="${n} de 5 estrellas">${'★'.repeat(n)}<span class="vacias">${'☆'.repeat(5 - n)}</span></span>`;
  const marcaCantera = (j) => (j.cantera ? ` <span class="cantera" title="Juvenil ficticio de la cantera simulada">Cantera F ${estrellas(j.cantera.estrellas)}</span>` : '');
  const posiciones = (filas) => tabla([['#'], ['Equipo'], ['PJ', N], ['G', O], ['E', O], ['P', O], ['GF', O], ['GC', O], ['DG', N], ['Pts', N]],
    filas.map((t, i) => [i + 1, equipoLink(t.ruta, t.nombre, t.logo), t.pj, t.g, t.e, t.p, t.gf, t.gc, t.dg, `<strong>${t.pts}</strong>`]));
  const resumenPosiciones = (filas, ruta) => `${tabla([['#'], ['Equipo'], ['Pts', N]], filas.slice(0, 5).map((t, i) => [i + 1, equipoLink(t.ruta, t.nombre, t.logo), t.pts]))}<p class="pie-caja"><a href="#${ruta}">Ver tabla completa →</a></p>`;
  const lideres = (lista, unidad) => (lista.length
    ? `<div class="rejilla">${lista.map((g, i) => {
      const t = g.ruta ? 'a' : 'div';
      return `<${t} class="lider" ${g.ruta ? `href="#${g.ruta}"` : ''}><span class="puesto">${i + 1}</span>${escudo(g.equipo, g.logo)}<span><strong>${esc(g.nombre)}</strong><br><span class="nota">${esc(g.equipo)}</span></span><span class="num">${g.valor}<small>${unidad}</small></span></${t}>`;
    }).join('')}</div>`
    : vacio('Todavía no hay datos.'));

  const CAT = { maxima: 'Máxima', primera: 'Primera' };
  let cat = 'maxima';
  // Fin de semana de una jornada (su fecha es el domingo) y día de un partido
  const fmt = (f, o) => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-EC', { timeZone: 'UTC', ...o });
  const dia = (f) => (f ? fmt(f, { weekday: 'short', day: 'numeric', month: 'short' }) : '');
  const finde = (f) => { const s = new Date(`${f}T12:00:00Z`); s.setUTCDate(s.getUTCDate() - 1); return `${dia(s.toISOString().slice(0, 10))} y ${dia(f)}`; };

  // --- Datos normalizados de cada fuente (solo la categoría pedida) ---
  async function real(c = cat) {
    const todo = await api('/api/publico/torneo');
    const de = (l) => l.filter((x) => x.categoria === c);
    const t = { ...todo, equipos: de(todo.equipos), posiciones: de(todo.posiciones), goleadores: de(todo.goleadores), partidos: de(todo.partidos), totales: de(todo.totales) };
    const partidos = t.partidos.map((p) => {
      const jugado = p.goles_local != null;
      const cuando = [p.fecha, p.hora, p.cancha].filter(Boolean).join(' · ');
      return { ...p, marcador: jugado ? [p.goles_local, p.goles_visita] : null, href: `partido/${p.id}`,
        pie: esc(jugado ? `${p.fecha ?? ''} · ver ficha` : `${cuando || 'Sin fecha asignada'} · ver detalles`) };
    });
    const jugados = partidos.filter((p) => p.marcador);
    // Próxima fecha: la primera con partidos sin jugar y con día asignado
    const pendientes = partidos.filter((p) => !p.marcador && p.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.hora).localeCompare(String(b.hora)));
    const proxima = pendientes.filter((p) => p.etapa === pendientes[0]?.etapa && p.numero === pendientes[0]?.numero);
    // Resultados: Segunda Etapa primero y, dentro de cada etapa, la fecha más reciente arriba
    const recientes = [...jugados].sort((a, b) => b.etapa.localeCompare(a.etapa) || b.numero - a.numero);
    const ultimos = recientes.filter((p) => p.etapa === recientes[0]?.etapa && p.numero === recientes[0]?.numero);
    const lider = (campo) => t.totales.filter((j) => j[campo]).sort((a, b) => b[campo] - a[campo] || a.nombre.localeCompare(b.nombre))
      .slice(0, 12).map((j) => ({ ...j, valor: j[campo], ruta: j.jugador_id ? `jugador/${j.jugador_id}` : null }));
    return {
      equipos: t.equipos, etapa: t.etapa, canal: t.canal, partidos, jugados, proxima, recientes, ultimos, lider,
      tabla: t.posiciones.map((p) => ({ ...p, g: p.pg, e: p.pe, p: p.pp, ruta: `equipo/${p.equipo_id}` })),
      goleadores: t.goleadores.map((g) => ({ ...g, valor: g.goles, ruta: g.jugador_id ? `jugador/${g.jugador_id}` : null })),
    };
  }
  // División de ESTA temporada simulada (con ascensos y descensos puede no ser la categoría real del equipo). El playoff se ve en las dos.
  async function sim(c = cat) {
    const todo = await api('/api/publico/simulacion');
    const estadisticas = todo.estadisticas.filter((j) => j.division === c);
    const lider = (campo) => estadisticas.filter((j) => j[campo]).sort((a, b) => b[campo] - a[campo] || a.nombre.localeCompare(b.nombre))
      .slice(0, 12).map((j) => ({ ...j, valor: j[campo], ruta: `sim/jugador/${j.id}` }));
    const calendario = todo.calendario.map((j) => ({ ...j, partidos: j.partidos.filter((p) => p.division === c || p.division === 'playoff') })).filter((j) => j.partidos.length);
    return { ...todo, todos: todo.equipos, todas: todo.estadisticas, equipos: todo.equipos.filter((e) => e.division === c), estadisticas, calendario,
      sancionados: todo.sancionados.filter((j) => j.division === c), lider, goleadores: lider('goles'),
      tabla: (todo.clasificaciones?.[c] ?? []).map((t) => ({ ...t, nombre: t.equipo, ruta: `sim/equipo/${t.equipo_id}` })) };
  }
  // Playoff de ascenso: cruces (o "por definir") y quién sube y quién baja
  const playoff = (d) => {
    const series = d.playoff.length ? d.playoff.map((s) => `<div class="serie"><span class="con-escudo">${esc(s.primera_nombre)}</span><b>${s.global[0]} - ${s.global[1]}${s.penales ? ` <small>(pen. ${s.penales[0]}-${s.penales[1]})</small>` : ''}</b><span class="con-escudo">${esc(s.maxima_nombre)}</span>
        <small>${s.asciende ? `Sube ${esc(s.primera_nombre)} · baja ${esc(s.maxima_nombre)}` : `${esc(s.maxima_nombre)} se mantiene en Máxima`}</small></div>`).join('')
      : '<p class="nota">Al terminar las dos ligas: 1.º de Primera vs 12.º de Máxima, 2.º vs 11.º y 3.º vs 10.º, a ida y vuelta (empate: penales). Quien gana la serie juega la próxima temporada en Máxima.</p>';
    return caja('Playoff de ascenso y descenso', `<div class="series">${series}</div>`);
  };
  const marcadorDe = (p) => (p.marcador ? `${p.marcador[0]} - ${p.marcador[1]}` : 'vs');
  // Canal de la radio: es el canal, no la transmisión de un partido concreto
  const canal = (c) => (c ? `<p class="canal"><a class="btn btn-2" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">Ir al canal de YouTube</a><span class="nota">${esc(c.nombre)} · canal de la radio; no confirma la transmisión de un partido concreto.</span></p>` : '');
  const partido = (p) => {
    const lado = (nombre, logo) => `<span class="equipo">${escudo(nombre, logo, 'm')}<span>${esc(nombre)}</span></span>`;
    const cuerpo = `${lado(p.local, p.local_logo)}<span class="marcador">${marcadorDe(p)}</span>${lado(p.visita, p.visita_logo)}<small>${p.pie}</small>`;
    return p.href ? `<a class="partido" href="#${p.href}">${cuerpo}</a>` : `<div class="partido">${cuerpo}</div>`;
  };
  const grupos = (lista) => lista.map((g) => `<h3 class="fecha-titulo">${esc(g.titulo)}</h3><div class="rejilla">${g.partidos.map(partido).join('')}</div>`).join('');
  const jornadas = (lista) => grupos(lista.map((j) => ({ titulo: `${j.playoff ? `Playoff · ${j.partidos[0]?.ida ? 'ida' : 'vuelta'}` : `Jornada ${j.jornada}`} · ${finde(j.fecha)}`, partidos: j.partidos.map((p) => ({ ...p,
    href: p.marcador ? `sim/partido/${j.jornada}/${p.indice}` : null, pie: esc([dia(p.fecha), p.marcador ? 'Finalizado · ver ficha' : p.local_id == null ? 'Cruce por definir' : 'Por jugar', p.serie ? `Serie ${p.serie}` : '', p.cancha].filter(Boolean).join(' · ')) })) })));
  // Partidos reales agrupados por etapa y fecha, en el orden recibido
  const porFecha = (lista) => {
    const mapa = new Map();
    for (const p of lista) {
      const k = `${p.etapa} · Fecha ${p.numero}`;
      mapa.set(k, [...(mapa.get(k) ?? []), p]);
    }
    return grupos([...mapa].map(([titulo, partidos]) => ({ titulo, partidos })));
  };

  // --- Vistas: devuelven { titulo, html, padre? } ---
  const REAL = {
    async inicio() {
      const d = await real();
      return { titulo: `Torneo · ${CAT[cat]}`, html: canal(d.canal) + caja('', cifras([[d.equipos.length, 'Equipos'], [d.equipos.reduce((n, e) => n + e.jugadores, 0), 'Jugadores'], [d.tabla[0]?.pts ?? '—', 'Puntos del líder'], [d.goleadores[0]?.valor ?? '—', 'Goles del goleador']]))
        + (d.proxima.length ? caja('Próxima fecha', porFecha(d.proxima)) : '')
        + (d.ultimos.length ? caja('Últimos resultados', `${porFecha(d.ultimos)}<p class="pie-caja"><a href="#resultados">Ver todos →</a></p>`) : '')
        + `<div class="columnas">${caja('Posiciones', resumenPosiciones(d.tabla, 'posiciones'))}
          ${caja('Goleadores', `${tabla([['Jugador'], ['Goles', N]], d.goleadores.slice(0, 5).map((g) => [`<span class="con-escudo">${escudo(g.equipo, g.logo)}${g.ruta ? `<a href="#${g.ruta}">${esc(g.nombre)}</a>` : esc(g.nombre)}</span>`, g.valor]))}<p class="pie-caja"><a href="#goleadores">Ver goleadores →</a></p>`)}</div>` };
    },
    async equipos() {
      const d = await real();
      return { titulo: 'Equipos', html: caja('', `<div class="rejilla">${d.equipos.map((e) => `<a class="tarjeta-equipo" href="#equipo/${e.id}">${escudo(e.nombre, e.logo, 'm')}<span><strong>${esc(e.nombre)}</strong><small>${esc(e.sigla)} · ${e.jugadores} jugadores${e.fundado ? ` · desde ${esc(e.fundado)}` : ''}</small></span></a>`).join('')}</div>`) };
    },
    async equipo(id) {
      const e = await api(`/api/publico/equipos/${id}`), d = await real(e.categoria ?? cat); // la tabla de su categoría
      const i = d.tabla.findIndex((t) => t.equipo_id === e.id), t = d.tabla[i];
      return { titulo: e.nombre, padre: ['equipos', 'Equipos'], html:
        caja('', `<div class="tarjeta-equipo">${escudo(e.nombre, e.logo, 'g')}<span><strong>${esc(e.nombre)}</strong><small>${esc(e.sigla)} · ${CAT[e.categoria] ?? ''}${e.fundado ? ` · fundado en ${esc(e.fundado)}` : ''} · ${e.plantilla.length} jugadores</small></span></div>`)
        + (t ? caja(`Estadísticas del equipo <span class="nota">· ${esc(d.etapa)}</span>`, cifras([[`${i + 1}º`, 'Posición'], [t.pj, 'Jugados'], [t.g, 'Ganados'], [t.e, 'Empatados'], [t.p, 'Perdidos'], [t.gf, 'Goles a favor'], [t.gc, 'En contra'], [t.pts, 'Puntos']])) : '')
        + (d.proxima.some((p) => p.local_id === id || p.visita_id === id) ? caja('Próximo partido', porFecha(d.proxima.filter((p) => p.local_id === id || p.visita_id === id))) : '')
        + caja('Resultados del equipo', porFecha(d.recientes.filter((p) => p.local_id === id || p.visita_id === id)) || vacio('Todavía no hay resultados.'))
        + caja('Plantilla', tabla([['Jugador'], ['Posición'], ['Goles', N]], e.plantilla.map((j) => [`<a href="#jugador/${j.id}">${esc(j.nombre)}</a>${j.nombre_por_confirmar ? ' <span class="nota">(por confirmar)</span>' : ''}`, dato(j.posicion), dato(j.goles)]))) };
    },
    async jugador(id) {
      const j = await api(`/api/publico/jugadores/${id}`);
      return { titulo: j.nombre, padre: [`equipo/${j.equipo_id}`, j.equipo], html:
        caja('', `<a class="tarjeta-equipo" href="#equipo/${j.equipo_id}">${escudo(j.equipo, j.logo, 'g')}<span><strong>${esc(j.equipo)}</strong><small>Ver plantilla</small></span></a>`)
        + caja('Estadísticas públicas', `${cifras([[dato(j.posicion), 'Posición'], [dato(j.edad), 'Edad'],
          ...(j.fichas ? [[j.fichas.partidos, 'Partidos en ficha'], [j.fichas.goles, 'Goles'], [j.fichas.amarillas, 'Amarillas'], [j.fichas.rojas, 'Rojas']] : [[dato(j.goles), 'Goles']])])}
          <p class="nota pie-caja">Fuente: ${esc(j.origen)}${j.fichas ? ' y fichas de partido' : ''}. La liga no publica minutos ni asistencias.</p>`) };
    },
    async posiciones() { const d = await real(); return { titulo: `Tabla de posiciones · ${CAT[cat]}`, html: caja(esc(d.etapa), posiciones(d.tabla)) }; },
    async goleadores() { const d = await real(); return { titulo: 'Goleadores', html: caja('', lideres(d.goleadores, 'goles')) }; },
    async proxima() { const d = await real(); return { titulo: 'Próxima fecha', html: caja('', porFecha(d.proxima) || vacio('No hay una próxima fecha publicada.')) }; },
    async resultados() { const d = await real(); return { titulo: 'Resultados', html: caja('', porFecha(d.recientes) || vacio('Todavía no hay resultados.')) }; },
    async fixture() { const d = await real(); return { titulo: 'Fixture', html: caja('', porFecha(d.partidos) || vacio('Todavía no hay calendario.')) }; },
    // Las sanciones disciplinarias no se importan: sí las tarjetas de cada ficha
    async sancionados() {
      return { titulo: 'Sancionados', html: caja('', vacio('Las sanciones de la liga no se importan. Las tarjetas de cada partido están en Estadísticas.', '<p><a class="btn" href="#estadisticas">Ver tarjetas</a></p>')) };
    },
    async partido(id) {
      const [p, d] = await Promise.all([api(`/api/publico/liga/partidos/${id}`), real()]);
      const jugado = p.goles_local != null;
      const marcador = jugado ? [p.goles_local, p.goles_visita] : null;
      const plantilla = (nombre, logo, lista) => caja(`<span class="con-escudo">${escudo(nombre, logo)}<span>${esc(nombre)}</span></span>`,
        tabla([['Jugador'], ['Goles', N], ['TA', N], ['TR', N]], lista.map((j) => [j.jugador_id ? `<a href="#jugador/${j.jugador_id}">${esc(j.nombre)}</a>` : esc(j.nombre), j.goles || '', j.amarillas || '', j.rojas || ''])));
      return { titulo: `${p.local} ${marcadorDe({ marcador })} ${p.visita}`, padre: ['resultados', 'Resultados'], html:
        caja('', partido({ ...p, marcador, pie: esc([`${p.etapa} · Fecha ${p.numero}`, p.fecha, p.hora, p.cancha].filter(Boolean).join(' · ')) }))
        + caja('Transmisión y cancha', `<div class="acciones-partido">
          ${p.transmision ? `<a class="btn" href="/transmision/${p.id}" target="_blank" rel="noopener">Ver transmisión${p.plataforma ? ` en ${p.plataforma === 'youtube' ? 'YouTube' : 'Facebook'}` : ''}</a>` : '<span class="nota">Transmisión no disponible</span>'}
          ${p.ubicacion_url ? `<a class="btn btn-2" href="${esc(p.ubicacion_url)}" target="_blank" rel="noopener noreferrer">Ver ubicación${p.cancha ? ` · ${esc(p.cancha_descripcion || p.cancha)}` : ''}</a>` : `<span class="nota">${p.cancha ? `${esc(p.cancha_descripcion || p.cancha)} · ` : ''}Ubicación no disponible</span>`}</div>
          ${p.transmision ? '<p class="nota pie-caja">Se abre el enlace registrado por la administración en otra pestaña; Peloteros no comprueba si está en vivo.</p>' : ''}`)
        + canal(d.canal)
        + (jugado ? `<div class="columnas">${plantilla(p.local, p.local_logo, p.plantillas[0])}${plantilla(p.visita, p.visita_logo, p.plantillas[1])}</div>` : caja('Resumen deportivo', vacio('El partido aún no se ha jugado o la liga no ha publicado su resultado.'))) };
    },
    async estadisticas() {
      const d = await real();
      const suma = (k) => d.tabla.reduce((n, t) => n + t[k], 0);
      return { titulo: 'Estadísticas', html: caja(`Resumen · ${esc(d.etapa)}`, `${cifras([[d.equipos.length, 'Equipos'], [suma('pj') / 2, 'Partidos jugados'], [suma('gf'), 'Goles marcados']])}<p class="nota pie-caja">La liga no publica asistencias ni minutos.</p>`)
        + caja('Tarjetas amarillas <span class="nota">· toda la temporada</span>', lideres(d.lider('amarillas'), 'TA'))
        + caja('Tarjetas rojas <span class="nota">· toda la temporada</span>', lideres(d.lider('rojas'), 'TR')) };
    },
  };

  const SIM = {
    async inicio() {
      const d = await sim();
      const proxima = d.calendario.find((j) => j.jornada === d.jornada + 1);
      // La liga de la categoría termina antes que el playoff: su campeón se conoce cuando todos jugaron sus partidos
      const campeon = d.tabla.length && d.calendario.filter((j) => !j.playoff).every((j) => j.jornada <= d.jornada) ? d.tabla[0] : null;
      return { titulo: `Temporada simulada · ${CAT[cat]}`, html: caja('', cifras([[esc(d.estado), 'Estado'], [`${d.jornada}/${d.total}`, 'Jornada'], [d.equipos.length, 'Equipos'], [d.goleadores[0]?.valor ?? 0, 'Goles del goleador']]))
        + (campeon ? caja(`Campeón de ${CAT[cat]}`, `<a class="tarjeta-equipo" href="#${campeon.ruta}">${escudo(campeon.nombre, campeon.logo, 'g')}<span><strong>${esc(campeon.nombre)}</strong><small>${campeon.pts} puntos</small></span></a>`) : '')
        + playoff(d)
        + (proxima ? caja('Próxima fecha', jornadas([proxima])) : '')
        + `<div class="columnas">${caja('Posiciones', resumenPosiciones(d.tabla, 'sim/posiciones'))}
          ${caja('Últimos resultados', d.jornada ? `${jornadas(d.calendario.filter((j) => j.jornada === d.jornada))}<p class="pie-caja"><a href="#sim/resultados">Ver resultados →</a></p>` : vacio('La temporada empieza en la jornada 1: todavía no hay partidos jugados.'))}</div>` };
    },
    async equipos() {
      const d = await sim();
      return { titulo: 'Equipos', html: caja('', `<div class="rejilla">${d.equipos.map((e) => `<a class="tarjeta-equipo" href="#sim/equipo/${e.id}">${escudo(e.nombre, e.logo, 'm')}<span><strong>${esc(e.nombre)}</strong><small>${e.jugadores} jugadores en la plantilla</small></span></a>`).join('')}</div>`) };
    },
    async equipo(id) {
      const e = (await sim()).todos.find((x) => x.id === id);
      if (!e) throw new Error('El equipo no existe');
      const d = await sim(e.division);
      const plantel = d.estadisticas.filter((j) => j.equipo_id === id);
      const t = d.tabla.find((x) => x.equipo_id === id), i = d.tabla.indexOf(t);
      const suma = (k) => plantel.reduce((n, j) => n + j[k], 0);
      const proxima = d.calendario.find((j) => j.jornada === d.jornada + 1);
      const cruces = proxima && { ...proxima, partidos: proxima.partidos.filter((p) => p.local_id === id || p.visita_id === id) };
      return { titulo: e.nombre, padre: ['sim/equipos', 'Equipos'], html:
        caja('', `<div class="tarjeta-equipo">${escudo(e.nombre, e.logo, 'g')}<span><strong>${esc(e.nombre)}</strong><small>${CAT[e.division]} en esta temporada · ${plantel.length} jugadores · plantilla de la liga</small></span></div>`)
        + (cruces?.partidos.length ? caja('Próximo partido', jornadas([cruces])) : '')
        + (t ? caja('Estadísticas del equipo', cifras([[`${i + 1}º`, 'Posición'], [t.pj, 'Jugados'], [t.g, 'Ganados'], [t.e, 'Empatados'], [t.p, 'Perdidos'], [t.gf, 'Goles a favor'], [t.gc, 'En contra'], [suma('amarillas'), 'Amarillas'], [suma('rojas'), 'Rojas']])) : '')
        + caja('Plantilla <span class="nota">· estadísticas de la temporada simulada</span>', tabla([['Jugador'], ['Posición'], ['PJ', N], ['Goles', N], ['Asist.', O]], plantel.map((j) => [`<a href="#sim/jugador/${j.id}">${esc(j.nombre)}</a>${marcaCantera(j)}`, esc(j.posicion), j.pj, j.goles, j.asistencias]))) };
    },
    async jugador(id) {
      const d = await sim();
      const j = d.todas.find((x) => x.id === id);
      if (!j) throw new Error('Ese jugador no forma parte de la temporada simulada');
      const k = j.cantera && await api(`/api/publico/cantera/${id}`);
      const cantera = k ? caja(`Cantera F ${estrellas(k.estrellas)}`, `${cifras([[k.edad, 'Edad (F)'], [k.media, 'Media actual'], [k.estrellas, 'Estrellas'], [k.temporada_ingreso + 2026, 'Llegó en']])}
          ${k.historial.length ? `<h3 class="fecha-titulo">Evolución por temporada</h3>${tabla([['Año'], ['Edad', N], ['Media', N], ['PJ', N], ['Min.', O], ['Goles', N], ['Asist.', O]],
            [...k.historial.map((h) => [h.anio, h.edad, `${h.media_inicio} → <strong>${h.media}</strong>`, h.pj, h.minutos, h.goles, h.asistencias]),
              [`${k.actual.anio} <span class="nota">(en curso)</span>`, k.edad, `<strong>${k.media}</strong>`, k.actual.pj, k.actual.minutos, k.actual.goles, k.actual.asistencias]])}` : ''}
          <p class="nota pie-caja">${esc(k.etiqueta)} La media sube con la edad, los minutos y la pretemporada, hasta un techo que no se publica.</p>`) : '';
      return { titulo: j.nombre, padre: [`sim/equipo/${j.equipo_id}`, j.equipo], html: cantera +
        caja('', `<a class="tarjeta-equipo" href="#sim/equipo/${j.equipo_id}">${escudo(j.equipo, j.logo, 'g')}<span><strong>${esc(j.equipo)}</strong><small>Ver plantilla</small></span></a>`)
        + caja('Estadísticas de la temporada simulada', `${cifras([[esc(j.posicion), 'Posición'], [j.pj, 'Partidos'], [j.minutos, 'Minutos'], [j.goles, 'Goles'], [j.asistencias, 'Asistencias'], [j.amarillas, 'Amarillas'], [j.rojas, 'Rojas']])}
          <p class="nota pie-caja">Actuaciones generadas por el simulador: no son estadísticas oficiales. ${j.cantera ? 'Es un juvenil ficticio: no tiene datos en la liga real.' : `Las de la liga están en <a href="#jugador/${j.id}">Liga real</a>.`}</p>`) };
    },
    async posiciones() { const d = await sim(); return { titulo: `Tabla de posiciones · ${CAT[cat]}`, html: caja('', posiciones(d.tabla)) + playoff(d) }; },
    async goleadores() { const d = await sim(); return { titulo: 'Goleadores', html: caja('', lideres(d.goleadores, 'goles')) }; },
    async proxima() {
      const d = await sim();
      const j = d.calendario.find((x) => x.jornada === d.jornada + 1);
      return { titulo: 'Próxima fecha', html: caja('', j ? jornadas([j]) : vacio('No quedan jornadas por jugar.')) };
    },
    async resultados() {
      const d = await sim();
      const jugadas = d.calendario.filter((j) => j.jornada <= d.jornada).reverse();
      return { titulo: 'Resultados', html: caja('', jugadas.length ? jornadas(jugadas) : vacio('Todavía no hay partidos jugados.')) };
    },
    async fixture() { const d = await sim(); return { titulo: 'Fixture', html: caja('', d.calendario.length ? jornadas(d.calendario) : vacio('Todavía no hay calendario.')) }; },
    async sancionados() {
      const d = await sim();
      return { titulo: 'Sancionados', html: caja('Suspendidos para la próxima fecha', d.sancionados.length
        ? tabla([['Jugador'], ['Equipo'], ['Partidos', N]], d.sancionados.map((j) => [`<a href="#sim/jugador/${j.id}">${esc(j.nombre)}</a>`, `<span class="con-escudo">${escudo(j.equipo, j.logo)}${esc(j.equipo)}</span>`, j.partidos]))
        : vacio('No hay jugadores suspendidos.')) };
    },
    async estadisticas() {
      const d = await sim();
      const suma = (k) => d.estadisticas.reduce((n, j) => n + j[k], 0);
      const jugados = d.calendario.flatMap((j) => j.partidos).filter((p) => p.marcador && p.division === cat);
      return { titulo: 'Estadísticas', html: caja('Resumen', cifras([[jugados.length, 'Partidos jugados'], [jugados.reduce((n, p) => n + p.marcador[0] + p.marcador[1], 0), 'Goles'], [suma('amarillas'), 'Amarillas'], [suma('rojas'), 'Rojas']]))
        + caja('Asistencias', lideres(d.lider('asistencias'), 'asist.')) + caja('Tarjetas amarillas', lideres(d.lider('amarillas'), 'TA'))
        + caja('Tarjetas rojas', lideres(d.lider('rojas'), 'TR')) + caja('Minutos jugados', lideres(d.lider('minutos'), 'min.')) };
    },
    async partido(jornada, indice) {
      const p = await api(`/api/publico/partidos/${jornada}/${indice}`);
      const TIPO = { gol: 'Gol', autogol: 'Autogol', amarilla: 'Amarilla', roja: 'Roja', lesion: 'Lesión', sustitucion: 'Cambio' };
      const equipo = (n, logo) => `<span class="con-escudo">${escudo(n, logo)}<span class="oculta-movil">${esc(n)}</span></span>`;
      const quien = (id, n) => (id ? `<a href="#sim/jugador/${id}">${esc(n)}</a>` : esc(n));
      return { titulo: `${p.local} ${p.marcador[0]} - ${p.marcador[1]} ${p.visita}`, padre: ['sim/resultados', 'Resultados'], html:
        caja('', partido({ ...p, pie: `Temporada ${p.anio} · Jornada ${p.jornada} · ${esc(dia(p.fecha))}` }))
        + caja('Cancha y transmisión <span class="etiqueta-sim" title="Simulado" aria-label="Simulado">S</span>', `<div class="acciones-partido">${p.ubicacion_url ? `<a class="btn btn-2" href="${esc(p.ubicacion_url)}" target="_blank" rel="noopener noreferrer">Ver ubicación · ${esc(p.cancha)}</a>` : ''}<a class="btn btn-2" href="${esc(p.demo)}">Referencia de demostración</a><span class="nota">${p.cancha ? `Estadio asignado por la simulación (${esc(p.cancha)}), no por la liga.` : 'Sin cancha asignada.'} Sin transmisión real.</span></div>`)
        + caja('Sucesos', tabla([['Min.', N], ['Suceso'], ['Jugador'], ['Equipo']], p.eventos.map((e) => [e.minuto, TIPO[e.tipo] ?? esc(e.tipo), `${quien(e.jugador_id, e.jugador)}${e.asistente ? ` (asiste ${esc(e.asistente)})` : ''}${e.entra ? ` → ${esc(e.entra)}` : ''}`, equipo(e.equipo, e.logo)])))
        + caja('Participaciones', tabla([['Jugador'], ['Equipo'], ['Min.', N], ['Goles', N], ['Asist.', O], ['TA', O], ['TR', O]], p.participaciones.map((x) => [`${quien(x.jugador_id, x.jugador)}${x.titular ? '' : ' <span class="nota">(suplente)</span>'}`, equipo(x.equipo, x.logo), x.minutos, x.goles, x.asistencias, x.amarillas, x.rojas]))) };
    },
  };

  // --- Sesión del ojeador en el mismo portal (cookie del portal; la administración usa otra cookie y no se ve aquí) ---
  let ojeador = null, previas = null;
  function toast(texto) {
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.innerHTML = texto;
    $('toasts').append(t); setTimeout(() => t.remove(), 6000);
  }
  async function cuenta() {
    const r = await fetch('/api/portal/sesion').then((x) => x.json()).catch(() => ({ ojeador }));
    ojeador = r.ojeador;
    document.documentElement.dataset.tema = ojeador?.tema ?? ''; // el tema lo decide el servidor según el club de la cuenta
    const n = ojeador?.no_leidas ?? 0;
    if (previas !== null && n > previas) toast(`<strong>${n - previas === 1 ? 'Tienes una novedad nueva' : `Tienes ${n - previas} novedades nuevas`}</strong><div><a href="/ojeador#novedades">Ver novedades</a></div>`);
    previas = ojeador ? n : null;
    $('cuenta').innerHTML = ojeador
      ? `${ojeador.club ? `<span class="insignia">${esc(ojeador.club)} <span>${ojeador.demo ? 'demo' : 'club'}</span></span>` : ''}
        ${ojeador.verificado ? `<a class="btn btn-2" href="/ojeador#novedades" aria-label="Novedades: ${n} sin leer">Novedades${n ? `<span class="n">${n}</span>` : ''}</a>` : ''}
        <a class="btn btn-2" href="/ojeador">Mi scouting</a><button class="btn btn-2" type="button" id="salir">Cerrar sesión</button>`
      : '<a class="btn btn-2" href="/ojeador/acceso">Soy ojeador</a>';
    $('salir')?.addEventListener('click', async () => { await fetch('/api/auth/logout', { method: 'POST' }); await cuenta(); pintar(); });
  }
  // Herramientas privadas en el perfil del jugador: solo enlaces; los datos los entrega el servidor a la sesión del ojeador
  const herramientas = (id) => (!ojeador ? '' : caja('Herramientas de scouting', ojeador.verificado
    ? `<div class="herramientas"><a class="btn" href="/ojeador#ficha/${id}">Informe, preselección y comparación</a><a class="btn btn-2" href="/ojeador#novedades">Mis novedades</a></div>
       <p class="nota pie-caja">Tus notas, procesos y comparaciones son privados: solo los ves tú.</p>`
    : '<p class="nota">Tu cuenta de ojeador está pendiente de aprobación; las herramientas se activan cuando la administración la apruebe.</p>'));

  // --- Navegación ---
  const leer = () => {
    const partes = location.hash.slice(1).split('/').filter(Boolean);
    const fuente = partes[0] === 'sim' ? 'sim' : 'real';
    if (fuente === 'sim') partes.shift();
    if (CAT[partes[0]]) cat = partes.shift(); // si la ruta no nombra categoría, sigue la última elegida
    const [vista = 'inicio', ...args] = partes;
    return { fuente, vista, args: args.map(Number), pre: `${fuente === 'sim' ? 'sim/' : ''}${cat}/` };
  };

  let turno = 0;
  async function pintar() {
    const { fuente, vista, args, pre } = leer();
    const vistas = fuente === 'sim' ? SIM : REAL;
    const mio = ++turno;
    const activa = { equipo: 'equipos', jugador: 'equipos', partido: 'resultados' }[vista] ?? (vistas[vista] ? vista : 'inicio');
    $('nav').innerHTML = Object.entries(SECCIONES).map(([k, t]) => `<a href="#${pre}${k}" ${k === activa ? 'aria-current="page"' : ''}>${t}</a>`).join('')
      + (ojeador ? '<a class="scouting" href="/ojeador">Mi scouting</a>' : '');
    const marcado = $('nav').querySelector('[aria-current]');
    $('nav').scrollLeft = marcado.offsetLeft - $('nav').offsetLeft - 20; // la sección activa queda visible en celular
    // Al cambiar de modo se conservan sección, equipo y jugador (son los mismos en las dos competiciones); un partido no existe en la otra
    const mismo = vista === 'equipo' || vista === 'jugador' ? [vista, ...args].join('/') : activa;
    document.querySelectorAll('[data-fuente]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.fuente === fuente));
      b.onclick = () => { location.hash = `${b.dataset.fuente === 'sim' ? 'sim/' : ''}${cat}/${mismo}`; };
    });
    // Al cambiar de categoría se queda en la misma sección (un equipo o jugador es de una sola categoría: se vuelve a la lista)
    const seccion = vista === 'equipo' || vista === 'jugador' ? 'equipos' : activa;
    document.querySelectorAll('[data-cat]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.cat === cat));
      b.onclick = () => { location.hash = `${fuente === 'sim' ? 'sim/' : ''}${b.dataset.cat}/${seccion}`; };
    });
    $('sobre').textContent = `Liga Deportiva Barrial Pomasqui · ${CAT[cat]}`;
    try {
      const v = await (vistas[vista] ?? vistas.inicio)(...args);
      if (vista === 'jugador') v.html += herramientas(args[0]);
      if (mio !== turno) return;
      $('titulo').textContent = v.titulo;
      document.title = `${v.titulo} · Peloteros`;
      const ruta = activa === 'inicio' ? [] : [[`${pre}inicio`, `Torneo · ${CAT[cat]}`], ...(v.padre ? [v.padre] : [])];
      $('migas').innerHTML = `${ruta.map(([h, t]) => `<li><a href="#${h}">${esc(t)}</a></li>`).join('')}<li aria-current="page">${esc(v.titulo)}</li>`;
      $('contenido').innerHTML = (fuente === 'sim' ? '<p class="aviso-sim">Simulación con equipos y plantillas de la liga. Los resultados, eventos y estadísticas de esta temporada son generados y no corresponden al torneo oficial.</p>' : '') + v.html;
      $('mensaje').textContent = '';
    } catch (e) {
      if (mio !== turno) return;
      $('contenido').innerHTML = '';
      $('mensaje').textContent = e.message || 'No se pudo cargar';
    }
  }
  // Visitas: solo al abrir la página de un equipo o de un partido real (no en las actualizaciones en vivo). Sin datos personales.
  const contarVisita = () => {
    const { fuente, vista, args } = leer();
    const tipo = vista === 'equipo' ? 'equipo' : vista === 'partido' && fuente !== 'sim' ? 'partido' : null;
    if (tipo && args[0]) fetch('/api/publico/visitas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo, id: args[0] }), keepalive: true }).catch(() => {});
  };
  window.addEventListener('hashchange', () => { window.scrollTo(0, 0); pintar(); contarVisita(); });

  // --- En vivo: cuando la administración confirma un cambio se vuelve a consultar (sin recargar la página ni mover el scroll) ---
  const refrescar = () => { cache.clear(); pintar(); };
  const vivo = new EventSource('/api/eventos');
  vivo.addEventListener('torneo', refrescar);
  vivo.addEventListener('novedades', () => cuenta());
  // Alternativa si la conexión en vivo cae: consulta periódica hasta que EventSource reconecte solo
  setInterval(() => { if (vivo.readyState !== EventSource.OPEN) { refrescar(); cuenta(); } }, 60000);
  cuenta().then(pintar);
  contarVisita();
})();
