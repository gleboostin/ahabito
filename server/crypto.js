const encoder = new TextEncoder();
export function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
export async function sha256(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}
export function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
export async function hmac(key, value) {
  const imported = await crypto.subtle.importKey('raw', typeof key === 'string' ? encoder.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(value)));
}
export function hex(bytes) { return [...bytes].map(b => b.toString(16).padStart(2, '0')).join(''); }
export function sixDigitCode() {
  // Rejection sampling, so each of the million possible codes has equal probability.
  const bytes = new Uint32Array(1); let value;
  do { crypto.getRandomValues(bytes); value = bytes[0]; } while (value >= 4294000000);
  return String(value % 1000000).padStart(6, '0');
}
export { passwordHash, verifyPassword } from './password-service.js';
