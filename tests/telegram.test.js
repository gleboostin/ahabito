import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appRouteFromHash, createTelegramBridge, whenTelegramReady, telegramDisplayName } from '../dist/telegram.js';

test('Telegram display name uses only the active account first name, normalized and bounded by Unicode characters', () => {
  const tg = {
    platform:'ios',
    initDataUnsafe:{user:{first_name:'  Глеб \n 李  ', username:'different-name'}},
    get initData() { assert.fail('A display label must not read launch credentials'); },
  };
  assert.equal(telegramDisplayName(tg), 'Глеб 李');
  const longName = '😀'.repeat(90);
  const limited = telegramDisplayName({platform:'android', initDataUnsafe:{user:{first_name:longName}}});
  assert.equal(limited, '😀'.repeat(80), 'Do not split surrogate pairs while limiting the name');
  assert.equal(telegramDisplayName({platform:'tdesktop', initDataUnsafe:{user:{username:'handle'}}}), '');
});

test('missing, inactive or malformed Telegram identity leaves the regular website fallback available', () => {
  for (const tg of [
    undefined, null, {},
    {platform:'unknown', initDataUnsafe:{user:{first_name:'Ignored'}}},
    {initDataUnsafe:{user:{first_name:'Ignored'}}},
    {platform:'ios'}, {platform:'ios', initDataUnsafe:{}},
    ...['', '  \n ', null, 42, {}, []].map(first_name => ({platform:'ios', initDataUnsafe:{user:{first_name}}})),
  ]) assert.equal(telegramDisplayName(tg), '');
  for (const tg of [
    {get platform() { throw Error('host unavailable'); }},
    {platform:'ios', get initDataUnsafe() { throw Error('host unavailable'); }},
    {platform:'ios', initDataUnsafe:{get user() { throw Error('host unavailable'); }}},
  ]) assert.equal(telegramDisplayName(tg), '');
});

test('Telegram SDK can load before or after the app without blocking it', () => {
  const api = { platform:'ios' };
  const ready = [];
  whenTelegramReady(null, { Telegram:{WebApp:api} }, value => ready.push(value));
  assert.deepEqual(ready, [api]);
  const host = {};
  let load;
  const doc = { querySelector(selector) {
    assert.equal(selector, '#telegram-sdk');
    return { addEventListener(event, callback, options) {
      assert.equal(event, 'load');
      assert.equal(options.once, true);
      load = callback;
    } };
  } };
  whenTelegramReady(doc, host, value => ready.push(value));
  assert.equal(ready.length, 1, 'App need not wait for the SDK');
  host.Telegram = { WebApp:api };
  load();
  assert.deepEqual(ready, [api, api]);
  assert.doesNotThrow(() => whenTelegramReady(null, {}, () => assert.fail('No host')));
});

test('Telegram launch parameters preserve app sections and lesson routes', () => {
  for (const route of ['today', 'classes', 'progress', 'account', 'review', 'profile', 'lesson/geometry-8-polygons']) {
    assert.equal(appRouteFromHash(`#${route}`), route);
    assert.equal(appRouteFromHash(`#${route}?tgWebAppVersion=8.0&tgWebAppPlatform=ios`), route);
    assert.equal(appRouteFromHash(`#${route}&tgWebAppVersion=8.0`), route);
  }
  assert.equal(appRouteFromHash(''), '');
});

test('host integration leaves regular browsers untouched', () => {
  const calls = [];
  for (const tg of [undefined, { platform: 'unknown', ready: () => calls.push('ready') }]) {
    const doc = { documentElement: { classList: { add: () => calls.push('class') } } };
    const bridge = createTelegramBridge(tg, doc);
    assert.doesNotThrow(() => {
      bridge.init(() => {});
      bridge.setBackVisible(true);
      bridge.haptic('success');
    });
  }
  assert.deepEqual(calls, []);
});

test('unsupported or failing optional features do not disable back navigation', () => {
  const calls = [];
  let back;
  const tg = {
    platform: 'ios',
    isVersionAtLeast: () => true,
    ready: () => calls.push('ready'),
    expand: () => calls.push('expand'),
    setHeaderColor() { throw Error('host unavailable'); },
    setBackgroundColor: color => calls.push(color),
    BackButton: { onClick: callback => { back = callback; }, show: () => calls.push('show'), hide: () => calls.push('hide') },
  };
  const bridge = createTelegramBridge(tg);
  bridge.init(() => calls.push('back'));
  bridge.setBackVisible(true);
  back();
  bridge.setBackVisible(false);
  assert.deepEqual(calls, ['ready', 'expand', '#FBF9F3', 'show', 'back', 'hide']);
});

test('brand chrome is restored after host theme changes without reading identity', () => {
  const calls = [], events = new Map(), classes = [];
  const tg = {
    platform: 'android',
    isVersionAtLeast: () => true,
    onEvent: (event, callback) => events.set(event, callback),
    setHeaderColor: color => calls.push(['header', color]),
    setBackgroundColor: color => calls.push(['background', color]),
    setBottomBarColor: color => calls.push(['bottom', color]),
    get initDataUnsafe() { assert.fail('host identity must not be used as authentication'); },
    get initData() { assert.fail('launch credentials should not be read by UI integration'); },
  };
  createTelegramBridge(tg, { documentElement: { classList: { add: value => classes.push(value) } } }).init(() => {});
  assert.deepEqual(classes, ['telegram-mini-app']);
  events.get('themeChanged')();
  assert.equal(calls.length, 6);
  assert.deepEqual(calls, [...Array(2)].flatMap(() => [['header','#F2EAD7'], ['background','#FBF9F3'], ['bottom','#FBF9F3']]));
});

test('old clients skip modern custom chrome APIs', () => {
  const calls = [];
  const tg = {
    platform: 'ios',
    isVersionAtLeast: () => false,
    setHeaderColor: () => calls.push('header'),
    setBackgroundColor: () => calls.push('background'),
    setBottomBarColor: () => calls.push('bottom'),
  };
  assert.doesNotThrow(() => createTelegramBridge(tg).init(() => {}));
  assert.deepEqual(calls, []);
});
