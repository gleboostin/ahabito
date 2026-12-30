import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { renderToStaticMarkup } from 'react-dom/server';

// Render the actual React home in Node, substituting only the browser root and
// deferred WebGL scene. The application's existing flow tests exercise the
// delegated form handler with these same public DOM contracts.
async function loadHome() {
  const result = await build({
    entryPoints: ['dist/redesign/home.jsx'],
    absWorkingDir: process.cwd(),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    write: false,
    logLevel: 'silent',
    plugins: [{
      name: 'home-render-host',
      setup(builder) {
        builder.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: 'client', namespace: 'test-host' }));
        builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'dom', namespace: 'test-host' }));
        builder.onResolve({ filter: /^\.\/home-scene\.jsx$/ }, () => ({ path: 'scene', namespace: 'test-host' }));
        builder.onLoad({ filter: /.*/, namespace: 'test-host' }, ({ path }) => ({
          contents: path === 'client'
            ? 'export function createRoot(host, options) { host.reactRootOptions = options; return { render(node) { host.rendered = node; if (host.renderError) throw host.renderError; }, unmount() { host.rendered = null; host.unmountCount = (host.unmountCount || 0) + 1; } }; }'
            : path === 'dom' ? 'export function flushSync(callback) { callback(); }'
              : 'export function HomeScene() { return null; }',
          loader: 'js',
        }));
      },
    }],
  });
  const module = { exports: {} };
  const execute = new Function('require', 'module', 'exports', result.outputFiles[0].text);
  execute(createRequire(import.meta.url), module, module.exports);
  return module.exports;
}

test('React home preserves the topic search contract, account greeting and existing destinations', async () => {
  const { mountHome } = await loadHome();
  const host = {};
  const prompt = 'Алия, какую тему разобрать?';
  const controller = mountHome(host, { prompt, initialQuery: 'Квадратные уравнения' });
  const html = renderToStaticMarkup(host.rendered);

  assert.match(html, /<form\b[^>]*id="home-search-form"[^>]*role="search"/);
  assert.match(html, /<label\b[^>]*class="home-search-prompt"[^>]*for="home-search-input"[^>]*>Алия, какую тему разобрать\?/);
  const input = html.match(/<input\b[^>]*id="home-search-input"[^>]*>/)?.[0];
  assert.ok(input, 'The existing delegated handler can find the search input');
  assert.match(input, /\bname="query"/);
  assert.match(input, /\bmaxLength="2000"/i);
  assert.match(input, /\btype="search"/);
  assert.match(input, /\bvalue="Квадратные уравнения"/);
  assert.match(html, /<button\b[^>]*type="submit"[^>]*aria-label="Разобрать тему"/);
  assert.match(html, /<button\b[^>]*data-about-scroll/);
  assert.match(html, /id="about-intro"/);
  for (const route of ['#topics', '#classes', '#review']) assert.ok(html.includes(`href="${route}"`), route);
  assert.match(html, /<h2 id="about-title"[^>]*>Школьная программа<\/h2>/);
  assert.match(html, /<h2 id="exams-title">Подготовка к экзаменам<\/h2>/);
  for (const [href, title] of [['#adaptive', 'SAT Math'], ['#exam/nct', 'НЦТ'], ['#exam/ort', 'ОРТ'], ['#exam/ielts', 'IELTS'], ['#exam/sat-verbal', 'SAT Verbal']]) {
    assert.match(html, new RegExp(`<a class="ah-exam[^"]*" href="${href}"[^>]*>[\\s\\S]*?<strong class="ah-exam__title">${title}</strong>`), title);
  }
  assert.equal((html.match(/ah-exam__badge--soon">Скоро</g) || []).length, 4);

  controller.destroy();
  assert.equal(host.rendered, null);
  assert.equal(host.unmountCount, 1);
});

test('React home renders a learner name and draft as text, not markup', async () => {
  const { mountHome } = await loadHome();
  const host = {};
  const controller = mountHome(host, { prompt: 'Привет, <img src=x>!', initialQuery: 'x" /><script>1</script>' });
  const html = renderToStaticMarkup(host.rendered);
  assert.ok(html.includes('Привет, &lt;img src=x&gt;!'));
  assert.ok(html.includes('x&quot; /&gt;&lt;script&gt;1&lt;/script&gt;'));
  assert.doesNotMatch(html, /<script>|<img src=x>/);
  controller.destroy();
});

test('a failed React home render unmounts the partially created root and propagates the error', async () => {
  const { mountHome } = await loadHome();
  const failure = new Error('render failure');
  const host = { renderError: failure };

  assert.throws(() => mountHome(host, { prompt: 'Вопрос', initialQuery: 'корни' }), error => error === failure);
  assert.equal(host.rendered, null, 'The failed root must release its rendered tree');
  assert.equal(host.unmountCount, 1, 'The failed root must be unmounted exactly once');
});

test('uncaught React errors are passed to the home recovery callback', async () => {
  const { mountHome } = await loadHome();
  const host = {}, reported = [];
  const failure = new Error('uncaught component error');
  const details = { componentStack: 'Home' };
  const controller = mountHome(host, { prompt: 'Вопрос', onError: (...args) => reported.push(args) });

  assert.equal(typeof host.reactRootOptions?.onUncaughtError, 'function');
  host.reactRootOptions.onUncaughtError(failure, details);
  assert.equal(reported.length, 1);
  assert.equal(reported[0][0], failure);
  assert.equal(reported[0][1], details);
  controller.destroy();
  assert.equal(host.unmountCount, 1);
});

test('home refreshes saved progress without discarding a typed question and clears it on owner change', async () => {
  const { mountHome } = await loadHome();
  const input = { value: 'Мой незавершённый вопрос' };
  const host = { querySelector: selector => selector === '#home-search-input' ? input : null };
  const controller = mountHome(host, { prompt: 'Привет, Алия', homeData: { completed: 1 } });
  controller.update({ prompt: 'Привет, Алия', homeData: { completed: 2 } });
  assert.equal(input.value, 'Мой незавершённый вопрос');
  assert.match(renderToStaticMarkup(host.rendered), /<strong>2<\/strong>/);
  controller.update({ prompt: 'Привет, другое имя', homeData: { completed: 0 }, initialQuery: '' });
  assert.equal(input.value, '');
  assert.doesNotMatch(renderToStaticMarkup(host.rendered), /Привет, Алия/);
  controller.destroy();
  controller.update({ prompt: 'Не должно отобразиться' });
  controller.destroy();
  assert.equal(host.unmountCount, 1);
  assert.equal(host.rendered, null);
});
