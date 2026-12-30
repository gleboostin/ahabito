import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { lessonView } from '../dist/ui.js';

test('completed review labels render saved text without interpreting markup', () => {
  const lesson = lessons[0];
  const session = {
    mode:'review', step:lesson.questions.length, answers:[], earned:0,
    nextReviewLabel:'<img src=x onerror="alert(1)"> & завтра',
  };
  const html = lessonView(session, lesson, {});
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; завтра/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(lessonView({...session,nextReviewLabel:''}, lesson, {}), /Следующее повторение/);
});
