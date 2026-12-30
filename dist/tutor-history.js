// Saved tutor chats, kept in this browser per account. Only completed
// exchanges are stored; pending or failed questions stay in memory.
const VERSION = 1;
const MAX_CHATS = 30;
const MAX_MESSAGES = 40;
const MAX_CONTENT = 16000;
const keyFor = ownerId => `ahabito.tutor.chats.v${VERSION}.${String(ownerId)}`;

function storageOf(host) {
  try { return host?.localStorage ?? null; } catch { return null; }
}

function clean(chat) {
  if (!chat || typeof chat !== 'object' || typeof chat.id !== 'string' || !/^[A-Za-z0-9_-]{6,40}$/.test(chat.id)) return null;
  const messages = (Array.isArray(chat.messages) ? chat.messages : [])
    .filter(message => (message?.role === 'user' || message?.role === 'assistant') && typeof message.content === 'string' && message.content.trim())
    .slice(-MAX_MESSAGES)
    .map(message => ({
      role: message.role,
      content: message.content.slice(0, MAX_CONTENT),
      lessonIds: Array.isArray(message.lessonIds) ? message.lessonIds.filter(id => typeof id === 'string').slice(0, 1) : [],
    }));
  if (!messages.some(message => message.role === 'assistant')) return null;
  return {
    id: chat.id,
    title: String(chat.title || '').trim().slice(0, 80) || 'Без названия',
    updatedAt: Number.isFinite(chat.updatedAt) ? chat.updatedAt : 0,
    activeLessonId: typeof chat.activeLessonId === 'string' ? chat.activeLessonId : null,
    messages,
  };
}

/** Newest first. Unknown or corrupted entries are dropped. */
export function loadChats(ownerId, host = globalThis) {
  if (!ownerId || ownerId === 'guest') return [];
  const storage = storageOf(host);
  try {
    const parsed = JSON.parse(storage?.getItem(keyFor(ownerId)) || '[]');
    return (Array.isArray(parsed) ? parsed : []).map(clean).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  } catch { return []; }
}

function write(ownerId, chats, host) {
  try { storageOf(host)?.setItem(keyFor(ownerId), JSON.stringify(chats.slice(0, MAX_CHATS))); return true; } catch { return false; }
}

export function chatTitle(messages = []) {
  const first = messages.find(message => message.role === 'user')?.content || '';
  const line = first.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line || 'Новый чат';
}

/** Saves the conversation's completed exchange; returns the saved summary or null. */
export function saveChat(ownerId, conversation, host = globalThis, now = Date.now()) {
  if (!ownerId || ownerId === 'guest' || !conversation?.chatId) return null;
  const sent = (conversation.messages || []).filter(message => message.status === 'sent');
  const chat = clean({
    id: conversation.chatId,
    title: conversation.title || chatTitle(sent),
    updatedAt: now,
    activeLessonId: conversation.activeLessonId,
    messages: sent,
  });
  if (!chat) return null;
  const chats = loadChats(ownerId, host).filter(item => item.id !== chat.id);
  write(ownerId, [chat, ...chats], host);
  return chat;
}

export function deleteChat(ownerId, chatId, host = globalThis) {
  if (!ownerId || ownerId === 'guest') return [];
  const chats = loadChats(ownerId, host).filter(item => item.id !== chatId);
  write(ownerId, chats, host);
  return chats;
}

export function newChatId() {
  const bytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(9));
  if (bytes) return Array.from(bytes, byte => byte.toString(36).padStart(2, '0')).join('').slice(0, 14);
  return Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);
}
