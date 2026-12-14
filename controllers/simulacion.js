// CONTROLLER: temporada simulada para ojeadores verificados (equipos y plantillas reales; actuaciones generadas). Solo lo observable.
const Sim = require('../models/simulacion');
const Ojeador = require('../models/ojeadores');
const scouting = require('../services/scouting');
const { resumen } = require('../services/simulador');
const liga = require('../config/liga');

const idValido = (v) => (/^\d{1,6}$/.test(String(v)) ? Number(v) : null);

exports.estado = async (req, res) => {
  const [e, p] = await Promise.all([Sim.cargar(), Ojeador.perfil(req.session.uid)]);
  const base = { etiqueta: liga.etiquetaSimulado, liga: liga.nombre, };
  if (!e || e.jornada === 0) return res.json({ ...base, jornada: 0, total: e?.mundo.calendario.length ?? null, clasificacion: [], alertas: [], jugadores: [] });
  const seguidos = await Sim.seguidos(req.session.uid, e.id);
  const todos = scouting.jugadores(e.mundo).map((j) => ({ ...j, siguiendo: seguidos.has(j.id), coincide: scouting.coincide(p, j) }));
  const porId = new Map(todos.map((j) => [j.id, j]));
  res.json({
    ...base, jornada: e.jornada, total: e.mundo.calendario.length, fecha: e.mundo.historial.at(-1).fecha,
    equipos: e.mundo.equipos.map((q) => ({ id: q.id, nombre: q.nombre, logo: q.logo ?? null, division: q.division ?? 'maxima', jugadores: e.mundo.jugadores.filter((j) => j.equipo_id === q.id).length })),
    clasificacion: resumen(e.mundo).clasificacion,
    clasificaciones: { maxima: resumen(e.mundo, 'maxima').clasificacion, primera: resumen(e.mundo, 'primera').clasificacion },
    jugadores: todos,
  });
};

exports.detalle = async (req, res) => {
  const id = idValido(req.params.id);
  const e = id && await Sim.cargar();
  const d = e && e.jornada > 0 && scouting.detalle(e.mundo, id);
  if (!d) return res.status(404).json({ error: 'El jugador no existe en el escenario' });
  res.json(d);
};

exports.seguir = async (req, res) => {
  const id = idValido(req.params.id);
  const e = id && await Sim.cargar();
  if (!e || !e.mundo.jugadores.some((j) => j.id === id)) return res.status(404).json({ error: 'El jugador no existe en el escenario' });
  await Sim.seguir(req.session.uid, e.id, id);
  res.json({ ok: true });
};

exports.dejar = async (req, res) => {
  const id = idValido(req.params.id);
  const e = id && await Sim.cargar();
  if (!e) return res.status(404).json({ error: 'El jugador no existe en el escenario' });
  await Sim.dejar(req.session.uid, e.id, id);
  res.json({ ok: true });
};
