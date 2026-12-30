import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import http from 'node:http';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { buildSite } from '../scripts/build.mjs';
import { createStaticServer } from '../server.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sourceDir = join(directory, 'source'), outDir = join(directory, 'output');
  await mkdir(join(sourceDir, 'assets'), { recursive: true });
  await writeFile(join(sourceDir, 'index.html'), '<html><head><link rel="icon" href="./assets/logo.svg"><link rel="stylesheet" href="./base.css"><link rel="stylesheet" href="./theme.css"><script src="https://telegram.org/js/telegram-web-app.js" async></script><script type="module" src="./app.js"></script></head><body></body></html>');
  await writeFile(join(sourceDir, 'base.css'), ':root { --order: base; } .image { background: url("./assets/logo.svg"); }');
  await writeFile(join(sourceDir, 'theme.css'), ':root { --order: theme; }');
  await writeFile(join(sourceDir, 'app.js'), 'document.body.innerHTML = `<img src="./assets/logo.svg">`; document.body.onclick = () => import("./lazy.js").then(m => m.open());');
  await writeFile(join(sourceDir, 'lazy.js'), 'export function open() { document.title = "Lazy lesson"; }');
  await writeFile(join(sourceDir, 'assets/logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>');
  await writeFile(join(sourceDir, 'assets/unused.png'), 'not referenced');
  await writeFile(join(sourceDir, '_routes.json'), '{"version":1,"include":["/api/telegram"],"exclude":[]}');
  return { sourceDir, outDir };
}

async function filesIn(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesIn(file));
    else result.push(file);
  }
  return result;
}

