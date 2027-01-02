// Brand mark, drawn avatars and rating medals of the Sky design, as in the
// reference prototype. Avatars are decorative: one of six drawings picked
// from a stable seed (the account id or nickname), never a real photo.

export function skyLogo() {
  return `<span class="sky-logo"><svg viewBox="0 0 42 38" aria-hidden="true" focusable="false"><path d="M1 31 15 6Q21 -4 27 6L41 31Q43 36 37 36H30L21 16 12 36H5Q-1 36 1 31Z" fill="currentColor"/><circle cx="21" cy="31" r="5" fill="currentColor"/></svg><span class="sky-logo__word">ahabito</span></span>`;
}

const HAIR = [
  'M12 33Q9 8 30 7Q52 5 52 35L46 43 40 15 24 14 16 42Z',
  'M11 25Q5 19 10 16Q6 7 17 8Q20 0 27 5Q37 -2 41 6Q54 5 52 13Q59 20 51 28Z',
  'M10 45Q4 26 13 15Q16 7 30 7Q52 5 53 29L58 50 41 54 22 50Z',
  'M12 29Q6 16 12 10L10 4 21 6Q44 -3 51 11Q56 18 50 29Z',
  'M6 51Q3 43 10 33Q5 14 18 10Q32 1 45 11Q55 14 54 32Q62 43 57 51L47 53 17 55Z',
  'M13 28Q6 21 10 14L6 10 18 10Q23 0 35 5Q51 2 53 18L50 30Z',
];
const TONES = [
  ['#fbd5d1', '#ffce9e', '#392320', '#dc6279'],
  ['#bfe4fd', '#ca865d', '#282033', '#3184cc'],
  ['#ffe2af', '#ffdbb8', '#8d4726', '#188b85'],
  ['#c2e9df', '#eab088', '#182536', '#224989'],
  ['#e3daf7', '#ffcea8', '#5d3428', '#9a5294'],
  ['#badcff', '#ffc997', '#37221f', '#2563eb'],
];

/** A stable drawing index (0–5) for any id or nickname. */
export function avatarIndex(seed) {
  let hash = 0;
  for (const char of String(seed ?? '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash % 6;
}

export function skyAvatar(seed, size = 36, className = '') {
  const i = typeof seed === 'number' ? Math.abs(seed) % 6 : avatarIndex(seed);
  const [bg, skin, hair, shirt] = TONES[i];
  const fringe = i === 0 || i === 4
    ? 'M13 28Q10 9 30 7Q52 6 51 30Q38 24 34 14Q28 23 13 28'
    : i === 2
      ? 'M12 29Q11 6 34 8Q51 7 51 28L45 22 44 16 40 22 26 22 25 15 21 22 16 23Z'
      : 'M13 32Q9 3 31 7Q54 2 51 32L45 18Q39 23 30 20L34 16Q25 22 17 19Z';
  const glasses = i === 1 || i === 4 || i === 5
    ? '<g stroke="#283341" stroke-width="1.6"><circle cx="24" cy="30" r="6.2"/><circle cx="40" cy="30" r="6.2"/><path d="M30 30Q32 28 34 30M14 28L18 29M46 29L50 28"/></g>'
    : '';
  return `<svg class="sky-face${className ? ` ${className}` : ''}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path fill="${bg}" d="M0 0H64V64H0z"/><path fill="${hair}" d="${HAIR[i]}"/><path fill="${shirt}" d="M6 67Q10 47 32 48Q56 46 59 67"/><path fill="${skin}" d="M26 42H38V51Q32 58 26 51Z"/><ellipse cx="32" cy="44" rx="6" ry="4" fill="#7b392a" opacity=".32"/><g fill="${skin}"><circle cx="15" cy="30" r="5"/><circle cx="49" cy="30" r="5"/><rect x="15" y="10" width="34" height="38" rx="16"/></g><path d="${fringe}" fill="${hair}"/><g fill="#211d29"><ellipse cx="25" cy="30" rx="1.65" ry="2.2"/><ellipse cx="39" cy="30" rx="1.65" ry="2.2"/></g><g fill="none" stroke-linecap="round"><path d="M21 25Q24 23 27 25 M36 25Q39 23 42 25" stroke="${hair}" stroke-width="1.6"/><path d="M32 31L31 34H33" stroke="#bb735d"/><path d="M28 38Q32 42 36 38" stroke="#682d31" stroke-width="1.6"/>${glasses}<path d="M22 50Q32 65 42 50" stroke="#fff" stroke-opacity=".85" stroke-width="2.1"/></g><ellipse cx="21" cy="36" rx="3" ry="1.8" fill="#ef846f" opacity=".48"/><ellipse cx="43" cy="36" rx="3" ry="1.8" fill="#ef846f" opacity=".48"/></svg>`;
}

const MEDALS = [['#FFD657', '#AD6800'], ['#D1DEEB', '#667891'], ['#EDAD83', '#A45935']];

/** Places 1–3 get a ribboned medal; the rest a plain number. */
export function rankMark(place) {
  const n = Number(place);
  if (!(n >= 1 && n <= 3)) return `<span class="sky-rank" aria-label="Место ${n}">${n}</span>`;
  const [fill, stroke] = MEDALS[n - 1];
  return `<svg class="sky-rank" viewBox="0 0 26 30" role="img" aria-label="Место ${n}"><path d="M5 3H11L18 15H12Z M21 3H15L8 15H14Z" fill="#4288EC"/><circle cx="13" cy="18" r="9.6" fill="${fill}" stroke="${stroke}"/><text x="13" y="22" text-anchor="middle" font-size="12" font-weight="800" fill="#382D28">${n}</text></svg>`;
}
