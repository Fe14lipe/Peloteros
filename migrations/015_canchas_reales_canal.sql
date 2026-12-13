-- Etapa 15: canchas con ubicación dada por la liga/autor y cancha elegida por la administración para cada partido. Idempotente.

-- Ubicaciones proporcionadas por el autor del proyecto (Google Maps). Si ya existen, no se pisan las ediciones del administrador.
INSERT INTO canchas (nombre, ubicacion_url) VALUES
  ('Hueco de Pomasqui', 'https://maps.app.goo.gl/xUnGksajnCKuQaRr7'),
  ('Estadio de Las Tolas', 'https://maps.app.goo.gl/AfWFPcAiduL1WPbA8'),
  ('Estadio de Pomasqui', 'https://maps.app.goo.gl/TyHFGgWESmctwDLv9')
ON CONFLICT (nombre) DO NOTHING;

-- Cancha asignada por la administración. NULL = se usa la que publica la liga en su calendario (liga_partidos.cancha, por nombre).
-- La importación no toca esta columna: la elección del administrador se conserva al actualizar resultados.
ALTER TABLE liga_partidos ADD COLUMN IF NOT EXISTS cancha_id INT REFERENCES canchas(id);
