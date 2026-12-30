import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { generateQuestionVariant } from '../dist/exercise-variants.js';
import { advancedQuestionDrawing } from '../dist/question-diagrams-advanced.js';

const draw = (id, prompt) => advancedQuestionDrawing({ id }, { prompt });

test('a given displacement is a vector, not an invented second point', () => {
  const { svg } = draw('geometry-9-vector-endpoints', 'A(2; 3), AB→ = (−1; 5). Найди B.');
  assert.match(svg, /AB→/);
  assert.doesNotMatch(svg, /P2/);
  assert.match(svg, /A\(2; 3\)/);
});

test('angle diagrams use the angle in the question and never invent a numerical alpha', () => {
  const known = draw('geometry-9-trig-semicircle', 'Какой знак у косинуса угла 120°?').svg;
  assert.match(known, />120°</);
  assert.doesNotMatch(known, />55°</);
  const symbolic = draw('geometry-9-trig-semicircle', 'Известно cos α = −3/5. Найди sin α.').svg;
  assert.match(symbolic, />α</);
  assert.doesNotMatch(symbolic, />55°</);
});

test('sector geometry and label agree for obtuse and reflex angles', () => {
  const obtuse = draw('geometry-9-sector-segment', 'Сектор радиуса 48 см имеет угол 120°. Найди площадь.').svg;
  assert.match(obtuse, />120°</);
  // Endpoint for radius 90 and angle 120 degrees, centered at (195,132).
  assert.match(obtuse, /150\.0*|149\.999999999999/);
  const reflex = draw('geometry-9-sector-segment', 'Сектор радиуса 4 см имеет угол 270°. Найди площадь.').svg;
  assert.match(reflex, /A90 90 0 1 0/);
});

test('named segments and original givens stay visible without solution formulas', () => {
  assert.match(draw('geometry-9-vector-difference', 'Какой вектор противоположен MN→?').svg, />M</);
  assert.match(draw('geometry-9-vector-proofs', 'Какое равенство позволяет сократить векторы к концам от середины M отрезка AB?').svg, />M</);
  const chords = draw('geometry-9-chords-secants', 'Хорды AB и CD пересекаются в P. PA = 6 см, PB = 8 см, PC = 4 см. Найди PD.');
  assert.match(chords.svg, />P</);
  assert.match(chords.svg, />6 см</);
  assert.doesNotMatch(chords.svg, /PD\s*=/);
});
