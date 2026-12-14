// MODEL: temporada simulada con los equipos y plantillas reales de Máxima y Primera (dos divisiones con ascensos y descensos). El mundo guarda una instantánea (con ids de origen):
// los datos reales no se modifican. Avanzar es transaccional: dos peticiones a la vez no simulan dos veces la misma jornada.
const db = require('./db');
const { crearMundoLiga, calendarioTemporada } = require('../services/mundo');
const { crearRng } = require('../services/rng');
const { simularJornada, resumen, divisionesSiguientes } = require('../services/simulador');
const nov = require('../services/novedades');
const Alertas = require('./alertas');
const Novedades = require('./novedades');

const Cantera = require('../services/cantera');
const { media } = require('../services/atributos');
const { edadEn } = require('../services/edad');
const { sumarDias } = require('../services/calendario');

const NOMBRE = 'maxima';
// Año de cada temporada simulada: la 1 se juega en 2027 (su fecha de inicio de siempre), la 2 en 2028…
const anioDe = (temporada) => 2026 + temporada;
// Cada temporada empieza un DOMINGO de enero distinto (como la liga barrial): del primer domingo desde el 4 de enero, 0 a 3 semanas después
const inicioDe = (temporada) => {
  const d = new Date(Date.UTC(anioDe(temporada), 0, 4));
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return sumarDias(d.toISOString().slice(0, 10), 7 * crearRng(`${temporada}|inicio|maxima`).entero(0, 3));
};
exports.inicioDe = inicioDe;
const esDomingo = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;
exports.anioDe = anioDe;

// --- Formato de una temporada: fecha de inicio (un domingo de su año), vueltas, días entre jornadas y equipos ---
// `vueltas` admite el formato antiguo (true = ida y vuelta, false = solo ida)
const jornadasDe = (equipos, vueltas) => (equipos % 2 ? equipos : equipos - 1) * (typeof vueltas === 'number' ? vueltas : vueltas === false ? 1 : 2);
const VUELTAS = 3; // 12 equipos × 3 vueltas = 33 jornadas; 10 equipos × 3 = 27. Todos contra todos tres veces
exports.jornadasDe = jornadasDe;
// Jornadas de una temporada con divisiones: la liga más larga y, si hay ascensos, las 2 del playoff (ida y vuelta)
const jornadasTemporada = (div, vueltas) => {
  const n = Object.values(div).map((ids) => ids.length).filter((x) => x >= 2);
  return Math.max(0, ...n.map((x) => jornadasDe(x, vueltas))) + (div.maxima?.length > 3 && div.primera?.length ? 2 : 0);
};
exports.jornadasTemporada = jornadasTemporada;
// Divisiones de los equipos elegidos: las del formato (temporada anterior) o, si no hay, la categoría real de cada equipo
const repartir = (ids, divisiones, categoria = new Map()) => {
  const de = (id) => (divisiones?.primera?.includes(id) ? 'primera' : divisiones?.maxima?.includes(id) ? 'maxima' : categoria.get(id) ?? 'maxima');
  return { maxima: ids.filter((id) => de(id) === 'maxima'), primera: ids.filter((id) => de(id) === 'primera') };
};
// La siguiente temporada repite el formato de la anterior, un año después (el 29 de febrero pasa al 28 si hace falta)
function formatoPorDefecto(temporada, anterior = null) {
  if (!anterior?.fechaInicio) return { fechaInicio: inicioDe(temporada), vueltas: VUELTAS, diasEntreJornadas: 7, equipos: null, divisiones: null };
  // Los mismos equipos, con los ascensos y descensos del playoff de la temporada anterior
  return { fechaInicio: inicioDe(temporada), vueltas: anterior.vueltas ?? (anterior.idaVuelta === false ? 1 : 2), diasEntreJornadas: anterior.diasEntreJornadas ?? 7,
    equipos: anterior.equipos.map((e) => e.id), divisiones: divisionesSiguientes(anterior) };
}
exports.formatoPorDefecto = formatoPorDefecto;
// Devuelve el texto del error, o null si el formato es válido. `categoria`: Map id → categoría real (para repartir divisiones)
function validarFormato(f, temporada, disponibles, categoria) {
  const anio = anioDe(temporada), equipos = f.equipos ?? disponibles;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.fechaInicio)) || sumarDias(f.fechaInicio, 0) !== f.fechaInicio) return 'Fecha de inicio inválida (AAAA-MM-DD)';
  if (Number(f.fechaInicio.slice(0, 4)) !== anio) return `La temporada ${temporada} corresponde a ${anio}: la fecha de inicio debe estar en ese año`;
  if (!esDomingo(f.fechaInicio)) return 'La temporada empieza un domingo: elige un domingo como fecha de inicio';
  if (!Number.isInteger(f.vueltas) || f.vueltas < 1 || f.vueltas > 4) return 'Las vueltas deben ser de 1 a 4';
  if (![7, 14].includes(f.diasEntreJornadas)) return 'Las jornadas se juegan los domingos: cada 7 o 14 días';
  if (!Array.isArray(equipos) || equipos.length < 2 || new Set(equipos).size !== equipos.length || equipos.some((id) => !disponibles.includes(id))) return 'Elige al menos 2 equipos de la liga (Máxima o Primera), sin repetir';
  const fin = sumarDias(f.fechaInicio, (jornadasTemporada(repartir(equipos, f.divisiones, categoria), f.vueltas) - 1) * f.diasEntreJornadas);
  if (fin.slice(0, 4) !== String(anio)) return `Con ese formato la última jornada caería el ${fin}: la temporada debe terminar dentro de ${anio}`;
  return null;
}
exports.validarFormato = validarFormato;
const fallo = (status, mensaje) => Object.assign(new Error(mensaje), { status });
const semillaDe = (temporada) => (temporada === 1 ? 'maxima' : `maxima-${temporada}`); // otra semilla por temporada: resultados distintos

