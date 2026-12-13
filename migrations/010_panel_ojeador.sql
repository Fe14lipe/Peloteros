-- Etapa 10: panel del ojeador. Todo lo privado lleva usuario_id y solo se consulta filtrando por el usuario de la sesión. Idempotente.

-- Búsqueda / necesidad del club (la configura cada ojeador)
CREATE TABLE IF NOT EXISTS busquedas (
  id            SERIAL PRIMARY KEY,
  usuario_id    INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  posicion      VARCHAR(3) NOT NULL CHECK (posicion IN ('POR', 'DEF', 'MED', 'DEL')),
  edad_min      INT CHECK (edad_min BETWEEN 14 AND 40),
  edad_max      INT CHECK (edad_max BETWEEN 14 AND 40),
  prioridades   TEXT[] NOT NULL DEFAULT '{}' CHECK (prioridades <@ ARRAY['goles', 'asistencias', 'regularidad', 'disciplina']::text[]),
  minutos_min   INT NOT NULL DEFAULT 0 CHECK (minutos_min >= 0),
  presupuesto   NUMERIC(12,2) CHECK (presupuesto >= 0),         -- NULL = no configurado
  moneda        VARCHAR(3) NOT NULL DEFAULT 'USD',
  horizonte     VARCHAR(12) NOT NULL DEFAULT 'desarrollo' CHECK (horizonte IN ('inmediata', 'desarrollo')),
  actualizado_en TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (usuario_id),
  CHECK (edad_min IS NULL OR edad_max IS NULL OR edad_min <= edad_max)
);

-- Proceso de scouting de un ojeador con un jugador (preselección NO es fichaje). jugador_id = jugadores.id (mismo en liga real y simulación)
CREATE TABLE IF NOT EXISTS procesos (
  id             SERIAL PRIMARY KEY,
  usuario_id     INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  jugador_id     INT NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
  estado         VARCHAR(24) NOT NULL DEFAULT 'descubierto' CHECK (estado IN
                   ('descubierto', 'en_seguimiento', 'preseleccionado', 'observacion_solicitada', 'prueba_coordinada', 'en_pausa', 'cerrado')),
  justificacion  VARCHAR(400),
  creado_en      TIMESTAMP NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, jugador_id)
);
CREATE TABLE IF NOT EXISTS proceso_eventos (
  id         BIGSERIAL PRIMARY KEY,
  proceso_id INT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
  estado     VARCHAR(24) NOT NULL,
  nota       VARCHAR(400),
  creado_en  TIMESTAMP NOT NULL DEFAULT now()
);

-- Centro de novedades: solo nacen de eventos guardados (jornada simulada, alerta, observación, evento de prueba del administrador)
CREATE TABLE IF NOT EXISTS novedades (
  id           BIGSERIAL PRIMARY KEY,
  usuario_id   INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  escenario_id INT REFERENCES sim_escenarios(id) ON DELETE CASCADE,
  jugador_id   INT REFERENCES jugadores(id) ON DELETE CASCADE,
  fuente       VARCHAR(12) NOT NULL CHECK (fuente IN ('simulada', 'real', 'observacion', 'prueba')),
  tipo         VARCHAR(24) NOT NULL,
  jornada      INT,
  fecha        DATE,
  titulo       VARCHAR(160) NOT NULL,
  detalle      VARCHAR(300),
  clave        VARCHAR(120) NOT NULL,      -- evita duplicados
  leida        BOOLEAN NOT NULL DEFAULT false,
  creado_en    TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, clave)
);
CREATE INDEX IF NOT EXISTS novedades_usuario_idx ON novedades (usuario_id, leida, id DESC);

-- Observaciones estructuradas: hecho u opinión, con fuente, fecha, autor y verificación. Una nota sin aspecto es una nota libre.
ALTER TABLE observaciones ADD COLUMN IF NOT EXISTS aspecto VARCHAR(20)
  CHECK (aspecto IN ('puntualidad', 'instrucciones', 'comunicacion', 'colaboracion', 'disciplina'));
ALTER TABLE observaciones ADD COLUMN IF NOT EXISTS valoracion SMALLINT CHECK (valoracion BETWEEN 1 AND 5);
ALTER TABLE observaciones ADD COLUMN IF NOT EXISTS naturaleza VARCHAR(7) NOT NULL DEFAULT 'opinion' CHECK (naturaleza IN ('hecho', 'opinion'));
ALTER TABLE observaciones ADD COLUMN IF NOT EXISTS fuente VARCHAR(120);
ALTER TABLE observaciones ADD COLUMN IF NOT EXISTS fecha_observacion DATE;
ALTER TABLE observaciones ADD COLUMN IF NOT EXISTS verificacion VARCHAR(20) NOT NULL DEFAULT 'no_verificada'
  CHECK (verificacion IN ('no_verificada', 'presenciada', 'confirmada_equipo'));

