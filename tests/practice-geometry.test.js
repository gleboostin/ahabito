import test from 'node:test';
import assert from 'node:assert/strict';
import {lessons} from '../dist/content.js';
import { lessonOrStub } from './helpers/lesson-stub.js';
import {buildGeometryPractice,geometryPracticeLessonIds} from '../dist/practice-geometry.js';
import {practiceGeometryDrawing} from '../dist/practice-geometry-diagrams.js';
import {geometryQuestionDrawing,geometryQuestionPrompt} from '../dist/question-diagrams.js';
const lesson=lessonOrStub;
function build(id,index,seed=1,hard=false){
 let state=seed>>>0;
 const int=(min,max)=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return min+state%(max-min+1);};
 return buildGeometryPractice({lesson:lesson(id),a:int(2,9),b:int(2,9),x:int(2,12),int,pick:values=>values[int(0,values.length-1)],hard,index,recipeIndex:index});
}
const numbers=prompt=>[...prompt.matchAll(/\d+/g)].map(m=>Number(m[0]));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} differs from ${b}`);

test('geometry has four different mathematical requests per supported topic, not four numeric substitutions',()=>{
 assert.ok(geometryPracticeLessonIds.length>=15);
 for(const id of geometryPracticeLessonIds){
   for(const hard of [false,true]){
    const questions=[0,1,2,3].map(i=>build(id,i,17,hard));
    assert.equal(new Set(questions.map(q=>q.format)).size,4,id);
    assert.equal(new Set(questions.map(q=>q.prompt.replace(/\d+/g,'#'))).size,4,id);
    for(const q of questions){
     assert.ok(q.label?.length>3,id);assert.ok(q.explanation.length>12,id);
     assert.ok(q.steps.length);assert.ok(q.hint.length>15);
     assert.ok(typeof q.value==='number'?Number.isFinite(q.value):q.choices.includes(q.value));
    }
   }
 }
 assert.equal(buildGeometryPractice({lesson:{id:'unknown',subject:'geometry'}}),null);
 assert.equal(buildGeometryPractice({lesson:{id:'geometry-8-pythagoras',subject:'algebra'}}),null);
});

test('inverse area and volume recipes satisfy independently reconstructed formulae over many data sets',()=>{
 for(let seed=1;seed<=40;seed++)for(const id of geometryPracticeLessonIds)for(let i=0;i<4;i++){
   const q=build(id,i,seed,i%2===0),n=numbers(q.prompt),v=q.value;
   if(id==='geometry-8-triangle-area'||id==='geometry-8-parallelogram-area'){
    const factor=id.includes('triangle')?2:1;
    if(i===0)near(v,n[0]*n[1]/factor);
    if(i===1||i===2)near(v,n[0]*factor/n[1]);
    if(i===3)near(v,n[0]*n[1]);
   }
   if(id==='geometry-8-trapezoid-area'){
    if(i===0)near(v,(n[0]+n[1])*n[2]/2);
    if(i===1)near(v,2*n[0]/(n[1]+n[2]));
    if(i===2)near(v,2*n[0]/n[1]-n[2]);
    if(i===3)near(v,n[0]*n[1]);
   }
   if(id==='geometry-11-volume-box'){
    if(i===0)near(v,n[0]*n[1]*n[2]);
    if(i===1)near(v,n[0]/n[1]/n[2]);
    if(i===2)near(v,n[0]/n[1]);
    if(i===3)near(v,n[0]*n[1]**3);
   }
   if(id==='geometry-11-pyramid-volume'||id==='geometry-11-prism-cylinder-volume'){
    const factor=id.includes('pyramid')?3:1;
    if(i===0)near(v,n[0]*n[1]/factor);
    if(i===1||i===2)near(v,n[0]*factor/n[1]);
    if(i===3)near(v,n[0]*n[1]);
   }
   if(id==='geometry-9-triangle-sine-area'){
    if(i===0)near(v,n[0]*n[1]*Math.sin(Math.PI*n[2]/180)/2);
    if(i===1)near(v,2*n[0]/n[1]/Math.sin(Math.PI*n[2]/180));
    if(i===2)near(v,2*n[0]/(n[1]*n[2]));
    if(i===3)near(v,n[0]*n[1]);
   }
 }
});

test('triangle, quadrilateral and spatial recipes retain valid geometric values and correct answers',()=>{
 for(let seed=1;seed<=60;seed++)for(const id of geometryPracticeLessonIds)for(let i=0;i<4;i++){
 const q=build(id,i,seed),n=numbers(q.prompt),v=q.value;
 if(id==='geometry-7-triangle-angles'){
  near(v,i===0?180-n[0]-n[1]:i===1?90-n[0]:i===2?180-2*n[0]:n[0]-n[1]);
  assert.ok(v>0&&v<180);
 }
 if(id==='geometry-7-isosceles'){
  near(v,i===0?n[0]:i===1?n[0]/2:i===2?(n[0]-n[1])/2:2*n[0]+n[1]);
  if(i===3)assert.ok(2*n[0]>n[1]);
 }
 if(id==='geometry-8-parallelogram')near(v,i===0?n[0]:i===1?180-n[0]:i===2?n[0]/2-n[1]:n[0]/2);
 if(id==='geometry-8-parallelogram-tests'){
  if(i===0)near(v,n[1]); if(i===1)near(v,n[0]);
  if(i===2)assert.equal(v,n[1]===n[2]?'Да':'Нет');
  if(i===3)near(v,(n[2]-n[1])/n[0]);
 }
 if(id==='geometry-8-trapezoid'){
  near(v,i===0?180-n[0]:i===1?(n[0]+n[1])/2:i===2?2*n[0]-n[1]:(n[2]-n[0]-n[1])/2);
  if(i===3)assert.ok(v>(n[1]-n[0])/2,'Nondegenerate isosceles trapezoid');
 }
 if(id==='geometry-8-pythagoras')near(v,i===0||i===3?Math.hypot(n[0],n[1]):Math.sqrt(n[0]**2-n[1]**2));
 if(id==='geometry-10-spatial-pythagoras')near(v,i===0?n[0]*Math.cos(Math.PI*n[1]/180):i===1?n[0]/Math.cos(Math.PI*n[1]/180):i===2?n[1]/n[0]:Math.hypot(n[0],n[1],n[2]));
 if(id==='geometry-10-cube')near(v,i===0?Math.hypot(n[0],n[1],n[2]):i===1?Math.sqrt(n[0]**2-n[1]**2-n[2]**2):i===2?Math.hypot(n[0],n[1]):3*n[0]**2);
 }
});

test('every new geometry recipe renders only its given data, independent of the answer key',()=>{
 for(const id of geometryPracticeLessonIds)for(let index=0;index<4;index++){
 const raw=build(id,index,39),q={prompt:raw.prompt,practiceDiagram:raw.diagram};
 const drawing=geometryQuestionDrawing(lesson(id),q);
 assert.ok(drawing?.svg,id);assert.ok(drawing.label.length>10,id);
 assert.doesNotMatch(drawing.svg,/undefined|NaN|Infinity/);
 for(const label of raw.diagram.labels)assert.ok(drawing.svg.includes(label.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')),label);
 const poisoned={...q,answer:0,options:['LEAK'],expectedAnswer:'LEAK',explanation:'LEAK',hint:'LEAK',solutionExample:'LEAK'};
 assert.deepEqual(geometryQuestionDrawing(lesson(id),poisoned),drawing);
 }
 const q=build('geometry-8-triangle-area',1,7);
 assert.ok(q.diagram.labels.some(label=>label==='h = ?'));
 assert.ok(!q.diagram.labels.some(label=>label===`h = ${q.value} см`));
 assert.equal(practiceGeometryDrawing({shape:'<script>',labels:[]}),null);
 assert.equal(practiceGeometryDrawing({shape:'triangle',labels:[{}]}),null);
 assert.equal(practiceGeometryDrawing({shape:'triangle',labels:Array(4).fill('a')}),null);
 assert.match(practiceGeometryDrawing({shape:'triangle',labels:['<img src=x onerror=x>']}).svg,/&lt;img/);
});

test('judgement wrappers can explicitly preserve original diagram condition',()=>{
 const prompt='В треугольнике ABC угол A равен 50°, угол B равен 60°. Найди угол C.';
 assert.equal(geometryQuestionPrompt({prompt:'Ученик получил 900°. Верно ли?',diagramPrompt:prompt}),prompt);
 const q={prompt,diagramPrompt:prompt};
 assert.deepEqual(geometryQuestionDrawing(lesson('geometry-7-triangle-angles'),q),geometryQuestionDrawing(lesson('geometry-7-triangle-angles'),{...q,prompt:'Ответ 900°. Да или нет?'}));
});

// These are different chapters: the newer projection lesson must not be routed
// back to ordinary box diagonals merely because both use a Pythagorean identity.
test('projection and early isosceles recipes use their own chapter concepts',()=>{
 const projection=[0,1,2,3].map(i=>build('geometry-10-spatial-pythagoras',i,5));
 for(const q of projection)assert.doesNotMatch(q.prompt,/параллелепипед|пространственную диагональ/);
 assert.equal(projection[3].diagram.shape,'right-tetrahedron');
 assert.ok(projection[3].prompt.includes('Площади граней'));
 for(let i=0;i<4;i++)assert.doesNotMatch(build('geometry-7-isosceles',i,7).explanation,/180/);
});
