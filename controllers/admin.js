// CONTROLLER de la administración por secciones: equipos, canchas, partidos con enlaces, visitas y tablero de cada equipo.
// Todo lo de /api/admin exige rol admin (routes/admin.js); las visitas y el enlace "Ver transmisión" son públicos.
const Admin = require('../models/admin');
const Liga = require('../models/liga');
const Sim = require('../models/simulacion');
const Auditoria = require('../models/auditoria');
const { resumen } = require('../services/simulador');

const idValido = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const ETAPA = 'Segunda Etapa'; // la etapa en juego de la liga real (la misma que muestra el portal)

// Enlaces externos: https, sin credenciales y de un sitio conocido. No se comprueba si la transmisión está en vivo.
const SITIOS = {
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch'],
};
const MAPAS = ['maps.google.com', 'www.google.com', 'google.com', 'goo.gl', 'maps.app.goo.gl', 'www.openstreetmap.org', 'openstreetmap.org', 'waze.com', 'www.waze.com', 'ul.waze.com', 'maps.apple.com'];
function urlSegura(valor, hosts, nombre) {
  let u;
  try { u = new URL(String(valor ?? '').trim()); } catch { return { error: `El enlace de ${nombre} no es una dirección válida` }; }
  if (u.protocol !== 'https:') return { error: 'El enlace debe empezar por https://' };
  if (u.username || u.password) return { error: 'El enlace no puede llevar usuario ni contraseña' };
  if (!hosts.includes(u.hostname.toLowerCase())) return { error: `Solo se admiten enlaces de ${nombre}` };
  if (u.pathname === '/' && !u.search && !u.hash) return { error: 'Pega el enlace concreto, no la página de inicio del sitio' };
  if (u.href.length > 500) return { error: 'El enlace es demasiado largo' };
  return { url: u.href, host: u.hostname.toLowerCase() };
}
exports.validarTransmision = (valor) => {
  const plataforma = Object.keys(SITIOS).find((k) => { try { return SITIOS[k].includes(new URL(String(valor).trim()).hostname.toLowerCase()); } catch { return false; } });
  const r = urlSegura(valor, Object.values(SITIOS).flat(), 'YouTube o Facebook');
  return r.error ? r : { url: r.url, plataforma };
};
exports.validarUbicacion = (valor) => {
  const r = urlSegura(valor, MAPAS, 'mapas (Google Maps, OpenStreetMap, Waze o Apple Maps)');
  if (r.error) return r;
  if ((r.host === 'www.google.com' || r.host === 'google.com') && !new URL(r.url).pathname.startsWith('/maps')) return { error: 'El enlace de Google debe ser de Google Maps' };
  return { url: r.url };
};

// --- Equipos ---
function validarEquipo(b) {
  const d = { nombre: texto(b.nombre, 81), sigla: texto(b.sigla, 11).toUpperCase(), fundado: b.fundado ? texto(b.fundado, 10) : null, categoria: b.categoria ?? 'maxima' };
  if (!['maxima', 'primera'].includes(d.categoria)) return { error: 'La categoría debe ser Máxima o Primera' };
  if (d.nombre.length < 3 || d.nombre.length > 80) return { error: 'El nombre debe tener entre 3 y 80 caracteres' };
  if (d.sigla.length < 2 || d.sigla.length > 4) return { error: 'La sigla debe tener entre 2 y 4 caracteres' };
  if (d.fundado && !/^\d{4}-\d{2}-\d{2}$/.test(d.fundado)) return { error: 'Fecha de fundación inválida' };
  return { d };
}
exports.crearEquipo = async (req, res) => {
  const { d, error } = validarEquipo(req.body);
  if (error) return res.status(400).json({ error });
  if (await Admin.nombreUsado(d.nombre)) return res.status(409).json({ error: 'Ya existe un equipo con ese nombre' });
  const e = await Admin.crearEquipo(d);
  await Auditoria.registrar(req, 'equipo_creado', 'equipo', e.id, { despues: e });
  res.status(201).json(e);
};
exports.archivarEquipo = async (req, res) => {
  const id = idValido(req.params.id);
  if (typeof req.body.archivado !== 'boolean') return res.status(400).json({ error: 'Indica si se archiva o se reactiva' });
  const e = id && await Admin.archivarEquipo(id, req.body.archivado);
  if (!e) return res.status(404).json({ error: 'No existe' });
  await Auditoria.registrar(req, e.archivado ? 'equipo_archivado' : 'equipo_reactivado', 'equipo', id);
  res.json(e);
};

