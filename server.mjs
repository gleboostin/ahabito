import http from 'node:http';
import { isIP } from 'node:net';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { Readable } from 'node:stream';
import { SECURITY_HEADERS, DOCUMENT_CSP } from './server/security-headers.js';
import { COURSE_AUDIO_PATH } from './dist/adaptive/rich-text.js';

const types = { '.pdf':'application/pdf', '.txt':'text/plain; charset=utf-8', '.gif':'image/gif', '.woff':'font/woff', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const compressible = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);
const audioTypes = { '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.aac':'audio/aac', '.ogg':'audio/ogg', '.opus':'audio/ogg', '.wav':'audio/wav', '.webm':'audio/webm' };
const immutableFile = /^\/static\/[^/]+-[a-zA-Z0-9]{8,}(?:\.[\w]+)+$/;

function chooseEncoding(header = '') {
  const accepted = new Map(header.split(',').map(value => {
    const [name, q] = value.trim().split(/;\s*q=/);
    return [name, q === undefined ? 1 : Number(q)];
  }));
  return ['br', 'gzip'].filter(name => (accepted.get(name) ?? accepted.get('*') ?? 0) > 0).sort((a, b) => (accepted.get(b) ?? accepted.get('*')) - (accepted.get(a) ?? accepted.get('*')))[0];
}

function serveAudio(req, res, file, size) {
  const headers = { ...SECURITY_HEADERS, 'Content-Type': audioTypes[extname(file).toLowerCase()],
    'Cache-Control': 'public, max-age=0, must-revalidate', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  const start = range?.[1] ? Number(range[1]) : range?.[2] ? Math.max(0, size - Number(range[2])) : 0;
  const end = range?.[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
  if (req.headers.range && (!range || !range[1] && !range[2] || !Number.isSafeInteger(start) || start > end)) {
    res.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + size }).end();
    return;
  }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': Math.max(0, end - start + 1),
    ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {}) });
  if (req.method === 'HEAD' || !size) { res.end(); return; }
  const stream = createReadStream(file, { start, end });
  stream.on('error', error => res.destroy(error));
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

