# Production assets and browser caching

`dist/` remains the editable application source. Run `npm ci` after checkout, then:

- `npm start`: source preview on http://127.0.0.1:4173.
- `npm run build`: create the disposable, ignored `build/` directory.
- `npm run preview`: serve the build on http://127.0.0.1:4174.
- `npm run deploy:pages`: rebuild, then deploy `build/` to the existing Cloudflare Pages project.

The pinned esbuild version bundles/minifies JavaScript and combines the stylesheets in their `index.html` order. Dynamic imports remain separate chunks. Images in runtime HTML strings, HTML image/preload URLs, and CSS font/image URLs receive content hashes. Only referenced assets and the required redistribution notices are published. Old editable JS/CSS files, the original large PNG, and the retired TTF are excluded.

Cloudflare receives `_headers` with `no-cache, must-revalidate` for HTML and a one-year immutable cache for hashed `/static/*` assets. HTML is checked for updates; unchanged JS, CSS, images, and fonts can be reused locally. Changing content changes its URL, so a new deployment does not require manually clearing browser caches. There is no service worker. Telegram API routing is preserved and is not given static caching rules.

A minimal `404.html` disables Cloudflare Pages' automatic SPA fallback. The app uses hash routes, so nonexistent asset paths should return 404 rather than the application HTML. Direct requests for the error document use `no-store`.

The local server supports ETags/304, HEAD, gzip/Brotli, and the production cache policy when `--production` is set. Compression is memoized per file version and memory is bounded. Source previews still revalidate files. The server intentionally does not emulate Pages Functions.

`tests/production-build.test.js` checks reference resolution, stylesheet order, lazy chunks, stable builds, cache invalidation after asset changes, notices, compression and conditional requests. The real app build also verifies that responsive WebP images and WOFF2 subsets are emitted. Build size evidence is saved in ignored `artifacts/build-report.json`; compressed source totals add individual request sizes, whereas built totals measure the consolidated outputs.

References: [esbuild API](https://esbuild.github.io/api/) and [Cloudflare Pages headers](https://developers.cloudflare.com/pages/configuration/headers/).

`manrope-math.woff2` retains the original TTF's mathematical glyphs (including radicals, comparisons, and subscript/superscript digits) in a 3,840-byte subset. It uses the same OFL license and loads only when its Unicode range is present. This avoids a system-font fallback without shipping the full TTF.

Lesson input reuses up to 24 recently generated course plans in memory. The cache distinguishes lesson object, seed, recipe revision and migration boundary; replacing a lesson's theory, question bank or mistake list invalidates that entry. Authored lesson objects are otherwise read-only while the app is running. Older entries leave the cache, so visiting more lessons does not retain an unlimited number of variants. Returned lesson steps are copied before reaching the UI, and `coursePlan()` still builds fresh public data.

Only deterministic lesson recipes are cached. Selected answers, correctness, completion and saved event verification are not cached: every stored transcript is still replayed. No learner information is added to HTTP caches, and this change requires no migration or clearing of saved progress.

On the development machine, a batch of 500 current-question/read-and-select cycles fell from 56 to 10 ms for rational expressions, 51 to 10 ms for Pythagoras and 45 to 10 ms for derivatives. These are Node computation timings with a fixed seed, not page-load or phone measurements. `tests/course-cache.test.js` checks reuse, isolation of returned objects, recipe/seed separation and bounded eviction without relying on timing assertions.
