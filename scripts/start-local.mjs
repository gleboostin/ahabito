import { dirname, join, relative, resolve } from 'node:path';
import { createStaticServer } from '../server.mjs';
import { prepareProductionData } from '../server/production-data.ts';
import { createRailwayEnvironment } from '../server/railway-runtime.js';
import { handleApi } from '../server/api.js';
import { createWebhookHandler } from '../bot/src/webhook.js';
import { ensureAdminAccount } from '../server/admin-bootstrap.js';
import { localChatFilesFor } from '../server/local-chat-files.js';

const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535');
// HOST=0.0.0.0 opens the dev server to the local network. Plain http then
// needs DEV_INSECURE_COOKIES=1, because `__Host-` cookies require HTTPS.
const host = process.env.HOST || '127.0.0.1';
const directory = resolve('build');
const settings = { ...process.env,
  DATABASE_PATH: process.env.DATABASE_PATH || resolve('tmp/ahabito.sqlite'),
  APP_ORIGIN: process.env.APP_ORIGIN || `http://127.0.0.1:${port}`,
};
await prepareProductionData(settings, { publicDirectory: directory });
const env = await createRailwayEnvironment(settings, { publicDirectory: directory });
// Without a bucket, messenger files go next to the database (tmp/chat-files by default).
const localFiles = localChatFilesFor(env, join(dirname(settings.DATABASE_PATH), 'chat-files'));
if (localFiles) env.CHAT_FILES = localFiles;
try { await ensureAdminAccount(env); } catch { console.log('admin_bootstrap: failed'); }
const server = createStaticServer({ directory, production: false, env, api: handleApi, webhook: createWebhookHandler() });
server.listen(port, host, () => {
  console.log(`Local: http://127.0.0.1:${port}`);
  if (localFiles) console.log(`Chat files: stored locally in ${relative(process.cwd(), localFiles.directory) || '.'} (no bucket configured)`);
  if (host !== '127.0.0.1' && env.DEV_INSECURE_COOKIES !== '1') console.log('Note: sign-in over plain http on the network needs DEV_INSECURE_COOKIES=1');
});
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close(() => {
  env.ACCOUNTS_DB.close();
  process.exit(0);
}));
