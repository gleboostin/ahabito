// Flat subject illustrations of the Sky design. They are decorative: hidden
// from assistive technology and drawn with theme tokens, so both themes work.
const frame = (body, label = '') => `<svg class="sky-art" viewBox="0 0 300 220" fill="none" aria-hidden="true" focusable="false" data-art="${label}">${body}</svg>`;

const grid = `<g class="sky-art__grid">${Array.from({ length: 9 }, (_, i) => `<path d="M${30 + i * 30} 20v170"/>`).join('')}${Array.from({ length: 6 }, (_, i) => `<path d="M20 ${40 + i * 30}h260"/>`).join('')}</g>`;
const spark = (x, y) => `<path class="sky-art__spark" d="M${x - 6} ${y}h12M${x} ${y - 6}v12"/>`;

const algebra = frame(`${grid}
  <path class="sky-art__axis" d="M40 190h240M40 190V22"/><path class="sky-art__axis" d="m274 185 6 5-6 5M35 28l5-6 5 6"/>
  <g class="sky-art__bars">
    <path class="sky-art__bar-side" d="M78 190v-42l14-8v42z"/><path class="sky-art__bar" d="M60 190v-42h18v42z"/><path class="sky-art__bar-top" d="M60 148l14-8h18l-14 8z"/>
    <path class="sky-art__bar-side" d="M126 190v-70l14-8v70z"/><path class="sky-art__bar" d="M108 190v-70h18v70z"/><path class="sky-art__bar-top" d="M108 120l14-8h18l-14 8z"/>
    <path class="sky-art__bar-side" d="M174 190v-96l14-8v96z"/><path class="sky-art__bar" d="M156 190v-96h18v96z"/><path class="sky-art__bar-top" d="M156 94l14-8h18l-14 8z"/>
    <path class="sky-art__bar-side is-strong" d="M222 190v-132l14-8v132z"/><path class="sky-art__bar is-strong" d="M204 190v-132h18v132z"/><path class="sky-art__bar-top is-strong" d="M204 58l14-8h18l-14 8z"/>
  </g>
  <path class="sky-art__line" d="M52 150 96 118l44 12 46-46 52-44"/>
  <path class="sky-art__line" d="m226 36 14-10-3 17"/>
  <circle class="sky-art__dot" cx="52" cy="150" r="5"/><circle class="sky-art__dot" cx="96" cy="118" r="5"/><circle class="sky-art__dot" cx="140" cy="130" r="5"/><circle class="sky-art__dot" cx="186" cy="84" r="5"/>
  ${spark(268, 60)}${spark(70, 52)}${spark(262, 150)}`, 'algebra');

const geometry = frame(`${grid}
  <circle class="sky-art__circle" cx="196" cy="92" r="58"/>
  <path class="sky-art__face" d="M60 186 196 34v152z"/>
  <path class="sky-art__edge" d="M60 186 196 34v152z"/>
  <path class="sky-art__axis" d="M180 186v-16h16"/>
  <path class="sky-art__line is-dashed" d="M196 34 128 110"/>
  <path class="sky-art__edge is-accent" d="M60 186h136"/>
  <circle class="sky-art__dot" cx="60" cy="186" r="5"/><circle class="sky-art__dot" cx="196" cy="34" r="5"/><circle class="sky-art__dot" cx="196" cy="186" r="5"/>
  <text class="sky-art__label" x="112" y="206">a</text><text class="sky-art__label" x="206" y="116">b</text><text class="sky-art__label" x="112" y="102">c</text>
  ${spark(260, 180)}${spark(60, 60)}${spark(262, 36)}`, 'geometry');

const practice = frame(`${grid}
  <rect class="sky-art__card" x="60" y="40" width="180" height="140" rx="16"/>
  <path class="sky-art__edge" d="M84 76h100M84 100h132M84 124h80"/>
  <circle class="sky-art__target" cx="214" cy="150" r="34"/><circle class="sky-art__target is-inner" cx="214" cy="150" r="18"/><circle class="sky-art__dot is-accent" cx="214" cy="150" r="6"/>
  ${spark(268, 60)}${spark(44, 170)}`, 'practice');

const arts = { algebra, geometry, practice };

export function skyArt(subject) {
  return arts[subject] ?? algebra;
}
