# ⚽ Peloteros: red social de fútbol barrial (CRUD + Login con MVC)

![Node.js](https://img.shields.io/badge/Node.js-20.12%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?logo=javascript&logoColor=black)
![Estado](https://img.shields.io/badge/Estado-Funcional-brightgreen)

Aplicación web de **fútbol barrial** con datos reales de la Liga Barrial de Pomasqui. Un usuario inicia sesión y, desde una sección protegida, administra jugadores y streams de partidos, publica, comenta y sigue equipos. Sin sesión, ni la página ni la API son accesibles.

🌐 **App desplegada:** <https://peloteros-srny.onrender.com> (plan gratuito de Render: la primera carga puede tardar unos 50 segundos).

Proyecto académico que aplica el patrón **MVC**, operaciones **CRUD** y **autenticación** con contraseña encriptada.

## Índice

- [Estado del proyecto](#estado-del-proyecto)
- [Funcionalidades](#funcionalidades)
- [Arquitectura MVC](#arquitectura-mvc)
- [Tecnologías](#tecnologías)
- [Cómo abrir y ejecutar](#cómo-abrir-y-ejecutar)
- [Deploy en Render](#deploy-en-render)
- [Autenticación](#autenticación)
- [API REST](#api-rest)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Limitaciones y próximos pasos](#limitaciones-y-próximos-pasos)
- [Autor](#autor)

## Estado del proyecto

✅ **Funcional.** Login, administración de jugadores y streams, red social, algoritmo de joven promesa y convocatorias con match, sobre **PostgreSQL**.

### Evolución en curso: scouting con roles, simulación y algoritmo explicable

El proyecto crece por etapas (plan completo, brechas y supuestos en [`docs/PLAN.md`](docs/PLAN.md)):

| Implementado y probado | Falta |
|---|---|
| Portal público del torneo, panel del ojeador (informes, alertas, observaciones) y gestión del administrador ([`docs/CUENTAS.md`](docs/CUENTAS.md)). | Importación CSV desde la aplicación, envío real de correos. |
| Nómina importada, 16 ojeadores ficticios y panel `/ojeador` (búsqueda, seguimiento, preferencias). | Invitaciones y comparación desde el panel del ojeador sobre la liga real (no hay estadísticas). |
| Simulación persistente con alertas, comparación y evolución ([`docs/SIMULADOR.md`](docs/SIMULADOR.md)). | Escenarios preparados, importación CSV desde la aplicación, rediseño visual. |

Pruebas: `npm test`.

```bash
npm test                 # pruebas
npm run migrate          # aplica migrations/ (después de db/schema.sql, liga.sql y peloteros.sql)
npm run seed:demo        # crea 3 cuentas FICTICIAS (admin, ojeador, jugador); usa DEMO_PASSWORD o genera una clave y la muestra una vez
npm run importar:nomina  # carga datos-reales/jugadores.csv (datos de personas reales: fuera de Git; ver docs/DATOS.md)
npm run seed:ojeadores  # 16 ojeadores FICTICIOS (uno por club), reproducible; ver docs/DATOS.md
npm run simular          # avanza una jornada del escenario FICTICIO (ver docs/SIMULADOR.md)
```

Las cuentas `*@peloteros.demo` son de demostración: no uses esas claves en producción. Los datos de jugadores son ficticios salvo equipos, posiciones y goleadores importados de la liga (marcados como tales).

## Funcionalidades

- **Login y logout** con sesión por cookie.
- **Rutas protegidas:** la página principal y la API responden solo a usuarios autenticados.
  - Páginas: `/` sin sesión muestra la bienvenida (*Explorar el torneo* → `/torneo`, sin cuenta / *Soy ojeador* → `/ojeador/acceso`). Los futbolistas no tienen cuenta.
  - Administración: acceso aparte en `/admin/login`, panel en `/admin`.
  - API: responden `401 No autenticado`.
- **CRUD de streams:** crear, leer, actualizar y eliminar partidos (título, país, liga, estado y URL de transmisión).
- **Interfaz "Peloteros":** red social de fútbol barrial con perfil, tarjetas doradas de jugadores, publicaciones con marcador, buscador y menú lateral.
  - **Red social funcional:** publicar, borrar tus publicaciones, me gusta, comentarios, seguir equipos y guardar jugadores (todo en PostgreSQL).
  - **Explorar:** tabla de posiciones, goleadores y equipos reales de la Liga Barrial de Pomasqui.
  - **Admin:** CRUD de jugadores (dropdowns en cascada País → Liga → Equipo) y de streams.
- **Validación en Back-End de la cédula (dato sensible):** al crear o editar un jugador, el servidor valida la **cédula ecuatoriana** (10 dígitos, provincia 01-24, tercer dígito 0-5 y dígito verificador con el algoritmo módulo 10) antes de grabar en la base ([`controllers/cedula.js`](controllers/cedula.js)). El formulario no la valida a propósito: el navegador puede saltarse el JavaScript, el servidor no. Además la cédula es única y se muestra enmascarada en la tabla (`17••••••65`).
- **Código de jugador autogenerado** (`IDENTITY` de PostgreSQL): no se escribe a mano. Nombre, posición, edad, valoraciones y equipo también se validan en el servidor.
- **Dropdowns en cascada:** al elegir el **país** se cargan solo las **ligas** de ese país (no se escribe ninguna clave foránea a mano).
- **Validación en Back-End de la URL del stream:** debe ser `https://` y única; título, estado y liga también se validan en el servidor antes de grabar. Las restricciones `UNIQUE`, `FOREIGN KEY` y `CHECK` de la BD son la última barrera.
- **Algoritmo de joven promesa** ([`controllers/promesa.js`](controllers/promesa.js), comprobación: `node controllers/promesa.js`): solo jugadores de hasta 21 años. `puntaje = base + (22 - edad) × 1,5`, con máximo 99. La base es el promedio de ritmo, tiro y pase ponderado según la posición (por ejemplo, DC: 3, 5 y 2). Las "Jóvenes promesas" del inicio son las tres con mayor puntaje.
- **Core: convocatorias con match de talento.** Un equipo publica qué busca (posición, rango de edad, pesos de ritmo, tiro y pase, cupos y fecha de cierre).
  - **Match** ([`controllers/match.js`](controllers/match.js), comprobación: `node controllers/match.js`): quedan fuera los no disponibles, fuera de edad, del mismo club o sin posición compatible. Puntaje = promedio ponderado × factor de posición (1 si es la misma, 0,8 si es afín).
  - **Proceso:** invitado → en prueba → fichado o descartado (un invitado también puede rechazar), sin saltar pasos. El fichaje cambia al jugador de equipo y descuenta el cupo en una sola transacción.
- **Modo ojeador:** informe de cada jugador al estilo de un videojuego de fútbol (promesa, atributos, ranking y convocatorias donde encaja), con invitación a prueba. La **invitación** se muestra como la recibiría el jugador, con opciones de aceptar o rechazar (se simula dentro de la sesión del administrador; los jugadores no tienen cuenta propia).
- **Contraseña encriptada** con hash MD5.
- **Credenciales fuera del código:** se configuran en un archivo `.env` que no se sube a Git.

Registro, verificación de correo, recuperación de contraseña y cuentas de prueba: [docs/CUENTAS.md](docs/CUENTAS.md).

### Panel de administración (`/admin`)

Al iniciar sesión, la administración entra directo a su panel. Cada sección abre su propia vista:

- **Equipos:** tarjetas con buscador. Cada equipo tiene su dashboard con plantilla, posición, partidos, último y próximo partido, evolución por jornada y estadísticas, y un selector *Liga real / Simulación* que nunca mezcla cifras. Las **copas simuladas** se cuentan desde las temporadas simuladas cerradas, una por temporada. Los títulos oficiales aparecen vacíos porque la liga no publica ese historial.
- **Jugadores:** primero se elige un equipo; desde ahí se agrega, edita, transfiere o archiva un jugador.
- **Canchas:** nombre, descripción y enlace de ubicación validado (Google Maps, OpenStreetMap, Waze o Apple Maps). Sin enlace, el portal muestra «Ubicación no disponible».
- **Partidos y enlaces:** un enlace de YouTube o Facebook por partido, validado en el servidor. El portal muestra «Ver transmisión» (`/transmision/:id`) o «Transmisión no disponible».
- **Temporadas**, **Ojeadores**, **Solicitudes** y **Auditoría**.

**Visitas:** se guardan en la tabla `visitas`, sin usuario ni IP. Se cuentan tres cosas: la apertura de la página de un equipo, la de un partido real y el clic en «Ver transmisión». Un clic no significa que se haya visto la transmisión.

Equipos, jugadores y canchas se **archivan**, no se borran: conservan su historial.

**Canchas, transmisiones y partidos simulados:**

- Están registradas tres canchas con su enlace de Google Maps: Hueco de Pomasqui, Estadio de Las Tolas y Estadio de Pomasqui.
- En *Partidos y enlaces*, el administrador elige la cancha de cada partido. Si no elige ninguna, se usa la que publica la liga, que suele no tener ubicación. La importación conserva la cancha elegida.
- El portal y el panel del ojeador, en su sección *Partidos*, muestran la misma información: cancha, «Ver ubicación», «Ver transmisión» y el resultado.

**Panel del ojeador (`/ojeador`):** un menú lateral (una franja deslizable en celular) abre cada sección: Inicio, Descubrir, Seguimientos, Alertas, Comparador, Partidos, Solicitudes, Mi búsqueda, Temporadas y Mi perfil.

- El inicio resume alertas, seguimientos, el próximo partido y las últimas novedades.
- Cada sección tiene su dirección (`/ojeador#descubrir`, `#ficha/<id>`…), así que el botón Atrás del navegador funciona.
- Las explicaciones largas quedan dentro de «Ver detalles», y en la ficha de cada jugador los bloques se abren solo cuando se necesitan.
- Una cuenta sin verificar solo ve Inicio, Partidos y Mi perfil; los permisos se siguen comprobando en el servidor.
- El acceso «Ir al canal de YouTube» lleva a La Nueva Once Radio Pomasqui. Es el canal de la radio, no la transmisión de un partido.
- Cada partido simulado tiene una referencia de demostración estable en `/demostracion/partidos/<temporada>/<jornada>/<posición>`. Funciona también en las temporadas cerradas y avisa que no existe una transmisión real.

## Arquitectura MVC

| Componente | Archivo | Responsabilidad |
|-----------|---------|-----------------|
| **Model** | `models/` (jugadores, convocatorias, streams, liga, social) | Conexión y consultas SQL parametrizadas (PostgreSQL) |
| **View** | `views/` | Interfaz (HTML + CSS + JS) |
| **Controller** | `controllers/`, `server.js` | Validación, lógica del CRUD, rutas y autenticación |

La vista y el servidor se comunican con **JSON** mediante la **Fetch API**.

## Tecnologías

| Capa | Tecnología |
|------|-----------|
| Backend | Node.js + Express.js (API REST) |
| Base de datos | PostgreSQL (`pg`), administrada con pgAdmin 4 |
| Frontend | JavaScript puro (Vanilla JS) + HTML + CSS |
| Comunicación | REST con JSON y Fetch API |
| Sesiones | `express-session` (cookie de sesión) |
| Contraseñas | Hash **MD5** con el módulo `crypto` de Node |

## Cómo abrir y ejecutar

**Requisitos:** [Node.js](https://nodejs.org/) 20.12 o superior y [Git](https://git-scm.com/).

1. Clonar el repositorio e instalar dependencias:

```bash
git clone https://github.com/Fe14lipe/Crud-Login.git
cd Crud-Login
npm install
```

2. Crear la base de datos en **pgAdmin 4**: clic derecho en *Databases → Create → Database* con el nombre `pomasqui_stream`; luego abrir *Query Tool*, cargar [`db/schema.sql`](db/schema.sql) y ejecutarlo (F5). Crea las tablas `paises`, `ligas`, `streams` y datos de ejemplo. Después ejecuta, en este orden, [`db/liga.sql`](db/liga.sql) y [`db/peloteros.sql`](db/peloteros.sql) (jugadores, publicaciones, me gusta, comentarios, equipos seguidos y guardados). Las tablas del core ([`db/convocatorias.sql`](db/convocatorias.sql)) se crean solas al arrancar el servidor. `db/liga.sql` carga los equipos, la tabla de posiciones y los goleadores reales de la categoría MAXIMA de la [Liga Barrial de Pomasqui](https://pomasqui.sadcaftorneos.com/maxima/inicio).

3. Crear el archivo de configuración a partir de la plantilla:

```bash
cp .env.example .env
```

4. Completar `.env` con tu usuario, el **hash MD5** de tu contraseña, un secreto de sesión y los datos de conexión a PostgreSQL (`DB_*`). Los comandos para generar el hash y el secreto están dentro de `.env.example`.

   Después, crea las tablas de cuentas, nómina, ojeadores y simulación (imprescindible: sin esto la aplicación no funciona):

```bash
npm run migrate
```

   Datos opcionales: `npm run importar:nomina -- --reemplazar-demostracion` (requiere `datos-reales/jugadores.csv`, que no está en Git), `npm run seed:ojeadores` y `npm run simular`. Si vuelves a ejecutar `db/peloteros.sql`, ejecuta `npm run migrate -- --reaplicar`.

5. Iniciar el servidor:

```bash
npm start
```

6. `npm start` abre los tres paneles y los muestra en la terminal:

   | Panel | Dirección local |
   |---|---|
   | Portal público / jugadores | <http://localhost:3000> |
   | Panel del ojeador | <http://localhost:3001> (sin sesión → su acceso) |
   | Panel del administrador | <http://localhost:3002> (sin sesión → `/admin/login`) |

   - Es un solo proceso con una sola base de datos.
   - Los puertos solo ordenan la navegación; los permisos los decide el servidor en cada petición.
   - Un enlace a otro panel lleva a su puerto: por ejemplo, `/admin` desde el portal va a 3002 y `/torneo` desde el ojeador va a 3000.
   - Para cambiar los puertos, usa `PORT`, `PORT_OJEADOR` y `PORT_ADMIN` en `.env`. Con `PANELES=0` todo queda en un solo puerto, como en Render.
   - Si un puerto está ocupado, no arranca ninguno y la terminal explica cómo liberarlo. Ctrl+C cierra los tres.

> El archivo `.env` está en `.gitignore` y nunca se sube al repositorio.

7. Comandos de datos útiles:

   | Comando | Qué hace |
   |---|---|
   | `npm run importar:categoria -- primera` | Importa los equipos y plantillas de **Primera** de la Liga Barrial Pomasqui (sadcaftorneos), con sus escudos en `public/img/logos/`. Repetible: actualiza sin duplicar. |
   | `npm run importar:partidos -- primera` | Partidos, fichas, tabla y goleadores reales de Primera (sin argumento: Máxima). Cada categoría se reemplaza por separado. |
   | `npm run importar:plantillas` | Descarga de la API pública de ESPN las plantillas reales de la LigaPro de los cinco clubes de los ojeadores (LDU, IDV, Barcelona, Emelec y Aucas), con partidos, titularidades, goles, asistencias, edad y fuente. ESPN no publica minutos: quedan vacíos y el comparador no calcula tasas por 90. Con plantilla real cargada, los referentes ficticios dejan de mostrarse. Admite un año: `npm run importar:plantillas -- 2025`. |
   | `npm run sim:reiniciar` | Deja la temporada simulada en cero: borra temporadas, copas, cantera ficticia, alertas y novedades de la simulación. La liga real no se toca. Solo en la base local. |
   | `npm run sim:reiniciar -- --ojeadores` | Además borra la actividad de prueba de las cinco cuentas de demostración (procesos, notas, comparaciones, costos, seguimientos y solicitudes). Su «Mi búsqueda» se conserva. |

   Cada temporada simulada recibe una **camada de 4 o 5 promesas** de la cantera ficticia (4 o 5 estrellas), en parejas de la misma posición y de equipos distintos, para compararlas entre sí; el resto de juveniles tiene de 1 a 3 estrellas.

## Deploy en Render

1. Subir el repositorio a GitHub.
2. En [Render](https://render.com): **New → PostgreSQL** (plan gratuito). Copiar la *External Database URL*.
3. Cargar los datos desde pgAdmin: *Register → Server* con los datos de la base de Render (SSL en *require*) y ejecutar `db/schema.sql`, `db/liga.sql` y `db/peloteros.sql` en ese orden (las tablas del core se crean solas al arrancar). Luego, desde tu equipo y con `DATABASE_URL` apuntando a la base de Render, ejecutar `npm run migrate` (imprescindible). Para cuentas de demostración hay que definir `DEMO_PASSWORD`.
4. **New → Web Service**, conectar el repositorio y configurar:
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Variables de entorno: `NODE_ENV=production`, `DATABASE_URL` (la de Render; se prefiere la *Internal Database URL*), `ADMIN_USER`, `ADMIN_PASSWORD_HASH` y `SESSION_SECRET`.
5. Al terminar el deploy, abrir la URL `https://<tu-servicio>.onrender.com`. Render expone un solo puerto: en producción (`NODE_ENV=production` o la variable `RENDER`) los tres paneles comparten esa dirección (`/torneo`, `/ojeador`, `/admin`).

> En el plan gratuito el servicio se duerme tras unos minutos sin uso y la primera visita tarda en responder.

## Autenticación

1. `POST /api/login` calcula el MD5 de la contraseña recibida y lo compara con el hash configurado. Si coincide, crea la sesión.
2. `POST /api/logout` destruye la sesión.
3. El middleware `requireAuth` protege la página `/` y todas las rutas `/api/*` salvo el login y el logout.

> MD5 se usa porque lo exige la actividad. En un proyecto real se recomienda `bcrypt`.

### Portal y administración en dos pestañas del mismo navegador

| Pestaña | URL | Acceso | Cookie de sesión |
|---|---|---|---|
| Portal del torneo + herramientas del ojeador | `/torneo` (scouting en `/ojeador`) | `/ojeador/acceso` (`POST /api/auth/login`) | `peloteros.portal` |
| Administración | `/admin`, `/admin/gestion`, `/admin/cuentas` | `/admin/login` (`POST /api/login` o `POST /api/admin/auth/login`) | `peloteros.admin` |

- Cada sesión tiene su cookie y su almacén (`server.js`): iniciar o cerrar una no toca la otra, y cada inicio de sesión regenera su id.
  Los puertos de `localhost` no aíslan cookies: el navegador envía las dos a los tres puertos, y la separación la da el nombre de cada cookie.
  Contra CSRF, cada puerto solo acepta cambios desde su propio origen.
  La ruta decide qué sesión se usa (`/admin…`, `/api/admin…` y la API antigua del panel); la autorización por rol se sigue comprobando en cada endpoint.
- El acceso del portal no admite cuentas de administrador y el de administración solo las admite.
- Sin sesión, el portal es público. Con un ojeador aprobado añade su tema de club, novedades, «Mi scouting» y, en cada perfil de jugador,
  el enlace a su informe privado (preselección, comparación, costos, solicitudes). Las notas y procesos se filtran en el servidor.
- **En vivo** (`GET /api/eventos`, Server-Sent Events, `services/eventos.js`): tras cada cambio confirmado de la administración se avisa
  «torneo» a todos y el portal vuelve a consultar sin recargar; las novedades avisan solo a sus destinatarios. Los avisos no llevan datos.
  Si la conexión cae, EventSource reconecta y mientras tanto se consulta cada 30–60 s.
- **Datos oficiales** (Gestión → *Equipos y plantillas de Máxima*): editar equipos y jugadores, agregar y archivar. Archivar no borra
  partidos, estadísticas, procesos ni novedades (migración `011`); `DELETE /api/jugadores/:id` también archiva. Todo queda en la auditoría,
  junto con los errores del servidor (`error_servidor`).
- **Simulación**: solo administración. Dos avances simultáneos de la misma jornada → uno se aplica y el otro recibe 409; los botones se bloquean
  mientras corre y el portal se actualiza al confirmarse.

### Calendario y temporadas simuladas (`/admin/calendario`)

- Calendario mensual de la temporada simulada con un selector **Máxima / Primera**: escudos, local contra visitante, jornadas pendientes (azul),
  simuladas (verde) y el día seleccionado (borde lima). Al elegir un día se listan sus partidos; cada partido abre su jornada, fecha, estado,
  resultado y eventos. Se puede consultar cualquier temporada cerrada desde la migración `013`, con su clasificación y su campeón.
- **Dos categorías**: Máxima (12 equipos, 33 jornadas) y Primera (10 equipos, 27 jornadas), 3 vueltas cada una y partidos el sábado y el domingo
  de cada fin de semana. Al terminar las dos ligas hay un **playoff de ascenso y descenso** a ida y vuelta: 1.º de Primera vs 12.º de Máxima,
  2.º vs 11.º y 3.º vs 10.º (empate en el global: penales). El ganador de cada serie juega la temporada siguiente en Máxima. Total: 35 fines de semana.
  Cada temporada cerrada guarda el campeón de cada categoría y las series del playoff.
- Cada temporada es un año (la 1 es 2027). **Crear temporada**: fecha de inicio (un domingo de su año), de 1 a 4 vueltas (por defecto 3), todos los fines de semana o uno por medio
  y equipos participantes; se valida que la última jornada caiga en el mismo año. Solo se puede crear la siguiente cuando la actual terminó;
  si la actual aún no empieza, se reconfigura.
- **Avanzar hasta un año** (`GET /api/admin/simulacion/plan?anio=`, `POST /api/admin/simulacion/hasta`): primero muestra qué temporadas y
  jornadas se simularán. Después las procesa una a una con el motor de siempre, igual que al avanzar a mano (resultados, estadísticas,
  evaluaciones, alertas y novedades), y guarda cada temporada al cerrarse, con su instantánea completa (calendario, partidos con eventos,
  plantillas y estadísticas). El avance se consulta en `GET /api/admin/simulacion/progreso`. Mientras corre, los demás avances responden 409.
  Si algo falla, lo confirmado se conserva y la temporada en curso no se marca como terminada.
- **Edad según la fecha simulada** (migración `016`). La edad se calcula en la fecha de cada partido, evaluación o temporada consultada:
  - con **fecha de nacimiento**, es exacta: cuenta si el cumpleaños ya pasó, y quien nace el 29 de febrero cumple el 1 de marzo en años no bisiestos;
  - con solo una **edad conocida en una fecha**, se muestra como **estimada** (≈): suma un año en cada aniversario de esa fecha, sin inventar un cumpleaños;
  - sin ninguno de los dos datos: «Edad desconocida». Los jugadores importados no tienen edad hasta que la administración la registra en *Jugadores → Editar*.
  - El paso del tiempo no modifica esos datos ni sube los atributos: un jugador real no gana media por cumplir años.
  - Joven promesa: hasta 21 años en la fecha de la evaluación. Una edad desconocida nunca cuenta, y una estimada que llega justo a 21 tampoco, porque podría tener uno más.
    Las evaluaciones de temporadas anteriores se conservan.
  - Los datos nuevos de edad se toman al crear la siguiente temporada: la temporada en curso conserva su instantánea.

## API REST

| Método | Ruta | Acción | Protegida |
|--------|------|--------|-----------|
| POST | `/api/login` | Iniciar sesión | No |
| POST | `/api/logout` | Cerrar sesión | No |
| GET | `/api/liga` | Posiciones y goleadores de la liga | Sí |
| GET | `/api/yo` | Perfil y contadores del usuario | Sí |
| GET/POST | `/api/publicaciones` | Listar / publicar | Sí |
| DELETE | `/api/publicaciones/:id` | Borrar una publicación propia | Sí |
| POST | `/api/publicaciones/:id/like` | Me gusta (alterna) | Sí |
| GET/POST | `/api/publicaciones/:id/comentarios` | Comentarios | Sí |
| GET | `/api/equipos` | Equipos y si los sigues | Sí |
| POST | `/api/equipos/:id/seguir` | Seguir / dejar de seguir (alterna) | Sí |
| GET | `/api/ligas/:id/equipos` | Equipos de una liga (dropdown en cascada) | Sí |
| GET/POST | `/api/jugadores` | Listar / crear jugadores | Sí |
| PUT/DELETE | `/api/jugadores/:id` | Editar / eliminar jugador | Sí |
| POST | `/api/jugadores/:id/guardar` | Guardar jugador (alterna) | Sí |
| GET/POST | `/api/convocatorias` | Listar / publicar convocatorias | Sí |
| GET | `/api/convocatorias/:id` | Ranking del match y proceso | Sí |
| POST | `/api/convocatorias/:id/invitar` | Invitar a un candidato | Sí |
| POST | `/api/convocatorias/:id/cerrar` | Cerrar convocatoria | Sí |
| POST | `/api/postulaciones/:id/estado` | Avanzar de estado | Sí |
| GET | `/api/paises` | Listar países | Sí |
| GET | `/api/paises/:id/ligas` | Ligas de un país (dropdown en cascada) | Sí |
| GET | `/api/streams` | Listar streams | Sí |
| POST | `/api/streams` | Crear stream | Sí |
| PUT | `/api/streams/:id` | Actualizar stream | Sí |
| DELETE | `/api/streams/:id` | Eliminar stream | Sí |

> Los jugadores de demostración (Mateo Ruiz, Johan Mina…) y sus valoraciones son ilustrativos, no personas reales. Los resultados de las publicaciones de ejemplo sí son reales (segunda etapa, fecha 7).

Cuerpo de un stream:

```json
{ "titulo": "Boca vs River", "liga_id": 4, "estado": "EN VIVO", "url": "https://stream.example.com/boca-river" }
```

## Estructura del proyecto

```
Crud-Login/
├── server.js          # Rutas, sesión y arranque
├── controllers/       # Validación y lógica del CRUD
├── models/            # Conexión y consultas a PostgreSQL
├── db/schema.sql      # Tablas y datos de ejemplo
├── db/peloteros.sql   # Jugadores y red social
├── db/convocatorias.sql  # Core: convocatorias y postulaciones
├── db/liga.sql        # Datos de la liga (generado por el script)
├── db/migracion-solo-ecuador.sql  # Para bases ya creadas: deja solo Ecuador (LigaPro + liga barrial)
├── scripts/scrape-liga.js  # Descarga los datos de la liga y genera db/liga.sql
├── views/index.html   # Vista protegida (CRUD)
├── views/bienvenida.html, torneo.html, acceso.html, ojeador.html, admin-login.html, admin-gestion.html
├── routes/paginas.js  # Rutas de páginas y control por rol
├── .env.example       # Plantilla de configuración (sin datos reales)
├── package.json
└── README.md
```

## Limitaciones y próximos pasos

- Hay un único usuario, definido en `.env`.

Ideas para escalar:

- Actualizar los datos de la liga: `node scripts/scrape-liga.js` y volver a ejecutar `db/liga.sql`. Solo se importan equipos, posiciones y goleadores (no sanciones disciplinarias).
- CRUD de países y ligas desde la interfaz.
- Reemplazar MD5 por `bcrypt`, agregar registro de usuarios y roles.

## Autor

**Fe14lipe** · [github.com/Fe14lipe](https://github.com/Fe14lipe)
