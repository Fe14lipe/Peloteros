-- Etapa 17: dos categorías de la liga barrial (Máxima y Primera), con ascensos y descensos en la simulación. Idempotente.
-- `categoria` es la categoría REAL del equipo (según la liga). La división de cada temporada simulada vive en su mundo.
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS categoria VARCHAR(10);
DO $$ BEGIN
  ALTER TABLE equipos ADD CONSTRAINT equipos_categoria_valida CHECK (categoria IN ('maxima', 'primera'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
UPDATE equipos e SET categoria = 'maxima' FROM ligas l
  WHERE l.id = e.liga_id AND l.nombre = 'Liga Deportiva Barrial Pomasqui' AND e.categoria IS NULL;

-- «Universidad Católica» existe en la LigaPro y en Primera: el nombre es único dentro de cada liga, no en toda la base
ALTER TABLE equipos DROP CONSTRAINT IF EXISTS equipos_nombre_key;
CREATE UNIQUE INDEX IF NOT EXISTS equipos_liga_nombre ON equipos (liga_id, nombre);

-- Cierre de temporada simulada: campeón de Primera y quién sube y quién baja tras el playoff
ALTER TABLE sim_temporadas ADD COLUMN IF NOT EXISTS campeon_primera VARCHAR(80);
ALTER TABLE sim_temporadas ADD COLUMN IF NOT EXISTS campeon_primera_id INT;
ALTER TABLE sim_temporadas ADD COLUMN IF NOT EXISTS playoff JSONB;
