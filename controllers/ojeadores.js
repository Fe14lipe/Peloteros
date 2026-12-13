// CONTROLLER: funciones del ojeador. Todo se valida en el servidor; las funciones de scouting exigen una cuenta VERIFICADA.
const Ojeador = require('../models/ojeadores');
const Auditoria = require('../models/auditoria');
const { promesa, PESOS } = require('./promesa');
const temas = require('../config/temas');

const GRUPOS = ['POR', 'DEF', 'MED', 'DEL'];
const ETIQUETA_DEMO = 'Ojeador ficticio — cuenta de demostración';
const idValido = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);

// Solo los ojeadores aprobados usan las funciones protegidas (búsqueda, seguimiento, invitaciones)
exports.requiereVerificado = async (req, res, next) => {
  try {
    const p = await Ojeador.perfil(req.session.uid);
    if (!p || p.estado !== 'activo') return res.status(403).json({ error: 'Cuenta no disponible' });
    if (p.verificacion !== 'verificado') {
      const msg = { sin_verificar: 'Tu cuenta está pendiente de revisión', rechazado: 'Tu verificación fue rechazada', suspendido: 'Tu cuenta está suspendida' };
      return res.status(403).json({ error: `${msg[p.verificacion] ?? 'Cuenta no verificada'}: esta función requiere un ojeador verificado` });
    }
    next();
  } catch (e) { next(e); }
};

// Qué ve el ojeador de un jugador: datos deportivos básicos. Sin cédula, sin código interno, sin cuenta. "Sin evaluar" si faltan datos.
const publico = (j) => {
  const p = promesa(j);
  return {
    id: j.id, nombre: j.nombre, equipo_id: j.equipo_id, equipo: j.equipo, posicion: j.posicion, edad: j.edad, origen: j.origen, etiqueta_liga: j.etiqueta_liga,
    revisar_nombre: j.revisar, siguiendo: j.siguiendo,
    evaluado: p !== null, promesa: p ? p.puntaje : null, // un jugador sin edad o sin atributos NO se clasifica: queda "sin evaluar"
    etiqueta_datos: j.origen === 'importado' ? 'Importado de la liga (sin estadísticas)' : j.origen === 'simulado' ? 'Datos simulados' : j.origen === 'demostracion' ? 'Datos de demostración' : 'Registrado manualmente',
  };
};

exports.perfil = async (req, res) => {
  const p = await Ojeador.perfil(req.session.uid);
  if (!p) return res.status(404).json({ error: 'No existe el perfil' });
  res.json({ ...p, etiqueta: p.es_demo ? (p.descripcion?.startsWith('Cuenta de demostración') ? 'Cuenta de demostración; afiliación simulada' : ETIQUETA_DEMO) : null,
    tema: temas[p.club_catalogo] ?? null, // el tema sale del club de la cuenta, no del navegador
    aviso_acreditacion: p.acreditacion ? 'Acreditación declarada por el usuario: no está validada ante ninguna entidad' : null,
    aviso_verificacion: p.es_demo ? 'Aprobación de demostración: no equivale a una verificación profesional real' : null });
};

exports.preferencias = async (req, res) => {
  const posiciones = Array.isArray(req.body.posiciones) ? [...new Set(req.body.posiciones)] : null;
  const edadMin = Number(req.body.edadMin), edadMax = Number(req.body.edadMax);
  const zona = String(req.body.zona ?? '').trim().slice(0, 80);
  if (!posiciones || posiciones.some((x) => !GRUPOS.includes(x))) return res.status(400).json({ error: 'Las posiciones deben ser POR, DEF, MED o DEL' });
  if (!Number.isInteger(edadMin) || !Number.isInteger(edadMax) || edadMin < 14 || edadMax > 60 || edadMin > edadMax) return res.status(400).json({ error: 'Rango de edad inválido (14 a 60, mínimo <= máximo)' });
  if (!zona) return res.status(400).json({ error: 'Indica la zona de observación' });
  await Ojeador.guardarPreferencias(req.session.uid, { posiciones, edadMin, edadMax, zona });
  await Auditoria.registrar(req, 'ojeador_preferencias', 'usuario', req.session.uid);
  res.json({ ok: true });
};

exports.equipos = async (req, res) => res.json(await Ojeador.equiposConJugadores());

exports.buscar = async (req, res) => {
  const texto = String(req.query.q ?? '').trim().slice(0, 60);
  const equipoId = req.query.equipo_id ? idValido(req.query.equipo_id) : null;
  const grupo = req.query.grupo || null;
  const pagina = Math.max(1, Number(req.query.pagina) || 1);
  if (req.query.equipo_id && !equipoId) return res.status(400).json({ error: 'Equipo inválido' });
  if (grupo && !GRUPOS.includes(grupo)) return res.status(400).json({ error: 'Posición inválida' });
  const limite = 30;
  const { total, filas } = await Ojeador.buscar(req.session.uid, { texto, equipoId, grupo, limite, desplazamiento: (pagina - 1) * limite });
  res.json({ total, pagina, por_pagina: limite, jugadores: filas.map(publico) });
};

exports.jugador = async (req, res) => {
  const id = idValido(req.params.id);
  const j = id && await Ojeador.jugador(req.session.uid, id);
  if (!j) return res.status(404).json({ error: 'El jugador no existe' });
  const pr = promesa(j);
  res.json({ ...publico(j), componentes: pr ? ['ritmo', 'tiro', 'pase'].map((k, i) => ({ componente: k, valor: j[k], peso: PESOS[j.posicion][i] * 10 })) : [], bono_juventud: pr?.bono ?? null });
};

exports.seguir = async (req, res) => {
  const id = idValido(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id inválido' });
  const filas = await Ojeador.seguir(req.session.uid, id);
  if (!filas.length && !(await Ojeador.jugador(req.session.uid, id))) return res.status(404).json({ error: 'El jugador no existe' });
  res.status(filas.length ? 201 : 200).json({ ok: true, yaLoSeguias: !filas.length });
};

exports.dejar = async (req, res) => {
  const id = idValido(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id inválido' });
  await Ojeador.dejar(req.session.uid, id); // solo borra filas del propio ojeador
  res.json({ ok: true });
};

exports.seguimiento = async (req, res) => res.json((await Ojeador.seguimiento(req.session.uid)).map((j) => ({ ...publico(j), nivel: j.nivel, desde: j.creado_en })));

// Estado de la sesión del PORTAL para la cabecera unificada. Sin sesión de ojeador responde { ojeador: null } (no es un error).
// Nunca refleja la sesión de administración: esa vive en otra cookie.
exports.sesionPortal = async (req, res) => {
  const p = req.session?.rol === 'ojeador' && await Ojeador.perfil(req.session.uid);
  if (!p || p.estado !== 'activo') return res.json({ ojeador: null });
  const verificado = p.verificacion === 'verificado' && req.session.correoOk !== false;
  res.json({ ojeador: { nombre: p.nombre, club: p.club, tema: temas[p.club_catalogo] ?? null, demo: p.es_demo, verificado,
    no_leidas: verificado ? await require('../models/novedades').noLeidas(p.id) : 0 } });
};
