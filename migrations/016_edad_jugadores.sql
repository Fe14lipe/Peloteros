-- Etapa 16: edad de los jugadores reales según la fecha (partido, evaluación o temporada). Opcional y nunca inventada. Idempotente.
-- Con fecha_nacimiento se calcula la edad exacta en cada fecha. Si solo se conoce la edad que tenía en una fecha
-- (edad + edad_fecha_ref), la edad en otra fecha es una ESTIMACIÓN. Sin ninguna de las dos: "Edad desconocida".
-- El paso del tiempo simulado NO modifica estas columnas: la edad de cada temporada se calcula al consultarla.
ALTER TABLE jugadores ADD COLUMN IF NOT EXISTS fecha_nacimiento DATE;
ALTER TABLE jugadores ADD COLUMN IF NOT EXISTS edad_fecha_ref DATE;