async function assertReferencesResolve(outDir) {
  const files = await filesIn(outDir);
  for (const file of files.filter(file => /\.(?:html|css|js)$/.test(file))) {
    const text = await readFile(file, 'utf8');
    for (const reference of new Set(text.match(/\/static\/[\w.-]+/g) || [])) {
      assert.ok((await stat(join(outDir, reference))).isFile(), `${file}: ${reference} exists`);
    }
    // esbuild's lazy chunks use imports relative to the emitted JS, not the source directory.
    for (const match of text.matchAll(/(?:import\(|from\s*)["'](\.\/[\w.-]+\.js)["']/g)) {
      assert.ok((await stat(resolve(file, '..', match[1]))).isFile(), `${file}: ${match[1]} exists`);
    }
  }
}

test('build refuses to clean a source directory or its parent', async t => {
  const { sourceDir } = await fixture(t);
  const original = await readFile(join(sourceDir, 'index.html'), 'utf8');
  await assert.rejects(buildSite({ sourceDir, outDir: sourceDir }), /must be separate/);
  await assert.rejects(buildSite({ sourceDir, outDir: resolve(sourceDir, '..') }), /must be separate/);
  assert.equal(await readFile(join(sourceDir, 'index.html'), 'utf8'), original);
});

test('production build fingerprints runtime images, CSS images and lazy JS, preserving CSS order', async t => {
  const fixturePaths = await fixture(t);
  const report = await buildSite(fixturePaths);
  const html = await readFile(join(fixturePaths.outDir, 'index.html'), 'utf8');
  const css = await readFile(join(fixturePaths.outDir, report.stylesheet), 'utf8');
  const js = await readFile(join(fixturePaths.outDir, report.entry), 'utf8');
  assert.equal((html.match(/rel="stylesheet"/g) || []).length, 1);
  assert.match(report.entry, /^\/static\/app-[A-Z0-9]{8}\.js$/);
  assert.match(report.stylesheet, /^\/static\/styles-[A-Z0-9]{8}\.css$/);
  assert.match(report.assets['assets/logo.svg'], /^\/static\/logo-[a-f0-9]{12}\.svg$/);
  assert.ok(html.includes(report.assets['assets/logo.svg']));
  assert.ok(css.includes(report.assets['assets/logo.svg']));
  assert.ok(js.includes(report.assets['assets/logo.svg']));
  const order = [...css.matchAll(/--order:\s*(base|theme)/g)].map(match => match[1]);
  assert.deepEqual(order, ['base', 'theme'], 'the later theme declaration retains cascade priority');
  assert.match(html, /https:\/\/telegram.org\/js\/telegram-web-app.js/);
  assert.equal(report.javascript.builtFiles, 2, 'dynamic imports stay in a separate chunk');
  assert.ok(!(await readdir(fixturePaths.outDir)).includes('app.js'));
  assert.ok(!(await filesIn(fixturePaths.outDir)).some(file => file.includes('unused')));
  assert.deepEqual(JSON.parse(await readFile(join(fixturePaths.outDir, '_routes.json'), 'utf8')), { version: 1, include: ['/api/telegram'], exclude: [] });
  const headers = await readFile(join(fixturePaths.outDir, '_headers'), 'utf8');
  assert.match(headers, /\/\n  Cache-Control: no-cache, must-revalidate/);
  assert.match(headers, /\/index\.html\n  Cache-Control: no-cache, must-revalidate/);
  assert.match(headers, /\/404\.html\n  Cache-Control: no-store/);
  assert.match(headers, /\/static\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
  assert.ok(!headers.includes('/api/'));
  const notFound = await readFile(join(fixturePaths.outDir, '404.html'), 'utf8');
  assert.match(notFound, /Страница не найдена/);
  assert.match(notFound, /href="\/"/);
  assert.ok(!notFound.includes('<script'), 'a missing asset must not receive a SPA bootstrap document');
  await assertReferencesResolve(fixturePaths.outDir);
});

test('changed image bytes invalidate image, CSS and JS cache keys, while identical rebuilds are stable', async t => {
  const paths = await fixture(t);
  const first = await buildSite(paths);
  const same = await buildSite(paths);
  assert.equal(first.entry, same.entry);
  assert.equal(first.stylesheet, same.stylesheet);
  assert.deepEqual(first.assets, same.assets);
  await writeFile(join(paths.sourceDir, 'assets/logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>');
  const changed = await buildSite(paths);
  assert.notEqual(first.assets['assets/logo.svg'], changed.assets['assets/logo.svg']);
  assert.notEqual(first.entry, changed.entry);
  assert.notEqual(first.stylesheet, changed.stylesheet);
  await assertReferencesResolve(paths.outDir);
});

test('production build self-hosts math fonts and excludes private/source-only files', async t => {
  const paths = await fixture(t);
  for (const directory of ['katex', 'adaptive', 'server']) await mkdir(join(paths.sourceDir, directory), { recursive: true });
  await writeFile(join(paths.sourceDir, 'katex/katex-fixture.woff2'), 'local math font fixture');
  const privateFiles = ['adaptive/App.jsx', 'server/answer-bank.json', '.env', '.dev.vars', 'Knowledges.zip'];
  for (const file of privateFiles) await writeFile(join(paths.sourceDir, file), 'PRIVATE_SOURCE_SENTINEL');
  await writeFile(join(paths.sourceDir, 'theme.css'), '@font-face{font-family:KaTeXFixture;src:url("./katex/katex-fixture.woff2") format("woff2")}', { flag: 'a' });
  const report = await buildSite(paths);
  const emitted = await filesIn(paths.outDir);
  const font = emitted.find(file => /katex-fixture-[A-Z0-9]{8}\.woff2$/.test(file));
  assert.ok(font, 'math fonts are emitted as local fingerprinted assets');
  assert.equal(await readFile(font, 'utf8'), 'local math font fixture');
  for (const file of privateFiles) await assert.rejects(stat(join(paths.outDir, file)), { code: 'ENOENT' });
  const headers = await readFile(join(paths.outDir, '_headers'), 'utf8');
  assert.ok(!headers.includes('/api/'), 'API responses keep their private server policy');
  assert.ok(!headers.includes('/sat/'), 'the removed SAT section has no cache rules');
  assert.match(await readFile(join(paths.outDir, report.stylesheet), 'utf8'), /katex-fixture-[A-Z0-9]{8}\.woff2/);
  await assertReferencesResolve(paths.outDir);
});

test('real app production assets resolve and old source-only images/fonts are excluded', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-real-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const outDir = join(directory, 'build');
  const report = await buildSite({ outDir });
  await assertReferencesResolve(outDir);
  assert.ok(!('assets/math-orbit.png' in report.assets));
  assert.ok(!('assets/manrope-variable.ttf' in report.assets));
  assert.ok(!('assets/math-orbit-1000.webp' in report.assets), 'decorative 3D renders are no longer shipped');
  // Studio design system: Manrope is the single interface and reading face (DESIGN.md).
  assert.ok(report.assets['assets/fonts/manrope-cyrillic.woff2'], 'Russian interface font is self-hosted in the production bundle');
  assert.ok(report.assets['assets/fonts/manrope-latin.woff2']);
  assert.ok(!('assets/fonts/golos-text-cyrillic.woff2' in report.assets), 'unused Golos Text is not shipped');
  assert.ok(report.assets['assets/fonts/manrope-math.woff2'], 'math symbols retain the original Manrope shapes');
  assert.ok((await stat(join(outDir, 'licenses/react-bits/LICENSE.md'))).isFile());
  assert.ok((await stat(join(outDir, 'licenses/OFL-Manrope.txt'))).isFile());
  assert.ok((await stat(join(outDir, 'licenses/OFL-GolosText.txt'))).isFile());
  const emitted = await filesIn(outDir);
  assert.ok(emitted.some(file => /\/static\/KaTeX_[^/]+-[A-Z0-9]{8}\.woff2$/.test(file)), 'KaTeX math fonts are self-hosted');
  assert.ok(!emitted.some(file => /(?:\/server\/|\.(?:jsx|zip|sqlite)$|\/(?:\.env(?:\.[^/]+)?|\.dev\.vars|sat-answer-bank\.json)$)/.test(file)), 'deployment excludes raw archive, private server bank, environment files and React source');
  await assert.rejects(stat(join(outDir, 'sat')), { code: 'ENOENT' });
  assert.ok(report.javascript.built.gzip < report.javascript.source.gzip);
  assert.ok(report.css.built.gzip < report.css.source.gzip);
  const index = await readFile(join(outDir,'index.html'),'utf8');
  const footer = index.match(/<footer class="site-policy-footer">([\s\S]*?)<\/footer>/)?.[1];
  assert.ok(footer,'Public disclosure links must exist in homepage HTML before JavaScript runs');
  assert.match(footer,/алгебра и геометрия/);
  const server = createStaticServer({directory:outDir,production:true});
  await new Promise(resolveReady=>server.listen(0,'127.0.0.1',resolveReady));
  t.after(()=>new Promise(resolveClosed=>server.close(resolveClosed)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const [page,title,other] of [['privacy','Политика конфиденциальности','terms'],['terms','Условия использования','privacy']]) {
    assert.ok(footer.includes(`href="/${page}.html"`));
    const response = await request(origin,`/${page}.html`);
    const content = response.body.toString();
    assert.equal(response.status,200);
    assert.match(response.headers['content-type'],/text\/html/);
    assert.equal(response.headers['cache-control'],'no-cache, must-revalidate');
    assert.ok(content.includes(`<h1>${title}</h1>`));
    assert.match(content,/<html lang="ru">/);
    assert.match(content,/name="viewport"/);
    assert.match(content,new RegExp(`href="mailto:${(process.env.CONTACT_EMAIL?.trim() || 'support@example.com').replace(/[.+]/g,'\\$&')}"`));
    assert.ok(content.includes(`href="/${other}.html"`));
    assert.doesNotMatch(content,/<script\b|type="password"|data-auth-form=/,'Disclosures must be readable without a session or app bootstrap');
  }
});

function request(origin, path, options = {}) {
  return new Promise((resolveResponse, reject) => {
    const req = http.request(origin + path, options, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolveResponse({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('preview server compresses text, revalidates HTML with ETag, caches only hashed assets and never API', async t => {
  const { outDir } = await fixture(t);
  await mkdir(join(outDir, 'static'), { recursive: true });
  const content = '<!doctype html><title>Ahabito</title>' + 'математика '.repeat(300);
  await writeFile(join(outDir, 'index.html'), content);
  await writeFile(join(outDir, '404.html'), '<h1>Страница не найдена</h1>');
  await writeFile(join(outDir, 'static/app-ABCDEF12.js'), 'console.log("cached");');
  await writeFile(join(outDir, 'static/app.js'), 'console.log("unhashed");');
  const server = createStaticServer({ directory: outDir, production: true });
  await new Promise(resolveReady => server.listen(0, '127.0.0.1', resolveReady));
  t.after(() => new Promise(resolveClosed => server.close(resolveClosed)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const first = await request(origin, '/', { headers: { 'Accept-Encoding': 'br, gzip' } });
  assert.equal(first.status, 200);
  assert.equal(first.headers['cache-control'], 'no-cache, must-revalidate');
  assert.equal(first.headers['content-encoding'], 'br');
  assert.equal(brotliDecompressSync(first.body).toString(), content);
  const cached = await request(origin, '/', { headers: { 'Accept-Encoding': 'br', 'If-None-Match': first.headers.etag } });
  assert.equal(cached.status, 304);
  assert.equal(cached.body.length, 0);
  const gzip = await request(origin, '/', { headers: { 'Accept-Encoding': 'gzip, br;q=0' } });
  assert.equal(gzip.headers['content-encoding'], 'gzip');
  assert.equal(gunzipSync(gzip.body).toString(), content);
  assert.notEqual(gzip.headers.etag, first.headers.etag);
  await writeFile(join(outDir, 'index.html'), content + '<p>Updated</p>');
  const updated = await request(origin, '/', { headers: { 'Accept-Encoding': 'br', 'If-None-Match': first.headers.etag } });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.etag, first.headers.etag);
  assert.equal((await request(origin, '/static/app-ABCDEF12.js')).headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal((await request(origin, '/static/app.js')).headers['cache-control'], 'no-cache, must-revalidate');
  assert.equal((await request(origin, '/api/telegram')).headers['cache-control'], 'no-store');
  assert.equal((await request(origin, '/404.html')).headers['cache-control'], 'no-store');
  assert.equal((await request(origin, '/missing.js')).status, 404);
  assert.equal((await request(origin, '/', { method: 'HEAD' })).body.length, 0);
});
