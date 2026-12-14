// Panel del ojeador: partidos de la liga real y de la temporada simulada, con la misma información que el portal público
// (cancha, ubicación, transmisión, resultado). El resumen y los jugadores se abren en el portal, donde el ojeador tiene sus herramientas.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const escudo = (n, logo) => (logo ? `<img class="esc" src="${esc(logo)}" alt="">` : `<span class="esc" aria-hidden="true">${esc(String(n).slice(0, 2).toUpperCase())}</span>`);
  let modo = 'real', cat = 'maxima'; // una categoría a la vez (el playoff simulado se ve en las dos)

  const fila = (p) => `<article class="pt">
    <div class="pt-cruce">${escudo(p.local, p.local_logo)}<strong>${esc(p.local)}</strong><span class="pt-res">${p.marcador ? `${p.marcador[0]} - ${p.marcador[1]}` : 'vs'}</span><strong>${esc(p.visita)}</strong>${escudo(p.visita, p.visita_logo)}</div>
    <p class="nota">${p.sim ? '<span class="demo" title="Simulado" aria-label="Simulado">S</span> ' : ''}${esc(p.cuando)}</p>
    <div class="pt-acc">${p.acciones}</div></article>`;

  function real(t) {
    const partidos = t.partidos.filter((p) => p.categoria === cat).map((p) => ({ ...p, marcador: p.goles_local != null ? [p.goles_local, p.goles_visita] : null }));
    const pend = partidos.filter((p) => !p.marcador && p.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const jug = partidos.filter((p) => p.marcador).sort((a, b) => b.etapa.localeCompare(a.etapa) || b.numero - a.numero);
    const misma = (l) => l.filter((p) => p.etapa === l[0]?.etapa && p.numero === l[0]?.numero);
    const pinta = (p) => fila({ ...p, cuando: [`${p.etapa} · Fecha ${p.numero}`, p.fecha, p.hora, p.cancha ? `Cancha: ${p.cancha}` : 'Cancha no publicada'].filter(Boolean).join(' · '),
      acciones: [
        p.ubicacion_url ? `<a class="btn" href="${esc(p.ubicacion_url)}" target="_blank" rel="noopener noreferrer">Ver ubicación</a>` : '<span class="nota">Ubicación no disponible</span>',
        p.transmision ? `<a class="btn" href="/transmision/${p.id}" target="_blank" rel="noopener">Ver transmisión</a>` : '<span class="nota">Transmisión no disponible</span>',
        `<a class="linea" href="/torneo#partido/${p.id}">${p.marcador ? 'Resumen y jugadores' : 'Detalles'}</a>`].join('') });
    return `<h3>Próxima fecha</h3>${misma(pend).map(pinta).join('') || '<p class="nota">No hay una próxima fecha publicada.</p>'}
      <h3>Últimos resultados</h3>${misma(jug).map(pinta).join('') || '<p class="nota">Todavía no hay resultados.</p>'}
      ${t.canal ? `<p class="pt-acc"><a class="linea" href="${esc(t.canal.url)}" target="_blank" rel="noopener noreferrer">Ir al canal de YouTube</a><span class="nota">${esc(t.canal.nombre)} · canal de la radio; no confirma la transmisión de un partido concreto.</span></p>` : ''}`;
  }

  function sim(s) {
    const pinta = (j) => (p) => fila({ ...p, sim: true, cuando: `Temporada ${s.anio} · ${j.playoff ? `Playoff, serie ${p.serie} (${p.ida ? 'ida' : 'vuelta'})` : `Jornada ${j.jornada}`} · ${p.fecha} · ${p.local_id == null ? 'cruce por definir' : p.cancha ? `${p.cancha} (estadio simulado)` : 'sin cancha asignada'}`,
      acciones: [p.ubicacion_url ? `<a class="btn" href="${esc(p.ubicacion_url)}" target="_blank" rel="noopener noreferrer">Ver ubicación</a>` : '', `<a class="btn" href="${esc(p.demo)}">Referencia de demostración</a>`, '<span class="nota">Sin transmisión real</span>',
        p.marcador ? `<a class="linea" href="/torneo#sim/partido/${j.jornada}/${p.indice}">Resumen y jugadores</a>` : ''].join('') });
    const cal = s.calendario.map((j) => ({ ...j, partidos: j.partidos.filter((p) => p.division === cat || p.division === 'playoff') })).filter((j) => j.partidos.length);
    const ult = cal.filter((j) => j.jornada <= s.jornada).at(-1), prox = cal.find((j) => j.jornada > s.jornada);
    return `<p class="nota">${esc(s.etiqueta)}</p>
      <h3>Próxima jornada</h3>${prox ? prox.partidos.map(pinta(prox)).join('') : '<p class="nota">La temporada simulada terminó.</p>'}
      <h3>Última jornada jugada</h3>${ult ? ult.partidos.map(pinta(ult)).join('') : '<p class="nota">La temporada simulada aún no empieza.</p>'}`;
  }

  async function cargar() {
    const r = await fetch(modo === 'sim' ? '/api/publico/simulacion' : '/api/publico/torneo');
    if (!r.ok) return;
    const d = await r.json();
    document.querySelectorAll('[data-pt-modo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ptModo === modo)));
    document.querySelectorAll('[data-pt-cat]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ptCat === cat)));
    $('ptCuerpo').innerHTML = modo === 'sim' ? sim(d) : real(d);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pt-modo]'), c = e.target.closest('[data-pt-cat]');
    if (b) { modo = b.dataset.ptModo; cargar(); }
    if (c) { cat = c.dataset.ptCat; cargar(); }
  });
  window.cargarPartidos = cargar;
  cargar();
})();
