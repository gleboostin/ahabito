import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { lessonText } from '../dist/content-copy.js';
import { searchLessons, normalizeSearch, curriculumOrder } from '../dist/curriculum.js';

// Every previous source-text match must remain available. Editorial text may
// add matches, while filters and curriculum order remain unchanged.
function uncachedSearch(pool, { query = '', grade = 'all', subject = 'all' } = {}) {
  const stop = new Set(['как', 'найти', 'вычислить', 'что', 'такое', 'чему', 'равен', 'равна', 'равно', 'это', 'в', 'на', 'по', 'и']);
  const tokens = normalizeSearch(query).split(' ').filter(token => token && !stop.has(token));
  return pool.filter(lesson => {
    if (grade !== 'all' && lesson.grade !== Number(grade) || subject !== 'all' && lesson.subject !== subject) return false;
    const text = normalizeSearch([
      lesson.title, lesson.description, lesson.theory.body, lesson.theory.heading, lesson.theory.formula,
      lesson.theory.example, ...(lesson.theory.sections ?? []).flatMap(section => Object.values(section)),
      ...(lesson.keywords ?? []), ...(lesson.mistakes ?? []), lesson.chapter?.title ?? '', lesson.tag,
      lesson.subject === 'algebra' ? 'алгебра' : 'геометрия',
    ].join(' '));
    return tokens.every(token => text.includes(token));
  }).sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject) || curriculumOrder(a, b));
}

test('cached search preserves full-content matches, filters and curriculum order across repeated queries', () => {
  const pool = [...lessons].reverse();
  const queries = ['', 'как найти', 'КОРНИ', 'площадь треугольника', '  объём  ', 'ДОПУСТИМЫЕ ЗНАЧЕНИЯ', 'в тетради', 'несуществующаятема'];
  for (const query of [...queries, ...queries.reverse()]) {
    for (const options of [{}, {grade:'8'}, {subject:'geometry'}, {grade:'11', subject:'algebra'}]) {
      const filter = {query, ...options};
      const actual = searchLessons(pool, filter);
      const previous = uncachedSearch(pool, filter);
      const previousSet = new Set(previous);
      assert.deepEqual(actual.filter(item => previousSet.has(item)), previous, `Lost old match: ${JSON.stringify(filter)}`);
      assert.deepEqual(actual, [...actual].sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject) || curriculumOrder(a, b)), `Order: ${JSON.stringify(filter)}`);
      assert.ok(actual.every(item => options.grade === undefined || item.grade === Number(options.grade)), `Grade: ${JSON.stringify(filter)}`);
      assert.ok(actual.every(item => options.subject === undefined || item.subject === options.subject), `Subject: ${JSON.stringify(filter)}`);
      assert.equal(new Set(actual).size, actual.length, 'Source and display matches must not duplicate lessons');
      if (!query || query === 'как найти' || query === 'несуществующаятема') assert.deepEqual(actual, previous);
    }
  }
  assert.deepEqual(pool, [...lessons].reverse(), 'Searching must not reorder the catalogue itself');
});

test('typing reuses indexed theory, and blank or excluded searches do not inspect lesson bodies', () => {
  let reads = 0;
  const lesson = {
    id:'search-fixture', grade:8, subject:'algebra', title:'Корни',
    theory:{ get sections() { reads++; return [{body:'Корень извлекаем по правилу.'}]; } },
  };
  assert.deepEqual(searchLessons([lesson], {query:'как найти'}), [lesson]);
  assert.equal(reads, 0);
  assert.deepEqual(searchLessons([lesson], {query:'кор', grade:'9'}), []);
  assert.equal(reads, 0);
  for (const query of ['к', 'ко', 'кор', 'корень', 'корень правилу']) {
    assert.deepEqual(searchLessons([lesson], {query}), [lesson]);
  }
  assert.equal(reads, 1, 'Do not join and normalize the full theory on every keypress');
});

test('replacement lessons with the same ID receive their own searchable content', () => {
  const original = {id:'same-id', grade:8, subject:'algebra', title:'Первая редакция', theory:{body:'Староеправило'}};
  assert.deepEqual(searchLessons([original], {query:'староеправило'}), [original]);
  const revised = {...original, theory:{body:'Новоеправило'}};
  assert.deepEqual(searchLessons([revised], {query:'новоеправило'}), [revised]);
  assert.deepEqual(searchLessons([revised], {query:'староеправило'}), []);
  assert.deepEqual(searchLessons([original], {query:'староеправило'}), [original]);
});