/** Local source server and production-build preview. Cloudflare handles production compression. */
export function createStaticServer({ directory = resolve('dist'), production = false, env = null, api = null, webhook = null } = {}) {
  directory = resolve(directory);
  const cache = new Map();
  let cacheBytes = 0;
  return http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname === '/healthz' && env?.ACCOUNTS_DB && ['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(req.method === 'HEAD' ? undefined : 'ok\n');
        return;
      }
      if (pathname.startsWith('/api/')) {
        const handler = pathname === '/api/telegram' ? webhook : api;
        if (!env || !handler) { res.writeHead(404, { 'Cache-Control': 'no-store' }).end('Not found'); return; }
        const controller = new AbortController();
        let finished = false;
        req.on('aborted', () => controller.abort());
        res.on('close', () => { if (!finished) controller.abort(); });
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers)) {
          if (Array.isArray(value)) for (const item of value) headers.append(name, item);
          else if (value !== undefined) headers.set(name, value);
        }
        // Only an explicitly trusted proxy may supply an address. The proxy
        // must replace X-Real-IP and direct access to this server must be blocked.
        headers.delete('cf-connecting-ip');
        const remote = req.socket.remoteAddress || '';
        const trusted = (env.TRUSTED_PROXY_IPS || '').split(',').map(value => value.trim()).filter(Boolean);
        const reported = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
        const clientAddress = trusted.includes(remote) && isIP(reported) ? reported : remote;
        if (clientAddress) headers.set('cf-connecting-ip', clientAddress);
        const proto = req.headers['x-forwarded-proto']?.split(',')[0]?.trim() || (production ? 'https' : 'http');
        const host = req.headers['x-forwarded-host']?.split(',')[0]?.trim() || req.headers.host || 'localhost';
        const init = { method: req.method, headers, signal: controller.signal };
        if (!['GET', 'HEAD'].includes(req.method)) {
          init.body = Readable.toWeb(req);
          init.duplex = 'half';
        }
        const response = await handler(new Request(`${proto}://${host}${req.url}`, init), env);
        const responseHeaders = Object.fromEntries(response.headers.entries());
        const setCookies = response.headers.getSetCookie?.();
        if (setCookies?.length) {
          for (const name of Object.keys(responseHeaders)) {
            if (name.toLowerCase() === 'set-cookie') delete responseHeaders[name];
          }
          responseHeaders['Set-Cookie'] = setCookies;
        }
        res.writeHead(response.status, responseHeaders);
        if (!response.body || req.method === 'HEAD') { finished = true; res.end(); return; }
        const stream = Readable.fromWeb(response.body);
        stream.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
        res.on('finish', () => { finished = true; });
        stream.pipe(res);
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' }).end(); return; }
      const file = resolve(directory, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
      if (!file.startsWith(directory + sep)) { res.writeHead(403, { 'Cache-Control': 'no-store' }).end(); return; }
      const info = await stat(file);
      if (!info.isFile()) { res.writeHead(404, { 'Cache-Control': 'no-store' }).end(); return; }
      if (COURSE_AUDIO_PATH.test(pathname)) { serveAudio(req, res, file, info.size); return; }
      const extension = extname(file);
      const encoded = compressible.has(extension) && info.size > 1024 ? chooseEncoding(req.headers['accept-encoding']) : undefined;
      const key = `${file}:${encoded || 'identity'}`;
      let representation = cache.get(key);
      if (!representation || representation.mtime !== info.mtimeMs || representation.size !== info.size) {
        const source = await readFile(file);
        const body = encoded === 'br' ? brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }) : encoded === 'gzip' ? gzipSync(source) : source;
        representation = { body, etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 24)}"`, mtime: info.mtimeMs, size: info.size };
        cacheBytes -= cache.get(key)?.body.length || 0;
        if (cacheBytes + body.length > 128 * 1024 * 1024) { cache.clear(); cacheBytes = 0; }
        cache.set(key, representation);
        cacheBytes += body.length;
      }
      const headers = {
        'Content-Type': types[extension] || 'application/octet-stream',
        'Cache-Control': pathname === '/404.html' ? 'no-store' : production && immutableFile.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache, must-revalidate',
        ETag: representation.etag,
        ...SECURITY_HEADERS,
        'Content-Security-Policy': DOCUMENT_CSP,
        ...(compressible.has(extension) ? { Vary: 'Accept-Encoding' } : {}),
        ...(encoded ? { 'Content-Encoding': encoded } : {}),
      };
      const tags = (req.headers['if-none-match'] || '').split(',').map(value => value.trim().replace(/^W\//, ''));
      if (tags.includes(representation.etag) || tags.includes('*')) { res.writeHead(304, headers).end(); return; }
      res.writeHead(200, { ...headers, 'Content-Length': representation.body.length });
      res.end(req.method === 'HEAD' ? undefined : representation.body);
    } catch { res.writeHead(404, { 'Cache-Control': 'no-store' }).end('Not found'); }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const option = name => { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : undefined; };
  const directory = resolve(option('--root') || 'dist');
  const port = Number(option('--port') || process.env.PORT || 4173);
  const railway = process.argv.includes('--railway');
  if (railway) {
    const { createRailwayEnvironment } = await import('./server/railway-runtime.js');
    const { prepareProductionData } = await import('./server/production-data.ts');
    const { handleApi } = await import('./server/api.js');
    const { createWebhookHandler } = await import('./bot/src/webhook.js');
    if (!(await stat(resolve(directory, 'index.html'))).isFile()) throw new Error('Build output is missing');
    await prepareProductionData(process.env, { publicDirectory: directory });
    const env = await createRailwayEnvironment(process.env, { publicDirectory: directory });
    const { ensureAdminAccount } = await import('./server/admin-bootstrap.js');
    try { await ensureAdminAccount(env); } catch { console.log('admin_bootstrap: failed'); }
    const server = createStaticServer({ directory, production: true, env, api: handleApi, webhook: createWebhookHandler() });
    server.listen(port, '0.0.0.0', () => console.log(`Railway server listening on port ${port}`));
  } else {
    const server = createStaticServer({ directory, production: process.argv.includes('--production') });
    server.listen(port, '0.0.0.0', () => console.log(`Local: http://127.0.0.1:${port} (${directory})`));
  }
}