// Equipos de las dos categorías que pueden jugar la simulación
const equiposLiga = async (c = db) => (await c.query(
  `SELECT e.id, e.nombre, e.logo, e.categoria FROM equipos e JOIN ligas l ON l.id = e.liga_id
   WHERE l.nombre = 'Liga Deportiva Barrial Pomasqui' AND NOT e.archivado AND e.categoria IN ('maxima', 'primera')
     AND (SELECT count(*) FROM jugadores j WHERE j.equipo_id = e.id AND NOT j.archivado) >= 11 ORDER BY e.id`)).rows; // con plantilla suficiente para jugar

// Instantánea de equipos y plantillas de la liga real en este momento, más la cantera FICTICIA con los atributos
// que conserva de temporadas anteriores (fecha de nacimiento y potencial del escenario: con ellos sí hay desarrollo).
async function mundoNuevo(semilla, temporada, c = db, formato = formatoPorDefecto(temporada)) {
  const todos = (await equiposLiga(c)).filter((e) => !formato.equipos || formato.equipos.includes(e.id));
  const div = repartir(todos.map((e) => e.id), formato.divisiones, new Map(todos.map((e) => [e.id, e.categoria])));
  const equipos = todos.map((e) => ({ ...e, division: div.primera.includes(e.id) ? 'primera' : 'maxima' }));
  const { rows: jugadores } = await c.query(
    `SELECT j.id, j.nombre, j.posicion, j.equipo_id, to_char(k.nacimiento, 'YYYY-MM-DD') AS nacimiento, to_char(j.fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento,
            CASE WHEN k.jugador_id IS NULL THEN j.edad END AS edad, to_char(j.edad_fecha_ref, 'YYYY-MM-DD') AS edad_fecha_ref, k.atributos, k.potencial, k.estrellas, k.temporada_ingreso
     FROM jugadores j LEFT JOIN sim_cantera k ON k.jugador_id = j.id WHERE j.equipo_id = ANY($1) AND NOT j.archivado ORDER BY j.id`, [equipos.map((e) => e.id)]);
  const m = crearMundoLiga({ equipos, jugadores, semilla, fechaInicio: formato.fechaInicio, vueltas: formato.vueltas, diasEntreJornadas: formato.diasEntreJornadas });
  const cantera = new Map(jugadores.filter((j) => j.potencial != null).map((j) => [j.id, j]));
  for (const j of m.jugadores) {
    const k = cantera.get(j.id);
    if (!k) continue;
    Object.assign(j, { nacimiento: k.nacimiento, ficticio: true, cantera: { estrellas: k.estrellas, temporada_ingreso: k.temporada_ingreso } });
    Object.assign(j.interno, { atributos: k.atributos, latente: k.potencial });
  }
  return Object.assign(m, { temporada, anio: anioDe(temporada), diasEntreJornadas: formato.diasEntreJornadas });
}

