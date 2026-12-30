import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { randomBytes, scrypt } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDatabasePath, configuredDatabasePath } from './sqlite-deploy.js';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsPath = join(projectRoot, 'migrations');

function d1Result(success, changes = 0, lastRowId = 0, results = undefined) {
  return { success, ...(results ? { results } : {}), meta: { changes: Number(changes) || 0, last_row_id: Number(lastRowId) || 0 } };
}

function createStatement(db, sql) {
  let values = [];
  const statement = {
    sql,
    bind(...args) { values = args; return this; },
    first(column) {
      const row = db.prepare(sql).get(...values) ?? null;
      return column && row ? row[column] ?? null : row;
    },
    all() {
      const results = db.prepare(sql).all(...values);
      return d1Result(true, 0, 0, results);
    },
    run() {
      const query = db.prepare(sql);
      if (query.columns().length) {
        const results = query.all(...values);
        const meta = db.prepare('SELECT changes() AS changes, last_insert_rowid() AS last_row_id').get();
        return d1Result(true, meta.changes, meta.last_row_id, results);
      }
      const result = query.run(...values);
      return d1Result(true, result.changes, result.lastInsertRowid);
    },
    _execute() {
      const query = db.prepare(sql);
      if (query.columns().length) {
        const results = query.all(...values);
        const meta = db.prepare('SELECT changes() AS changes, last_insert_rowid() AS last_row_id').get();
        return d1Result(true, meta.changes, meta.last_row_id, results);
      }
      const result = query.run(...values);
      return d1Result(true, result.changes, result.lastInsertRowid);
    },
  };
  return statement;
}

/** D1-shaped wrapper over Node's built-in SQLite driver. Railway should mount a
 * persistent volume at RAILWAY_VOLUME_MOUNT_PATH (or DATA_DIR) before production use. */
export function openRailwayDatabase(path = configuredDatabasePath()) {
  const databasePath = resolve(path);
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return {
    raw: db,
    path: databasePath,
    prepare(sql) { return createStatement(db, sql); },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement => statement._execute());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch {}
        throw error;
      }
    },
    close() { db.close(); },
  };
}

