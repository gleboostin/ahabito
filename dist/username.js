export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 32;

const letter = /^\p{L}$/u;
const supportedScript = /^(?:\p{Script=Latin}|\p{Script=Cyrillic})$/u;
const separatorOrDigit = /^[0-9 _.\-]$/;

function permitted(value) {
  const characters = Array.from(value);
  return characters.length >= USERNAME_MIN_LENGTH && characters.length <= USERNAME_MAX_LENGTH
    && characters.every(character => separatorOrDigit.test(character) || (letter.test(character) && supportedScript.test(character)));
}

function cleaned(value) {
  if (typeof value !== 'string' || value.length > 256) return null;
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
}

/** Preserve readable casing while using the same validation as canonical lookup. */
export function formatUsername(value) {
  const display = cleaned(value);
  if (!display || !permitted(display) || !permitted(display.toLowerCase().normalize('NFKC'))) return null;
  return display;
}

/** All application writers and lookups share one Unicode canonical identity. */
export function normalizeUsername(value) {
  const display = formatUsername(value);
  return display === null ? null : display.toLowerCase().normalize('NFKC');
}
