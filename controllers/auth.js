// CONTROLLER: registro, inicio de sesión, correo y contraseña, ojeadores verificados y vínculo cuenta-jugador
const Usuario = require('../models/usuarios');
const Token = require('../models/tokens');
const Auditoria = require('../models/auditoria');
const correo = require('../services/correo');
const V = require('../services/validaciones');
const { hashear, verificar, validarClave } = require('../services/password');
const { crearLimitador } = require('../middleware/limiteIntentos');

const limitador = crearLimitador({ max: 5, ventanaMs: 15 * 60 * 1000 });
const envios = crearLimitador({ max: 3, ventanaMs: 15 * 60 * 1000 }); // reenvíos y recuperación
const altas = crearLimitador({ max: 20, ventanaMs: 60 * 60 * 1000 });
const idValido = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);
const regenerar = (req) => new Promise((ok, mal) => req.session.regenerate((e) => (e ? mal(e) : ok())));
const DEMASIADOS = { error: 'Demasiados intentos. Intenta de nuevo en unos minutos' };
const MARCADOS = 'Revisa los campos marcados';
const PANEL = { admin: '/admin', ojeador: '/ojeador', jugador: '/torneo' }; // los futbolistas ya no tienen panel: consultan el portal
let hashFalso; // para gastar el mismo tiempo cuando el correo no existe (evita adivinar qué correos están registrados)

async function iniciarSesion(req, id) {
  const v = await Usuario.vigencia(id);
  await regenerar(req); // id de sesión nuevo: evita fijación de sesión
  Object.assign(req.session, { uid: id, rol: v.rol, version: v.sesion_version, correoOk: v.email_verificado });
  if (v.rol === 'admin') req.session.user = (await Usuario.porId(id)).email; // las rutas del panel de administración usan session.user
  return v.email_verificado ? PANEL[v.rol] : '/verificacion';
}

// Un fallo del proveedor no rompe la petición: se puede pedir el reenvío
const avisar = (para, asunto, texto) => correo.enviar(para, asunto, texto).catch((e) => console.error('No se pudo enviar el correo:', e.message));

async function enviarVerificacion(u) {
  const token = await Token.crear(u.id, 'verificar', 24 * 60);
  await avisar(u.email, 'Confirma tu correo en Peloteros', `Hola ${u.nombre}:\n\nAbre este enlace para confirmar tu correo (vale 24 horas y una sola vez):\n${correo.urlBase()}/verificar?token=${token}\n\nSi no creaste la cuenta, ignora este mensaje.`);
}

exports.opciones = async (req, res) => res.json({ clubes: await Usuario.clubes() });

exports.registro = async (req, res) => {
  if (req.body?.rol !== 'ojeador') return res.status(400).json({ error: 'Solo los ojeadores crean cuenta. El torneo se consulta sin registro.' });
  if (altas.bloqueado(req.ip)) return res.status(429).json(DEMASIADOS);
  const { datos, campos } = V.registro(req.body ?? {});
  const malo = (c) => res.status(400).json({ error: MARCADOS, campos: c });
  if (Object.keys(campos).length) return malo(campos);
  // el club debe existir
  const clubes = await Usuario.clubes();
  if (datos.clubId && !clubes.some((c) => c.id === datos.clubId)) return malo({ club_id: 'Ese club no existe' });
  try {
    altas.fallo(req.ip);
    const { password, ...resto } = datos;
    const id = await Usuario.crear({ ...resto, hash: await hashear(password), terminos: V.TERMINOS_VERSION });
    const destino = await iniciarSesion(req, id);
    await Auditoria.registrar(req, 'registro', 'usuario', id, { rol: datos.rol });
    const u = await Usuario.porId(id);
    await enviarVerificacion(u);
    res.status(201).json({ ...u, destino });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo', campos: { email: 'Ya existe una cuenta con ese correo' } });
    throw e;
  }
};

exports.login = async (req, res) => {
  const email = String(req.body.email ?? '').trim().toLowerCase();
  const clave = String(req.body.password ?? '');
  const llave = `${req.ip}|${email}`;
  if (limitador.bloqueado(llave)) return res.status(429).json(DEMASIADOS);
  const u = email ? await Usuario.porEmail(email) : null;
  hashFalso ??= await hashear('contraseña-que-nadie-usa');
  const ok = await verificar(clave, u ? u.password_hash : hashFalso);
  if (!u || !ok) {
    limitador.fallo(llave);
    await Auditoria.registrar(req, 'login_fallido', 'usuario', u?.id ?? null, { email });
    return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
  }
  if (u.estado !== 'activo') return res.status(403).json({ error: 'La cuenta está suspendida' });
  // cada formulario indica su rol; se comprueba solo tras validar la contraseña (no revela qué cuentas existen)
  // La sesión de administración solo admite administradores y la del portal nunca los admite (cada una tiene su cookie)
  const esperado = req.esAdmin ? 'admin' : req.body.rol;
  if ((esperado && esperado !== u.rol) || (!req.esAdmin && u.rol === 'admin')) return res.status(403).json({ error: 'Esta cuenta no corresponde a este acceso' });
  limitador.exito(llave);
  await Usuario.registrarLogin(u.id);
  const destino = await iniciarSesion(req, u.id);
  await Auditoria.registrar(req, 'login', 'usuario', u.id);
  res.json({ ...await Usuario.porId(u.id), destino });
};

exports.logout = (req, res) => req.session.destroy(() => res.json({ ok: true }));
exports.yo = async (req, res) => res.json(await Usuario.porId(req.session.uid));

