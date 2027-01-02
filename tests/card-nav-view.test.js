import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardNavigationView } from '../dist/card-nav-view.js';
import { bottomNavigationView } from '../dist/ui.js';

const sections = ['today', 'courses', 'adaptive', 'classroom', 'chat'];
const labels = ['Сегодня', 'Курсы', 'Тренажёр', 'Классы', 'Чаты'];
const tabs = html => [...html.matchAll(/<a[^>]*data-card-nav-link="([^"]+)"[^>]*>([^<]*)<\/a>/g)];

test('header exposes the brand first, then five section tabs, and selects the owning section', () => {
  for (const [page, current] of [['today', 'today'], ['courses', 'courses'], ['subject/algebra', 'courses'], ['class/8', 'courses'], ['topics', 'courses'], ['theory/roots', 'courses'], ['plan', 'courses'], ['lesson/roots', 'courses'], ['adaptive', 'adaptive'], ['adaptive/map', 'adaptive'], ['classroom', 'classroom'], ['assistant', 'chat'], ['chat', 'chat'], ['chat/userid_12345678', 'chat']]) {
    const html = cardNavigationView(page, 3);
    const links = tabs(html);
    assert.deepEqual(links.map(match => match[1]), sections);
    assert.deepEqual(links.map(match => match[2]), labels);
    assert.ok(links.every(match => match[0].includes(`href="#${match[1]}"`)));
    assert.deepEqual(links.filter(match => match[0].includes('aria-current="page"')).map(match => match[1]), [current]);
    // Keyboard order: brand, course switcher, tabs, search, theme, account.
    assert.ok(html.indexOf('class="sky-brand"') < html.indexOf('data-sky-menu-toggle'));
    assert.ok(html.indexOf('data-sky-menu-toggle') < html.indexOf('data-card-nav-link="today"'));
    assert.ok(html.indexOf('data-card-nav-link="chat"') < html.indexOf('data-sky-search'));
    assert.ok(html.indexOf('data-sky-search') < html.indexOf('data-theme-toggle'));
    assert.match(html, /<button type="button" class="app-theme-toggle[^"]*" data-theme-toggle aria-pressed="false" aria-label="[^"]+"/);
    assert.match(html, /aria-keyshortcuts="Meta\+K Control\+K"/);
    assert.doesNotMatch(html, /inert|tabindex="-1"/);
  }
});

test('pages outside the five sections select no tab and stay reachable from the account menu', () => {
  for (const page of ['classes', 'rating', 'account', 'profile', 'progress', 'review', 'settings', 'admin', '#admin', '#/admin']) {
    const html = cardNavigationView(page, 2);
    assert.deepEqual(tabs(html).filter(match => match[0].includes('aria-current')).map(match => match[1]), []);
    for (const route of ['account', 'classes', 'review', 'progress', 'rating']) assert.match(html, new RegExp(`href="#${route}"`));
    assert.match(html, /<span class="sr-only">К повторению: <\/span>2/);
    assert.doesNotMatch(html, /href="#admin"/);
  }
});

test('course switcher lists pack subjects as filters, exam courses as trainer links and IELTS as soon', () => {
  const all = cardNavigationView('today', 0, {}, null, { course: '' });
  assert.match(all, /<span class="sky-switcher__label">Все курсы<\/span>/);
  assert.match(all, /data-course="algebra" aria-pressed="false"/);
  assert.match(all, /data-course="geometry" aria-pressed="false"/);
  assert.match(all, /href="#adaptive"><span class="sky-tile[^"]*">[\s\S]*?SAT Math/);
  assert.match(all, /ОРТ<small>Тренажёр<\/small>/);
  assert.match(all, /aria-disabled="true">[\s\S]*?IELTS<small>Скоро<\/small>/);
  const geometry = cardNavigationView('today', 0, {}, null, { course: 'geometry' });
  assert.match(geometry, /<span class="sky-switcher__label">Геометрия<\/span>/);
  assert.match(geometry, /data-course="geometry" aria-pressed="true"/);
});

test('streak chip shows the real streak and never a negative or fractional count', () => {
  assert.match(cardNavigationView('today', 0, {}, null, { streak: 4 }), /aria-label="Серия занятий: 4"[^>]*>[\s\S]*?<strong>4<\/strong>/);
  assert.match(cardNavigationView('today', 0, {}, null, { streak: -3 }), /<strong>0<\/strong>/);
  assert.match(cardNavigationView('today', 0, {}, null, { streak: 1.5 }), /<strong>0<\/strong>/);
});

test('mobile navigation exposes the same five labeled native links without review badges', () => {
  const html = bottomNavigationView();
  const links = [...html.matchAll(/<a[^>]*data-nav-key="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  assert.deepEqual(links.map(match => match[1]), sections);
  links.forEach((match, index) => {
    assert.ok(match[0].includes(`href="#${sections[index]}"`));
    assert.ok(match[2].includes(`<span class="pill-nav__label">${labels[index]}</span>`));
  });
  assert.doesNotMatch(html, /nav-count|тем к повторению/);
});

test('account menu profile card distinguishes a signed-in account from a local guest profile', async () => {
  const { sidebarProfileView } = await import('../dist/card-nav-view.js');
  const guest = sidebarProfileView({ name: 'глеб', grade: 9 }, null);
  assert.match(guest, /href="#auth"/);
  assert.match(guest, /<strong>глеб<\/strong><small>Без аккаунта · Войти<\/small>/);
  assert.doesNotMatch(guest, /9 класс/);
  const signedIn = sidebarProfileView({ name: 'глеб', grade: 9 }, { username: 'gleb_math' });
  assert.match(signedIn, /href="#account"/);
  assert.match(signedIn, /<strong>gleb_math<\/strong><small>9 класс<\/small>/);
  assert.match(sidebarProfileView({}, { username: '&amp' }), /<strong>&amp;amp<\/strong>/);
  assert.match(sidebarProfileView({}, null), /Войти или создать аккаунт/);
  assert.match(cardNavigationView('today', 0, {}, { username: 'gleb_math' }), /class="sky-avatar"[^>]*><svg class="sky-face"/);
});
