// CONTROLLER: rutas, autenticación y lógica del CRUD
const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const path = require('path');

// Credenciales y secretos viven en .env (no se sube a Git). Ver .env.example
try { process.loadEnvFile(); } catch { /* sin .env: se usan variables del sistema */ }
const { ADMIN_USER, ADMIN_PASSWORD_HASH, SESSION_SECRET, PORT = 3000 } = process.env;
if (!ADMIN_USER || !ADMIN_PASSWORD_HASH || !SESSION_SECRET) {
  console.error('Faltan variables en .env (ADMIN_USER, ADMIN_PASSWORD_HASH, SESSION_SECRET). Copia .env.example a .env');
  process.exit(1);
}

const app = express();
const md5 = (texto) => crypto.createHash('md5').update(texto).digest('hex');

const Liga = require('./controllers/liga');
const Social = require('./controllers/social');
const Jugadores = require('./controllers/jugadores');
const Convocatorias = require('./controllers/convocatorias');
const Streams = require('./controllers/streams'); // los streams viven en PostgreSQL (models/)
const users = [{ username: ADMIN_USER, password: ADMIN_PASSWORD_HASH }]; // la contraseña se guarda encriptada (MD5)

// Middlewares 
app.use(express.json());
const prod = process.env.NODE_ENV === 'production';
if (prod) app.set('trust proxy', 1); // detrás del proxy HTTPS de Render
// Dos sesiones independientes en el mismo navegador: portal (ojeadores) y administración. Cada una tiene su cookie y su
// almacén, así que iniciar o cerrar una no toca la otra. La ruta decide cuál se usa; la autorización sigue en cada endpoint.
const opcionesSesion = { secret: SESSION_SECRET, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: prod } };
const sesionPortal = session({ ...opcionesSesion, name: 'peloteros.portal' });
const sesionAdmin = session({ ...opcionesSesion, name: 'peloteros.admin' });
// /admin…, /api/admin… y la API antigua del panel de administración (index.html)
const RUTA_ADMIN = /^\/(admin(\/|$)|api\/(admin|login|logout|liga|yo|publicaciones|equipos|ligas|jugadores|paises|streams|convocatorias|postulaciones)(\/|$))/;
app.use((req, res, next) => {
  req.esAdmin = RUTA_ADMIN.test(req.path);
  (req.esAdmin ? sesionAdmin : sesionPortal)(req, res, next);
});

app.use(require('./middleware/vigencia'));

// Avisos en vivo: el portal se suscribe y, cuando la administración confirma un cambio, vuelve a consultar los datos
const Eventos = require('./services/eventos');
app.get('/api/eventos', Eventos.suscribir);
app.use((req, res, next) => {
  if (req.esAdmin && req.method !== 'GET' && !/\/(login|logout)$/.test(req.path)) {
    res.on('finish', () => { if (res.statusCode < 400) Eventos.emitir('torneo'); }); // la respuesta sale tras el COMMIT
  }
  next();
});

// Protege rutas: sin sesión -> 401 (API) o redirige al login (páginas)
const requireAuth = (req, res, next) => {
  if (req.session.user) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'No autenticado' });
  res.redirect('/admin/login');
};

// Auth 
const limiteAdmin = require('./middleware/limiteIntentos').crearLimitador({ max: 5, ventanaMs: 15 * 60 * 1000 });
app.post('/api/login', require('./middleware/origen').verificarOrigen, (req, res, next) => {
  const username = String(req.body.username ?? ''), password = String(req.body.password ?? '');
  const llave = `${req.ip}|${username}`;
  if (limiteAdmin.bloqueado(llave)) return res.status(429).json({ error: 'Demasiados intentos. Intenta de nuevo en unos minutos' });
  const user = users.find((u) => u.username === username && u.password === md5(password));
  if (!user) { limiteAdmin.fallo(llave); return res.status(401).json({ error: 'Usuario o contraseña incorrectos' }); }
  limiteAdmin.exito(llave);
  req.session.regenerate((e) => { // id de sesión nuevo: evita fijación de sesión y no arrastra datos de otra cuenta
    if (e) return next(e);
    req.session.user = user.username;
    res.json({ ok: true });
  });
});

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

