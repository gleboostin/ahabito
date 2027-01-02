// Telegram Web embeds the Mini App; do not send X-Frame-Options: DENY.
// Inline styles are needed by the existing animations. Executable inline scripts
// and eval remain disallowed. All other app assets are bundled locally.
export const DOCUMENT_CSP = [
  "default-src 'self'",
  "script-src 'self' https://telegram.org/js/telegram-web-app.js",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' https:",
  "font-src 'self'",
  "connect-src 'self' https://telegram.org",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
].join('; ');

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Permitted-Cross-Domain-Policies': 'none',
};

export function assetSecurityHeaders() {
  return '/*\n' + Object.entries({ ...SECURITY_HEADERS, 'Content-Security-Policy': DOCUMENT_CSP })
    .map(([name, value]) => `  ${name}: ${value}\n`).join('');
}