// --- Canchas ---
function validarCancha(b) {
  const d = { nombre: texto(b.nombre, 41), descripcion: texto(b.descripcion, 121) || null, ubicacion_url: null };
  if (d.nombre.length < 2 || d.nombre.length > 40) return { error: 'El nombre debe tener entre 2 y 40 caracteres' };
  if (d.descripcion && d.descripcion.length > 120) return { error: 'La descripción admite hasta 120 caracteres' };
  if (texto(b.ubicacion_url, 600)) {
    const u = exports.validarUbicacion(b.ubicacion_url);
    if (u.error) return { error: u.error };
    d.ubicacion_url = u.url;
  }
  return { d };
}
exports.canchas = async (req, res) => {
  const [lista, e] = await Promise.all([Admin.canchas(), Sim.cargar()]);
  const estadios = await Sim.estadios(e.mundo), sim = new Map();
  for (const j of e.mundo.calendario) for (const p of j.partidos) { const c = estadios.get(p.local); if (c) sim.set(c.id, (sim.get(c.id) ?? 0) + 1); }
  res.json(lista.map((c) => ({ ...c, simulados: sim.get(c.id) ?? 0, temporada_sim: Sim.anioDe(e.temporada) })));
};
exports.crearCancha = async (req, res) => {
  const { d, error } = validarCancha(req.body);
  if (error) return res.status(400).json({ error });
  if (await Admin.canchaUsada(d.nombre, 0)) return res.status(409).json({ error: 'Ya existe una cancha con ese nombre' });
  const c = await Admin.crearCancha(d);
  await Auditoria.registrar(req, 'cancha_creada', 'cancha', c.id, { despues: c });
  res.status(201).json(c);
};
exports.guardarCancha = async (req, res) => {
  const id = idValido(req.params.id), antes = id && await Admin.cancha(id);
  if (!antes) return res.status(404).json({ error: 'No existe' });
  const { d, error } = validarCancha(req.body);
  if (error) return res.status(400).json({ error });
  // El nombre enlaza la cancha con el calendario de la liga: si ya tiene partidos, no se cambia
  if (antes.por_nombre && d.nombre !== antes.nombre) return res.status(409).json({ error: `El nombre "${antes.nombre}" es el que usa la liga en ${antes.por_nombre} partidos: no se puede cambiar. Usa la descripción.` });
  if (await Admin.canchaUsada(d.nombre, id)) return res.status(409).json({ error: 'Ya existe una cancha con ese nombre' });
  const c = await Admin.guardarCancha(id, d);
  await Auditoria.registrar(req, 'cancha_editada', 'cancha', id, { antes, despues: c });
  res.json(c);
};
exports.archivarCancha = async (req, res) => {
  const id = idValido(req.params.id);
  if (typeof req.body.archivada !== 'boolean') return res.status(400).json({ error: 'Indica si se archiva o se reactiva' });
  const c = id && await Admin.archivarCancha(id, req.body.archivada);
  if (!c) return res.status(404).json({ error: 'No existe' });
  await Auditoria.registrar(req, c.archivada ? 'cancha_archivada' : 'cancha_reactivada', 'cancha', id);
  res.json(c);
};

