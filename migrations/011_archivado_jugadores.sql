-- Archivado de jugadores: retirar a alguien de una plantilla sin borrar su historial, partidos, procesos ni novedades.
-- Las claves foráneas hacia jugadores tienen ON DELETE CASCADE, así que la administración ya no elimina: archiva.
ALTER TABLE jugadores ADD COLUMN IF NOT EXISTS archivado BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS jugadores_equipo_activos ON jugadores (equipo_id) WHERE NOT archivado;
