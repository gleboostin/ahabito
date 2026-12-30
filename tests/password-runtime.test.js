import test from 'node:test';
import assert from 'node:assert/strict';
import { SCRYPT_PARAMETERS, hashScryptPassword, verifyScryptPassword, probePasswordRuntime } from '../server/password-runtime.js';

test('native scrypt runtime helper matches a fixed strong-profile known answer and verifies passwords', async () => {
  const password = 'Ahabito runtime probe password v1';
  const encoded = await hashScryptPassword(password, 'YWg1cGFzc3dvcmQtcHJvYmUx');
  assert.equal(encoded, 'scrypt$32768$8$3$YWg1cGFzc3dvcmQtcHJvYmUx$5e7362efe785c278ea8f95740c52d4cd87ebc709205664e860605297a636d991');
  assert.equal(await verifyScryptPassword(password, encoded), true);
  assert.equal(await verifyScryptPassword('Different password v1', encoded), false);
  assert.deepEqual(SCRYPT_PARAMETERS, { N: 32768, r: 8, p: 3, maxmem: 67108864 });
  assert.equal(Object.isFrozen(SCRYPT_PARAMETERS), true);
});

test('native scrypt hashes use fresh salts and reject malformed or downgraded encoded parameters', async () => {
  const password = 'A password unique to this test';
  const first = await hashScryptPassword(password);
  const second = await hashScryptPassword(password);
  assert.notEqual(first, second);
  assert.match(first, /^scrypt\$32768\$8\$3\$[A-Za-z0-9_-]{24}\$[a-f0-9]{64}$/);
  assert.equal(await verifyScryptPassword(password, first.replace('$32768$', '$16384$')), false);
  assert.equal(await verifyScryptPassword(password, null), false);
  await assert.rejects(hashScryptPassword('short'), /invalid_password/);
  await assert.rejects(hashScryptPassword(password, 'short'), /invalid_password_salt/);
});

test('runtime probes test the full configured strengths without exposing probe material or claiming CPU compatibility', async () => {
  for (const algorithm of ['scrypt', 'pbkdf2-sha256']) {
    const result = await probePasswordRuntime({ algorithm });
    assert.equal(result.algorithm, algorithm);
    assert.equal(result.supported, true);
    assert.equal(result.correct, true);
    assert.equal(result.requiresRemoteCpuMeasurement, true);
    assert.ok(result.wallMs >= 0);
    assert.doesNotMatch(JSON.stringify(result), /runtime probe password|YWg1|5e7362|07d20c/);
  }
  await assert.rejects(probePasswordRuntime({ algorithm: 'pbkdf2-100000' }), /unsupported_probe_algorithm/);
});
