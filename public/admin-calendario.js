// Calendario de la temporada simulada (administración): todos los equipos y partidos, avance por jornadas y hasta un año.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
  const partes = (f) => f.split('-').map(Number);
  const largo = (f) => { const [y, m, d] = partes(f); return `${DIAS_LARGOS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} de ${MESES[m - 1]} de ${y}`; };
  const iniciales = (n) => n.replace(/[^\p{L}\d ]/gu, '').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const escudo = (e, alt = true) => (e.logo
    ? `<img class="escudo" src="${esc(e.logo)}" alt="${alt ? `Escudo de ${esc(e.nombre)}` : ''}" loading="lazy">`
    : `<span class="ini" ${alt ? `role="img" aria-label="${esc(e.nombre)} (sin escudo)"` : 'aria-hidden="true"'}>${esc(iniciales(e.nombre))}</span>`);
  const TIPO = { gol: 'Gol', autogol: 'Autogol', amarilla: 'Amarilla', roja: 'Roja', lesion: 'Lesión (simulada)', sustitucion: 'Cambio' };

  let temporadas = [], datos = null, porFecha = new Map(), mes = null, diaSel = null, equiposLiga = [], sondeo = null;
  let cat = 'maxima'; // una categoría a la vez; el playoff (Máxima contra Primera) aparece en las dos
  const CAT = { maxima: 'Máxima', primera: 'Primera' };
  // Días con partidos de la categoría: cada jornada es un fin de semana, con partidos el sábado y el domingo
  function indexar() {
    porFecha = new Map();
    for (const j of datos.jornadas ?? []) {
      for (const p of j.partidos) {
        if (p.division !== cat && p.division !== 'playoff') continue;
        const f = p.fecha ?? j.fecha, d = porFecha.get(f) ?? { fecha: f, numero: j.numero, playoff: j.playoff, partidos: [] };
        d.partidos.push({ ...p, jornada: j.numero });
        porFecha.set(f, d);
      }
    }
  }
  const nombreJ = (j) => (j.playoff ? `Playoff (${j.partidos[0]?.ida ? 'ida' : 'vuelta'})` : `Jornada ${j.numero}`);

  async function api(url, cuerpo) {
    const res = await fetch(url, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : undefined);
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('401'); }
    const d = await res.json();
    $('mensaje').textContent = res.ok ? '' : d.error;
    if (!res.ok) throw new Error(d.error);
    return d;
  }

  // --- Temporadas ---
  async function cargarTemporadas(elegida) {
    temporadas = await api('/api/admin/simulacion/temporadas');
    const actual = temporadas.find((t) => t.en_curso) ?? temporadas[0];
    const estado = (t) => (t.programada ? 'programada' : t.en_curso ? (t.jugadas ? `en curso, jornada ${t.jugadas} de ${t.jornadas}` : 'sin empezar') : 'cerrada');
    const n = temporadas.some((t) => t.temporada === elegida) ? elegida : actual.temporada;
    const cerradas = temporadas.filter((t) => !t.en_curso && !t.programada);
    $('historial').innerHTML = cerradas.length
      ? `<table><thead><tr><th>Año</th><th>Temporada</th><th>Campeón de Máxima</th><th>Campeón de Primera</th><th>Ascensos y descensos</th><th>Mejor joven promesa</th><th></th></tr></thead><tbody>${cerradas.map((t) => `
        <tr><td>${t.anio}</td><td>${t.temporada}</td><td>${esc(t.campeon)}</td><td>${t.campeon_primera ? esc(t.campeon_primera) : '<span class="nota">—</span>'}</td>
        <td>${(t.playoff ?? []).filter((s) => s.asciende).map((s) => `↑ ${esc(s.primera_nombre)} · ↓ ${esc(s.maxima_nombre)}`).join('<br>') || '<span class="nota">Sin cambios</span>'}</td>
        <td>${t.promesa ? esc(t.promesa) : '<span class="nota">Vacante</span>'}</td>
        <td>${t.con_detalle ? `<button class="btn btn-2" type="button" data-ver="${t.temporada}">Ver</button>` : '<span class="nota">Cerrada antes de guardar el calendario</span>'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="nota">Todavía no hay temporadas cerradas.</p>';
    await cargarCalendario(n);
  }

  async function cargarCalendario(n, conservarMes = false) {
    datos = await api(`/api/admin/simulacion/calendario?temporada=${n}`);
    indexar();
    if (!conservarMes || !mes) irAProxima();
    pintarTodo();
  }
  // Primer día con partidos de la categoría sin simular (o el último, si ya se jugó todo)
  function irAProxima() {
    const dias = [...porFecha.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
    const proxima = dias.find((d) => d.partidos.some((p) => p.estado !== 'simulado')) ?? dias.at(-1);
    const [y, m] = proxima ? partes(proxima.fecha) : [datos.anio, 1];
    mes = { y, m: m - 1 };
    diaSel = proxima?.fecha ?? null;
  }

  function pintarTodo() {
    const t = datos;
    const terminada = t.jornadas && t.jornada >= t.total;
    $('estadoTemp').textContent = `${t.anio} · Temporada ${t.temporada} · ` + (t.programada ? 'Programada · aún no se juega' : t.sin_detalle ? 'Cerrada · sin calendario guardado' : t.cerrada ? `Cerrada · campeón ${t.campeon}` : t.jornada === 0 ? 'Sin empezar' : terminada ? 'Terminada' : `En curso · jornada ${t.jornada} de ${t.total}`);
    // Meses seguidos de una temporada a la siguiente: las flechas solo se paran donde no hay más temporadas
    const hay = (d) => { const f = new Date(Date.UTC(mes?.y ?? t.anio, (mes?.m ?? 0) + d, 1)); return temporadas.some((x) => x.anio === f.getUTCFullYear()); };
    $('mesAnt').disabled = !hay(-1); $('mesSig').disabled = !hay(1);
    document.querySelectorAll('[data-cat]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
    $('catTitulo').textContent = CAT[cat];
    $('estadoTemp').className = `chip ${t.programada ? 'programado' : t.cerrada ? 'simulado' : 'pendiente'}`;
    $('anioGrande').textContent = t.anio;
    $('mesGrande').textContent = mes ? MESES[mes.m] : '';
    $('resumenTemp').textContent = t.sin_detalle ? 'Esta temporada se cerró antes de que se guardara su calendario: solo se conservan el campeón y las estadísticas.'
      : `Temporada ${t.temporada}: Máxima ${t.formato.maxima ?? t.formato.equipos} equipos y Primera ${t.formato.primera ?? 0}, ${t.formato.vueltas} ${t.formato.vueltas === 1 ? 'vuelta' : 'vueltas'} y playoff; ${t.total} jornadas (${t.formato.dias_entre_jornadas === 14 ? 'un fin de semana por medio' : 'todos los fines de semana'}, sábado y domingo) desde el ${largo(t.formato.fecha_inicio)}.`;
    pintarMes();
    pintarDia();
    const tabla = t.clasificaciones?.[cat] ?? (cat === 'maxima' ? t.clasificacion : []);
    $('playoff').innerHTML = t.playoff?.length ? t.playoff.map((s) => `<div class="serie"><span>${esc(s.primera_nombre)} <span class="nota">(Primera)</span></span><strong>${s.global[0]} - ${s.global[1]}${s.penales ? ` <small>pen. ${s.penales[0]}-${s.penales[1]}</small>` : ''}</strong><span>${esc(s.maxima_nombre)} <span class="nota">(Máxima)</span></span>
        <small>${s.asciende ? `Sube ${esc(s.primera_nombre)} y baja ${esc(s.maxima_nombre)}` : `${esc(s.maxima_nombre)} se mantiene en Máxima`}</small></div>`).join('')
      : '<p class="nota">Se juega al terminar las dos ligas, a ida y vuelta: 1.º de Primera vs 12.º de Máxima, 2.º vs 11.º y 3.º vs 10.º. Empate en el global: penales. El ganador juega la próxima temporada en Máxima.</p>';
    $('clasificacion').innerHTML = tabla?.length
      ? `<table><thead><tr><th>#</th><th>Equipo</th><th class="n">PJ</th><th class="n">G</th><th class="n">E</th><th class="n">P</th><th class="n">GF</th><th class="n">GC</th><th class="n">Pts</th></tr></thead><tbody>${tabla.map((x, i) => `
        <tr><td>${i + 1}</td><td><span class="eqt">${escudo({ nombre: x.equipo, logo: x.logo }, false)}${esc(x.equipo)}</span></td><td class="n">${x.pj}</td><td class="n">${x.g}</td><td class="n">${x.e}</td><td class="n">${x.p}</td><td class="n">${x.gf}</td><td class="n">${x.gc}</td><td class="n"><strong>${x.pts}</strong></td></tr>`).join('')}</tbody></table>`
      : '<p class="nota">Sin partidos simulados todavía: todos los equipos empiezan con 0 puntos.</p>';
    controles();
  }

  function pintarMes() {
    $('semana').innerHTML = DIAS.map((d) => `<div class="dsem">${d}</div>`).join('');
    if (!mes) { $('rejilla').innerHTML = ''; return; }
    $('tituloMes').textContent = `${MESES[mes.m]} ${mes.y}`;
    const primero = new Date(Date.UTC(mes.y, mes.m, 1)), desfase = (primero.getUTCDay() + 6) % 7; // lunes primero
    const celdas = Math.ceil((desfase + new Date(Date.UTC(mes.y, mes.m + 1, 0)).getUTCDate()) / 7) * 7;
    let html = '';
    for (let i = 0; i < celdas; i++) {
      const f = iso(mes.y, mes.m, 1 - desfase + i), [, m, d] = partes(f), j = porFecha.get(f);
      const simulada = j && j.partidos.every((p) => p.estado === 'simulado');
      const clases = ['dia', m - 1 !== mes.m && 'fuera', j && 'con', simulada && 'simulado', f === diaSel && 'sel'].filter(Boolean).join(' ');
      const etiqueta = `${largo(f)}${j ? `: ${nombreJ(j).toLowerCase()}, ${j.partidos.length} partidos, ${simulada ? 'simulada' : datos.programada ? 'programada' : 'pendiente'}` : ', sin partidos'}`;
      html += `<button type="button" class="${clases}" data-fecha="${f}" aria-label="${esc(etiqueta)}" aria-pressed="${f === diaSel}">
        <span class="num">${d}</span>${j ? `<span class="jor">${j.playoff ? 'Playoff' : `J${j.numero}`} · ${simulada ? 'Simulada' : datos.programada ? 'Programada' : 'Pendiente'}</span>
        ${j.partidos.slice(0, 3).map((p) => `<span class="mini">${escudo(p.local, false)}${p.marcador ? `${p.marcador[0]}-${p.marcador[1]}` : 'vs'}${escudo(p.visita, false)}</span>`).join('')}
        ${j.partidos.length > 3 ? `<span class="mas">+${j.partidos.length - 3} más</span>` : ''}<span class="cuenta">${j.partidos.length}</span>` : ''}</button>`;
    }
    $('rejilla').innerHTML = html;
  }

  function pintarDia() {
    if (datos.sin_detalle) { $('dia').innerHTML = '<p class="nota">No hay calendario guardado para esta temporada.</p>'; return; }
    const j = diaSel && porFecha.get(diaSel);
    if (!diaSel) { $('dia').innerHTML = '<p class="nota">Elige un día del calendario.</p>'; return; }
    if (!j) {
      $('dia').innerHTML = `<h2>${esc(largo(diaSel))}</h2><p class="nota">Sin partidos programados este día. La simulación solo genera partidos: no hay entrenamientos, traspasos ni otros eventos.</p>`;
      return;
    }
    $('dia').innerHTML = `<h2>${esc(largo(diaSel))} · ${nombreJ(j)}</h2><div class="partidos">${j.partidos.map((p) => `
      <button type="button" class="partido" data-jornada="${p.jornada}" data-indice="${p.indice}" aria-label="${esc(`${p.local.nombre} contra ${p.visita.nombre}, ${p.marcador ? `resultado ${p.marcador[0]} a ${p.marcador[1]}` : 'pendiente'}. Ver detalle`)}">
        <span class="eq">${escudo(p.local)}<span>${esc(p.local.nombre)}</span></span>
        <span class="marcador">${p.marcador ? `${p.marcador[0]} - ${p.marcador[1]}` : 'vs'}</span>
        <span class="eq vis"><span>${esc(p.visita.nombre)}</span>${escudo(p.visita)}</span>
        <span class="chip ${p.estado}">${{ simulado: 'Simulado', programado: 'Programado' }[p.estado] ?? 'Pendiente'}</span>
      </button>`).join('')}</div>`;
  }

  async function abrirPartido(jornada, indice) {
    const p = await api(`/api/admin/simulacion/partido?temporada=${datos.temporada}&jornada=${jornada}&indice=${indice}`);
    $('detTitulo').textContent = `${p.playoff ? `Playoff, serie ${p.serie} (${p.ida ? 'ida' : 'vuelta'})` : `Jornada ${p.jornada} · ${CAT[p.division] ?? ''}`} · Temporada ${p.temporada} (${p.anio})`;
    $('detCuerpo').innerHTML = `<p class="nota">${esc(largo(p.fecha))} · <span class="chip ${p.estado}">${{ simulado: 'Simulado', programado: 'Programado' }[p.estado] ?? 'Pendiente'}</span></p>
      <div class="det-eqs"><div>${escudo(p.local)}<strong>${esc(p.local.nombre)}</strong><span class="nota">Local</span></div>
        <div class="marcador">${p.marcador ? `${p.marcador[0]} - ${p.marcador[1]}` : 'vs'}</div>
        <div>${escudo(p.visita)}<strong>${esc(p.visita.nombre)}</strong><span class="nota">Visitante</span></div></div>
      ${p.estado === 'simulado'
        ? (p.eventos.length ? `<ul class="eventos">${p.eventos.map((e) => `<li><b>${e.minuto}'</b> ${TIPO[e.tipo] ?? esc(e.tipo)} · ${esc(e.equipo)}${e.jugador ? ` · ${esc(e.jugador)}` : ''}${e.asistencia ? ` (asist. ${esc(e.asistencia)})` : ''}${e.entra ? ` → entra ${esc(e.entra)}` : ''}</li>`).join('')}</ul>` : '<p class="nota">Partido sin eventos registrados.</p>')
        : `<p class="nota">${p.estado === 'programado' ? 'Partido programado de una temporada futura: se jugará cuando la simulación llegue a esa temporada.' : 'Todavía no se ha simulado: no hay resultado ni eventos.'}</p>`}
      <p>${p.estado === 'programado' ? '' : `<a class="btn btn-2" href="/demostracion/partidos/${p.temporada}/${p.jornada}/${indice}" target="_blank" rel="noopener">Referencia de demostración</a>`} ${p.ubicacion_url ? ` <a class="btn btn-2" href="${esc(p.ubicacion_url)}" target="_blank" rel="noopener noreferrer">Ver ubicación</a>` : ''} <span class="nota">${p.cancha ? `${esc(p.cancha)} (estadio asignado por la simulación).` : 'Sin cancha asignada.'} Sin transmisión real.</span></p>
      <p class="nota">${esc(p.etiqueta)}</p>`;
    $('detalle').showModal();
  }

  // --- Resumen de una temporada cerrada: campeones, playoff y jóvenes promesas, en una ventana ---
  const POS = { POR: 'Arquero', DEF: 'Defensa', MED: 'Mediocampista', DEL: 'Delantero' };
  const estrellas = (n) => (n ? `<span class="estrellas" title="Cantera F, ${n} estrellas">${'★'.repeat(n)}<span class="vacias">${'★'.repeat(5 - n)}</span></span>` : '');
  async function verResumen(n) {
    const r = await api(`/api/admin/simulacion/resumen?temporada=${n}`);
    const campeon = (c, t) => (c ? `<div class="camp">${escudo({ nombre: c.equipo, logo: c.logo })}<div><span class="nota">Campeón de ${t}</span><strong>${esc(c.equipo)}</strong>
      <span class="nota">${c.pts} pts · ${c.g}G ${c.e}E ${c.p}P · ${c.gf} goles a favor, ${c.gc} en contra${c.goleador ? ` · goleador: ${esc(c.goleador.nombre)} (${c.goleador.goles})` : ''}</span></div></div>` : '');
    $('detTitulo').textContent = `Temporada ${r.temporada} (${r.anio}) · resumen`;
    $('detCuerpo').innerHTML = (r.sin_detalle ? `<p>Campeón: <strong>${esc(r.campeon)}</strong></p><p class="nota">Esta temporada se cerró antes de guardar su detalle.</p>`
      : `<div class="camps">${campeon(r.campeones.maxima, 'Máxima')}${campeon(r.campeones.primera, 'Primera')}</div>
      ${r.playoff.length ? `<h3>Playoff</h3><ul class="eventos">${r.playoff.map((s) => `<li>${esc(s.primera_nombre)} ${s.global[0]}-${s.global[1]} ${esc(s.maxima_nombre)}${s.penales ? ` (pen. ${s.penales[0]}-${s.penales[1]})` : ''} · ${s.asciende ? `sube ${esc(s.primera_nombre)}` : `${esc(s.maxima_nombre)} se mantiene`}</li>`).join('')}</ul>` : ''}
      <h3>Jóvenes promesas</h3>
      <p class="nota">Mejor joven promesa: <strong>${r.mejor_promesa ? esc(r.mejor_promesa) : 'vacante'}</strong>. Lista de jugadores de 21 años o menos con índice de promesa, del mayor al menor (actuaciones simuladas).</p>
      ${r.promesas.length ? `<div class="tabla"><table><thead><tr><th>Jugador</th><th>Equipo</th><th>Pos.</th><th class="n">Edad</th><th class="n">Min.</th><th class="n">Goles</th><th class="n">Índice</th></tr></thead><tbody>${r.promesas.map((p) => `
        <tr><td>${esc(p.nombre)} ${estrellas(p.estrellas)}</td><td><span class="eqt">${escudo({ nombre: p.equipo, logo: p.logo }, false)}${esc(p.equipo)} <span class="nota">${p.division === 'primera' ? 'Primera' : 'Máxima'}</span></span></td>
        <td>${POS[p.posicion] ?? esc(p.posicion)}</td><td class="n">${p.edad}</td><td class="n">${p.minutos}</td><td class="n">${p.goles}</td><td class="n"><strong>${String(p.indice).replace('.', ',')}</strong>${p.estado === 'provisional' ? ' <span class="nota">prov.</span>' : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="nota">Sin jóvenes promesas con edad conocida en esta temporada.</p>'}
      <p class="nota">Resultados, eventos y estadísticas generados por el simulador; no corresponden al torneo oficial.</p>`)
      + `<p><button class="btn btn-2" type="button" data-calendario="${r.temporada}">Ver su calendario</button></p>`;
    $('detalle').showModal();
  }

  // --- Controles de simulación ---
  const actual = () => temporadas.find((t) => t.en_curso);
  function controles() {
    const corriendo = !$('progreso').hidden && sondeo;
    const enCurso = datos.actual && !datos.cerrada && datos.jornada < datos.total;
    $('bJornada').disabled = $('bResto').disabled = corriendo || !enCurso;
    $('bPlan').disabled = corriendo;
    $('bNueva').disabled = corriendo;
    const ult = temporadas[0];
    const a = actual();
    if (!$('anioObjetivo').value) $('anioObjetivo').value = (a ?? ult).anio + (a && !a.jugadas ? 0 : 1) + 2;
    // Crear temporada: solo si la actual terminó (será la siguiente) o aún no empieza (se reconfigura)
    const sinEmpezar = a && !a.jugadas, terminada = !a;
    $('fNueva').hidden = !(sinEmpezar || terminada);
    $('nuevaNota').textContent = terminada ? `La temporada ${ult.temporada} terminó: se creará la temporada ${ult.temporada + 1} (${ult.anio + 1}).`
      : sinEmpezar ? `La temporada ${a.temporada} (${a.anio}) aún no empieza: puedes cambiar su fecha, formato y equipos.`
        : `La temporada ${a.temporada} va en la jornada ${a.jugadas} de ${a.jornadas}: termínala para crear la siguiente.`;
  }

  async function prepararNueva() {
    if (!equiposLiga.length) equiposLiga = (await api('/api/admin/datos/equipos')).filter((e) => !e.archivado);
    const a = actual(), ult = temporadas[0];
    const base = await api(`/api/admin/simulacion/calendario?temporada=${(a ?? ult).temporada}`);
    const f = $('fNueva');
    // sin temporada por empezar: la siguiente usa su calendario programado (mismo domingo de inicio y formato)
    const sig = a ? null : await api(`/api/admin/simulacion/calendario?temporada=${ult.temporada + 1}`).catch(() => null);
    f.fecha_inicio.value = (sig ?? base).formato?.fecha_inicio ?? '';
    f.vueltas.value = String((sig ?? base).formato?.vueltas ?? 3);
    f.dias.value = String(base.formato?.dias_entre_jornadas === 14 ? 14 : 7);
    // División de cada equipo en la temporada que se crea: la que dejó el playoff (o su categoría real si es nuevo)
    const elegidos = new Map(((sig ?? base).equipos ?? equiposLiga).map((e) => [e.id, e.division ?? e.categoria]));
    const divDe = (e) => elegidos.get(e.id) ?? e.categoria ?? 'maxima';
    $('equiposSel').innerHTML = Object.entries(CAT).map(([k, t]) => `<p class="nota" style="grid-column:1/-1;margin:6px 0 0"><strong>${t}</strong></p>${equiposLiga.filter((e) => divDe(e) === k)
      .map((e) => `<label><input type="checkbox" name="equipo" value="${e.id}" data-div="${k}" ${elegidos.has(e.id) || !(sig ?? base).equipos ? 'checked' : ''}> ${esc(e.nombre)}</label>`).join('')}`).join('');
    resumenNueva();
  }
  function resumenNueva() {
    const f = $('fNueva'), marcados = [...f.querySelectorAll('input[name=equipo]:checked')], vueltas = Number(f.vueltas.value), dias = Number(f.dias.value);
    const nMax = marcados.filter((c) => c.dataset.div === 'maxima').length, nPri = marcados.length - nMax;
    if (marcados.length < 2 || !f.fecha_inicio.value) { $('nuevaResumen').textContent = 'Elige al menos 2 equipos y una fecha.'; return; }
    const liga = (n) => (n < 2 ? 0 : (n % 2 ? n : n - 1) * vueltas), playoff = nMax > 3 && nPri ? 2 : 0;
    const jornadas = Math.max(liga(nMax), liga(nPri)) + playoff, [y, m, d] = partes(f.fecha_inicio.value);
    $('nuevaResumen').textContent = `Máxima ${nMax} equipos (${liga(nMax)} jornadas) y Primera ${nPri} (${liga(nPri)})${playoff ? ' + 2 de playoff' : ''} → ${jornadas} fines de semana; el último domingo sería el ${largo(iso(y, m - 1, d + (jornadas - 1) * dias))}.`;
  }

  async function verPlan() {
    const anio = Number($('anioObjetivo').value);
    const p = await api(`/api/admin/simulacion/plan?anio=${anio}`);
    $('plan').innerHTML = `<p class="nota">Se simulará jornada por jornada, con el mismo motor, hasta terminar ${p.objetivo}:</p>
      <ul class="plan">${p.temporadas.map((t) => `<li><strong>${t.anio}</strong> · temporada ${t.temporada}: ${t.nueva ? `nueva, ${t.jornadas} jornadas desde el ${esc(t.fecha_inicio)}` : `faltan ${t.jornadas} jornadas (desde la ${t.desde_jornada})`}</li>`).join('')}</ul>
      <p class="nota">Total: ${p.jornadas} jornadas de ${p.equipos} equipos. Cada temporada se guarda al cerrarse; las alertas y novedades se generan como al avanzar a mano.</p>
      <button class="btn" type="button" id="bConfirmar">Confirmar y simular hasta ${p.objetivo}</button>`;
    $('bConfirmar').addEventListener('click', async () => {
      if (!confirm(`Se simularán ${p.jornadas} jornadas en ${p.temporadas.length} temporada(s) hasta terminar ${p.objetivo}. Lo ya simulado no cambia. ¿Continuar?`)) return;
      await api('/api/admin/simulacion/hasta', { anio: p.objetivo, confirmar: true });
      $('plan').innerHTML = '';
      seguirProgreso();
    });
  }

  function seguirProgreso() {
    $('progreso').hidden = false;
    clearInterval(sondeo);
    sondeo = setInterval(leerProgreso, 700);
    leerProgreso();
    controles();
  }
  async function leerProgreso() {
    const p = await api('/api/admin/simulacion/progreso');
    if (p.estado === 'libre') { clearInterval(sondeo); sondeo = null; $('progreso').hidden = true; return; }
    const pct = p.jornadas_total ? Math.round((p.jornadas_hechas / p.jornadas_total) * 100) : 0;
    $('progBarra').firstElementChild.style.width = `${pct}%`;
    $('progBarra').setAttribute('aria-valuenow', String(pct));
    $('progCerradas').innerHTML = (p.cerradas ?? []).map((c) => `<li>${c.anio} cerrada · campeón ${esc(c.campeon)}</li>`).join('');
    if (p.estado === 'en_curso') {
      $('progTexto').textContent = p.temporada ? `Simulando ${p.anio} (temporada ${p.temporada}) · jornada ${p.jornada} de ${p.total} · ${p.jornadas_hechas} de ${p.jornadas_total} jornadas` : 'Preparando…';
      return;
    }
    clearInterval(sondeo); sondeo = null;
    $('progTexto').textContent = p.estado === 'terminado'
      ? `Listo: simulado hasta ${p.objetivo} (${p.jornadas_hechas} jornadas).`
      : `Se detuvo por un error: ${p.error}. Lo confirmado hasta la jornada ${p.jornada ?? 0} de ${p.anio ?? ''} se conserva; la temporada en curso no se presenta como terminada.`;
    $('progTexto').style.color = p.estado === 'error' ? 'var(--error)' : '';
    await cargarTemporadas();
  }

  // --- Eventos ---
  $('rejilla').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-fecha]');
    if (!b) return;
    diaSel = b.dataset.fecha;
    const [y, m] = partes(diaSel);
    if (m - 1 !== mes.m || y !== mes.y) mes = { y, m: m - 1 };
    pintarMes(); pintarDia();
    $('mesGrande').textContent = MESES[mes.m];
    $('dia').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('dia').addEventListener('click', (ev) => { const b = ev.target.closest('[data-jornada]'); if (b) abrirPartido(b.dataset.jornada, b.dataset.indice).catch(() => {}); });
  // Al pasar de diciembre a enero (o al revés) se carga sola la temporada de ese año: no hay que elegirla
  async function moverMes(d) {
    const f = new Date(Date.UTC(mes.y, mes.m + d, 1)), t = temporadas.find((x) => x.anio === f.getUTCFullYear());
    if (!t) return;
    mes = { y: f.getUTCFullYear(), m: f.getUTCMonth() };
    if (t.temporada !== datos.temporada) { diaSel = null; await cargarCalendario(t.temporada, true); } else pintarTodo();
  }
  document.querySelector('.cats').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cat]');
    if (!b || b.dataset.cat === cat) return;
    cat = b.dataset.cat; indexar(); irAProxima(); pintarTodo();
  });
  $('mesAnt').addEventListener('click', () => moverMes(-1).catch(() => {}));
  $('mesSig').addEventListener('click', () => moverMes(1).catch(() => {}));
  $('historial').addEventListener('click', (ev) => { const b = ev.target.closest('[data-ver]'); if (b) verResumen(Number(b.dataset.ver)).catch(() => {}); });
  $('detCuerpo').addEventListener('click', (ev) => { const b = ev.target.closest('[data-calendario]'); if (b) { $('detalle').close(); cargarCalendario(Number(b.dataset.calendario)).catch(() => {}); window.scrollTo({ top: 0, behavior: 'smooth' }); } });
  const avanzar = (completa) => async () => {
    if (completa && !confirm(`Se simularán las ${datos.total - datos.jornada} jornadas que faltan de la temporada ${datos.temporada}. ¿Continuar?`)) return;
    $('bJornada').disabled = $('bResto').disabled = true;
    try { await api('/api/admin/simulacion/avanzar', { desde: datos.jornada, completa }); } catch { /* mensaje arriba */ }
    await cargarTemporadas(datos.temporada);
  };
  $('bJornada').addEventListener('click', avanzar(false));
  $('bResto').addEventListener('click', avanzar(true));
  $('bPlan').addEventListener('click', () => verPlan().catch(() => { $('plan').innerHTML = ''; }));
  $('nueva').addEventListener('toggle', () => { if ($('nueva').open) prepararNueva().catch(() => {}); });
  $('fNueva').addEventListener('input', resumenNueva);
  $('fNueva').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, equipos = [...f.querySelectorAll('input[name=equipo]:checked')].map((c) => Number(c.value));
    if (!confirm(`Se creará la temporada con ${equipos.length} equipos desde el ${largo(f.fecha_inicio.value)}. ¿Continuar?`)) return;
    try {
      const r = await api('/api/admin/simulacion/reiniciar', { confirmar: true, fecha_inicio: f.fecha_inicio.value, vueltas: Number(f.vueltas.value), dias_entre_jornadas: Number(f.dias.value), equipos });
      $('nueva').open = false;
      $('mensaje').textContent = '';
      await cargarTemporadas(r.temporada);
    } catch { /* mensaje arriba */ }
  });
  $('salirAdmin').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/admin/login'; });

  cargarTemporadas(Number(new URLSearchParams(location.search).get('temporada')) || undefined).then(async () => { if ((await api('/api/admin/simulacion/progreso')).estado === 'en_curso') seguirProgreso(); }).catch(() => {});
})();
