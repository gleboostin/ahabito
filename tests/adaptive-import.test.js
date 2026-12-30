import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { createD1 } from './helpers/d1.js';
import { coursePackageSchema } from '../scripts/course-package.ts';
import { importCourse } from '../scripts/import-course.ts';
import { createTaskClock, MAX_TIMED_SECONDS } from '../dist/adaptive/timing.js';
import { splitCourseMath } from '../dist/adaptive/rich-text.js';
import katex from 'katex';
import ort from '../content/courses/ort.json' with { type: 'json' };
import sat from '../content/courses/sat-math.json' with { type: 'json' };
import jsonSchema from '../content/courses/course.schema.json' with { type: 'json' };

test('the ORT schema accepts six skills, eight exercises per skill and 12 separate diagnostic items', () => {
  assert.deepEqual(jsonSchema, z.toJSONSchema(coursePackageSchema, { io: 'input' }));
  const packet = coursePackageSchema.parse(ort);
  assert.equal(packet.skills.length, 6);
  assert.equal(packet.exercises.length, 48);
  assert.equal(packet.diagnostic.length, 12);
  for (const skill of packet.skills) assert.equal(packet.exercises.filter(item => item.skill_code === skill.code).length, 8);
});

test('SAT Math has 64 varied exercises, 12 separate diagnostic items and valid TeX throughout', () => {
  const packet = coursePackageSchema.parse(sat);
  assert.deepEqual([packet.course.code, packet.skills.length, packet.exercises.length, packet.diagnostic.length], ['sat-math', 8, 64, 12]);
  assert.equal(packet.exercises.filter(item => item.answer_type === 'equivalence').length, 19);
  assert.equal(Math.max(...packet.exercises.map(item => item.difficulty)), 10);
  for (const skill of packet.skills) assert.equal(packet.exercises.filter(item => item.skill_code === skill.code).length, 8);
  for (const item of [...packet.exercises, ...packet.diagnostic]) {
    if (item.answer_type === 'choice') assert.equal(item.options.length, 4);
    for (const source of [item.prompt, ...item.explanation, ...(item.options ?? []), item.context?.passage, item.context?.description]) {
      if (!source) continue;
      for (const part of splitCourseMath(source)) if ('math' in part) {
        assert.match(katex.renderToString(part.math, { throwOnError: true, trust: false }), /class="katex"/, item.code);
      }
    }
  }
  for (const skill of packet.skills) for (const part of splitCourseMath(skill.theory)) {
    if ('math' in part) assert.match(katex.renderToString(part.math, { throwOnError: true, trust: false }), /class="katex"/);
  }
});

test('SAT Math skill theory keeps a short rule followed by the 37 original worked guides', () => {
  const guides = sat.skills.flatMap(skill => {
    const [summary, ...blocks] = skill.theory.split(/\n\s*\n/);
    assert.ok(summary.length > 0 && summary.length <= 300, `${skill.code}: the first paragraph stays a short rule`);
    assert.ok(skill.theory.length <= 6000, `${skill.code}: theory fits the package limit`);
    assert.ok(blocks.length > 0, `${skill.code}: every skill has at least one worked guide`);
    return blocks;
  });
  assert.equal(guides.length, 37);
  assert.equal(new Set(guides.map(block => block.split('\n')[0])).size, 37, 'each guide appears once');
  for (const block of guides) {
    assert.match(block, /\nПример: [\s\S]+ Ответ: /);
    assert.match(block, /\nЧастая ошибка: /);
    for (const part of splitCourseMath(block)) if ('math' in part) {
      assert.match(katex.renderToString(part.math, { throwOnError: true, trust: false }), /class="katex"/, block.slice(0, 60));
    }
  }
});

test('rich course contexts accept passages, graph descriptions and approved audio schemes', () => {
  const packet = structuredClone(sat);
  const item = packet.exercises[0];
  item.context = {
    passage: 'A first paragraph.\n\nA second paragraph.',
    description: 'Two lines are shown.',
    audio: { src: 'https://media.example.test/listening.mp3', label: 'Listening clip' },
  };
  assert.deepEqual(coursePackageSchema.parse(packet).exercises[0].context, item.context);
  item.context.audio.src = '/media/ielts/clip-1.m4a';
  assert.equal(coursePackageSchema.safeParse(packet).success, true);
  for (const src of ['javascript:alert(0)', 'http://example.test/clip.mp3', '//example.test/audio.mp3',
    'https://user:password@example.test/clip.mp3', '/media/../audio.mp3', 'data:audio/mp3;base64,AA==']) {
    item.context.audio.src = src;
    assert.equal(coursePackageSchema.safeParse(packet).success, false, src);
  }
  item.context = {};
  assert.equal(coursePackageSchema.safeParse(packet).success, false);
});

