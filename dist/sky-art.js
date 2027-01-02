// Subject illustrations of the Sky design, as in the reference prototype: one
// coordinate plane, a grid-paper backdrop and a two-ink palette. They are
// decorative (hidden from assistive technology) and read theme tokens.

const range = n => Array.from({ length: n }, (_, i) => i);

const defs = `<defs>
  <pattern id="sky-grid-paper" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" stroke="var(--art-grid)" stroke-width="1.1"/></pattern>
  <radialGradient id="sky-grid-fade"><stop offset=".5" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
  <mask id="sky-art-frame"><ellipse cx="171" cy="123" rx="178" ry="137" fill="url(#sky-grid-fade)"/></mask>
  <pattern id="sky-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><path d="M0 0V5" stroke="#295BBF" stroke-width="1.6"/></pattern>
</defs><path d="M0 0H330V240H0z" fill="url(#sky-grid-paper)" mask="url(#sky-art-frame)"/>`;

const italic = 'font-family="Georgia, serif" font-style="italic"';

const bars = () => {
  const fills = [['#d1e8ff', '#9fc9ff', '#eef8ff'], ['#a7d1ff', '#76abff', '#d5ebff'], ['#74adff', '#4784fc', '#b4d8ff'], ['#3979f6', '#1e5cda', '#8ebeff']];
  const heights = [32, 60, 83, 118];
  return range(4).map(i => {
    const x = 86 + i * 46, y = 184 - i * 15, h = heights[i], [front, side, top] = fills[i];
    return `<g transform="translate(${x},${y})" stroke-width="1.65"><path d="M-9 4 21 17 55 5 26-6Z" fill="#6397ff" stroke="none" opacity=".22"/><path d="M0 0v-${h}l22 11v${h}Z" fill="${front}"/><path d="M22 11v-${h}l29 -9v${h}Z" fill="${side}"/><path d="M22 11v-${h}l29 -9v${h}Z" fill="url(#sky-hatch)" opacity=".68"/><path d="M0 -${h}l29 -9 22 11-29 9Z" fill="${top}"/></g>`;
  }).join('');
};

const data = `<g stroke="var(--art-line)" stroke-width="1.35">
  <path d="M54 177 244 116 300 145 111 210Z" fill="var(--art-paper)"/>
  <g stroke-width=".8" opacity=".5">${range(10).map(i => `<path d="M${54 + i * 19} ${177 - i * 6.1}l56 31"/>`).join('')}${[1, 2, 3].map(i => `<path d="M${54 + i * 14} ${177 + i * 8}l190 -63"/>`).join('')}</g>
  <path d="M38 182 111 210 312 141M111 210V219M54 177V57m-4 7 4-8 4 7M312 141l-9-1m9 1-6 6"/>
  <path d="M54 77 252 16M54 107 261 42M54 138 260 72M54 167 270 101" opacity=".48" stroke-dasharray="3 5"/>
  ${bars()}
  <path d="M37 139 105 92 138 97 213 22" stroke="#2563eb" stroke-width="4.1"/>
  <path d="m199 23 17-5-4 18Z" fill="#2563eb" stroke="#2563eb"/>
  ${[[37, 139], [105, 92], [138, 97]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="5.5" fill="white" stroke="#2563eb" stroke-width="3"/>`).join('')}
  <g stroke-width="1.8"><path d="M98 46h13m-6-6v13M277 186h11m-5-5v10M295 72h8m-4-4v8M35 103h7m-3-4v8"/></g>
</g><g fill="var(--art-line)" ${italic} font-size="16"><text x="307" y="159">x</text><text x="39" y="55">y</text></g>`;

const algebra = `<g stroke="var(--art-line)" stroke-width="1.8">
  <path d="M31 182H289l-8-5m8 5-8 5M161 214V26l-5 8m5-8 5 8"/>
  <path d="M53 34Q161 330 269 34" stroke="#2563EB" stroke-width="4"/>
  <path d="M84 107H238V182M84 107V182M53 34H269" stroke-dasharray="4 5" opacity=".65"/>
  <g fill="var(--c-surface)" stroke-width="3"><circle cx="84" cy="107" r="5"/><circle cx="238" cy="107" r="5"/><circle cx="161" cy="182" r="5"/></g>
  <g fill="var(--art-line)" stroke="none" ${italic}><text x="180" y="69" font-size="22">y = x²</text><text x="177" y="199">0</text><text x="276" y="203">x</text><text x="143" y="25">y</text></g>
</g>`;

const geometry = `<g stroke="var(--art-line)" stroke-width="2.2">
  <path d="M77 95 148 26 216 96 146 164Z" fill="#d8ebff"/>
  <path d="M77 95 146 164H77Z" fill="var(--art-paper)"/>
  <path d="M77 95V164H8V95Z" fill="#99c6fd"/>
  <path d="M77 164H146V233H77Z" fill="#3b82f6"/>
  <path d="M77 151H90V164M150 26l-4 138M77 95l139 1" stroke-dasharray="4 5"/>
  <text x="174" y="191" fill="var(--art-line)" stroke="none" font-size="25" ${italic}>a² + b² = c²</text>
</g>`;

const logic = `<g stroke="var(--art-line)" stroke-width="2.3">
  <circle cx="163" cy="122" r="88" fill="#d6eaff"/>
  <path d="M163 122V34A88 88 0 1 0 251 122Z" fill="#71acff"/>
  <path d="M163 122V210A88 88 0 0 1 75 122Z" fill="#2563eb"/>
  <path d="M176 110V22A88 88 0 0 1 264 110Z" fill="#e3f2ff"/>
  <g ${italic} stroke="none" font-size="23" fill="#143f87"><text x="190" y="83">¼</text><text x="108" y="164" fill="white">25%</text><text x="112" y="95">½</text></g>
</g>`;

const ART = { algebra, geometry, sat: data, practice: data, ort: logic };

/** The illustration for a subject; unknown subjects get the data chart. */
export function skyArt(subject, className = 'sky-art') {
  return `<svg class="${className}" viewBox="0 0 330 240" fill="none" aria-hidden="true" focusable="false" stroke-linecap="round" stroke-linejoin="round" data-art="${ART[subject] ? subject : 'sat'}">${defs}${ART[subject] || data}</svg>`;
}
