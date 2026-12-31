import { test } from 'node:test';
import assert from 'node:assert/strict';
import { achievements, bestStreak, readAbout, readStrengths, solvedTasks, strongSubjects, MAX_STRENGTHS } from '../dist/achievements.js';
import { achievementsView, strengthsView } from '../dist/account-profile-view.js';
import { profileFromSettings, profileSettingsView } from '../dist/profile-settings.js';
import { readLearner } from '../dist/learner.js';

const lessons = Array.from({ length: 12 }, (_, i) => ({ id: `l${i}`, subject: i < 8 ? 'algebra' : 'geometry', grade: 8, questions: [] }));
const finished = (correct, independent = true, extra = {}) => ({ completedAt: 1, dueAt: 2, reviewCount: 0, stage: 0, evidence: { correct, total: 6, helped: independent ? 0 : 1, independent }, ...extra });
const byId = Object.fromEntries;
const get = (list, id) => list.find(item => item.id === id);

test('achievements come from real progress and show how far along the rest are', () => {
  assert.ok(achievements({ progress: {}, activity: [] }, lessons).every(item => !item.earned && item.value === 0));
  const state = {
    progress: byId(lessons.slice(0, 10).map((lesson, i) => [lesson.id, finished(6, i !== 9, i < 2 ? { reviewCount: 1, retentionEvidence: { correct: 6 } } : {})])),
    // A past week without gaps counts even though the current streak is broken.
    activity: ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-04-10'],
  };
  const list = achievements(state, lessons, { streak: 0 });
  assert.equal(get(list, 'first-lesson').earned, true);
  assert.equal(get(list, 'lessons-10').earned, true);
  assert.deepEqual([get(list, 'lessons-25').value, get(list, 'lessons-25').target], [10, 25]);
  assert.equal(get(list, 'tasks-50').earned, true, '10 topics × 6 correct answers');
  assert.equal(get(list, 'streak-7').earned, true);
  assert.equal(get(list, 'days-30').value, 8);
  assert.equal(get(list, 'first-review').earned, true);
  assert.equal(get(list, 'durable-5').value, 2);
  assert.equal(get(list, 'strong-algebra').earned, true, '8 algebra topics, 7 without hints');
  assert.equal(get(list, 'strong-geometry').earned, false, 'two geometry topics are not enough');
});

test('a strong subject needs enough topics, nearly all solved without hints', () => {
  const some = (count, helpedEvery) => ({ progress: byId(lessons.slice(0, count).map((lesson, i) => [lesson.id, finished(5, i % helpedEvery !== 0)])) });
  assert.deepEqual(strongSubjects(some(4, 100), lessons), [], 'four topics are not enough');
  assert.deepEqual(strongSubjects(some(5, 100), lessons), ['algebra']);
  assert.deepEqual(strongSubjects(some(6, 2), lessons), [], 'half of them with hints');
  // Lessons that do not exist in the curriculum, or are not finished, never count.
  assert.equal(solvedTasks({ progress: { ghost: finished(6), l0: { ...finished(6), completedAt: 0 } } }, lessons), 6);
  assert.equal(bestStreak(['2026-01-02', 'bad', '2026-01-01', '2026-01-01', '2026-01-04']), 2);
});

test('strength tags come from the fixed list and the note is one bounded line', () => {
  assert.deepEqual(readStrengths(['olympiad', 'fractions', 'olympiad', '<script>', 7]), ['fractions', 'olympiad']);
  assert.equal(readStrengths(['linear-equations', 'quadratic-equations', 'fractions', 'roots-powers', 'functions', 'word-problems', 'proofs']).length, MAX_STRENGTHS);
  assert.deepEqual(readStrengths('fractions'), []);
  assert.equal(readAbout('  Люблю\n\tгеометрию  '), 'Люблю геометрию');
  assert.equal(readAbout('я'.repeat(500)).length, 140);
  assert.equal(readAbout(42), '');
  const profile = { name: 'Алия', grade: 8, country: '', goal: 'understand', focus: 'both' };
  const learner = readLearner({ onboarded: true, profile: { ...profile, strengths: ['proofs', 'nope'], about: ' Решаю олимпиадки ' } });
  assert.deepEqual(learner.profile.strengths, ['proofs']);
  assert.equal(learner.profile.about, 'Решаю олимпиадки');
  assert.equal('strengths' in readLearner({ onboarded: true, profile }).profile, false, 'nothing is added for a profile without them');
});

test('settings validate tags and keep contacts out of the note', () => {
  const form = data => ({ get: key => Array.isArray(data[key]) ? data[key][0] : data[key], getAll: key => [].concat(data[key] ?? []) });
  const base = { name: 'Алия', grade: '8', goal: 'understand', focus: 'both', country: '', birthDate: '' };
  assert.deepEqual(profileFromSettings(form({ ...base, strengths: ['olympiad', 'fractions'], about: 'Люблю дроби' })).profile.strengths, ['fractions', 'olympiad']);
  assert.equal(profileFromSettings(form({ ...base, strengths: ['a', 'b', 'c', 'd', 'e', 'f'] })).field, 'strengths');
  for (const contact of ['мой tg @aliya_math', 'пиши на aliya@example.com', 'https://example.com', '+7 (999) 123-45-67', 't.me/aliya'])
    assert.equal(profileFromSettings(form({ ...base, about: contact })).field, 'about', contact);
  assert.equal(profileFromSettings(form({ ...base, about: 'Решил 25 задач за 3 дня' })).profile.about, 'Решил 25 задач за 3 дня', 'ordinary numbers are fine');
  const html = profileSettingsView({ profile: { grade: 8, strengths: ['proofs'], about: '"><img src=x>' } });
  assert.match(html, /value="proofs" checked/);
  assert.match(html, /&quot;&gt;&lt;img src=x&gt;<\/textarea>/);
  assert.match(html, /maxlength="140"/);
});

test('the account shows earned achievements first and escapes the learner note', () => {
  const state = { progress: { l0: finished(6) }, activity: ['2026-01-01'] };
  const html = achievementsView(state, lessons, {});
  assert.ok(html.indexOf('data-achievement="first-lesson"') < html.indexOf('data-achievement="lessons-10"'));
  assert.match(html, /1 из 10 · Пройти десять тем/);
  assert.match(html, /<span>1 из 10<\/span>/);
  const empty = strengthsView({ grade: 8 }, { progress: {} }, lessons);
  assert.match(empty, /Отметь темы/);
  assert.match(empty, /href="#settings"/);
  const filled = strengthsView({ strengths: ['olympiad'], about: '<b>я</b>' }, { progress: {} }, lessons);
  assert.match(filled, /<li>Олимпиадные задачи<\/li>/);
  assert.match(filled, /&lt;b&gt;я&lt;\/b&gt;/);
  assert.doesNotMatch(filled, /Отметь темы/);
});
