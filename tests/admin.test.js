// Validación de enlaces externos de la administración (transmisiones y ubicaciones)
const test = require('node:test');
const assert = require('node:assert');
const { validarTransmision, validarUbicacion } = require('../controllers/admin');

test('transmisión: solo https de YouTube o Facebook, con ruta concreta', () => {
  assert.deepStrictEqual(validarTransmision('https://www.youtube.com/watch?v=abc123'), { url: 'https://www.youtube.com/watch?v=abc123', plataforma: 'youtube' });
  assert.strictEqual(validarTransmision('https://youtu.be/abc123').plataforma, 'youtube');
  assert.strictEqual(validarTransmision('https://www.facebook.com/liga/videos/123').plataforma, 'facebook');
  assert.strictEqual(validarTransmision('https://fb.watch/xyz').plataforma, 'facebook');
  for (const malo of ['http://www.youtube.com/watch?v=a', 'https://youtube.com.evil.com/x', 'https://evil.com/?youtube.com', 'javascript:alert(1)',
    'https://user:pw@www.youtube.com/watch?v=a', 'https://www.youtube.com/', 'no es url', '', undefined]) {
    assert.ok(validarTransmision(malo).error, `debía rechazar ${malo}`);
  }
});

test('ubicación: solo servicios de mapas conocidos', () => {
  assert.ok(validarUbicacion('https://maps.app.goo.gl/AbC123').url);
  assert.ok(validarUbicacion('https://www.google.com/maps/place/Pomasqui').url);
  assert.ok(validarUbicacion('https://www.openstreetmap.org/#map=17/-0.05/-78.45').url);
  for (const malo of ['https://www.google.com/search?q=cancha', 'http://maps.app.goo.gl/x', 'https://mapas-falsos.com/x', 'https://maps.app.goo.gl/']) {
    assert.ok(validarUbicacion(malo).error, `debía rechazar ${malo}`);
  }
});
