-- Etapa 9: la temporada simulada usa los equipos y plantillas reales de Máxima. El escenario antiguo (equipos ficticios)
-- se ARCHIVA, no se borra: sus alertas y seguimientos siguen ligados a él, fuera de la navegación. Idempotente.

ALTER TABLE sim_escenarios ADD COLUMN IF NOT EXISTS archivado BOOLEAN NOT NULL DEFAULT false;
UPDATE sim_escenarios SET archivado = true, nombre = 'demo-ficticia-archivada' WHERE nombre = 'demo';
