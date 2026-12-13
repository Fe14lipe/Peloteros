// RUTAS públicas: solo lectura, sin sesión
const express = require('express');
const P = require('../controllers/publico');

const router = express.Router();
const w = (fn) => (req, res, next) => fn(req, res, next).catch(next);
router.get('/publico/torneo', w(P.torneo));
router.get('/publico/equipos/:id', w(P.equipo));
router.get('/publico/jugadores/:id', w(P.jugador));
router.get('/publico/liga/partidos/:id', w(P.partidoReal));
router.get('/publico/simulacion', w(P.simulacion));
router.get('/publico/demostracion/:temporada/:jornada/:indice', w(P.demostracion));
router.get('/publico/partidos/:jornada/:indice', w(P.partido));
router.get('/publico/cantera/:id', w(P.cantera));

module.exports = router;
