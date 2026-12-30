import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { lessonOrStub } from './helpers/lesson-stub.js';
import { reviewQuestions } from '../dist/review-content.js';
import { generateQuestionVariant } from '../dist/exercise-variants.js';
import { spaceQuestionDrawing } from '../dist/question-diagrams-space.js';
const lesson = lessonOrStub;
const draw = (id,prompt,extra={}) => spaceQuestionDrawing(lesson(id),{prompt,...extra});

test('space geometry diagrams cover all authored and generated space conditions without invalid coordinates',()=>{
  let total=0;
  for(const l of lessons.filter(l=>l.subject==='geometry'&&l.grade>=10)){
    if(!spaceQuestionDrawing(l,l.questions[0]))continue;
    const questions=[...l.questions,...reviewQuestions[l.id]];
    for(let seed=0;seed<24;seed++)for(const difficulty of ['basic','hard'])questions.push(generateQuestionVariant(l,l.questions[seed%3],seed,{difficulty}));
    for(const q of questions){const d=spaceQuestionDrawing(l,q);assert.ok(d?.svg,`${l.id}: ${q.prompt}`);assert.doesNotMatch(d.svg,/NaN|undefined|Infinity/);assert.doesNotMatch(d.svg,/<script|onload=/);total++;}
  }
  assert.ok(total>0,'the pack has at least one drawn space-geometry lesson');
});

test('known side and radius are extracted from authored phrases, never from the answer key',()=>{
  assert.match(draw('geometry-10-cube','Ребро куба равно 2 см. Найди объём.').svg,/a = 2/);
  assert.match(draw('geometry-11-cylinder','Радиус основания цилиндра равен 3 см. Найди площадь одного основания.').svg,/r = 3/);
  const q={prompt:'Радиус шара 7 см. Найди объём.',answer:987654321,options:['UNRELATED_ANSWER']};
  assert.doesNotMatch(spaceQuestionDrawing(lesson('geometry-11-ball-volume'),q).svg,/UNRELATED|987654321/);
});

test('cube relation questions highlight actual edges and face without printing the relation answer',()=>{
  const d=draw('geometry-10-line-plane-parallel','В кубе ABCDA₁B₁C₁D₁ как расположена прямая BC относительно грани DCC₁D₁?',{variant:{facts:{edge:'BC',face:'DCC₁D₁',relation:'CONCEALED_RELATION'}}});
  assert.match(d.svg,/M255 200L320 145[^>]*stroke-width="3.5"/);
  assert.match(d.svg,/<polygon points="153,145 320,145 320,35 153,35"/);
  assert.doesNotMatch(d.svg+d.label,/CONCEALED_RELATION/);
});

test('cylinder axial plane diagram respects inside, tangent and outside conditions',()=>{
  const get=d=>draw('geometry-11-conic-sections',`Бесконечная цилиндрическая поверхность имеет радиус 10 см. Плоскость параллельна оси и удалена от неё на ${d} см. Сколько образующих входит в сечение?`);
  assert.match(get(5).svg,/M200 31L200 225/);
  assert.match(get(10).svg,/M240 31L240 225/);
  assert.match(get(15).svg,/M280 31L280 225/);
});

test('higher sided prisms and pyramids retain their given number of base vertices',()=>{
  const prism=draw('geometry-10-polyhedra','Основание призмы — 36-угольник. Сколько у неё рёбер?');
  assert.equal(prism.svg.match(/<polygon points="([^"]+)"/)[1].split(' ').length,36);
  const pyramid=draw('geometry-10-pyramid','Сколько рёбер у шестиугольной пирамиды?');
  assert.equal(pyramid.svg.match(/<polygon points="([^"]+)"/)[1].split(' ').length,6);
});

test('spatial Pythagoras labels given face areas correctly and projection uses polygons',()=>{
  const tetra=draw('geometry-10-spatial-pythagoras','В тетраэдре три ребра из O попарно перпендикулярны. Площади граней при O: 2, 3, 6. Найди площадь противоположной грани.');
  assert.match(tetra.svg,/Площади граней при O: 2, 3, 6/);
  assert.doesNotMatch(tetra.svg,/Площадь основания: 2/);
  const projection=draw('geometry-10-spatial-pythagoras','Площадь многоугольника 18 см², угол его плоскости с плоскостью проекции 60°. Найди площадь проекции.');
  assert.ok((projection.svg.match(/<polygon/g)||[]).length>=3);
  assert.match(projection.label,/Многоугольник/);
});

test('noncoplanar source vectors show all three directions without constructing the asked vector',()=>{
  const d=draw('geometry-10-coplanar-vectors','Векторы a, b, d некомпланарны. Задан c=7a+9b-7d. Компланарны ли a, b, c?');
  for(const name of ['a','b','d'])assert.match(d.svg,new RegExp(`>${name}</text>`));
  assert.doesNotMatch(d.svg,/>c<\/text>/);
});
