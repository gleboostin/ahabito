// Messenger attachments on disk, for `npm run dev` only. Production without an
// S3 bucket keeps answering "file sending is unavailable" instead, so a
// container never collects user files it would lose on the next deploy.
//
// Who may read a file and which file types are accepted is decided before the
// store is touched (server/social.js: membership, peer checks, magic-byte
// sniffing, size limits). This store only keeps bytes under the random object
// key the server generates, and refuses any other key.
import { createReadStream } from 'node:fs';
import { chmod, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';

// The server's keys: "chat/" + randomToken(24), base64url.
const OBJECT_KEY = /^chat\/[A-Za-z0-9_-]{16,64}$/;
export const MAX_LOCAL_FILE_BYTES = 8 * 1024 * 1024;

export function createLocalChatFiles(directory) {
  const root = resolve(directory);
  let ready = null;
  const prepare = () => (ready ||= mkdir(root, { recursive: true, mode: 0o700 }).then(() => chmod(root, 0o700)));
  const pathFor = key => {
    if (typeof key !== 'string' || !OBJECT_KEY.test(key)) throw Object.assign(new Error('invalid_object_key'), { code: 'invalid_object_key' });
    const path = join(root, key.slice('chat/'.length));
    if (!path.startsWith(root + sep)) throw Object.assign(new Error('invalid_object_key'), { code: 'invalid_object_key' });
    return path;
  };
  return {
    local: true,
    directory: root,
    async put(key, body) {
      const path = pathFor(key);
      const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer());
      if (bytes.length < 1 || bytes.length > MAX_LOCAL_FILE_BYTES) throw new Error('invalid_file_size');
      await prepare();
      // wx: a key is written once; readable by this user only.
      await writeFile(path, bytes, { mode: 0o600, flag: 'wx' });
    },
    async get(key) {
      const path = pathFor(key);
      try {
        const info = await stat(path);
        if (!info.isFile()) return null;
      } catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw error;
      }
      return { body: Readable.toWeb(createReadStream(path)) };
    },
    async delete(key) {
      await rm(pathFor(key), { force: true });
    },
  };
}

/** Local storage applies only to the dev server, and only when no bucket is configured. */
export function localChatFilesFor(env, directory) {
  if (env.CHAT_FILES || env.NODE_ENV === 'production' || env.CHAT_FILES_LOCAL === 'false') return null;
  return createLocalChatFiles(env.CHAT_FILES_DIR || directory);
}
