// An OWASP-listed scrypt profile that fits workerd's current N*r*p <= 2^20
// operation cap. Availability and CPU budget must be tested in the target
// Cloudflare deployment before this is selected for production password storage.
// https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
// https://github.com/cloudflare/workerd/blob/main/src/workerd/io/limit-enforcer.h
export const SCRYPT_PARAMETERS = Object.freeze({ N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const SALT_PATTERN = /^[A-Za-z0-9_-]{24}$/;
const HASH_PATTERN = /^scrypt\$32768\$8\$3\$([A-Za-z0-9_-]{24})\$([a-f0-9]{64})$/;
const encoder = new TextEncoder();

function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function sameHex(actual, expected) {
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < Math.max(actual.length, expected.length); index++) {
    difference |= (actual.charCodeAt(index) || 0) ^ (expected.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function passwordInput(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw new TypeError('invalid_password');
  return password;
}

async function deriveScrypt(password, salt) {
  // This module has no dependency on auth/crypto.js so crypto.js can import it
  // without a cycle. Keep Node crypto lazy for deployments using only WebCrypto.
  const { scrypt } = await import('node:crypto');
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT_PARAMETERS, (error, key) => {
      if (error) reject(error);
      else resolve([...key].map(byte => byte.toString(16).padStart(2, '0')).join(''));
    });
  });
}

export async function hashScryptPassword(password, salt = randomSalt()) {
  passwordInput(password);
  if (typeof salt !== 'string' || !SALT_PATTERN.test(salt)) throw new TypeError('invalid_password_salt');
  const hash = await deriveScrypt(password, salt);
  return `scrypt$32768$8$3$${salt}$${hash}`;
}

export async function verifyScryptPassword(password, encoded) {
  passwordInput(password);
  const parsed = typeof encoded === 'string' && encoded.match(HASH_PATTERN);
  if (!parsed) {
    // Unknown accounts and malformed/unsupported stored hashes still perform the
    // same approved work. Never honor caller-selected or downgraded parameters.
    await deriveScrypt(password, 'YWg1dW5rbm93bi1hY2NvdW50');
    return false;
  }
  return sameHex(await deriveScrypt(password, parsed[1]), parsed[2]);
}

const PROBE_PASSWORD = 'Ahabito runtime probe password v1';
const PROBE_SALT = 'YWg1cGFzc3dvcmQtcHJvYmUx';
const KNOWN_VECTORS = Object.freeze({
  scrypt: '5e7362efe785c278ea8f95740c52d4cd87ebc709205664e860605297a636d991',
  'pbkdf2-sha256': '07d20c0f4a468462c6b3a9b770eb9e7d7a375d20424fb44bef1e4763b1c38247',
});

function failureCode(error) {
  const message = String(error?.message || '');
  if (/iteration.*(?:above|limit|support)|(?:above|limit|support).*iteration/i.test(message)) return 'iteration_limit';
  if (/scrypt.*cost|cost.*scrypt/i.test(message)) return 'scrypt_cost_limit';
  if (/memory|allocation|maxmem/i.test(message)) return 'memory_limit';
  if (/module|not supported|not implemented|unavailable/i.test(message)) return 'runtime_unavailable';
  return 'derivation_failed';
}

/**
 * Run ONE strong known-answer derivation in the actual target runtime. This has
 * no route and must not be exposed as an unauthenticated public compute API.
 * A successful local test proves correctness, not production compatibility.
 * Worker clocks may remain fixed during CPU work: inspect Workers invocation
 * CPU metrics as well as this result before accepting the deployment budget.
 */
export async function probePasswordRuntime({ algorithm = 'scrypt' } = {}) {
  if (!Object.hasOwn(KNOWN_VECTORS, algorithm)) throw new TypeError('unsupported_probe_algorithm');
  const start = performance.now();
  const report = { algorithm, supported: false, correct: false, requiresRemoteCpuMeasurement: true };
  try {
    let result;
    if (algorithm === 'scrypt') result = await deriveScrypt(PROBE_PASSWORD, PROBE_SALT);
    else {
      const key = await crypto.subtle.importKey('raw', encoder.encode(PROBE_PASSWORD), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(PROBE_SALT), iterations: 600000 }, key, 256);
      result = [...new Uint8Array(bits)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    }
    report.supported = true;
    report.correct = sameHex(result, KNOWN_VECTORS[algorithm]);
    if (!report.correct) report.errorCode = 'known_vector_mismatch';
  } catch (error) {
    report.errorCode = failureCode(error);
  }
  return { ...report, wallMs: Math.max(0, Math.round((performance.now() - start) * 1000) / 1000) };
}
