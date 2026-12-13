-- Etapa 14: administración por secciones. Idempotente; no borra datos.

-- Equipos archivados: dejan de ofrecerse para nuevas temporadas y listas, pero conservan partidos, posiciones y jugadores
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS archivado BOOLEAN NOT NULL DEFAULT false;

-- Canchas. `nombre` es el que usa la liga en su calendario (liga_partidos.cancha): así se enlazan sin tocar lo importado.
-- La ubicación solo la registra la administración; si falta, el portal dice "Ubicación no disponible".
CREATE TABLE IF NOT EXISTS canchas (
  id            SERIAL PRIMARY KEY,
  nombre        VARCHAR(40) NOT NULL UNIQUE,
  descripcion   VARCHAR(120),
  ubicacion_url VARCHAR(500),
  archivada     BOOLEAN NOT NULL DEFAULT false,
  creado_en     TIMESTAMP NOT NULL DEFAULT now()
);
INSERT INTO canchas (nombre) SELECT DISTINCT cancha FROM liga_partidos WHERE cancha IS NOT NULL ON CONFLICT (nombre) DO NOTHING;

-- Enlace de transmisión de un partido de la liga real (YouTube o Facebook), validado en el servidor. Uno por partido.
CREATE TABLE IF NOT EXISTS partido_enlaces (
  id          SERIAL PRIMARY KEY,
  partido_id  INT NOT NULL UNIQUE REFERENCES liga_partidos(id) ON DELETE CASCADE,
  plataforma  VARCHAR(10) NOT NULL CHECK (plataforma IN ('youtube', 'facebook')),
  url         VARCHAR(500) NOT NULL,
  activo      BOOLEAN NOT NULL DEFAULT true,
  creado_en   TIMESTAMP NOT NULL DEFAULT now(),
  editado_en  TIMESTAMP NOT NULL DEFAULT now()
);

-- Actividad pública, sin datos personales (ni usuario, ni IP): cada apertura de la página de un equipo o de un partido,
-- y cada clic en "Ver transmisión". Un clic NO significa que se vio la transmisión.
CREATE TABLE IF NOT EXISTS visitas (
  id         BIGSERIAL PRIMARY KEY,
  tipo       VARCHAR(16) NOT NULL CHECK (tipo IN ('equipo', 'partido', 'transmision')),
  equipo_id  INT REFERENCES equipos(id) ON DELETE CASCADE,
  partido_id INT REFERENCES liga_partidos(id) ON DELETE CASCADE,
  creado_en  TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS visitas_equipo ON visitas (equipo_id, creado_en);
CREATE INDEX IF NOT EXISTS visitas_partido ON visitas (partido_id);
