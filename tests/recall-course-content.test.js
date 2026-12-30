import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { getRecapQuestions } from '../dist/recap-content.js';
import { coursePlan } from '../dist/course.js';
const checks = (lesson,seed=0) => coursePlan(lesson,seed).steps.filter(step=>step.question?.kind==='theory').map(step=>step.question);

test('every final recall block of the pack uses three valid topic-specific choices rooted in authored material',()=>{
  for(const lesson of lessons) for(const seed of [0,1,421]) {
    const questions=checks(lesson,seed), rule=getRecapQuestions(lesson)[0];
    assert.equal(questions.length,3,lesson.id);
    assert.equal(new Set(questions.map(q=>q.prompt)).size,3,lesson.id);
    assert.equal(questions[0].options[questions[0].answer],rule.options[rule.answer]);
    for(const question of questions) {
      assert.equal(question.inputMode,'choice');
      assert.ok(question.answer>=0&&question.answer<question.options.length);
      assert.equal(new Set(question.options).size,question.options.length);
      assert.ok(question.explanation);
      assert.doesNotMatch(question.prompt,/Неверно, что/);
      assert.ok(!question.options.includes('Условия применения правила можно не проверять.'));
      assert.ok(!question.options.includes('Достаточно выбрать похожий ответ без решения.'));
      if(question.recallFocus==='authored-concept') {
        const original=[...lesson.questions,...reviewQuestions[lesson.id]].find(q=>q.prompt===question.prompt);
        assert.ok(original,lesson.id);
        assert.equal(question.options[question.answer],original.options[original.answer]);
        assert.equal(question.explanation,original.explanation);
      } else if(question.recallFocus==='reviewed-concept') {
        assert.equal(question.source.lessonId,lesson.id);
        const passage=question.source.field.split('.').reduce((value,key)=>value?.[key],lesson);
        assert.equal(typeof passage,'string',lesson.id);
        assert.ok(passage.includes(question.source.excerpt),lesson.id);
        assert.equal(question.options[question.answer],question.source.answerText,lesson.id);
      } else {
        assert.equal(question.source.excerpt,rule.source.excerpt);
        assert.equal(question.source.answerText,rule.source.answerText);
      }
    }
  }
});

test('rule-error and recognition fallbacks preserve the complete reviewed conditions',()=>{
  let repaired=0,recognized=0;
  for(const lesson of lessons) {
    const rule=getRecapQuestions(lesson)[0], correct=rule.source.answerText;
    const gap=rule.prompt.slice(rule.prompt.indexOf('\n')+1);
    for(const question of checks(lesson,17)) {
      if(question.recallFocus==='repair-rule') {
        repaired++;
        assert.equal(question.options[question.answer],correct);
        const wrong=rule.options.filter(option=>option!==correct).find(option=>question.prompt.includes(`«${option}»`));
        assert.ok(wrong,lesson.id);
        assert.ok(question.prompt.includes(gap.replace('___',wrong)),lesson.id);
        assert.ok(question.explanation.includes(rule.source.excerpt),lesson.id);
      } else if(question.recallFocus==='recognize-rule') {
        recognized++;
        assert.equal(question.options[question.answer],rule.source.excerpt,lesson.id);
        assert.deepEqual(new Set(question.options),new Set(rule.options.map(option=>gap.replace('___',option))));
      }
    }
  }
  assert.ok(repaired>0);assert.ok(recognized>0);
});
