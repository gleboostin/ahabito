import { createWebhookHandler } from '../../bot/src/webhook.js';
// The bot opens the Mini App; account sign-in happens with a nickname/password.
const handleWebhook = createWebhookHandler();

export function onRequest({ request, env }) {
  return handleWebhook(request, env);
}