// Juveniles ficticios que ingresan a cada equipo al empezar la temporada `temporada`
async function ingresarCantera(c, escenarioId, temporada, formato = formatoPorDefecto(temporada)) {
  const usados = new Set((await c.query('SELECT nombre FROM jugadores')).rows.map((r) => r.nombre));
  const equipos = (await equiposLiga(c)).filter((e) => !formato.equipos || formato.equipos.includes(e.id)); // solo los participantes
  const nuevos = Cantera.ingreso({ equipos, temporada, fechaInicio: formato.fechaInicio, semilla: NOMBRE, nombresUsados: usados });
  for (const n of nuevos) {
    const { rows: [j] } = await c.query(
      "INSERT INTO jugadores (nombre, posicion, equipo_id, origen, edad) VALUES ($1, $2, $3, 'simulado', $4) RETURNING id", [n.nombre, n.posicion, n.equipo_id, n.edad]);
    await c.query('INSERT INTO sim_cantera (jugador_id, escenario_id, temporada_ingreso, nacimiento, estrellas, potencial, atributos) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [j.id, escenarioId, temporada, n.nacimiento, n.estrellas, n.potencial, JSON.stringify(n.atributos)]);
  }
  return nuevos.length;
}

// Fin de temporada para la cantera: guarda su línea de la temporada, suma la pretemporada y actualiza la edad
async function cerrarCantera(c, e) {
  const { rows } = await c.query('SELECT jugador_id, atributos FROM sim_cantera WHERE escenario_id = $1', [e.id]);
  const inicio = new Map(rows.map((r) => [r.jugador_id, r.atributos]));
  const siguiente = inicioDe(e.temporada + 1);
  for (const j of e.mundo.jugadores.filter((x) => x.cantera && inicio.has(x.id))) {
    const s = e.mundo.estadisticas[j.id];
    const linea = { temporada: e.temporada, anio: anioDe(e.temporada), edad: edadEn(j.nacimiento, e.mundo.fechaInicio), equipo_id: j.equipo_id,
      media_inicio: Math.round(media(j.posicion, inicio.get(j.id))), media: Math.round(media(j.posicion, j.interno.atributos)),
      jornadas: e.mundo.jornadaActual, pj: s.pj, minutos: s.minutos, goles: s.goles, asistencias: s.asistencias };
    const edad = edadEn(j.nacimiento, siguiente);
    const atributos = Cantera.pretemporada({ posicion: j.posicion, atributos: j.interno.atributos, potencial: j.interno.latente, edad });
    await c.query('UPDATE sim_cantera SET atributos = $2, historial = historial || $3::jsonb WHERE jugador_id = $1', [j.id, JSON.stringify(atributos), JSON.stringify([linea])]);
    await c.query('UPDATE jugadores SET edad = $2 WHERE id = $1', [j.id, edad]);
  }
}

// Playoff con nombres, para guardarlo al cerrar la temporada
const playoffDe = (m) => {
  const nombre = new Map(m.equipos.map((x) => [x.id, x.nombre]));
  return (m.playoff ?? []).map((s) => ({ ...s, primera_nombre: nombre.get(s.primera), maxima_nombre: nombre.get(s.maxima), ganador_nombre: nombre.get(s.ganador) }));
};
exports.playoffDe = playoffDe;

const leer = async () => (await db.query('SELECT id, jornada, temporada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado', [NOMBRE])).rows[0];

// Si todavía no existe, se crea en la jornada 0 (sin resultados ni estadísticas)
exports.cargar = async () => {
  const e = await leer();
  if (e && (e.jornada > 0 || (await db.query('SELECT 1 FROM sim_cantera WHERE escenario_id = $1 LIMIT 1', [e.id])).rowCount)) return e;
  if (e) { // temporada creada antes del modo carrera y sin jugar todavía: recibe su primera cantera
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      const { rows: [x] } = await c.query('SELECT id, jornada, temporada FROM sim_escenarios WHERE id = $1 FOR UPDATE', [e.id]);
      if (x.jornada === 0 && !(await c.query('SELECT 1 FROM sim_cantera WHERE escenario_id = $1 LIMIT 1', [x.id])).rowCount) {
        await ingresarCantera(c, x.id, x.temporada);
        await c.query('UPDATE sim_escenarios SET mundo = $2 WHERE id = $1', [x.id, JSON.stringify(await mundoNuevo(semillaDe(x.temporada), x.temporada, c))]);
      }
      await c.query('COMMIT');
    } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
    return leer();
  }
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows: [n] } = await c.query("INSERT INTO sim_escenarios (nombre, semilla, mundo) VALUES ($1, $2, '{}') ON CONFLICT (nombre) DO NOTHING RETURNING id", [NOMBRE, semillaDe(1)]);
    if (n) {
      await ingresarCantera(c, n.id, 1);
      await c.query('UPDATE sim_escenarios SET mundo = $2 WHERE id = $1', [n.id, JSON.stringify(await mundoNuevo(semillaDe(1), 1, c))]);
    }
    await c.query('COMMIT');
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  return leer();
};