// --- Partidos y enlaces de transmisión (liga real) ---
exports.partidos = async (req, res) => res.json(await Admin.partidos(idValido(req.query.equipo)));
exports.guardarEnlace = async (req, res) => {
  const id = idValido(req.params.id);
  if (!id || !(await Admin.partido(id))) return res.status(404).json({ error: 'El partido no existe' });
  const v = exports.validarTransmision(req.body.url);
  if (v.error) return res.status(400).json({ error: v.error });
  const antes = await Admin.enlace(id);
  const e = await Admin.guardarEnlace(id, v);
  await Auditoria.registrar(req, antes ? 'enlace_editado' : 'enlace_creado', 'partido', id, { antes: antes?.url ?? null, despues: e.url });
  res.json(e);
};
// Cancha de un partido: una registrada y activa, o null para volver a la que publica la liga
exports.asignarCancha = async (req, res) => {
  const id = idValido(req.params.id), antes = id && await Admin.partido(id);
  if (!antes) return res.status(404).json({ error: 'El partido no existe' });
  const canchaId = req.body.cancha_id === null || req.body.cancha_id === '' ? null : idValido(req.body.cancha_id);
  if (canchaId === null && req.body.cancha_id) return res.status(400).json({ error: 'Cancha inválida' });
  if (canchaId) {
    const c = await Admin.cancha(canchaId);
    if (!c) return res.status(404).json({ error: 'La cancha no existe' });
    if (c.archivada) return res.status(409).json({ error: 'Esa cancha está archivada' });
  }
  const p = await Admin.asignarCancha(id, canchaId);
  await Auditoria.registrar(req, 'partido_cancha', 'partido', id, { antes: antes.cancha_id ?? null, despues: canchaId });
  res.json(p);
};
exports.activarEnlace = async (req, res) => {
  const id = idValido(req.params.id);
  if (typeof req.body.activo !== 'boolean') return res.status(400).json({ error: 'Indica si se activa o se desactiva' });
  const e = id && await Admin.activarEnlace(id, req.body.activo);
  if (!e) return res.status(404).json({ error: 'Ese partido no tiene enlace' });
  await Auditoria.registrar(req, e.activo ? 'enlace_activado' : 'enlace_desactivado', 'partido', id);
  res.json(e);
};

// --- Público: visitas y salida a la transmisión ---
exports.visita = async (req, res) => {
  const tipo = req.body?.tipo, id = idValido(req.body?.id);
  if (!id || !['equipo', 'partido'].includes(tipo)) return res.status(400).json({ error: 'Visita inválida' });
  if (tipo === 'equipo' ? !(await Admin.equipoPublico(id)) : !(await Admin.partido(id))) return res.status(404).json({ error: 'No existe' });
  await Admin.registrarVisita(tipo, tipo === 'equipo' ? id : null, tipo === 'partido' ? id : null);
  res.status(204).end();
};
exports.transmision = async (req, res) => {
  const id = idValido(req.params.id), e = id && await Admin.enlaceActivo(id);
  if (!e) return res.status(404).type('text').send('Transmisión no disponible');
  await Admin.registrarVisita('transmision', null, id); // es un clic en el enlace, no una reproducción
  res.redirect(302, e.url);
};

