import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderAccountProfile } from '../dist/account-profile-view.js';

test('account overview derives completed lessons from known curriculum without changing saved progress', () => {
  const state = { grade: 8, xp: 40, learner: { onboarded: true, profile: { grade: 9 } }, progress: { a: { completedAt: 1 }, b: { completedAt: 0 }, deleted: { completedAt: 2 } } };
  const stats = { streak: 2, due: [{ id: 'a' }] };
  const before = JSON.stringify({ state, stats });
  const html = renderAccountProfile(state, stats, [{ id: 'a' }, { id: 'b' }], { signedIn: true, learnerDetailsHtml: '<section class="learner-card">Учебный профиль</section>' });
  assert.match(html, /9 класс/);
  assert.match(html, /<span>Уроков пройдено<\/span><strong data-count-up="1">1<\/strong>/);
  assert.match(html, /<span>Очков опыта<\/span><strong data-count-up="40">40<\/strong>/);
  assert.match(html, /2 дня подряд/);
  assert.match(html, /Тем к повторению: 1/);
  assert.equal((html.match(/class="acc-badge is-earned"/g) || []).length, 1);
  assert.equal((html.match(/class="acc-badge is-locked"/g) || []).length, 9);
  assert.match(html, /data-achievement="first-lesson"/);
  assert.match(html, /Прогресс сохраняется в аккаунте/);
  assert.match(html, /data-account-period="7" aria-pressed="true"/);
  assert.equal(JSON.stringify({ state, stats }), before);
});

test('account profile preserves identity/credential mount points and existing navigation without inventing account fields', () => {
  const html = renderAccountProfile({ grade: 7, xp: 0, learner: { onboarded: false } });
  assert.equal((html.match(/id="account-identity-root"/g) || []).length, 1);
  assert.equal((html.match(/id="account-credentials-root"/g) || []).length, 1);
  for (const route of ['progress', 'rating', 'onboarding', 'classes']) assert.match(html, new RegExp(`href="#${route}"`));
  assert.match(html, /class="storage-note"/);
  assert.match(html, /сохраняются в этом браузере/);
  assert.doesNotMatch(html, /Панель администратора|auth-logout|@|password|Дата регистрации/);
});

test('current study chooses the latest unfinished known lesson and escapes its title and ID', () => {
  const state = { grade: 8, learner: {}, drafts: { a: { updatedAt: 1 }, '<bad>': { updatedAt: 4 }, completed: { resultSaved: true, updatedAt: 9 }, missing: { updatedAt: 20 } } };
  const html = renderAccountProfile(state, {}, [{ id: 'a', title: 'Старая тема' }, { id: '<bad>', title: '<img src=x>', grade: 8, subject: 'algebra' }, { id: 'completed', title: 'Завершённая тема' }]);
  assert.match(html, /data-lesson="&lt;bad&gt;"/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /Старая тема|Завершённая тема|data-lesson="missing"|<img/);
});

test('malformed numerical values never become markup or achievements', () => {
  const html = renderAccountProfile({ grade: '<img src=x>', xp: '<script>x</script>', learner: {} }, { streak: -3 });
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /<span>Очков опыта<\/span><strong data-count-up="0">0<\/strong>/);
  assert.match(html, /Начни серию сегодня/);
  assert.equal((html.match(/class="is-earned"/g) || []).length, 0);
});

test('activity chart counts finished and reviewed lessons per day and switches to four weeks', async () => {
  const { accountPeriodView } = await import('../dist/account-profile-view.js');
  const now = new Date(2026, 10, 13, 12); // Friday
  const at = (d, h = 10) => new Date(2026, 10, d, h).getTime();
  const state = { activity: ['2026-11-10', '2026-11-11'], progress: {
    a: { completedAt: at(13) }, b: { completedAt: at(13, 15) }, c: { completedAt: at(1), lastAwardDate: '2026-11-11' },
  } };
  const week = accountPeriodView(state, 7, now);
  assert.equal((week.match(/<li /g) || []).length, 7);
  assert.match(week, /пятница, 13 ноября: 2 урока/);
  assert.match(week, /среда, 11 ноября: 1 урок/);
  assert.match(week, /вторник, 10 ноября: 0 уроков, были занятия/);
  assert.match(week, /class="acc-chart__tip">2 урока</);
  assert.match(week, /3 урока · 3 дня с занятиями/);
  const month = accountPeriodView(state, 30, now);
  assert.equal((month.match(/<li /g) || []).length, 4);
  assert.match(month, /data-account-period="30" aria-pressed="true"/);
  assert.match(month, /Сейчас/);
});
