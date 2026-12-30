import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, realpath, rm, cp, lstat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { assetSecurityHeaders } from '../server/security-headers.js';
import { COURSE_AUDIO_PATH } from '../dist/adaptive/rich-text.js';

export const PLACEHOLDER_EMAIL = 'support@example.com';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetPattern = /(?:\.\/)?assets\/[\w./-]+\.(?:avif|webp|png|jpe?g|svg|gif|woff2?|ttf|ico|mp4|webm)(?:\?[^\s"'<>`]*)?/g;
const local = value => value && !/^(?:[a-z]+:|\/\/|#)/i.test(value);
const attribute = (tag, name) => tag.match(new RegExp(`\\b${name}=["']([^"']+)["']`, 'i'))?.[1];
const byteSize = data => ({ raw: data.length, gzip: gzipSync(data).length, brotli: brotliCompressSync(data).length });

/** Build from editable dist/ into a disposable directory. Never mutates source or learner data. */
export async function buildSite({ sourceDir = join(projectRoot, 'dist'), outDir = join(projectRoot, 'build') } = {}) {
  sourceDir = await realpath(resolve(sourceDir));
  outDir = resolve(outDir);
  try { outDir = await realpath(outDir); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (outDir === sourceDir || sourceDir.startsWith(outDir + sep) || outDir.startsWith(sourceDir + sep)) throw new Error('Build output and source directories must be separate.');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, 'static'), { recursive: true });
  outDir = await realpath(outDir);
  let html = await readFile(join(sourceDir, 'index.html'), 'utf8');
  const styleTags = [...html.matchAll(/<link\b[^>]*>/gi)].map(match => match[0]).filter(tag => attribute(tag, 'rel') === 'stylesheet' && local(attribute(tag, 'href')));
  const moduleTags = [...html.matchAll(/<script\b[^>]*>\s*<\/script>/gi)].map(match => match[0]).filter(tag => attribute(tag, 'type') === 'module' && local(attribute(tag, 'src')));
  if (!styleTags.length || moduleTags.length !== 1) throw new Error('Expected local stylesheets and exactly one module entry in index.html.');
  const styles = styleTags.map(tag => attribute(tag, 'href'));
  // Earlier design passes load into one cascade layer; the current design
  // system (marked data-unlayered) wins without specificity escalation.
  const unlayered = styleTags.map(tag => /\bdata-unlayered\b/i.test(tag));
  const entry = resolve(sourceDir, attribute(moduleTags[0], 'src'));
  const assets = new Map();

  async function assetUrl(reference) {
    const clean = reference.replace(/^\.\//, '').split('?')[0];
    if (assets.has(clean)) return assets.get(clean);
    const file = resolve(sourceDir, clean);
    if (!file.startsWith(sourceDir + sep)) throw new Error(`Asset outside source directory: ${reference}`);
    const bytes = await readFile(file);
    const extension = extname(file);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    const target = `${basename(file, extension)}-${hash}${extension}`;
    const url = `/static/${target}`;
    assets.set(clean, url);
    await writeFile(join(outDir, 'static', target), bytes);
    return url;
  }

  async function rewriteAssets(text) {
    const refs = [...new Set(text.match(assetPattern) || [])];
    const replacements = new Map(await Promise.all(refs.map(async ref => [ref, await assetUrl(ref)])));
    return text.replace(assetPattern, reference => replacements.get(reference));
  }

  const result = await build({
    absWorkingDir: sourceDir,
    entryPoints: [{ in: entry, out: 'app' }, { in: 'ahabito:styles', out: 'styles' }],
    outdir: outDir,
    entryNames: 'static/[name]-[hash]',
    chunkNames: 'static/chunk-[hash]',
    assetNames: 'static/[name]-[hash]',
    loader: { '.woff2':'file', '.woff':'file', '.ttf':'file' },
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    charset: 'utf8',
    legalComments: 'linked',
    sourcemap: false,
    metafile: true,
    logLevel: 'warning',
    plugins: [{
      name: 'ahabito-assets-and-ordered-styles',
      setup(builder) {
        builder.onResolve({ filter: /^ahabito:styles$/ }, () => ({ path: 'styles', namespace: 'ahabito' }));
        builder.onLoad({ filter: /.*/, namespace: 'ahabito' }, () => ({ contents: styles.map((path, index) => `@import ${JSON.stringify(path)}${unlayered[index] ? '' : ' layer(legacy)'};`).join('\n'), loader: 'css', resolveDir: sourceDir }));
        builder.onResolve({ filter: /assets\// }, async args => {
          if (args.kind !== 'url-token') return;
          const reference = relative(sourceDir, resolve(args.resolveDir, args.path));
          return { path: await assetUrl(reference), external: true };
        });
        // Image URLs in existing HTML template strings are runtime strings, not JS imports.
        builder.onLoad({ filter: /\.js$/ }, async args => ({ contents: await rewriteAssets(await readFile(args.path, 'utf8')), loader: 'js', resolveDir: dirname(args.path) }));
      },
    }],
  });

  const outputFiles = Object.keys(result.metafile.outputs).map(file => resolve(sourceDir, file));
  const script = outputFiles.find(file => result.metafile.outputs[relative(sourceDir, file)]?.entryPoint === relative(sourceDir, entry));
  const stylesheet = outputFiles.find(file => extname(file) === '.css');
  if (!script || !stylesheet) throw new Error('Build did not emit its JS and CSS entries.');
  const publicPath = file => '/' + relative(outDir, file).split(sep).join('/');
  html = html.replace(styleTags[0], `<link rel="stylesheet" href="${publicPath(stylesheet)}">`);
  for (const tag of styleTags.slice(1)) html = html.replace(tag, '');
  html = html.replace(moduleTags[0], `<script type="module" src="${publicPath(script)}"></script>`);
  html = await rewriteAssets(html);
  await writeFile(join(outDir, 'index.html'), html.replace(/\n\s*\n/g, '\n'));
  // Public disclosures must remain readable independently of the app and sign-in.
  // The source pages carry a placeholder; deployments set CONTACT_EMAIL to show their own contact.
  const contactEmail = process.env.CONTACT_EMAIL?.trim();
  if (contactEmail && !/^[^\s@"<>]+@[^\s@"<>]+\.[^\s@"<>]+$/.test(contactEmail)) throw new Error('CONTACT_EMAIL must be a plain email address.');
  for (const page of ['privacy.html', 'terms.html']) {
    try {
      const source = await readFile(join(sourceDir, page), 'utf8');
      const text = contactEmail ? source.replaceAll(PLACEHOLDER_EMAIL, contactEmail) : source;
      await writeFile(join(outDir, page), await rewriteAssets(text));
    }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // Routes live after #. A real 404 prevents Pages' SPA fallback from serving HTML as a missing JS chunk.
  await writeFile(join(outDir, '404.html'), '<!doctype html>\n<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Страница не найдена — Ahabito</title></head><body><main><h1>Страница не найдена</h1><p><a href="/">Вернуться в Ahabito</a></p></main></body></html>\n');
  await writeFile(join(outDir, '_headers'), assetSecurityHeaders() + '/\n  Cache-Control: no-cache, must-revalidate\n/index.html\n  Cache-Control: no-cache, must-revalidate\n/privacy.html\n  Cache-Control: no-cache, must-revalidate\n/privacy\n  Cache-Control: no-cache, must-revalidate\n/terms.html\n  Cache-Control: no-cache, must-revalidate\n/terms\n  Cache-Control: no-cache, must-revalidate\n/404.html\n  Cache-Control: no-store\n/static/*\n  Cache-Control: public, max-age=31536000, immutable\n');
  // Keep Pages Functions routing and redistribution notices, but omit unreferenced sources/assets.
  for (const [from, to] of [['theme-init.js', 'theme-init.js'], ['_routes.json', '_routes.json'], ['vendor', 'licenses'], ['assets/fonts/OFL-Manrope.txt', 'licenses/OFL-Manrope.txt'], ['assets/fonts/OFL-GolosText.txt', 'licenses/OFL-GolosText.txt'], ['assets/fonts/OFL-CormorantGaramond.txt', 'licenses/OFL-CormorantGaramond.txt']]) {
    try { await cp(join(sourceDir, from), join(outDir, to), { recursive: true }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }

  // Publish regular audio assets at the stable URLs used by course packages.
  try {
    await cp(join(sourceDir, 'media'), join(outDir, 'media'), {
      recursive: true,
      filter: async file => {
        const info = await lstat(file);
        return info.isDirectory() || (info.isFile() && COURSE_AUDIO_PATH.test('/' + relative(sourceDir, file).split(sep).join('/')));
      },
    });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }

  const report = { javascript: { sourceFiles: 0, source: { raw: 0, gzip: 0, brotli: 0 }, builtFiles: 0, built: { raw: 0, gzip: 0, brotli: 0 } }, css: { sourceFiles: styles.length, source: { raw: 0, gzip: 0, brotli: 0 }, builtFiles: 1, built: byteSize(await readFile(stylesheet)) }, assets: Object.fromEntries(assets), entry: publicPath(script), stylesheet: publicPath(stylesheet) };
  const addSize = (target, sizes) => Object.keys(sizes).forEach(key => { target[key] += sizes[key]; });
  for (const [file] of Object.entries(result.metafile.inputs)) {
    if (file.endsWith('.js')) { report.javascript.sourceFiles++; addSize(report.javascript.source, byteSize(await readFile(resolve(sourceDir, file)))); }
  }
  for (const file of outputFiles.filter(file => file.endsWith('.js'))) { report.javascript.builtFiles++; addSize(report.javascript.built, byteSize(await readFile(file))); }
  for (const style of styles) addSize(report.css.source, byteSize(await readFile(resolve(sourceDir, style))));
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await buildSite();
  await mkdir(join(projectRoot, 'artifacts'), { recursive: true });
  await writeFile(join(projectRoot, 'artifacts/build-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Built ${report.javascript.sourceFiles} JS modules → ${report.javascript.builtFiles} bundles; ${report.css.sourceFiles} stylesheets → 1.\nJS: ${(report.javascript.built.gzip / 1024).toFixed(1)} KiB gzip; CSS: ${(report.css.built.gzip / 1024).toFixed(1)} KiB gzip.\nOutput: build/ (fingerprinted assets, HTML revalidation).`);
}
