// RUTAS del ojeador: perfil y preferencias para cualquier ojeador; el resto exige cuenta VERIFICADA
const express = require('express');
const O = require('../controllers/ojeadores');
const { requiereRol } = require('../middleware/auth');

const router = express.Router();
const w = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const soloOjeador = requiereRol('ojeador');

router.get('/portal/sesion', w(O.sesionPortal)); // sin sesión: { ojeador: null }
router.get('/ojeador/perfil', soloOjeador, w(O.perfil));
router.put('/ojeador/preferencias', soloOjeador, w(O.preferencias));

router.get('/ojeador/equipos', soloOjeador, O.requiereVerificado, w(O.equipos));
router.get('/ojeador/jugadores', soloOjeador, O.requiereVerificado, w(O.buscar));
router.get('/ojeador/jugadores/:id', soloOjeador, O.requiereVerificado, w(O.jugador));
router.get('/ojeador/seguimiento', soloOjeador, O.requiereVerificado, w(O.seguimiento));
router.post('/ojeador/seguimiento/:id', soloOjeador, O.requiereVerificado, w(O.seguir));
router.delete('/ojeador/seguimiento/:id', soloOjeador, O.requiereVerificado, w(O.dejar));

// Escenario SIMULADO (jugadores ficticios): separado de la liga real
const S = require('../controllers/simulacion');
router.get('/ojeador/simulacion', soloOjeador, O.requiereVerificado, w(S.estado));

router.get('/ojeador/simulacion/jugadores/:id', soloOjeador, O.requiereVerificado, w(S.detalle));
router.post('/ojeador/simulacion/seguimiento/:id', soloOjeador, O.requiereVerificado, w(S.seguir));
router.delete('/ojeador/simulacion/seguimiento/:id', soloOjeador, O.requiereVerificado, w(S.dejar));

// Panel principal: búsqueda, recomendaciones, ficha con historial, procesos, novedades, plantilla del club, comparación y costos
const P = require('../controllers/panel');
const v = [soloOjeador, O.requiereVerificado];
router.get('/ojeador/panel', v, w(P.panel));
router.get('/ojeador/busqueda', v, w(P.busqueda));
router.put('/ojeador/busqueda', v, w(P.guardarBusqueda));
router.get('/ojeador/recomendados', v, w(P.recomendados));
router.get('/ojeador/ficha/:id', v, w(P.ficha));
router.post('/ojeador/ficha/:id/observaciones', v, w(P.observar));
router.get('/ojeador/procesos', v, w(P.procesos));
router.put('/ojeador/procesos/:id', v, w(P.cambiarProceso));
router.get('/ojeador/novedades', v, w(P.novedades));
router.post('/ojeador/novedades/leidas', v, w(P.leerNovedades));
router.get('/ojeador/plantilla', v, w(P.plantilla));
router.get('/ojeador/comparar/:id', v, w(P.comparar));
router.post('/ojeador/comparaciones', v, w(P.guardarComparacion));
router.put('/ojeador/escenarios', v, w(P.guardarEscenario));

module.exports = router;
