// RUTAS de la administración por secciones (todas exigen rol admin en el servidor)
const express = require('express');
const A = require('../controllers/admin');
const { requiereRol } = require('../middleware/auth');

const router = express.Router();
const w = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const admin = requiereRol('admin');

router.post('/admin/datos/equipos', admin, w(A.crearEquipo));
router.post('/admin/datos/equipos/:id/archivo', admin, w(A.archivarEquipo));
router.get('/admin/equipos/:id/tablero', admin, w(A.tableroEquipo));
router.get('/admin/canchas', admin, w(A.canchas));
router.post('/admin/canchas', admin, w(A.crearCancha));
router.put('/admin/canchas/:id', admin, w(A.guardarCancha));
router.post('/admin/canchas/:id/archivo', admin, w(A.archivarCancha));
router.get('/admin/partidos', admin, w(A.partidos));
router.put('/admin/partidos/:id/enlace', admin, w(A.guardarEnlace));
router.put('/admin/partidos/:id/cancha', admin, w(A.asignarCancha));
router.post('/admin/partidos/:id/enlace/activo', admin, w(A.activarEnlace));
// Públicas: registrar una visita (sin datos personales) y salir a la transmisión configurada
router.post('/publico/visitas', w(A.visita));

module.exports = router;