-- Plantilla profesional del club para comparar. Fuente obligatoria; `ficticio` marca los referentes de desarrollo.
CREATE TABLE IF NOT EXISTS plantilla_club (
  id            SERIAL PRIMARY KEY,
  club_id       INT NOT NULL REFERENCES clubes(id) ON DELETE CASCADE,
  nombre        VARCHAR(80) NOT NULL,
  posicion      VARCHAR(3) NOT NULL CHECK (posicion IN ('POR', 'DEF', 'MED', 'DEL')),
  funcion       VARCHAR(60),
  edad          INT CHECK (edad BETWEEN 14 AND 50),
  competicion   VARCHAR(80) NOT NULL,
  temporada     VARCHAR(20) NOT NULL,
  periodo       VARCHAR(60),
  partidos      INT CHECK (partidos >= 0),
  minutos       INT CHECK (minutos >= 0),
  titularidades INT CHECK (titularidades >= 0),
  goles         INT CHECK (goles >= 0),
  asistencias   INT CHECK (asistencias >= 0),
  fuente        VARCHAR(200) NOT NULL,
  ficticio      BOOLEAN NOT NULL DEFAULT false,
  creado_en     TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (club_id, nombre, temporada)
);

-- Escenarios económicos del ojeador (moneda explícita, valores no negativos). Sobre un candidato o un jugador de la plantilla.
CREATE TABLE IF NOT EXISTS escenarios_economicos (
  id                  SERIAL PRIMARY KEY,
  usuario_id          INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  jugador_id          INT REFERENCES jugadores(id) ON DELETE CASCADE,
  plantilla_id        INT REFERENCES plantilla_club(id) ON DELETE CASCADE,
  costo_incorporacion NUMERIC(12,2) NOT NULL CHECK (costo_incorporacion >= 0),
  remuneracion_mensual NUMERIC(12,2) NOT NULL CHECK (remuneracion_mensual >= 0),
  meses               INT NOT NULL CHECK (meses BETWEEN 1 AND 120),
  otros_costos        NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (otros_costos >= 0),
  moneda              VARCHAR(3) NOT NULL DEFAULT 'USD',
  tipo                VARCHAR(11) NOT NULL DEFAULT 'supuesto' CHECK (tipo IN ('documentado', 'supuesto')),
  comprometido        BOOLEAN NOT NULL DEFAULT false, -- costo ya comprometido (no es un ahorro evitable)
  actualizado_en      TIMESTAMP NOT NULL DEFAULT now(),
  CHECK ((jugador_id IS NULL) <> (plantilla_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS escenarios_jugador_uq ON escenarios_economicos (usuario_id, jugador_id) WHERE jugador_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS escenarios_plantilla_uq ON escenarios_economicos (usuario_id, plantilla_id) WHERE plantilla_id IS NOT NULL;

-- Comparaciones guardadas (candidato contra jugadores de la plantilla del club)
CREATE TABLE IF NOT EXISTS comparaciones (
  id          SERIAL PRIMARY KEY,
  usuario_id  INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  jugador_id  INT NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
  referentes  INT[] NOT NULL,
  creado_en   TIMESTAMP NOT NULL DEFAULT now()
);

-- Temporadas simuladas CERRADAS: campeón y mejor joven promesa según criterios documentados (o el motivo de que quede vacante)
CREATE TABLE IF NOT EXISTS sim_temporadas (
  id              SERIAL PRIMARY KEY,
  escenario_id    INT NOT NULL REFERENCES sim_escenarios(id) ON DELETE CASCADE,
  temporada       INT NOT NULL,
  semilla         VARCHAR(60) NOT NULL,
  estadisticas    JSONB NOT NULL,             -- estadísticas finales por jugador (para el historial)
  jornadas        INT NOT NULL,
  campeon_id      INT,
  campeon         VARCHAR(80) NOT NULL,
  promesa_id      INT,
  promesa         VARCHAR(80),
  promesa_detalle JSONB,
  criterio        VARCHAR(300) NOT NULL,
  motivo_vacante  VARCHAR(300),
  cerrada_en      TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (escenario_id, semilla)
);
-- Cada temporada nueva del escenario usa otra semilla (maxima-1, maxima-2…), así los resultados no se repiten
ALTER TABLE sim_escenarios ADD COLUMN IF NOT EXISTS temporada INT NOT NULL DEFAULT 1;
