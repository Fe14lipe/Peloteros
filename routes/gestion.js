// RUTAS de alertas, observaciones, solicitudes y administración. Cada una declara quién puede usarla.
const express = require('express');
const G = require('../controllers/gestion');
const { requiereRol } = require('../middleware/auth');
const { requiereVerificado } = require('../controllers/ojeadores');

const router = express.Router();
const w = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const ojeador = [requiereRol('ojeador'), requiereVerificado];
const admin = requiereRol('admin');

router.get('/ojeador/alertas', ojeador, w(G.alertas));
router.post('/ojeador/alertas/vistas', ojeador, w(G.alertasVistas));
router.get('/ojeador/observaciones/:ambito/:id', ojeador, w(G.observaciones));
router.post('/ojeador/observaciones/:ambito/:id', ojeador, w(G.anotar));
router.delete('/ojeador/observaciones/:id', ojeador, w(G.borrarObservacion));
router.get('/ojeador/solicitudes', ojeador, w(G.misSolicitudes));
router.post('/ojeador/solicitudes', ojeador, w(G.solicitar));
router.get('/ojeador/solicitudes/equipos', ojeador, w(G.equiposSolicitud));
router.get('/ojeador/solicitudes/equipos/:ambito/:id', ojeador, w(G.plantillaSolicitud));

router.get('/admin/solicitudes', admin, w(G.solicitudes));
router.post('/admin/solicitudes/:id/estado', admin, w(G.avanzarSolicitud));
router.get('/admin/representantes', admin, w(G.representantes));
router.post('/admin/representantes', admin, w(G.crearRepresentante));
router.post('/admin/representantes/:id/activo', admin, w(G.activarRepresentante));
router.get('/admin/simulacion', admin, w(G.simulacion));
router.post('/admin/simulacion/avanzar', admin, w(G.avanzarSimulacion));
router.post('/admin/simulacion/reiniciar', admin, w(G.reiniciarSimulacion));
router.get('/admin/simulacion/plan', admin, w(G.planHasta));
router.post('/admin/simulacion/hasta', admin, w(G.hasta));
router.get('/admin/simulacion/progreso', admin, G.progreso);
router.get('/admin/simulacion/temporadas', admin, w(G.temporadasSim));
router.get('/admin/simulacion/calendario', admin, w(G.calendarioSim));
router.get('/admin/simulacion/partido', admin, w(G.partidoSim));
router.get('/admin/simulacion/resumen', admin, w(G.resumenTemporada));
router.get('/admin/tablero', admin, w(G.tablero));
router.post('/admin/parametros', admin, w(G.parametros));
router.get('/admin/datos/equipos', admin, w(G.datosEquipos));
router.put('/admin/datos/equipos/:id', admin, w(G.guardarEquipo));
router.get('/admin/datos/equipos/:id/jugadores', admin, w(G.datosPlantilla));
router.post('/admin/datos/jugadores', admin, w(G.crearJugador));
router.put('/admin/datos/jugadores/:id', admin, w(G.guardarJugador));
router.post('/admin/datos/jugadores/:id/archivo', admin, w(G.archivarJugador));
router.post('/admin/novedades/prueba', admin, w(require('../controllers/panel').eventoPrueba));

module.exports = router;
