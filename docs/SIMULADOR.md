# Simulador de temporadas

Código: [`services/simulador.js`](../services/simulador.js), [`mundo.js`](../services/mundo.js), [`calendario.js`](../services/calendario.js), [`evolucion.js`](../services/evolucion.js), [`atributos.js`](../services/atributos.js), [`rng.js`](../services/rng.js) · Pruebas: [`tests/simulador.test.js`](../tests/simulador.test.js).

> La temporada simulada usa los **equipos y plantillas reales de Máxima y Primera** (mismos ids, nombres y escudos) y genera sus **propios** resultados, eventos y estadísticas, que no corresponden al torneo oficial. Las probabilidades son **supuestos de diseño**, no datos científicos.

## Temporada con los equipos de la liga

- [`crearMundoLiga`](../services/mundo.js) toma una **instantánea** de `equipos` y `jugadores` (con `origen_id`) al crear o reiniciar la temporada: los datos reales no se modifican y los cambios posteriores no alteran una temporada en curso.
- Empieza en la jornada 0, con todo en cero. El número de jornadas sale de los equipos de cada división (todos contra todos, 3 vueltas por defecto: 33 jornadas en Máxima con 12 equipos y 27 en Primera con 10), cada fin de semana desde un domingo de enero distinto cada año. En cada jornada la mitad de los partidos va el sábado y la otra mitad el domingo.
- **Divisiones**: la división simulada de cada equipo se guarda en el mundo (`mundo.divisiones`), separada de su categoría real (`equipos.categoria`). La primera temporada usa la categoría real; las siguientes, el resultado del playoff.
- **Playoff**: al terminar las dos ligas se juegan dos jornadas más (ida en la cancha del equipo de Primera, vuelta en la de Máxima): 1.º de Primera vs 12.º de Máxima, 2.º vs 11.º y 3.º vs 10.º. Gana el global; si empata, penales (5 tiros y muerte súbita, con su propia semilla). El ganador juega la temporada siguiente en Máxima. Los cruces se fijan con la tabla final, así que el calendario programado de las temporadas futuras supone que no hay ascensos.
- Los **atributos internos son sintéticos**: parámetros del escenario generados con la semilla, no evaluaciones reales de esas personas. Nunca se muestran.
- Sin edad conocida no hay fecha de nacimiento, desarrollo, índice de promesa ni potencial. Esos jugadores solo pueden recibir alertas de **progresión de rendimiento**, y solo si el ojeador los sigue o no filtra por edad. Cada alerta dice «Actuaciones simuladas».
- El escenario anterior, con equipos ficticios, queda **archivado** (migración `009`) con sus alertas, fuera de la navegación. `crearMundo` sigue existiendo para las pruebas del motor.
- Solo el administrador simula (una jornada o la temporada completa) desde `/admin/gestion`, o con `npm run simular -- N` / `--reiniciar`.

## Reproducibilidad

Se usa un generador con semilla ([`rng.js`](../services/rng.js)), nunca `Math.random()`. Cada partido recibe una semilla derivada de `semilla + jornada + número de partido`, así que **avanzar jornada por jornada da exactamente lo mismo que simular la temporada completa** (hay una prueba que lo comprueba). Una jornada no se puede simular dos veces ni saltarse.

## Calendario

Todos contra todos, de 1 a 4 vueltas alternando la localía, método del círculo. El orden de los equipos se baraja con la semilla de cada temporada, así cada año cambian los cruces de cada jornada; las próximas temporadas (hasta 2030) se ven en el calendario como *programadas* y se juegan exactamente así si no cambia el formato. Con número impar de equipos, uno descansa en cada jornada. Se comprueba que nadie juega contra sí mismo, que no hay cruces duplicados, que nadie juega dos veces en una jornada y que la localía queda repartida (diferencia máxima de 1 partido en una sola vuelta). Las fechas salen de la fecha de inicio y los días entre jornadas.

## Atributos y media

Atributos de 0 a 99: ritmo, tiro, pase, regate, defensa y físico; para porteros, reflejos, estirada, colocación, juego aéreo, saque y velocidad.

`Media(posición) = Σ peso × atributo`, con pesos que **suman 1** y cambian por posición:

| Posición | Ritmo | Tiro | Pase | Regate | Defensa | Físico |
|---|---|---|---|---|---|---|
| DC | 0,15 | 0,30 | 0,10 | 0,25 | 0,02 | 0,18 |
| ED / EI | 0,25 | 0,18 | 0,12 | 0,27 | 0,03 | 0,15 |
| MCO | 0,10 | 0,17 | 0,28 | 0,25 | 0,05 | 0,15 |
| MC | 0,10 | 0,10 | 0,28 | 0,17 | 0,15 | 0,20 |
| MCD | 0,08 | 0,05 | 0,20 | 0,10 | 0,32 | 0,25 |
| DFC | 0,10 | 0,02 | 0,08 | 0,05 | 0,45 | 0,30 |
| LD / LI | 0,20 | 0,05 | 0,15 | 0,12 | 0,28 | 0,20 |
| POR | reflejos 0,30 · estirada 0,25 · colocación 0,20 · juego aéreo 0,10 · saque 0,10 · velocidad 0,05 | | | | | |

**Cuatro conceptos que no son lo mismo:**

| Concepto | Qué es | Quién puede verlo |
|---|---|---|
| Media interna | Calculada con los atributos reales del simulador | Solo el motor |
| Potencial latente | Techo de desarrollo del simulador | Solo el motor y un futuro módulo administrativo de validación sintética |
| Evaluación observable | Calculada solo con estadísticas registradas ([ALGORITMO.md](ALGORITMO.md)) | Ojeadores y jugadores |
| Potencial estimado | Proyección con rango, derivada de la evaluación observable | Ojeadores y jugadores |

