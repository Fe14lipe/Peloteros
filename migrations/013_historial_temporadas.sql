-- Instantánea completa de cada temporada simulada al cerrarse: calendario, partidos con eventos, plantillas y estadísticas.
-- Permite consultar el calendario y la clasificación de temporadas anteriores. Las cerradas antes de esta migración quedan sin ella (NULL).
ALTER TABLE sim_temporadas ADD COLUMN IF NOT EXISTS mundo JSONB;