// `desde`: la jornada ya jugada que ve quien pide avanzar; si no coincide, no se simula nada (idempotencia).
// `completa`: simula todas las jornadas que faltan. Cada jornada deja sus novedades deportivas; la última cierra la temporada.
exports.avanzar = async (desde = null, completa = false) => {
  await exports.cargar();
  const c = await db.connect();
  let e, eventos = [];
  try {
    await c.query('BEGIN');
    ({ rows: [e] } = await c.query('SELECT id, jornada, temporada, semilla, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado FOR UPDATE', [NOMBRE]));
    const total = e.mundo.calendario.length;
    if ((desde !== null && desde !== e.jornada) || e.jornada >= total) {
      await c.query('ROLLBACK');
      return { avanzo: false, jornada: e.jornada, total };
    }
    do {
      const n = e.mundo.jornadaActual + 1, antes = nov.disponibilidad(e.mundo);
      simularJornada(e.mundo, n);
      eventos.push(...nov.eventosJornada(e.mundo, n, antes));
    } while (completa && e.mundo.jornadaActual < total);
    await c.query('UPDATE sim_escenarios SET mundo = $2, jornada = $3, actualizado_en = now() WHERE id = $1', [e.id, JSON.stringify(e.mundo), e.mundo.jornadaActual]);
    if (e.mundo.jornadaActual === total) {
      const cierre = nov.cierre(e.mundo, resumen(e.mundo).clasificacion);
      const primera = resumen(e.mundo, 'primera').clasificacion[0] ?? null;
      const stats = Object.fromEntries(e.mundo.jugadores.map((j) => [j.id, { ...e.mundo.estadisticas[j.id], equipo_id: j.equipo_id,
        lesiones: e.mundo.partidos.reduce((s, p) => s + p.participaciones.filter((x) => x.jugador_id === j.id && x.lesion).length, 0) }]));
      await c.query(
        `INSERT INTO sim_temporadas (escenario_id, temporada, semilla, estadisticas, jornadas, campeon_id, campeon, promesa_id, promesa, promesa_detalle, criterio, motivo_vacante, mundo,
           campeon_primera_id, campeon_primera, playoff)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (escenario_id, semilla) DO NOTHING`,
        [e.id, e.temporada, e.semilla, JSON.stringify(stats), total, cierre.campeon_id, cierre.campeon, cierre.promesa_id, cierre.promesa,
          cierre.promesa_detalle && JSON.stringify(cierre.promesa_detalle), cierre.criterio, cierre.motivo_vacante,
          JSON.stringify({ ...e.mundo, historial: [] }), // instantánea: calendario, partidos, plantillas y estadísticas (sin las evaluaciones por jornada)
          primera?.equipo_id ?? null, primera?.equipo ?? null, JSON.stringify(playoffDe(e.mundo))]);
    }
    await c.query('COMMIT');
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  // Tras simular: alertas según preferencias (no duplica) y novedades para quienes siguen a cada jugador
  const alertas = await Alertas.sincronizar({ id: e.id, jornada: e.mundo.jornadaActual, mundo: e.mundo });
  const novedades = await Novedades.desdeSimulacion(e.id, e.temporada, eventos);
  return { avanzo: true, jornada: e.mundo.jornadaActual, total: e.mundo.calendario.length, alertas, novedades };
};

// Nueva temporada (un año después) desde la jornada 1, con otra semilla y una instantánea actual de las plantillas.
// La cantera ficticia guarda su temporada, crece en pretemporada, cumple años y llegan juveniles nuevos.
// Seguimientos, procesos y temporadas cerradas se conservan (ids de origen).
// Solo si la actual terminó (su resultado ya quedó guardado). Si la actual aún no empieza, se reconfigura esa misma temporada.
// `pedido`: formato opcional { fechaInicio, vueltas, diasEntreJornadas, equipos }; lo que falte se toma de la temporada anterior.
exports.reiniciar = async (pedido = {}) => {
  await exports.cargar();
  const c = await db.connect();
  let e, temporada, ingresos = 0, formato, nuevo;
  try {
    await c.query('BEGIN');
    ({ rows: [e] } = await c.query('SELECT id, jornada, temporada, mundo FROM sim_escenarios WHERE nombre = $1 AND NOT archivado FOR UPDATE', [NOMBRE]));
    const total = e.mundo.calendario.length, sinEmpezar = e.jornada === 0;
    if (!sinEmpezar && e.jornada < total) throw fallo(409, `La temporada ${e.temporada} va en la jornada ${e.jornada} de ${total}: termínala antes de crear otra`);
    temporada = sinEmpezar ? e.temporada : e.temporada + 1;
    const limpio = Object.fromEntries(Object.entries(pedido).filter(([, v]) => v !== undefined && v !== null));
    // Si la temporada aún no empieza se reconfigura con sus mismas divisiones (las que dejó el playoff anterior)
    formato = { ...formatoPorDefecto(temporada, sinEmpezar ? null : e.mundo), ...(sinEmpezar && e.mundo.divisiones ? { divisiones: e.mundo.divisiones } : {}), ...limpio };
    const disponibles = await equiposLiga(c);
    const error = validarFormato(formato, temporada, disponibles.map((x) => x.id), new Map(disponibles.map((x) => [x.id, x.categoria])));
    if (error) throw fallo(400, error);
    if (!sinEmpezar) {
      await cerrarCantera(c, e);
      ingresos = await ingresarCantera(c, e.id, temporada, formato);
    }
    await c.query('UPDATE sim_escenarios SET mundo = $2, jornada = 0, temporada = $3, semilla = $4, actualizado_en = now() WHERE id = $1',
      [e.id, JSON.stringify(nuevo = await mundoNuevo(semillaDe(temporada), temporada, c, formato)), temporada, semillaDe(temporada)]);
    await c.query('COMMIT');
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  await Alertas.borrarDeEscenario(e.id); // las alertas describen jornadas de la temporada anterior
  return { temporada, anio: anioDe(temporada), ingresos, jornadas: nuevo.calendario.length, equipos: nuevo.equipos.length, fechaInicio: nuevo.fechaInicio };
};

// --- Avance hasta un año objetivo, jornada por jornada con el motor de siempre ---
// Cada jornada se confirma por separado (resultados, estadísticas, evaluaciones, alertas y novedades) y cada temporada
// queda guardada al cerrarse antes de empezar la siguiente. Si algo falla, lo ya confirmado se conserva y el resto no se toca.
// ponytail: candado en memoria de un solo proceso; con varias instancias usar pg_advisory_lock.
let progreso = { estado: 'libre' };
exports.progreso = () => progreso;
exports.ocupado = () => progreso.estado === 'en_curso';
const MAX_ANIOS = 10;

// Qué se va a simular para llegar a `anioObjetivo` (incluido): la temporada actual si no terminó, y las siguientes completas
exports.plan = async (anioObjetivo) => {
  const e = await exports.cargar(), total = e.mundo.calendario.length, terminada = e.jornada >= total, anio = anioDe(e.temporada);
  if (!Number.isInteger(anioObjetivo)) return { error: 'Indica el año objetivo' };
  if (anioObjetivo < anio || (terminada && anioObjetivo === anio)) return { error: `La simulación ya llegó a ${anio}${terminada ? ' (terminada)' : ''}: elige un año posterior` };
  if (anioObjetivo > anio + MAX_ANIOS) return { error: `Como máximo ${MAX_ANIOS} años por proceso (hasta ${anio + MAX_ANIOS})` };
  const formato = formatoPorDefecto(e.temporada + 1, e.mundo), siguientes = jornadasTemporada(formato.divisiones, formato.vueltas);
  const temporadas = [];
  if (!terminada) temporadas.push({ temporada: e.temporada, anio, jornadas: total - e.jornada, desde_jornada: e.jornada + 1, nueva: false });
  for (let a = anio + 1; a <= anioObjetivo; a++) temporadas.push({ temporada: a - 2026, anio: a, jornadas: siguientes, desde_jornada: 1, nueva: true, fecha_inicio: inicioDe(a - 2026) });
  return { actual: { temporada: e.temporada, anio, jornada: e.jornada, total }, objetivo: anioObjetivo, temporadas,
    jornadas: temporadas.reduce((n, t) => n + t.jornadas, 0), equipos: formato.equipos.length };
};

// Inicia el proceso en segundo plano y responde enseguida con el plan; el avance se consulta con `progreso()`
exports.iniciarHasta = async (anioObjetivo) => {
  if (exports.ocupado()) return { ocupado: true };
  progreso = { estado: 'en_curso', preparando: true };
  const plan = await exports.plan(anioObjetivo).catch((err) => ({ error: err.message }));
  if (plan.error) { progreso = { estado: 'libre' }; return plan; }
  progreso = { estado: 'en_curso', objetivo: anioObjetivo, plan, jornadas_hechas: 0, jornadas_total: plan.jornadas, cerradas: [], inicio: new Date().toISOString() };
  correr(anioObjetivo);
  return { plan };
};
async function correr(objetivo) {
  try {
    for (;;) {
      let e = await exports.cargar();
      if (e.jornada >= e.mundo.calendario.length) {
        if (anioDe(e.temporada) >= objetivo) break;
        await exports.reiniciar();
        e = await leer();
      }
      Object.assign(progreso, { temporada: e.temporada, anio: anioDe(e.temporada), jornada: e.jornada, total: e.mundo.calendario.length });
      const r = await exports.avanzar(e.jornada, false);
      if (!r.avanzo) throw new Error('La simulación cambió durante el proceso; se detuvo sin tocar nada más');
      progreso.jornada = r.jornada;
      progreso.jornadas_hechas++;
      if (r.jornada === r.total) {
        const { rows: [t] } = await db.query('SELECT campeon FROM sim_temporadas WHERE escenario_id = $1 AND temporada = $2 ORDER BY id DESC LIMIT 1', [e.id, e.temporada]);
        progreso.cerradas.push({ temporada: e.temporada, anio: anioDe(e.temporada), campeon: t?.campeon ?? null });
      }
    }
    progreso.estado = 'terminado';
  } catch (err) {
    console.error(err);
    Object.assign(progreso, { estado: 'error', error: err.message });
  }
  progreso.fin = new Date().toISOString();
}

// --- Consulta de temporadas: la actual (en curso) y las cerradas, con su instantánea si se guardó ---
exports.listaTemporadas = async () => {
  const e = await exports.cargar();
  const { rows } = await db.query(
    `SELECT t.temporada, t.campeon, t.campeon_primera, t.playoff, t.promesa, t.jornadas, t.mundo IS NOT NULL AS con_detalle, t.cerrada_en FROM sim_temporadas t
     JOIN sim_escenarios s ON s.id = t.escenario_id AND s.id = $1 ORDER BY t.temporada DESC`, [e.id]);
  const actual = rows.some((r) => r.temporada === e.temporada) ? [] // ya cerrada: figura entre las cerradas
    : [{ temporada: e.temporada, campeon: null, jornadas: e.mundo.calendario.length, jugadas: e.jornada, con_detalle: true, en_curso: true }];
  return [...actual, ...rows].map((t) => ({ ...t, anio: anioDe(t.temporada) }));
};
// Calendarios PROGRAMADOS de las próximas temporadas (hasta 2030 o 3 años más), encadenando el formato por defecto
// desde la temporada actual: mismos equipos, semilla y fechas que usará `reiniciar`. Coinciden con lo que se jugará salvo
// por los ascensos y descensos que todavía no se conocen (cambian las divisiones y, con ellas, los cruces).
const PROGRAMADAS_HASTA = 2030;
exports.programadas = async () => {
  const e = await exports.cargar(), lista = [];
  let anterior = e.mundo;
  for (let t = e.temporada + 1; anioDe(t) <= Math.max(PROGRAMADAS_HASTA, anioDe(e.temporada) + 3); t++) {
    const formato = formatoPorDefecto(t, anterior);
    // ponytail: supone que nadie sube ni baja en las temporadas que aún no se juegan; el playoff real puede cambiar los cruces
    lista.push({ temporada: t, anio: anioDe(t), formato, calendario: calendarioTemporada(formato.divisiones, semillaDe(t), formato) });
    anterior = { ...formato, equipos: formato.equipos.map((id) => ({ id })) };
  }
  return lista;
};

exports.temporada = async (temporada) => {
  const e = await exports.cargar();
  const { rows: [t] } = await db.query('SELECT campeon, mundo FROM sim_temporadas WHERE escenario_id = $1 AND temporada = $2 ORDER BY id DESC LIMIT 1', [e.id, temporada]);
  if (temporada === e.temporada) return { temporada, anio: anioDe(temporada), mundo: e.mundo, jornada: e.jornada, cerrada: Boolean(t), campeon: t?.campeon ?? null };
  if (!t) return null;
  return { temporada, anio: anioDe(temporada), mundo: t.mundo, jornada: t.mundo?.jornadaActual ?? null, cerrada: true, campeon: t.campeon };
};

// Cantera ficticia: estado actual (media en vivo del mundo) e historial por temporada. `conPotencial` solo para administración.
exports.cantera = async (conPotencial = false) => {
  const e = await exports.cargar();
  const { rows } = await db.query(
    `SELECT k.jugador_id AS id, j.nombre, j.posicion, to_char(k.nacimiento, 'YYYY-MM-DD') AS nacimiento, j.equipo_id, e.nombre AS equipo, e.logo, k.estrellas, k.potencial, k.temporada_ingreso, k.historial
     FROM sim_cantera k JOIN jugadores j ON j.id = k.jugador_id JOIN equipos e ON e.id = j.equipo_id WHERE k.escenario_id = $1 AND NOT j.archivado`, [e.id]);
  const vivo = new Map(e.mundo.jugadores.map((j) => [j.id, j]));
  const hoySim = e.mundo.calendario[Math.max(0, e.jornada - 1)]?.fecha ?? e.mundo.fechaInicio; // edad (ficticia) en la fecha simulada actual
  return rows.map((r) => {
    const j = vivo.get(r.id), s = e.mundo.estadisticas[r.id];
    return { ...r, edad: edadEn(r.nacimiento, hoySim), fecha_edad: hoySim, potencial: conPotencial ? r.potencial : undefined, media: j ? Math.round(media(j.posicion, j.interno.atributos)) : null,
      temporada: { temporada: e.temporada, anio: anioDe(e.temporada), pj: s?.pj ?? 0, minutos: s?.minutos ?? 0, goles: s?.goles ?? 0, asistencias: s?.asistencias ?? 0 } };
  }).sort((a, b) => (b.media ?? 0) - (a.media ?? 0) || b.estrellas - a.estrellas);
};

// Estadio SIMULADO: cada equipo juega de local en una de las canchas activas con ubicación, repartidas en orden fijo
// (equipo n.º i → cancha i mod n). Es un dato del escenario, no de la liga real; los partidos reales no cambian.
// ponytail: se calcula con las canchas actuales; si se archiva o agrega una, el reparto cambia también en temporadas pasadas.
exports.estadios = async (m) => {
  const c = (await db.query('SELECT id, nombre, ubicacion_url FROM canchas WHERE NOT archivada AND ubicacion_url IS NOT NULL ORDER BY id')).rows;
  return new Map(c.length ? m.equipos.map((e, i) => [e.id, c[i % c.length]]) : []);
};
const sinEstadio = { nombre: null, ubicacion_url: null };
exports.estadioDe = (estadios, localId) => { const c = estadios.get(localId) ?? sinEstadio; return { cancha: c.nombre, ubicacion_url: c.ubicacion_url, cancha_simulada: Boolean(c.nombre) }; };

exports.temporadas = async () => (await db.query(
  `SELECT t.id, t.temporada, t.jornadas, t.campeon, t.promesa_id, t.promesa, t.promesa_detalle, t.criterio, t.motivo_vacante, t.cerrada_en
   FROM sim_temporadas t JOIN sim_escenarios e ON e.id = t.escenario_id AND NOT e.archivado ORDER BY t.temporada DESC`)).rows;
exports.estadisticasCerradas = async (jugadorId) => (await db.query(
  `SELECT t.temporada, t.jornadas, t.estadisticas -> $1::text AS s, t.mundo -> 'calendario' -> -1 ->> 'fecha' AS fin FROM sim_temporadas t JOIN sim_escenarios e ON e.id = t.escenario_id AND NOT e.archivado
   WHERE t.estadisticas ? $1::text ORDER BY t.temporada`, [jugadorId])).rows;

exports.seguidos = async (usuarioId, escenarioId) => new Set((await db.query(
  'SELECT jugador_id FROM sim_seguimiento WHERE usuario_id = $1 AND escenario_id = $2', [usuarioId, escenarioId])).rows.map((r) => r.jugador_id));

exports.seguir = (usuarioId, escenarioId, jugadorId) => db.query(
  'INSERT INTO sim_seguimiento (usuario_id, escenario_id, jugador_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [usuarioId, escenarioId, jugadorId]);

exports.dejar = (usuarioId, escenarioId, jugadorId) => db.query(
  'DELETE FROM sim_seguimiento WHERE usuario_id = $1 AND escenario_id = $2 AND jugador_id = $3', [usuarioId, escenarioId, jugadorId]);
