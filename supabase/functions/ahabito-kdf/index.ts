import { createKdfHandler } from '../_shared/kdf-handler.js';

const handle = createKdfHandler();

Deno.serve(request => handle(request, {
  KDF_SERVICE_KEY: Deno.env.get('KDF_SERVICE_KEY'),
}));