test('splits inline and display math while preserving escaped currency and TeX grouping', () => {
  const text = String.raw`Pay \$7. If \(x=2\) and $a=\frac{3}{4}$, then $$ax=\frac32$$.`;
  assert.deepEqual(splitCourseMath(text), [
    { text: 'Pay $7. If ' }, { math: 'x=2', display: false }, { text: ' and ' },
    { math: String.raw`a=\frac{3}{4}`, display: false }, { text: ', then ' },
    { math: String.raw`ax=\frac32`, display: true }, { text: '.' },
  ]);
  assert.deepEqual(splitCourseMath(String.raw`\[\text{Price } \$c\]`), [{ math: String.raw`\text{Price } \$c`, display: true }]);
});

test('the JSON schema rejects malformed fields, duplicates and unavailable diagnostic items', () => {
  const cases = [
    [packet => { packet.course.unexpected = true; }, 'Unrecognized key'],
    [packet => { packet.exercises[0].difficulty = 11; }, 'Too big'],
    [packet => { packet.exercises[0].time_limit_seconds = 0; }, 'Too small'],
    [packet => { packet.diagnostic.pop(); }, 'Too small'],
    [packet => { packet.exercises[0].code = packet.diagnostic[0].code; }, 'повтор кода'],
    [packet => { packet.diagnostic[0].skill_code = 'unknown'; }, 'Неизвестный навык'],
    [packet => { packet.exercises.find(item => item.answer_type === 'choice').answer = 8; }, 'выходит за границы'],
    [packet => {
      const choice = packet.exercises.find(item => item.answer_type === 'choice');
      choice.options[1] = choice.options[0];
    }, 'должны отличаться'],
    [packet => { packet.skills[0].topic_code = 'unknown'; }, 'Неизвестная тема'],
    [packet => { packet.skills[0].prerequisite_skill_codes = ['percentages']; }, 'Prerequisite cycle'],
    [packet => { packet.skills[0].prerequisite_skill_codes = ['missing-node']; }, 'Unknown prerequisite'],
    [packet => { packet.exercises[0].difficulty = 2; }, 'три задачи уровня 1'],
    [packet => { packet.skills[0].validation_difficulty = 10; }, 'нет задачи для подтверждения'],
  ];
  for (const [change, message] of cases) {
    const copy = structuredClone(ort);
    change(copy);
    const result = coursePackageSchema.safeParse(copy);
    assert.equal(result.success, false, message);
    assert.ok(result.error.issues.some(issue => issue.message.includes(message)), message);
  }
});

test('reimport is idempotent, versions corrections and retires missing questions without deleting them', t => {
  const db = createD1();
  t.after(() => db.close());
  const first = importCourse(db.sqlite, ort);
  assert.equal(first.inserted, 60);
  const second = importCourse(db.sqlite, ort);
  assert.equal(second.unchanged, 60);
  assert.equal(second.catalogVersion, first.catalogVersion);
  const updated = structuredClone(ort);
  const old = updated.exercises[7];
  const oldId = 'ort:' + old.code;
  updated.exercises[0].explanation[1] += ' Это ответ.';
  updated.exercises[7] = { ...old, code: 'extra-ratios-item' };
  updated.skills[0].theory += ' Подпиши единицы.';
  const third = importCourse(db.sqlite, updated);
  assert.deepEqual([third.inserted, third.revised, third.retired, third.catalogChanges], [1, 1, 1, 1]);
  assert.equal(third.catalogVersion, first.catalogVersion + 1);
  assert.deepEqual(db.sqlite.prepare('SELECT is_active FROM adaptive_questions WHERE id=?').all(oldId).map(row => row.is_active), [0]);
  const changedId = 'ort:' + updated.exercises[0].code;
  assert.deepEqual(db.sqlite.prepare('SELECT is_active FROM adaptive_questions WHERE id=? ORDER BY version').all(changedId)
    .map(row => row.is_active), [0, 1]);

  const restructure = structuredClone(updated);
  restructure.skills[1].prerequisite_skill_codes = [];
  assert.throws(() => importCourse(db.sqlite, restructure), /неизменяемы/);
  assert.equal(importCourse(db.sqlite, updated).catalogVersion, third.catalogVersion);
  assert.deepEqual(db.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
});

test('the monotonic question clock freezes while hidden and keeps interrupted timing neutral', () => {
  let time = 0;
  const clock = createTaskClock({ now: () => time });
  time = 14_000;
  clock.setVisible(false);
  time += 25 * 60_000;
  assert.deepEqual(clock.read(), { seconds: 14, paused: true, interrupted: true });
  clock.setVisible(true);
  time += 8_000;
  assert.deepEqual(clock.read(), { seconds: 22, paused: false, interrupted: true });
  const idle = createTaskClock({ now: () => time });
  time += MAX_TIMED_SECONDS * 1000;
  assert.equal(idle.read().interrupted, true);
  assert.equal(createTaskClock({ resumed: true }).read().interrupted, true);
});
