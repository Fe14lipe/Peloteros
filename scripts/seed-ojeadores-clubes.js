// SEMILLA DE DESARROLLO: 5 ojeadores de demostración (uno por club) y referentes FICTICIOS de plantilla para comparar.
// Idempotente: no duplica cuentas ni referentes. Las contraseñas se generan al azar, se muestran UNA vez y solo se guarda su hash.
// Uso: npm run seed:clubes                 (crea las que falten)
//      npm run seed:clubes -- --nuevas-claves   (regenera las contraseñas de estas 5 cuentas)
// Nunca se ejecuta sola ni contra producción o una base remota.
try { process.loadEnvFile(); } catch { /* sin .env */ }
const crypto = require('node:crypto');
const db = require('../models/db');
const { hashear } = require('../services/password');

const ETIQUETA = 'Cuenta de demostración; afiliación simulada';
const CUENTAS = [
  { correo: 'ojeador.idv@example.com', club: 'Independiente del Valle', nombre: 'Tomás Ríos Calderón', posiciones: ['DEL', 'MED'] },
  { correo: 'ojeador.ldu@example.com', club: 'Liga de Quito (LDU)', nombre: 'Andrea Vinueza Lara', posiciones: ['DEF'] },
  { correo: 'ojeador.barcelona@example.com', club: 'Barcelona SC', nombre: 'Julio Mendieta Cruz', posiciones: ['DEL'] },
  { correo: 'ojeador.aucas@example.com', club: 'Aucas', nombre: 'Carla Proaño Viteri', posiciones: ['MED'] },
  { correo: 'ojeador.emelec@example.com', club: 'Emelec', nombre: 'Diego Saltos Aguirre', posiciones: ['POR', 'DEF'] },
];
// Referentes de DESARROLLO (no son futbolistas reales): permiten probar la comparación hasta importar una plantilla con fuente
const REFERENTES = [
  { posicion: 'POR', funcion: 'Arquero', edad: 27, partidos: 14, minutos: 1260, titularidades: 14, goles: 0, asistencias: 0 },
  { posicion: 'DEF', funcion: 'Defensa central', edad: 25, partidos: 12, minutos: 1010, titularidades: 11, goles: 1, asistencias: 1 },
  { posicion: 'MED', funcion: 'Mediocampista mixto', edad: 23, partidos: 13, minutos: 940, titularidades: 10, goles: 2, asistencias: 3 },
  { posicion: 'DEL', funcion: 'Delantero centro', edad: 24, partidos: 10, minutos: 720, titularidades: 8, goles: 4, asistencias: 1 },
];

(async () => {
  const remota = Boolean(process.env.DATABASE_URL) || !['localhost', '127.0.0.1', '::1', undefined, ''].includes(process.env.DB_HOST);
  if (process.env.NODE_ENV === 'production' || remota) throw new Error('Semilla de desarrollo: no se ejecuta en producción ni contra una base remota');
  const regenerar = process.argv.includes('--nuevas-claves');
  const credenciales = [];

  for (const c of CUENTAS) {
    await db.query('INSERT INTO clubes (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING', [c.club]);
    const { rows: [club] } = await db.query('SELECT id FROM clubes WHERE nombre = $1', [c.club]);
    const clave = `Pel-${crypto.randomBytes(9).toString('base64url')}`;
    const cx = await db.connect();
    try {
      await cx.query('BEGIN');
      const { rows: [nuevo] } = await cx.query(
        `INSERT INTO usuarios (email, nombre, rol, password_hash, email_verificado) VALUES ($1,$2,'ojeador',$3,true) ON CONFLICT DO NOTHING RETURNING id`,
        [c.correo, c.nombre, await hashear(clave)]);
      const { rows: [u] } = await cx.query('SELECT id, rol FROM usuarios WHERE email = $1', [c.correo]);
      if (u.rol !== 'ojeador') throw new Error(`${c.correo} existe con otro rol: no se modifica`);
      if (nuevo) {
        await cx.query(
          `INSERT INTO perfiles_ojeador (usuario_id, club, club_id, cargo, descripcion, posiciones, zona, es_demo, acreditacion, verificacion, verificado_en, nota_verificacion)
           VALUES ($1,$2,$3,'Ojeador de demostración',$4,$5,'Liga Deportiva Barrial Pomasqui',true,'DEMO-CLUB','verificado',now(),$6)
           ON CONFLICT (usuario_id) DO NOTHING`,
          [u.id, c.club, club.id, `${ETIQUETA}. Persona ficticia; no representa a ${c.club} ni a ningún club real.`, c.posiciones,
            'Aprobación de la semilla de desarrollo: no equivale a una verificación profesional real']);
        credenciales.push([c.correo, clave, c.club]);
      } else if (regenerar) {
        await cx.query('UPDATE usuarios SET password_hash = $2 WHERE id = $1', [u.id, await hashear(clave)]);
        credenciales.push([c.correo, clave, c.club]);
      } else console.log(`= ${c.correo} ya existe (usa --nuevas-claves para generar otra contraseña)`);
      for (const [i, r] of REFERENTES.entries()) {
        await cx.query(
          `INSERT INTO plantilla_club (club_id, nombre, posicion, funcion, edad, competicion, temporada, periodo, partidos, minutos, titularidades, goles, asistencias, fuente, ficticio)
           VALUES ($1,$2,$3,$4,$5,'Competición profesional (referencia ficticia)','Desarrollo','Primera mitad (ficticia)',$6,$7,$8,$9,$10,
                   'Referente FICTICIO de desarrollo: no es un futbolista real ni pertenece al club',true)
           ON CONFLICT (club_id, nombre, temporada) DO NOTHING`,
          [club.id, `Referente ficticio ${r.posicion}-${i + 1}`, r.posicion, r.funcion, r.edad, r.partidos, r.minutos, r.titularidades, r.goles, r.asistencias]);
      }
      await cx.query('COMMIT');
    } catch (e) { await cx.query('ROLLBACK'); throw e; } finally { cx.release(); }
  }
  if (credenciales.length) {
    console.log(`\n${ETIQUETA}. Guarda estas credenciales: no se vuelven a mostrar y en la base solo queda su hash.\n`);
    for (const [correo, clave, club] of credenciales) console.log(`${club.padEnd(26)} ${correo.padEnd(32)} ${clave}`);
  }
})().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => db.end());