## Un partido

1. **Alineación 4-4-2**: los mejores disponibles de cada grupo según su media *efectiva* (media interna + forma − fatiga). Lesionados y sancionados quedan fuera.
2. **Goles** con Poisson: `λ = 1,35 × e^(0,045 × (ataque − defensa rival)) × 1,12 si es local`, acotado a 0,25–4. El ataque pondera delanteros (0,5), medios (0,35) y defensas (0,15); la defensa pondera portero (0,4), defensas (0,35) y medios (0,25).
3. **Eventos** con minuto: goles (3 % autogoles; 65 % con asistente), amarillas, rojas, lesiones y sustituciones (máximo 3).
4. **Orden interno**: primero lesiones y expulsiones (el suplente que entra por una lesión también puede sufrirlas), después cambios tácticos con los cupos que quedan y por último las amarillas.
5. El **marcador sale de los eventos**: nunca se inventa un gol sin autor.

## Una jornada (orden fijo)

1. Disponibilidad y sanciones. 2. Alineaciones. 3. Partidos. 4. Eventos y minutos. 5. Estadísticas acumuladas. 6. Sanciones, lesiones, fatiga, forma y desarrollo. 7. Evaluaciones observables, guardadas en `historial` (así se ve **cuándo apareció** una promesa y cómo cambió). 8-9. Informes de seguimiento y alertas: **etapa siguiente**.

## Evolución (una jornada ≈ una semana)

| Estado | Cómo cambia | Límite |
|---|---|---|
| **Desarrollo permanente** | `tasa(edad) × min(1, margen/15) × participación × estado físico × (1 ± 0,3)` | máximo 0,6 puntos de media por jornada; nunca supera el potencial latente; sin crecimiento desde los 27 |
| **Forma temporal** | se acerca al rendimiento del partido (+12 por gol, +7 por asistencia, ±4 por resultado, −15 por roja) y vuelve sola a 50 | 20–90 al jugar |
| **Fatiga** | `fatiga × 0,75 + 30 × minutos/90`; descansando `× 0,6` | 0–100; resta hasta 8 puntos de media efectiva |
| **Lesión** | 1,2 % por partido, crece con la fatiga; dura 1 a 8 jornadas | un lesionado no juega y se desarrolla al 30 % |

La tasa por edad empieza en 0,30 puntos por jornada (≤ 16 años) y baja 0,04 por año. Un buen partido sube la **forma**, pero no suma puntos permanentes: el desarrollo de esa jornada sigue acotado.

## Qué se probó

`npm test`: 36 pruebas en total, 14 de ellas del simulador (reproducibilidad, jornada a jornada = temporada completa, idempotencia, marcador = eventos, minutos posibles, sin más de 11 en el campo, sin lesionados ni sancionados jugando, sin eventos tras una expulsión, estadísticas derivadas de los partidos, evolución acotada, y que las evaluaciones no leen nada oculto). Además se repitieron las comprobaciones de consistencia con **120 temporadas y 5120 partidos**: 0 fallas. Esa repetición encontró un error real (12 jugadores en el campo tras una lesión), ya corregido y cubierto.

Con la semilla `demo` (8 equipos, 14 jornadas): 2,6 goles por partido, 41 % de victorias locales, 28 lesiones y 14 expulsiones.

## Limitaciones conocidas

- λ se calcula con la alineación inicial: una expulsión o lesión cambia los minutos, pero no la probabilidad de gol durante el partido.
- Los suplentes que entran por cambio táctico no pueden lesionarse ni ser expulsados en ese partido (sí pueden recibir amarilla).
- No hay doble amarilla, penales, tiempo añadido ni formaciones distintas a 4-4-2.
- La evaluación observable usa solo estadísticas; los atributos evaluados por una persona (ruido de observación) llegarán con el módulo del ojeador.
- Aún no hay persistencia en PostgreSQL: el mundo se guarda en memoria como un objeto JSON. Eso llega con el modelo de datos (Etapa 2) y espera las capturas de tu base.
- Hallazgo del propio simulador: sin atributos, la regularidad absoluta favorecía a los defensas (casi siempre juegan). Se corrigió normalizando la regularidad dentro del grupo ([ALGORITMO.md](ALGORITMO.md)).

## Escenario persistente, alertas y comparación

- El mundo simulado se guarda en PostgreSQL (`sim_escenarios`, migración 004) como JSONB, separado de `jugadores` y `equipos`. Avanzar es transaccional: dos peticiones simultáneas simulan una sola jornada.
- `npm run simular` (una jornada), `npm run simular -- 6`, `npm run simular -- --reiniciar`. Desde la aplicación solo el administrador puede avanzar o reiniciar (`/admin/gestion`); tras cada jornada se guardan las alertas de cada ojeador sin duplicados.
- `services/scouting.js` calcula las alertas desde el historial de evaluaciones (no se guardan, así que no se duplican). Umbrales v1.0.0, elegidos para la demostración y no validados:
  - **Para observar:** índice de 62 o más.
  - **Promesa destacada:** índice de 68 o más, consolidado, en las últimas 3 jornadas.
  - **En progresión:** rendimiento consolidado que sube 3 puntos o más en 4 jornadas.
- El ojeador ve alertas de los jugadores que sigue o que encajan con sus preferencias. Puede comparar dos jugadores y ver la evolución de uno por jornada.
- La API nunca devuelve el potencial latente, la fatiga ni otros datos internos.