// Cuentas con roles (jugador / ojeador / admin): ver routes/cuentas.js y middleware/
app.use('/api', require('./middleware/origen').verificarOrigen);
app.use('/api', require('./routes/publico')); // portal del torneo, sin sesión
app.use('/api', require('./routes/cuentas'));
app.use('/api', require('./routes/gestion'));
app.use('/api', require('./routes/admin'));
app.use('/api', require('./routes/ojeadores'));

// CRUD protegido (Express 4 no captura errores async: wrap -> 500 en vez de caer el servidor)
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: 'Error del servidor' }); });

app.get('/api/liga', requireAuth, wrap(Liga.resumen));

app.get('/api/yo', requireAuth, wrap(Social.yo));
app.get('/api/publicaciones', requireAuth, wrap(Social.publicaciones));
app.post('/api/publicaciones', requireAuth, wrap(Social.publicar));
app.delete('/api/publicaciones/:id', requireAuth, wrap(Social.borrar));
app.post('/api/publicaciones/:id/like', requireAuth, wrap(Social.like));
app.get('/api/publicaciones/:id/comentarios', requireAuth, wrap(Social.comentarios));
app.post('/api/publicaciones/:id/comentarios', requireAuth, wrap(Social.comentar));
app.get('/api/equipos', requireAuth, wrap(Social.equipos));
app.post('/api/equipos/:id/seguir', requireAuth, wrap(Social.seguir));
app.get('/api/ligas/:ligaId/equipos', requireAuth, wrap(Jugadores.equiposDeLiga)); // dropdown en cascada
app.get('/api/jugadores', requireAuth, wrap(Jugadores.listar));
app.post('/api/jugadores', requireAuth, wrap(Jugadores.crear));
app.put('/api/jugadores/:id', requireAuth, wrap(Jugadores.actualizar));
app.delete('/api/jugadores/:id', requireAuth, wrap(Jugadores.eliminar));
app.post('/api/jugadores/:id/guardar', requireAuth, wrap(Jugadores.guardar));
app.get('/api/jugadores/:id/informe', requireAuth, wrap(require('./controllers/ojeador').informe));

app.get('/api/paises', requireAuth, wrap(Streams.paises));
app.get('/api/paises/:paisId/ligas', requireAuth, wrap(Streams.ligas)); // dropdown en cascada
app.get('/api/streams', requireAuth, wrap(Streams.listar));
app.post('/api/streams', requireAuth, wrap(Streams.crear));
app.put('/api/streams/:id', requireAuth, wrap(Streams.actualizar));
app.delete('/api/streams/:id', requireAuth, wrap(Streams.eliminar));

// CORE: convocatorias con match de talento
app.get('/api/convocatorias', requireAuth, wrap(Convocatorias.listar));
app.post('/api/convocatorias', requireAuth, wrap(Convocatorias.crear));
app.get('/api/convocatorias/:id', requireAuth, wrap(Convocatorias.detalle));
app.post('/api/convocatorias/:id/cerrar', requireAuth, wrap(Convocatorias.cerrar));
app.post('/api/convocatorias/:id/invitar', requireAuth, wrap(Convocatorias.invitar));
app.post('/api/postulaciones/:id/estado', requireAuth, wrap(Convocatorias.avanzar));

// VIEWS
app.use(require('./routes/paginas'));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// Las tablas del core se crean solas al arrancar (el script no borra nada y se puede repetir)
require('./models/db')
  .query(require('fs').readFileSync(path.join(__dirname, 'db', 'convocatorias.sql'), 'utf8'))
  .catch((e) => console.error('No se pudieron preparar las convocatorias (¿faltan schema, liga y peloteros.sql?):', e.message));

// Manejo central de errores: nunca se filtra el detalle interno al cliente
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  // un JSON mal formado trae el cuerpo dentro del error (podría incluir una contraseña): no se registra
  if (err.type !== 'entity.parse.failed') {
    console.error(err);
    // visible para la administración en la auditoría: ruta y mensaje, nunca el cuerpo de la petición
    require('./models/auditoria').registrar(req, 'error_servidor', 'ruta', null, { metodo: req.method, ruta: req.path, mensaje: String(err.message).slice(0, 200) });
  }
  if (res.headersSent) return next(err);
  res.status(err.type === 'entity.parse.failed' ? 400 : 500).json({ error: err.type === 'entity.parse.failed' ? 'JSON inválido' : 'Error del servidor' });
});

app.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));
