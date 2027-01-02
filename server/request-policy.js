import { HttpError } from './http.js';

// Admission policy lives here; handlers still enforce resource ownership and
// recheck authorization in their database writes. Never log matched URL values.
const routes = [
  ['guides', /^\/api\/content\/guides$/, ['GET'], 'public', 0],
  ['session', /^\/api\/auth\/session$/, ['GET'], 'public', 0],
  ['username-available', /^\/api\/auth\/username\/available$/, ['GET'], 'public', 0],
  ['register', /^\/api\/auth\/username\/register$/, ['POST'], 'public', 1024 * 1024],
  ['login', /^\/api\/auth\/username\/login$/, ['POST'], 'public', 20000],
  ['logout', /^\/api\/auth\/logout$/, ['POST'], 'optional', 20000],
  ['progress', /^\/api\/account\/progress$/, ['GET', 'PUT'], 'account', 1024 * 1024],
  ['adaptive-courses', /^\/api\/adaptive\/courses$/, ['GET', 'PUT'], 'account', 4096],
  ['adaptive-diagnostic', /^\/api\/adaptive\/diagnostic$/, ['GET'], 'account', 0],
  ['adaptive-diagnostic-answer', /^\/api\/adaptive\/diagnostic\/answer$/, ['POST'], 'account', 4096],
  ['adaptive-daily-plan', /^\/api\/adaptive\/daily-plan$/, ['GET'], 'account', 0],
  ['adaptive-next-task', /^\/api\/adaptive\/next-task$/, ['GET'], 'account', 0],
  ['adaptive-submit', /^\/api\/adaptive\/submit$/, ['POST'], 'account', 4096],
  ['adaptive-progress-map', /^\/api\/adaptive\/progress-map$/, ['GET'], 'account', 0],
  ['adaptive-learning-catalog', /^\/api\/adaptive\/learning\/catalog$/, ['GET'], 'account', 0],
  ['adaptive-learning-track', /^\/api\/adaptive\/learning\/track$/, ['GET'], 'account', 0],
  ['adaptive-learning-weaknesses', /^\/api\/adaptive\/learning\/weaknesses$/, ['GET'], 'account', 0],
  ['adaptive-learning-materials', /^\/api\/adaptive\/learning\/materials$/, ['GET'], 'account', 0],
  ['adaptive-learning-synergy', /^\/api\/adaptive\/learning\/synergy$/, ['GET'], 'account', 0],
  ['adaptive-learning-selection', /^\/api\/adaptive\/learning\/selection$/, ['GET', 'PUT'], 'account', 4096],
  ['adaptive-learning-next', /^\/api\/adaptive\/learning\/next$/, ['GET'], 'account', 0],
  ['adaptive-learning-progress', /^\/api\/adaptive\/learning\/progress$/, ['GET'], 'account', 0],
  ['adaptive-learning-daily', /^\/api\/adaptive\/learning\/daily$/, ['GET'], 'account', 0],
  ['adaptive-learning-attempt', /^\/api\/adaptive\/learning\/attempt$/, ['POST'], 'account', 8192],
  ['adaptive-classroom-list', /^\/api\/adaptive\/classroom\/classes$/, ['GET','POST'], 'account', 4096],
  ['adaptive-classroom-teacher', /^\/api\/adaptive\/classroom\/teacher$/, ['POST'], 'account', 4096],
  ['adaptive-classroom-join', /^\/api\/adaptive\/classroom\/join$/, ['POST'], 'account', 4096],
  ['adaptive-classroom-invite', /^\/api\/adaptive\/classroom\/invite$/, ['POST'], 'account', 4096],
  ['adaptive-classroom-members', /^\/api\/adaptive\/classroom\/members$/, ['GET','POST'], 'account', 4096],
  ['adaptive-classroom-materials', /^\/api\/adaptive\/classroom\/materials$/, ['GET'], 'account', 0],
  ['adaptive-classroom-assignments', /^\/api\/adaptive\/classroom\/assignments$/, ['GET','POST','PUT'], 'account', 12000],
  ['adaptive-classroom-assignment', /^\/api\/adaptive\/classroom\/assignment$/, ['GET'], 'account', 0],
  ['adaptive-classroom-attempt', /^\/api\/adaptive\/classroom\/attempt$/, ['POST'], 'account', 8192],
  ['adaptive-classroom-report', /^\/api\/adaptive\/classroom\/report$/, ['GET'], 'account', 0],
  ['chat-contacts', /^\/api\/chat\/contacts$/, ['GET'], 'account', 0],
  ['chat-settings', /^\/api\/chat\/settings$/, ['PATCH'], 'account', 4096],
  ['chat-messages', /^\/api\/chat\/messages$/, ['GET', 'POST'], 'account', 8192],
  ['chat-attachment-upload', /^\/api\/chat\/attachments$/, ['POST'], 'account', 8 * 1024 * 1024 + 65536],
  ['chat-attachment', /^\/api\/chat\/attachments\/[A-Za-z0-9_-]{16,64}\/?$/, ['GET'], 'account', 0],
  ['chat-message', /^\/api\/chat\/messages\/\d{1,15}\/?$/, ['PATCH', 'DELETE'], 'account', 4096],
  ['chat-search', /^\/api\/chat\/search$/, ['GET'], 'account', 0],
  ['chat-typing', /^\/api\/chat\/typing$/, ['POST'], 'account', 4096],
  ['chat-preferences', /^\/api\/chat\/preferences\/[A-Za-z0-9_-]{8,150}\/?$/, ['PUT'], 'account', 4096],
  ['chat-reactions', /^\/api\/chat\/reactions\/\d{1,15}\/?$/, ['PUT', 'DELETE'], 'account', 4096],
  ['chat-block', /^\/api\/chat\/blocks\/[^/]{1,150}\/?$/, ['POST', 'DELETE'], 'account', 4096],
  ['rating', /^\/api\/rating$/, ['GET'], 'account', 0],
  ['reports', /^\/api\/reports$/, ['POST'], 'account', 4096],
  ['public-student', /^\/api\/students\/[A-Za-z0-9_-]{1,150}\/public\/?$/, ['GET'], 'account', 0],
  ['credentials', /^\/api\/account\/credentials$/, ['POST'], 'account', 20000],
  ['tutor', /^\/api\/tutor\/message$/, ['POST'], 'account', 60000],
  ['admin-overview', /^\/api\/admin\/overview\/?$/, ['GET'], 'admin', 0],
  ['admin-summary-rebuild', /^\/api\/admin\/progress-summaries\/rebuild\/?$/, ['POST'], 'admin', 20000],
  ['admin-users', /^\/api\/admin\/users\/?$/, ['GET'], 'admin', 0],
  ['admin-audit', /^\/api\/admin\/audit\/?$/, ['GET'], 'admin', 0],
  ['admin-lessons', /^\/api\/admin\/lessons\/?$/, ['GET'], 'admin', 0],
  ['admin-reports', /^\/api\/admin\/reports\/?$/, ['GET'], 'admin', 0],
  ['admin-report', /^\/api\/admin\/reports\/\d{1,15}\/?$/, ['POST'], 'admin', 4096],
  ['admin-user', /^\/api\/admin\/users\/[^/]{1,150}\/?$/, ['GET', 'PATCH'], 'admin', 20000],
  ['admin-profile', /^\/api\/admin\/users\/[^/]{1,150}\/profile\/?$/, ['PATCH'], 'admin', 20000],
  ['admin-user-action', /^\/api\/admin\/users\/[^/]{1,150}\/(?:revoke-sessions|reset-password|delete)\/?$/, ['POST'], 'admin', 20000],
  ['admin-lesson', /^\/api\/admin\/lessons\/[^/]{1,150}\/?$/, ['GET', 'PUT'], 'admin', 220000],
];
const retired = /^\/api\/auth\/(?:(?:register|login|verify-email|resend-verification|forgot-password|reset-password)$|(?:google|telegram)(?:\/|$))/;

export function requestPolicy(pathname) {
  if (retired.test(pathname)) throw new HttpError(410, 'provider_unavailable', 'Используйте вход по никнейму и паролю.');
  const match = routes.find(([, pattern]) => pattern.test(pathname));
  if (!match) throw new HttpError(404, 'not_found');
  const [id, , methods, access, maxBodyBytes] = match;
  return { id, methods, access, maxBodyBytes };
}

export function authorizeRequest(policy, user) {
  if (['account', 'admin'].includes(policy.access) && !user) throw new HttpError(401, 'authentication_required', 'Войдите в аккаунт.');
  if (policy.access === 'admin' && (user.role !== 'admin' || user.status !== 'active')) throw new HttpError(403, 'admin_required', 'Требуются права администратора.');
}
