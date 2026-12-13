// Avisos en vivo: los públicos llegan a todos; los de novedades, solo a sus destinatarios
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const Eventos = require('../services/eventos');

const conexion = (session) => {
  const req = Object.assign(new EventEmitter(), { session });
  const res = { escrito: '', set() {}, flushHeaders() {}, write(t) { this.escrito += t; } };
  Eventos.suscribir(req, res);
  return { res, cerrar: () => req.emit('close') };
};

test('novedades solo al ojeador indicado; torneo a todos', () => {
  const anon = conexion(undefined), a = conexion({ rol: 'ojeador', uid: 1 }), b = conexion({ rol: 'ojeador', uid: 2 }), adm = conexion({ user: 'admin', uid: 1, rol: 'admin' });
  Eventos.emitir('novedades', [1]);
  assert.match(a.res.escrito, /event: novedades/);
  for (const x of [anon, b, adm]) assert.doesNotMatch(x.res.escrito, /event: novedades/);
  Eventos.emitir('novedades', []);
  assert.strictEqual(a.res.escrito.match(/event: novedades/g).length, 1); // lista vacía: nadie
  Eventos.emitir('torneo');
  for (const x of [anon, a, b, adm]) assert.match(x.res.escrito, /event: torneo\ndata: \{\}/); // sin datos: cada uno vuelve a consultar
  for (const x of [anon, a, b, adm]) x.cerrar();
  assert.strictEqual(Eventos.conectados(), 0);
});
