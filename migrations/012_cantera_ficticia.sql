-- MODO CARRERA: cantera FICTICIA de la temporada simulada. Cada juvenil es una fila de jugadores con origen 'simulado'
-- (así funcionan seguimientos, procesos y novedades) y aquí guarda lo que persiste entre temporadas.
-- Los jugadores con origen 'simulado' NUNCA aparecen en la liga real ni en la administración de datos oficiales.
CREATE TABLE IF NOT EXISTS sim_cantera (
  jugador_id        INT PRIMARY KEY REFERENCES jugadores(id) ON DELETE CASCADE,
  escenario_id      INT NOT NULL REFERENCES sim_escenarios(id) ON DELETE CASCADE,
  temporada_ingreso INT NOT NULL,
  nacimiento        DATE NOT NULL,
  estrellas         SMALLINT NOT NULL CHECK (estrellas BETWEEN 1 AND 5),
  potencial         SMALLINT NOT NULL CHECK (potencial BETWEEN 40 AND 99),
  atributos         JSONB NOT NULL,              -- atributos actuales (sintéticos) al empezar la temporada en curso
  historial         JSONB NOT NULL DEFAULT '[]'  -- una entrada por temporada terminada: año, edad, media y estadísticas
);
CREATE INDEX IF NOT EXISTS sim_cantera_escenario ON sim_cantera (escenario_id);
