# Panel del ojeador

El panel es el centro de Peloteros. Todo lo privado (búsqueda, procesos, notas, comparaciones, escenarios económicos y novedades) se guarda con el `usuario_id` de la sesión y se consulta siempre filtrando por él. Cambiar un id en la URL no da acceso a los datos de otro ojeador: la respuesta es 404.

## Cuentas de demostración por club

`npm run seed:clubes` crea cinco ojeadores ficticios, uno por club: IDV, Liga de Quito, Barcelona SC, Aucas y Emelec. Cada uno queda marcado como «Cuenta de demostración; afiliación simulada».

- **Idempotente:** si una cuenta ya existe, no la duplica ni la modifica.
- **Contraseñas:** se generan al azar y se muestran una sola vez. La base solo guarda su hash. Para generar contraseñas nuevas: `npm run seed:clubes -- --nuevas-claves`.
- **Solo en desarrollo:** se rechaza con `NODE_ENV=production` o contra una base remota. Nunca se ejecuta sola, ni hay un atajo público de verificación.
- **Referentes de plantilla:** añade cuatro referentes FICTICIOS por club (`ficticio = true`) para probar la comparación. No son futbolistas reales.

## Temas por club

El servidor deduce el tema del club de la cuenta (`config/temas.js`) y lo envía en `/api/ojeador/perfil` y `/api/ojeador/panel`. El navegador no puede elegirlo.

Las variables están en `public/temas-club.css`. Son preferencias visuales del proyecto, no manuales de marca. La base azul marino se mantiene y el club cambia la cabecera, los acentos, los botones, las selecciones, las barras y la insignia.

## Temporadas

| Tipo | Qué contiene | Evaluaciones |
|---|---|---|
| Liga real | Nóminas, resultados y fichas importados | Ninguna: la liga no publica minutos ni edades |
| Temporada simulada en curso | Plantillas reales con actuaciones generadas | Provisionales hasta cerrar |
| Temporada simulada cerrada | Estadísticas finales, campeón y premio | Finales |

Al jugarse la última jornada, la temporada se cierra en `sim_temporadas`. «Nueva temporada simulada» crea otra con otra semilla (`maxima-2`, `maxima-3`…). Las cerradas se conservan en el historial.

**Mejor joven promesa de la temporada.** Solo se otorga al cerrar la temporada. El jugador debe tener una edad conocida de 21 años o menos, haber jugado al menos el 50 % de los minutos de su equipo y tener una evaluación consolidada. Gana el de mayor índice de promesa. Si nadie cumple, el premio queda vacante y se guarda el motivo. Como ningún jugador importado tiene edad, hoy siempre queda vacante: no se inventan edades.

## Novedades

Cada novedad nace de un evento guardado y lleva una `clave` única, así que no se duplica:

- **Jornada simulada:** se avisa a quien sigue al jugador en el escenario o tiene un proceso abierto con él. Solo hay sucesos deportivos con una consecuencia definida en el motor:
  - lesión simulada: cambia la disponibilidad;
  - suspensión simulada: aparta al jugador de los partidos que dure;
  - regreso a la disponibilidad;
  - aumento de participación;
  - actuación destacada.
- **Alerta de talento:** cada alerta nueva se copia como novedad.
- **Solicitud de observación:** cuando la administración la marca como «visita coordinada» u «observación realizada».
- **Evento de prueba:** lo publica la administración con un botón. Va etiquetado y no describe a ningún jugador.

A los jugadores reales no se les atribuyen historias personales. Una lesión nunca cierra un seguimiento: el ojeador decide si lo mantiene, lo pausa o lo cierra. El panel consulta las novedades nuevas cada 20 segundos y muestra un aviso discreto.

## Recomendación (`services/recomendacion.js`, modelo 1.0.0)

Cada componente se calcula por separado, en una escala de 0 a 100:

| Componente | Desarrollo | Inmediata | Fuente |
|---|---|---|---|
| Encaje con la búsqueda | 30 % | 30 % | Posición, rango de edad, minutos mínimos y prioridades |
| Rendimiento observado | 20 % | 35 % | Evaluación de la temporada simulada |
| Potencial estimado | 20 % | 5 % | Índice de promesa (solo con edad conocida ≤ 21) |
| Suficiencia de datos | 10 % | 10 % | Confianza de la evaluación |
| Disponibilidad | 10 % | 10 % | Lesión o suspensión simuladas |
| Viabilidad económica | 10 % | 10 % | Costo total del escenario frente al presupuesto |
| Observaciones de conducta | 0 % | 0 % | Media de las valoraciones estructuradas (se muestra, no puntúa) |

- **Datos ausentes:** un componente sin dato no cuenta como cero. Se excluye y los pesos restantes se reparten de nuevo.
- **Recomendación parcial:** se marca así si falta el encaje o el rendimiento, si el peso disponible baja del 60 %, o si falta un componente que pesa 20 % o más. Una recomendación parcial puede llegar como mucho a «Recomendado para observación».
- **Conclusiones posibles:**
  - «Fuera del presupuesto configurado»;
  - «Encaje limitado para esta búsqueda», si juega en otra posición o el encaje es menor de 50;
  - «Requiere más evidencia»;
  - «Recomendado para observación», con 55 o más;
  - «Recomendado para prueba», con 70 o más, sin datos importantes ausentes y con una confianza de 40 % o más.
- **Decisión:** la decisión final es del ojeador. Preseleccionar no es fichar.

## Comparación con la plantilla del club

- **Plantilla:** solo se puede comparar con la plantilla del club de la cuenta (`plantilla_club`). Cada fila lleva su fuente y, si es un referente de desarrollo, la marca `ficticio`.
- **Importar la plantilla real:** `npm run importar:plantilla -- "Barcelona SC" plantilla.csv "Fuente identificada"`. Un dato desconocido se deja vacío y se guarda como NULL, nunca como 0.
- **Tasas por 90 minutos:** solo se calculan cuando hay minutos. Las fichas de la liga real no tienen minutos, así que no dan tasa, y una aparición en una ficha no cuenta como partido completo.
- **Contexto:** siempre se muestra un aviso de que las competiciones no son equivalentes. No hay coeficiente barrial→profesional.

## Escenario económico (`services/economia.js`)

`Costo total = incorporación + remuneración mensual × meses + otros costos`

- **Validación:** la moneda es explícita y los valores no pueden ser negativos. Cada cifra se marca como «documentada» o «supuesto».
- **Comparación:** solo se comparan alternativas con el mismo horizonte en meses y la misma moneda.
- **Costos comprometidos:** no cuentan como un ahorro evitable.
- **Cifras ausentes:** se muestra «Información económica insuficiente» y el aspecto deportivo se evalúa por separado.
- **Lo que no hace:** no estima valores de mercado, salarios ni rentabilidad. Guardar un escenario no reserva ni gasta presupuesto.

## Observaciones estructuradas

- **Aspectos:** puntualidad en una prueba, cumplimiento de instrucciones, comunicación en cancha, colaboración observada y disciplina deportiva.
- **Datos de cada observación:** naturaleza (hecho u opinión), fuente (obligatoria si hay un aspecto), fecha, autor (la cuenta) y verificación (no verificada, presenciada o confirmada por el equipo).
- **Efecto:** no cambian el índice de talento. En la recomendación pesan 0 % y se muestran aparte.
- **Privacidad:** son privadas del autor.
