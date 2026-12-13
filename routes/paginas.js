// RUTAS de páginas: bienvenida pública, accesos por rol y paneles. La autorización de cada panel se decide aquí, en el servidor.
const express = require('express');
const path = require('path');

const router = express.Router();
const vista = (res, nombre) => res.sendFile(path.join(__dirname, '..', 'views', nombre));
const PANEL = { admin: '/admin', ojeador: '/ojeador' };
// session.user = administrador (usuario de .env o cuenta con rol admin)
const rolDe = (s) => (s?.user ? 'admin' : s?.rol);

const inicio = (s) => (s?.uid && s.correoOk === false ? '/verificacion' : PANEL[rolDe(s)]);

router.get('/', (req, res) => (inicio(req.session) ? res.redirect(inicio(req.session)) : vista(res, 'bienvenida.html')));
router.get('/inicio', (req, res) => vista(res, 'bienvenida.html')); // bienvenida pública aunque haya sesión (puerto del portal)
router.get(['/login.html', '/index.html'], (req, res) => res.redirect('/'));

router.get('/torneo', (req, res) => vista(res, 'torneo.html')); // público, con o sin sesión
router.get('/demostracion/partidos/:temporada/:jornada/:indice', (req, res) => vista(res, 'demostracion.html')); // partido simulado: sin transmisión real
router.get('/transmision/:id', (req, res, next) => require('../controllers/admin').transmision(req, res).catch(next)); // cuenta el clic y redirige
router.get(['/futbolista', '/futbolista/acceso', '/futbolista/registro'], (req, res) => res.redirect('/torneo')); // enlaces antiguos
router.get('/ojeador/acceso', (req, res) => vista(res, 'acceso.html'));
router.get('/ojeador/registro', (req, res) => vista(res, 'registro.html'));
router.get('/recuperar', (req, res) => vista(res, 'recuperar.html'));
router.get('/restablecer', (req, res) => vista(res, 'restablecer.html'));
router.get('/verificar', (req, res) => vista(res, 'verificar.html')); // enlace del correo: se confirma al pulsar el botón
router.get('/terminos', (req, res) => vista(res, 'terminos.html'));
router.get('/verificacion', (req, res) => (!req.session.uid ? res.redirect('/')
  : req.session.correoOk === false ? vista(res, 'verificacion.html') : res.redirect(PANEL[req.session.rol] ?? '/torneo')));
router.get('/admin/login', (req, res) => (req.session.user ? res.redirect('/admin') : vista(res, 'admin-login.html')));

const panel = (rol, archivo, acceso) => (req, res) => {
  if (rolDe(req.session) !== rol) return res.redirect(acceso);
  if (req.session.uid && req.session.correoOk === false) return res.redirect('/verificacion');
  vista(res, archivo);
};
router.get('/admin', panel('admin', 'admin.html', '/admin/login')); // views/index.html (panel social antiguo) ya no se sirve
router.get('/admin/cuentas', panel('admin', 'admin-cuentas.html', '/admin/login'));
router.get('/admin/gestion', panel('admin', 'admin-gestion.html', '/admin/login'));
router.get('/admin/calendario', panel('admin', 'admin-calendario.html', '/admin/login'));
router.get('/ojeador', panel('ojeador', 'ojeador.html', '/ojeador/acceso'));

module.exports = router;
