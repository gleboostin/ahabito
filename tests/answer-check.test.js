import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateAnswer,checkAnswer,normalizeMathAnswer} from '../dist/answer-check.js';
const numeric=(value,unit)=>({inputMode:'text',expectedAnswer:String(value),answerSpec:{kind:'number',value,unit}});
const expression=value=>({inputMode:'text',expectedAnswer:value});
test('accepts mobile arithmetic, decimal commas, roots, powers, and optional declared units',()=>{
  for(const [input,value] of [['6/4',1.5],['1,5',1.5],['3 * 4',12],['3×4',12],['√36',6],['sqrt(36)',6],['2³',8],['(-2)^2',4],['-2^2',-4],['√(9+16)',5],['x = 7',7],['2^3^2',512]])assert.equal(checkAnswer(numeric(value),input),true,input);
  assert.equal(checkAnswer(numeric(12,'см²'),'12 см²'),true);
  assert.equal(checkAnswer(numeric(12,'см²'),'12'),true);
  assert.equal(checkAnswer(numeric(12,'см²'),'12 см'),false);
  assert.equal(checkAnswer(numeric(40,'процентах'),'40%'),true);
  assert.equal(checkAnswer(numeric(2,'часах'),'2 ч'),true);
  assert.equal(checkAnswer(numeric(6),'−6'),false);
});
test('recognizes constrained polynomial equivalents without numerical sampling',()=>{
  for(const [input,expected] of [['(x+1)^2','x²+2x+1'],['3*x+2*x','5x'],['(a+b)(a-b)','a²-b²'],['x/2','0.5*x'],['2sqrt(3)','sqrt(12)']])assert.equal(checkAnswer(expression(expected),input),true,`${input} = ${expected}`);
  assert.equal(checkAnswer(expression('x+1'),'x-1'),false);
  assert.equal(checkAnswer(expression('1'),'x/x'),false,'do not erase restrictions on a variable denominator');
  assert.equal(checkAnswer(expression('sqrt(x^2)'),'x'),false,'root identities require domain assumptions');
});
test('uses explicit textual accepted forms and never pretends to grade a proof',()=>{
  const q={inputMode:'text',expectedAnswer:'нет решений',acceptedAnswers:['решений нет','∅']};
  assert.equal(checkAnswer(q,'Решений нет'),true);
  assert.equal(checkAnswer(q,'∅'),true);
  assert.equal(checkAnswer(q,'Я доказал, что решений нет, потому что...'),false);
  assert.equal(checkAnswer({inputMode:'text',expectedAnswer:'1;2'},'2;1'),false,'unordered sets need explicit accepted alternatives');
});
test('rejects blank, unsupported executable syntax, undefined math and oversized input',()=>{
  assert.equal(evaluateAnswer(numeric(3),'').valid,false);
  assert.equal(evaluateAnswer(numeric(3),' '.repeat(241)).valid,false);
  for(const input of ['1/0','sqrt(-1)','globalThis.process.exit()','constructor.constructor("return 3")()','3;alert(1)','NaN','Infinity','3 +'])assert.equal(checkAnswer(numeric(3),input),false,input);
  assert.equal(checkAnswer(numeric(0),'('.repeat(100)+'0'+')'.repeat(100)),false);
});
test('choice and text modes stay distinct; empty text cannot be submitted',()=>{
  const q={options:['3','4'],answer:0};
  assert.equal(evaluateAnswer(q,0).correct,true);
  assert.equal(evaluateAnswer(q,'0').valid,false);
  assert.equal(evaluateAnswer(numeric(3),0).valid,false);
  assert.equal(normalizeMathAnswer(' 2 · x² − 1,5 '),'2*x^(2)-1.5');
});

test('written explanations are never graded automatically by either index or matching text',()=>{
  const question={inputMode:'written',answerSpec:{kind:'self-check'},options:['По признаку равенства','По рисунку'],answer:0};
  for(const input of [0,1,'По признаку равенства'])assert.deepEqual(evaluateAnswer(question,input),{valid:false,correct:false,reason:'requires-self-check'});
});
