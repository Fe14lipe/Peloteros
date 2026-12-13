// Avisos en vivo (Server-Sent Events). La base de datos es la fuente de verdad: se emite DESPUÉS de confirmar y el aviso
// no lleva datos; el navegador vuelve a pedir lo que su sesión le permite ver. EventSource reconecta solo.
// ponytail: conexiones en memoria de un solo proceso; con varias instancias haría falta LISTEN/NOTIFY de PostgreSQL.
const clientes = new Set();

exports.suscribir = (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  // Solo un ojeador con sesión de portal recibe avisos personales; el resto, solo los públicos
  const c = { res, uid: req.session?.rol === 'ojeador' ? req.session.uid : null };
  clientes.add(c);
  const latido = setInterval(() => res.write(': ping\n\n'), 25000); // mantiene viva la conexión detrás de proxies
  req.on('close', () => { clearInterval(latido); clientes.delete(c); });
};

// tipo: 'torneo' (datos públicos, a todos) o 'novedades' (solo a los usuarios indicados)
exports.emitir = (tipo, usuarios = null) => {
  const para = usuarios && new Set(usuarios);
  if (para && !para.size) return;
  for (const c of clientes) if (!para || para.has(c.uid)) c.res.write(`event: ${tipo}\ndata: {}\n\n`);
};

exports.conectados = () => clientes.size;
