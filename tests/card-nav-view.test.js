import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardNavigationView } from '../dist/card-nav-view.js';
import { bottomNavigationView } from '../dist/ui.js';

const sections = ['today', 'classes', 'chat', 'rating', 'account'];
const labels = ['Главная', 'Уроки', 'Чат', 'Рейтинг', 'Мой аккаунт'];

test('sidebar exposes the brand first, then five sections, and selects the owning section', () => {
  for (const [page, current] of [['today', 'today'], ['classes', 'classes'], ['subject/algebra', 'classes'], ['class/8', 'classes'], ['topics', 'classes'], ['theory/roots', 'classes'], ['plan', 'classes'], ['lesson/roots', 'classes'], ['assistant', 'chat'], ['chat', 'chat'], ['chat/userid_12345678','chat'], ['rating', 'rating'], ['progress', 'account'], ['review', 'account'], ['account', 'account'], ['profile', 'account'], ['settings', 'account'], ['assessment', 'account']]) {
    const html = cardNavigationView(page, 3);
    const links = [...html.matchAll(/<a[^>]*data-card-nav-link="([^"]+)"[^>]*>/g)];
    assert.deepEqual(links.map(match => match[1]), sections);
    for (const label of labels) assert.ok(html.includes(`<span>${label}</span>`));
    assert.ok(links.every(match => match[0].includes(`href="#${match[1]}"`)));
    assert.deepEqual(links.filter(match => match[0].includes('aria-current="page"')).map(match => match[1]), [current]);
    // Keyboard order: brand, theme toggle, then the sections in their visual order.
    assert.ok(html.indexOf('class="card-nav__logo"') < html.indexOf('data-theme-toggle'));
    assert.ok(html.indexOf('data-theme-toggle') < html.indexOf('data-card-nav-link="today"'));
    assert.doesNotMatch(html, /card-nav__count|тем к повторению/);
    assert.equal((html.match(/<button\b/g) || []).length, 1, 'only the theme toggle is a button');
    assert.match(html, /<button type="button" class="app-theme-toggle" data-theme-toggle aria-pressed="false" aria-label="[^"]+"/);
    assert.doesNotMatch(html, /inert|tabindex="-1"|Алгебра|Геометрия/);
  }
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

test('administrator routes select the existing account link rather than adding a public admin tab', () => {
  for (const route of ['admin', '#admin', '#/admin']) {
    const html = cardNavigationView(route);
    const links = [...html.matchAll(/<a[^>]*data-card-nav-link="([^"]+)"[^>]*>/g)];
    assert.deepEqual(links.filter(match => match[0].includes('aria-current="page"')).map(match => match[1]), ['account']);
    assert.deepEqual(links.map(match => match[1]), sections);
    assert.doesNotMatch(html, /href="#admin"/);
  }
});

test('sidebar profile card distinguishes a signed-in account from a local guest profile', async () => {
  const { sidebarProfileView } = await import('../dist/card-nav-view.js');
  const guest = sidebarProfileView({ name: 'глеб', grade: 9 }, null);
  assert.match(guest, /href="#auth"/);
  assert.match(guest, /<strong>глеб<\/strong><small>Без аккаунта · Войти<\/small>/);
  assert.doesNotMatch(guest, /9 класс/);
  const signedIn = sidebarProfileView({ name: 'глеб', grade: 9 }, { username: 'gleb_math' });
  assert.match(signedIn, /href="#account"/);
  assert.match(signedIn, /<strong>gleb_math<\/strong><small>9 класс<\/small>/);
  assert.match(sidebarProfileView({}, { username: '&amp' }), />&amp;<\/span>/);
  assert.match(sidebarProfileView({}, null), /Войти или создать аккаунт/);
});