export async function migrateRailwayDatabase(database) {
  await mkdir(dirname(database.path), { recursive: true });
  database.raw.exec(`CREATE TABLE IF NOT EXISTS railway_schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`);
  const applied = new Set(database.raw.prepare('SELECT name FROM railway_schema_migrations').all().map(row => row.name));
  const migrations = (await readdir(migrationsPath)).filter(name => /^\d+.*\.sql$/.test(name)).sort();
  for (const name of migrations) {
    if (applied.has(name)) continue;
    const sql = await readFile(join(migrationsPath, name), 'utf8');
    database.raw.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
    try {
      if (!database.raw.prepare('SELECT 1 FROM railway_schema_migrations WHERE name=?').get(name)) {
        database.raw.exec(sql);
        database.raw.prepare('INSERT INTO railway_schema_migrations(name, applied_at) VALUES(?, ?)').run(name, Date.now());
      }
      database.raw.exec('COMMIT');
    } catch (error) {
      try { database.raw.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }
}

function createChatFiles(env) {
  const bucket = env.CHAT_FILES_BUCKET || env.BUCKET || env.AWS_BUCKET_NAME;
  const endpoint = env.CHAT_FILES_ENDPOINT || env.BUCKET_ENDPOINT || env.AWS_ENDPOINT_URL_S3;
  const accessKeyId = env.CHAT_FILES_ACCESS_KEY_ID || env.BUCKET_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.CHAT_FILES_SECRET_ACCESS_KEY || env.BUCKET_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY;
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  const client = new S3Client({
    endpoint,
    region: env.CHAT_FILES_REGION || env.BUCKET_REGION || env.AWS_REGION || 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  return {
    async put(key, body, options = {}) {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: options.httpMetadata?.contentType,
        CacheControl: options.httpMetadata?.cacheControl,
      }));
    },
    async get(key) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return result.Body ? { body: await result.Body.transformToWebStream() } : null;
      } catch (error) {
        if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export function createChatCompletionsAI(env, fetchImpl = globalThis.fetch) {
  return {
    async run(model, options = {}) {
      const key = env.AI_API_KEY || env.OPENAI_API_KEY;
      if (!key) throw new Error('model_provider_unavailable');
      const base = (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const response = await fetchImpl(`${base}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: env.AI_MODEL || model,
          messages: options.messages,
          stream: false,
          max_tokens: options.max_tokens,
          temperature: options.temperature,
          // GLM-4.7 enables thinking by default. The tutor's short token budget
          // is intended for the visible answer, so deployments can disable it.
          ...(['enabled', 'disabled'].includes(env.AI_THINKING_TYPE)
            ? { thinking: { type: env.AI_THINKING_TYPE } } : {}),
        }),
        signal: options.signal,
      });
      if (!response.ok) throw new Error('model_provider_failed');
      const payload = await response.json();
      const content = payload?.choices?.[0]?.message?.content;
      const text = Array.isArray(content) ? content.map(item => item?.text || '').join('') : content;
      return typeof text === 'string' ? { response: text } : {};
    },
  };
}

const SCRYPT_PARAMETERS = Object.freeze({ N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });

/** Same scrypt profile as supabase/functions/_shared/kdf-handler.js. */
export function deriveLocalPasswordKey(prehash, salt) {
  return new Promise((resolvePromise, reject) => {
    scrypt(prehash, salt, 32, SCRYPT_PARAMETERS, (error, key) => {
      if (error) reject(error);
      else resolvePromise(key.toString('hex'));
    });
  });
}

/** Uses PASSWORD_PEPPER when set; otherwise keeps a generated pepper next to the
 * database on the persistent volume so existing passwords survive restarts. */
export async function loadPasswordPepper(env, dataDirectory) {
  if (env.PASSWORD_PEPPER) return env.PASSWORD_PEPPER;
  const pepperPath = join(dataDirectory, 'password-pepper');
  try {
    const stored = (await readFile(pepperPath, 'utf8')).trim();
    if (stored) return stored;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const pepper = randomBytes(32).toString('base64url');
  try {
    await writeFile(pepperPath, `${pepper}\n`, { mode: 0o600, flag: 'wx' });
    return pepper;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    return (await readFile(pepperPath, 'utf8')).trim();
  }
}

export async function createRailwayEnvironment(processEnv = process.env, { publicDirectory } = {}) {
  const env = { ...processEnv };
  const { path: databasePath } = await checkDatabasePath(env, { publicDirectory });
  await mkdir(dirname(databasePath), { recursive: true });
  env.PASSWORD_AUTH_ENABLED ||= 'true';
  if (env.PASSWORD_AUTH_ENABLED === 'true' && !env.PASSWORD_KDF_URL) {
    env.PASSWORD_PEPPER = await loadPasswordPepper(env, dirname(databasePath));
    env.PASSWORD_KDF = deriveLocalPasswordKey;
  }
  // Behind Railway's proxy the request origin comes from X-Forwarded-Host, so
  // custom domains work alongside the generated *.up.railway.app domain.
  env.TRUST_REQUEST_ORIGIN ||= 'true';
  env.APP_ORIGIN ||= env.RAILWAY_PUBLIC_DOMAIN ? new URL(env.RAILWAY_PUBLIC_DOMAIN.includes('://') ? env.RAILWAY_PUBLIC_DOMAIN : `https://${env.RAILWAY_PUBLIC_DOMAIN}`).origin : '';
  env.TELEGRAM_BOT_USERNAME ||= 'Ahabito_bot';
  env.TUTOR_ENABLED ||= (env.AI_API_KEY || env.OPENAI_API_KEY) ? 'true' : 'false';
  env.AI_MODEL ||= env.TUTOR_MODEL || 'gpt-4o-mini';
  env.TUTOR_MODEL ||= env.AI_MODEL;
  env.ACCOUNTS_DB = openRailwayDatabase(databasePath);
  env.ADAPTIVE_API = async context => {
    const { executeAdaptive } = await import('./adaptive/api.ts');
    return executeAdaptive(env.ACCOUNTS_DB.raw, context);
  };
  env.CHAT_FILES = createChatFiles(env);
  env.AI = createChatCompletionsAI(env);
  return env;
}