exports.confirmarCorreo = async (req, res) => {
  const id = await Token.consumir(req.body.token, 'verificar');
  if (!id) return res.status(400).json({ error: 'El enlace no es válido, ya se usó o caducó. Pide uno nuevo.' });
  await Usuario.marcarVerificado(id);
  if (req.session.uid === id) req.session.correoOk = true;
  await Auditoria.registrar(req, 'correo_verificado', 'usuario', id);
  res.json({ ok: true, destino: req.session.uid === id ? PANEL[req.session.rol] : '/' });
};

exports.reenviar = async (req, res) => {
  const llave = `v|${req.session.uid}`;
  if (envios.bloqueado(llave)) return res.status(429).json(DEMASIADOS);
  const u = await Usuario.porId(req.session.uid);
  if (u.email_verificado) return res.json({ ok: true, mensaje: 'Tu correo ya está verificado' });
  envios.fallo(llave);
  await enviarVerificacion(u);
  res.json({ ok: true, mensaje: 'Te enviamos un enlace nuevo. El anterior ya no sirve.' });
};

exports.recuperar = async (req, res) => {
  const email = V.correo(req.body.email);
  if (!email) return res.status(400).json({ error: MARCADOS, campos: { email: 'Correo inválido' } });
  const llave = `r|${req.ip}|${email}`;
  if (envios.bloqueado(llave)) return res.status(429).json(DEMASIADOS);
  envios.fallo(llave);
  // Se responde antes de buscar la cuenta: la respuesta y su demora son iguales exista o no
  res.json({ ok: true, mensaje: 'Si ese correo tiene una cuenta, recibirá un enlace para cambiar la contraseña.' });
  try {
    const u = await Usuario.porEmail(email);
    if (!u || u.estado !== 'activo') return;
    const token = await Token.crear(u.id, 'clave', 60);
    await avisar(u.email, 'Cambia tu contraseña de Peloteros', `Hola ${u.nombre}:\n\nPara elegir una contraseña nueva abre este enlace (vale 1 hora y una sola vez):\n${correo.urlBase()}/restablecer?token=${token}\n\nSi no lo pediste, ignora este mensaje.`);
  } catch (e) { console.error('Recuperación:', e.message); }
};

exports.restablecer = async (req, res) => {
  const { token, password, confirmacion } = req.body;
  const campos = {};
  const err = validarClave(password);
  if (err) campos.password = err;
  if (password !== confirmacion) campos.confirmacion = 'Las contraseñas no coinciden';
  if (Object.keys(campos).length) return res.status(400).json({ error: MARCADOS, campos });
  const id = await Token.consumir(token, 'clave');
  if (!id) return res.status(400).json({ error: 'El enlace no es válido, ya se usó o caducó. Pide uno nuevo.' });
  await Usuario.cambiarClave(id, await hashear(password));
  await Auditoria.registrar(req, 'clave_restablecida', 'usuario', id);
  res.json({ ok: true });
};

// --- Ojeadores: la vinculación con un club NO es oficial hasta que un administrador la verifica ---
exports.ojeadores = async (req, res) => {
  const v = req.query.verificacion;
  if (v && !['sin_verificar', 'verificado', 'rechazado', 'suspendido'].includes(v)) return res.status(400).json({ error: 'Filtro inválido' });
  res.json(await Usuario.ojeadores(v));
};

exports.verificarOjeador = async (req, res) => {
  const id = idValido(req.params.id);
  const { decision } = req.body;
  const nota = String(req.body.nota ?? '').trim().slice(0, 200) || null;
  if (!id) return res.status(400).json({ error: 'Id inválido' });
  if (!['verificado', 'rechazado', 'suspendido'].includes(decision)) return res.status(400).json({ error: 'La decisión debe ser verificado, rechazado o suspendido' });
  const r = await Usuario.resolverOjeador(id, decision, req.session.uid ?? null, nota);
  if (!r) return res.status(404).json({ error: 'El ojeador no existe' });
  await Auditoria.registrar(req, 'ojeador_' + decision, 'usuario', id, { nota });
  res.json({ ok: true });
};

// --- Vínculos pedidos antes de retirar el registro de futbolistas: el administrador todavía puede resolverlos ---
exports.vinculos = async (req, res) => res.json(await Usuario.solicitudes(req.query.estado));

exports.resolverVinculo = async (req, res) => {
  const id = idValido(req.params.id);
  const { decision, consentimiento } = req.body;
  if (!id) return res.status(400).json({ error: 'Id inválido' });
  if (!['aprobada', 'rechazada'].includes(decision)) return res.status(400).json({ error: 'La decisión debe ser aprobada o rechazada' });
  const jugadorId = req.body.jugador_id ? idValido(req.body.jugador_id) : undefined;
  if (req.body.jugador_id && !jugadorId) return res.status(400).json({ error: 'Id de jugador inválido' });
  const r = await Usuario.resolverSolicitud(id, decision, req.session.uid ?? null, { jugadorId, consentimiento: consentimiento === true });
  if (r.error) return res.status(r.status).json({ error: r.error });
  await Auditoria.registrar(req, 'vinculo_' + decision, 'jugador', r.solicitud.jugador_id, { cuenta: r.solicitud.usuario_id });
  res.json({ ok: true });
};

// Datos privados del propio jugador (la cédula completa solo la ve su dueño o un administrador)
exports.misDatos = async (req, res) => res.json(await Usuario.datosPrivadosJugador(idValido(req.params.id)));

exports.auditoria = async (req, res) => res.json(await require('../models/auditoria').recientes(Number(req.query.limite) || 50));

exports._limitador = limitador; // solo para pruebas
exports.duenoDeJugador = (req) => (idValido(req.params.id) ? Usuario.duenoDeJugador(idValido(req.params.id)) : undefined);