// --- Tablero de un equipo: liga real o temporada simulada, sin mezclar cifras ---
exports.tableroEquipo = async (req, res) => {
  const id = idValido(req.params.id), equipo = id && await Admin.equipo(id);
  if (!equipo) return res.status(404).json({ error: 'El equipo no existe' });
  const modo = req.query.modo === 'sim' ? 'sim' : 'real';
  const [copas, actividad] = await Promise.all([Admin.copasSimuladas(id), Admin.actividad(id)]);
  const comun = {
    equipo, modo, actividad,
    copas: { simuladas: copas.map((c) => ({ temporada: c.temporada, anio: Sim.anioDe(c.temporada) })), oficiales: [] }, // la liga no publica títulos: sin registros
  };
  if (modo === 'real') {
    const [plantilla, tabla, partidos] = await Promise.all([Admin.plantillaReal(id), Liga.posiciones(ETAPA, equipo.categoria), Admin.partidos(id)]); // tabla de su categoría
    const i = tabla.findIndex((t) => t.equipo_id === id), t = tabla[i];
    const jugados = partidos.filter((p) => p.goles_local != null);
    let acumulado = 0;
    const evolucion = jugados.filter((p) => p.etapa === ETAPA).map((p) => { // misma etapa que la tabla de posiciones
      const local = p.local_id === id, gf = local ? p.goles_local : p.goles_visita, gc = local ? p.goles_visita : p.goles_local;
      acumulado += gf > gc ? 3 : gf === gc ? 1 : 0;
      return { etiqueta: `F${p.numero}`, fecha: p.fecha, puntos: acumulado, resultado: gf > gc ? 'G' : gf === gc ? 'E' : 'P' };
    });
    return res.json({ ...comun, etiqueta: `Liga real · ${equipo.categoria === 'primera' ? 'Primera' : 'Máxima'} · ${ETAPA}`,
      resumen: t ? { posicion: i + 1, de: tabla.length, pts: t.pts, pj: t.pj, g: t.pg, e: t.pe, p: t.pp, gf: t.gf, gc: t.gc } : null,
      ultimo: jugados.at(-1) ?? null, proximo: partidos.find((p) => p.goles_local == null) ?? null,
      evolucion, jugadores: plantilla, activos: plantilla.filter((j) => !j.archivado).length });
  }
  const e = await Sim.cargar(), m = e.mundo;
  const nombre = new Map(m.equipos.map((x) => [x.id, x]));
  if (!nombre.has(id)) return res.json({ ...comun, etiqueta: `Temporada simulada ${Sim.anioDe(e.temporada)}`, participa: false });
  const division = nombre.get(id).division ?? 'maxima'; // división de ESTA temporada simulada (puede no ser su categoría real)
  const tabla = m.partidos.length ? resumen(m, division).clasificacion : [];
  const i = tabla.findIndex((x) => x.equipo_id === id), t = tabla[i];
  const jugado = new Map(m.partidos.map((p) => [`${p.jornada}|${p.local}`, p]));
  const lado = (x) => ({ id: x, nombre: nombre.get(x).nombre, logo: nombre.get(x).logo ?? null });
  const suyos = m.calendario.flatMap((j) => j.partidos.filter((p) => p.local === id || p.visita === id).map((p) => {
    const r = jugado.get(`${j.numero}|${p.local}`);
    return { jornada: j.numero, fecha: p.fecha ?? j.fecha, playoff: Boolean(j.playoff), local: lado(p.local), visita: lado(p.visita), marcador: r ? [r.goles_local, r.goles_visita] : null };
  }));
  let acumulado = 0;
  const evolucion = suyos.filter((p) => p.marcador && !p.playoff).map((p) => { // el playoff no suma puntos
    const local = p.local.id === id, [gl, gv] = p.marcador, gf = local ? gl : gv, gc = local ? gv : gl;
    acumulado += gf > gc ? 3 : gf === gc ? 1 : 0;
    return { etiqueta: `J${p.jornada}`, fecha: p.fecha, puntos: acumulado, resultado: gf > gc ? 'G' : gf === gc ? 'E' : 'P' };
  });
  const jugadores = m.jugadores.filter((j) => j.equipo_id === id).map((j) => {
    const s = m.estadisticas[j.id];
    return { id: j.id, nombre: j.nombre, posicion: j.posicion, cantera: j.cantera?.estrellas ?? null, pj: s.pj, minutos: s.minutos, goles: s.goles, asistencias: s.asistencias, amarillas: s.amarillas, rojas: s.rojas };
  }).sort((a, b) => b.goles - a.goles || b.minutos - a.minutos);
  res.json({ ...comun, etiqueta: `Temporada simulada ${Sim.anioDe(e.temporada)} · ${division === 'primera' ? 'Primera' : 'Máxima'} · jornada ${e.jornada} de ${m.calendario.length}`, participa: true, temporada: e.temporada, division,
    resumen: t ? { posicion: i + 1, de: tabla.length, pts: t.pts, pj: t.pj, g: t.g, e: t.e, p: t.p, gf: t.gf, gc: t.gc } : null,
    ultimo: suyos.filter((p) => p.marcador).at(-1) ?? null, proximo: suyos.find((p) => !p.marcador) ?? null,
    evolucion, jugadores, activos: jugadores.length });
};
