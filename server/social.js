import { HttpError, json, readBytes } from './http.js';
import { rateLimit } from './auth.js';
import { randomToken } from './crypto.js';
import { SECURITY_HEADERS } from './security-headers.js';
import { drainChatAttachmentCleanup, queueChatAttachmentCleanup } from './chat-files.js';
import { SUMMARY_VERSION } from './progress-summary.js';
import { inspectMessage, warningMessage } from './message-safety.js';

const fail = (status, code, message = code) => { throw new HttpError(status, code, message); };
const validId = value => typeof value === 'string' && value.length >= 8 && value.length <= 150 && /^[A-Za-z0-9_-]+$/.test(value);
const activeSessionSql = `EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
  WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND u.status='active')`;
export const CHAT_PRIVACY = ['classmates', 'everyone', 'nobody'];
/** Whether two accounts share a class: both active members, or one is the
 * approved teacher of a class the other is an active member of. */
export const relatedSql = (a, b) => `(EXISTS(SELECT 1 FROM classroom_members x JOIN classroom_members y ON y.classroom_id=x.classroom_id
    WHERE x.user_id=${a} AND y.user_id=${b} AND x.status='active' AND y.status='active')
  OR EXISTS(SELECT 1 FROM classrooms c JOIN classroom_members m ON m.classroom_id=c.id AND m.status='active'
    JOIN classroom_teachers t ON t.user_id=c.teacher_id
    WHERE (c.teacher_id=${a} AND m.user_id=${b}) OR (c.teacher_id=${b} AND m.user_id=${a})))`;
/** Whether `recipient` (a users alias) accepts messages from `sender` (a users alias). */
export const acceptsSql = (recipient, sender) => `(CASE ${recipient}.chat_privacy WHEN 'everyone' THEN 1
  WHEN 'classmates' THEN ${relatedSql(`${recipient}.id`, `${sender}.id`)} ELSE 0 END)`;
const listedSql = (person, viewer) => `(${person}.chat_privacy='everyone' OR (${person}.chat_privacy='classmates' AND ${relatedSql(`${person}.id`, `${viewer}.id`)}))`;
/** A message checked before storing: refused outright, or held until the sender confirms. */
function screenMessage(text, confirmed) {
  if (!text) return;
  const { blocked, warnings } = inspectMessage(text);
  if (blocked) throw Object.assign(new HttpError(422, 'chat_message_blocked', blocked.message), { details: { reason: blocked.code } });
  if (warnings.length && confirmed !== true) throw Object.assign(new HttpError(422, 'chat_message_warning', warningMessage(warnings)), { details: { warnings } });
}
/** Anti-flood for a message to `peer`: few new conversations a day, no copy-paste mailing. */
async function floodGuard(env, db, user, peer, text, now) {
  if (text.length >= 12) {
    const copies = await db.prepare(`SELECT COUNT(DISTINCT recipient_id) AS recipients FROM chat_messages
      WHERE sender_id=? AND recipient_id<>? AND body=? AND created_at>? AND deleted_at IS NULL`)
      .bind(user.id, peer.id, text, now - 86_400_000).first();
    if (Number(copies?.recipients) >= 3) fail(429, 'chat_broadcast_blocked', 'Одинаковое сообщение нельзя рассылать многим ученикам. Напиши каждому своими словами.');
  }
  if (!peer.has_thread) {
    await rateLimit(env, `chat-new-peer-hour:${user.id}`, 5, 3_600_000, now);
    await rateLimit(env, `chat-new-peer-day:${user.id}`, 10, 86_400_000, now);
  }
}

async function verifyPeer(db, user, peerId, now, { forSending = false } = {}) {
  if (!validId(peerId) || peerId === user.id) fail(404, 'chat_user_not_found', 'Ученик не найден.');
  const row = await db.prepare(`SELECT peer.id, peer.username, peer.chat_discoverable,peer.last_seen_at,
      ${acceptsSql('peer','me')} AS accepts, ${listedSql('peer','me')} AS listed,
      COALESCE((SELECT p.pinned FROM chat_preferences p WHERE p.user_id=me.id AND p.peer_id=peer.id),0) AS pinned,
      COALESCE((SELECT p.archived FROM chat_preferences p WHERE p.user_id=me.id AND p.peer_id=peer.id),0) AS archived,
      COALESCE((SELECT p.muted FROM chat_preferences p WHERE p.user_id=me.id AND p.peer_id=peer.id),0) AS muted,
      EXISTS(SELECT 1 FROM chat_messages m WHERE
        (m.sender_id=? AND m.recipient_id=peer.id) OR (m.sender_id=peer.id AND m.recipient_id=?)) AS has_thread,
      EXISTS(SELECT 1 FROM chat_blocks b WHERE
        (b.blocker_id=? AND b.blocked_id=peer.id) OR (b.blocker_id=peer.id AND b.blocked_id=?)) AS blocked
    FROM users me JOIN users peer ON peer.id=?
    WHERE me.id=? AND me.role='student' AND me.status='active'
      AND peer.role='student' AND peer.status='active'
      AND ${activeSessionSql}`)
    .bind(user.id, user.id, user.id, user.id, peerId, user.id, user.token_hash || '', user.id, now).first();
  if (!row || row.blocked || (!row.listed && !row.has_thread) || (forSending && !row.accepts)) {
    fail(404, 'chat_user_not_found', 'Этот ученик сейчас недоступен для переписки.');
  }
  return row;
}

function messageDto(row, viewerId, reactions=[]) {
  const mine=row.sender_id===viewerId;
  return { id:Number(row.id),senderId:row.sender_id,recipientId:row.recipient_id,
    text:row.deleted_at?'Сообщение удалено':row.attachment_id&&row.body==='Вложение'?'':row.body,createdAt:Number(row.created_at),mine,
    status:mine?(row.read_at?'read':row.delivered_at?'delivered':'sent'):null,
    editedAt:row.edited_at?Number(row.edited_at):null,deleted:!!row.deleted_at,
    replyToId:row.reply_to_id?Number(row.reply_to_id):null,replyToText:row.reply_to_text||'',reactions,
    attachment:!row.deleted_at&&row.attachment_id&&row.file_name?{id:row.attachment_id,name:row.file_name,
      mediaType:row.media_type,sizeBytes:Number(row.size_bytes),url:`/api/chat/attachments/${encodeURIComponent(row.attachment_id)}`} : null };
}

const MAX_CHAT_FILE_BYTES=8*1024*1024;
const UPLOAD_BODY_LIMIT=MAX_CHAT_FILE_BYTES+65536;
const ALLOWED_FILE_TYPES=new Set(['image/jpeg','image/png','image/gif','image/webp','application/pdf']);

function dimensions(bytes,type){
  if(type==='image/png'&&bytes.length>=24)return [new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(16),new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(20)];
  if(type==='image/gif'&&bytes.length>=10)return [bytes[6]|bytes[7]<<8,bytes[8]|bytes[9]<<8];
  if(type==='image/webp'&&bytes.length>=30){
    const ascii=(a,b)=>String.fromCharCode(...bytes.slice(a,b));
    if(ascii(12,16)==='VP8X')return [1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16),1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16)];
    if(ascii(12,16)==='VP8 '&&bytes[23]===0x9d&&bytes[24]===0x01&&bytes[25]===0x2a)return [(bytes[26]|bytes[27]<<8)&0x3fff,(bytes[28]|bytes[29]<<8)&0x3fff];
    if(ascii(12,16)==='VP8L'&&bytes[20]===0x2f)return [1+bytes[21]+((bytes[22]&0x3f)<<8),1+(bytes[22]>>6)+(bytes[23]<<2)+((bytes[24]&0x0f)<<10)];
    return null;
  }
  if(type==='image/jpeg'&&bytes.length>=4){
    let offset=2;
    while(offset+4<bytes.length){
      if(bytes[offset++]!==0xff)continue;
      let marker=bytes[offset++];while(marker===0xff)marker=bytes[offset++];
      if(marker===0xd8||marker===0xd9||(marker>=0xd0&&marker<=0xd7)||marker===0x01)continue;
      const length=(bytes[offset]<<8)|bytes[offset+1];if(length<2||offset+length>bytes.length)return null;
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))return [(bytes[offset+5]<<8)|bytes[offset+6],(bytes[offset+3]<<8)|bytes[offset+4]];
      offset+=length;
    }
  }
  return type==='application/pdf'?[]:null;
}

function sniffFile(bytes,name){
  const ext=name.toLocaleLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1]||'';
  let type='';
  if(bytes.length>=8&&bytes[0]===0x89&&String.fromCharCode(...bytes.slice(1,4))==='PNG'&&bytes[4]===0x0d&&bytes[5]===0x0a&&bytes[6]===0x1a&&bytes[7]===0x0a)type='image/png';
  else if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)type='image/jpeg';
  else if(bytes.length>=6&&['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.slice(0,6))))type='image/gif';
  else if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')type='image/webp';
  else if(bytes.length>=5&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-')type='application/pdf';
  const extensions={ 'image/png':['png'],'image/jpeg':['jpg','jpeg'],'image/gif':['gif'],'image/webp':['webp'],'application/pdf':['pdf'] };
  if(!ALLOWED_FILE_TYPES.has(type)||!extensions[type].includes(ext))fail(415,'unsupported_chat_file','Прикрепи изображение PNG, JPG, GIF, WebP или PDF.');
  const size=dimensions(bytes,type);
  if(size===null)fail(415,'invalid_chat_image','Не удалось безопасно прочитать изображение. Выбери другой файл.');
  if(size.length&&(size.some(value=>!Number.isSafeInteger(value)||value<1||value>10000)||size[0]*size[1]>16_000_000))fail(413,'image_too_large','Уменьши разрешение изображения и попробуй ещё раз.');
  return type;
}

function safeFileName(value){
  if(typeof value!=='string')fail(400,'invalid_chat_file','Не удалось прочитать имя файла.');
  const name=value.normalize('NFC').replaceAll('\\','/').split('/').at(-1).replace(/[\u0000-\u001f\u007f]/gu,'').trim();
  if(!name||Array.from(name).length>120||name==='.'||name==='..')fail(400,'invalid_chat_file','Имя файла должно быть короче 120 символов.');
  return name;
}

function contentDisposition(name,inline){
  const fallback=name.replace(/[^\x20-\x7e]/g,'_').replace(/["\\]/g,'_').slice(0,120)||'file';
  const encoded=encodeURIComponent(name).replace(/[!'()*]/g,char=>`%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline?'inline':'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

async function parseAttachmentForm(request,timeoutMs){
  if(!/^multipart\/form-data\s*;/i.test(request.headers.get('content-type')||''))fail(415,'multipart_required','Выбери файл и отправь сообщение ещё раз.');
  const bytes=await readBytes(request,UPLOAD_BODY_LIMIT,{timeoutMs});
  let form;
  try{form=await new Request(request.url,{method:'POST',headers:request.headers,body:bytes}).formData();}
  catch{fail(400,'invalid_chat_file','Не удалось прочитать файл. Попробуй прикрепить его ещё раз.');}
  const entries=[...form.entries()];
  const confirmField=form.getAll('confirmed');
  if(entries.some(([key])=>!['recipientId','text','replyToId','file','confirmed'].includes(key))||entries.length!==4+confirmField.length||confirmField.length>1)fail(400,'invalid_chat_file','Не удалось прочитать сообщение и файл.');
  const single=key=>{const values=form.getAll(key);if(values.length!==1)return null;return values[0];};
  const recipientId=single('recipientId'),text=single('text'),replyRaw=single('replyToId'),file=single('file');
  if(typeof recipientId!=='string'||typeof text!=='string'||typeof replyRaw!=='string'||!file||typeof file.arrayBuffer!=='function')fail(400,'invalid_chat_file','Заполни сообщение и выбери файл.');
  if(file.size<1||file.size>MAX_CHAT_FILE_BYTES)fail(413,'chat_file_too_large','Файл должен быть не больше 8 МБ.');
  const name=safeFileName(file.name),content=new Uint8Array(await file.arrayBuffer());
  if(content.length!==file.size||content.length>MAX_CHAT_FILE_BYTES)fail(413,'chat_file_too_large','Файл должен быть не больше 8 МБ.');
  const mediaType=sniffFile(content,name),message=text.trim();
  if(message.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(message))fail(400,'invalid_chat_message','Сообщение должно содержать до 2000 символов.');
  const replyToId=replyRaw===''?null:Number(replyRaw);
  if(replyToId!==null&&(!Number.isSafeInteger(replyToId)||replyToId<1))fail(400,'invalid_reply','Не удалось открыть исходное сообщение.');
  return {recipientId,text:message,replyToId,file:{name,content,mediaType},confirmed:confirmField[0]==='true'};
}

async function contacts(request, env, { user, now, url }) {
  const db = env.ACCOUNTS_DB;
  await rateLimit(env, `chat-contacts:${user.id}`, 90, 60_000, now);
  const query=(url.searchParams.get('q')||'').trim();
  if(query.length>60)fail(400,'invalid_search','Сократи поисковый запрос.');
  const archived=url.searchParams.get('archived')==='true';
  const pattern=query?`%${query.replaceAll('!','!!').replaceAll('%','!%').replaceAll('_','!_')}%`:'';
  const result = await db.prepare(`SELECT u.id,u.username,u.chat_discoverable,u.last_seen_at,${acceptsSql('u','me')} AS accepts,
      (SELECT m.body FROM chat_messages m WHERE
        (m.sender_id=? AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=?)
        ORDER BY m.id DESC LIMIT 1) AS last_message,
      (SELECT m.created_at FROM chat_messages m WHERE
        (m.sender_id=? AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=?)
        ORDER BY m.id DESC LIMIT 1) AS last_message_at,
      (SELECT m.sender_id FROM chat_messages m WHERE
        (m.sender_id=? AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=?)
        ORDER BY m.id DESC LIMIT 1) AS last_sender_id,
      (SELECT COUNT(*) FROM chat_messages m WHERE m.sender_id=u.id AND m.recipient_id=? AND m.read_at IS NULL AND m.deleted_at IS NULL) AS unread_count,
      COALESCE(p.pinned,0) AS pinned,COALESCE(p.archived,0) AS archived,COALESCE(p.muted,0) AS muted
    FROM users u JOIN users me ON me.id=? LEFT JOIN chat_preferences p ON p.user_id=? AND p.peer_id=u.id
    WHERE u.role='student' AND u.status='active' AND u.username IS NOT NULL AND u.id<>?
      AND (${listedSql('u','me')} OR EXISTS(SELECT 1 FROM chat_messages m WHERE
        (m.sender_id=? AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=?)))
      AND NOT EXISTS(SELECT 1 FROM chat_blocks b WHERE
        (b.blocker_id=? AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=?))
      AND COALESCE(p.archived,0)=? AND (?=0 OR EXISTS(SELECT 1 FROM chat_messages m WHERE
        (m.sender_id=? AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=?)))
      AND (?='' OR u.username LIKE ? ESCAPE '!')
    ORDER BY COALESCE(p.pinned,0) DESC,CASE WHEN last_message_at IS NULL THEN 1 ELSE 0 END,
      last_message_at DESC,u.last_seen_at DESC,u.username COLLATE NOCASE ASC LIMIT 100`)
    .bind(user.id,user.id,user.id,user.id,user.id,user.id,user.id,user.id,user.id,user.id,user.id,user.id,
      user.id,user.id,archived?1:0,archived?1:0,user.id,user.id,query,pattern).all();
  const blocked = await db.prepare(`SELECT u.id,u.username,b.created_at
    FROM chat_blocks b JOIN users u ON u.id=b.blocked_id
    WHERE b.blocker_id=? AND u.status='active' AND u.username IS NOT NULL
    ORDER BY b.created_at DESC LIMIT 100`).bind(user.id).all();
  const identity = await db.prepare(`SELECT chat_discoverable,chat_privacy FROM users WHERE id=? AND status='active' AND ${activeSessionSql}`)
    .bind(user.id,user.token_hash || '',user.id,now).first();
  return json({ discoverable: !!identity?.chat_discoverable, privacy: identity?.chat_privacy || 'classmates',
    contacts: result.results.map(row => ({ id:row.id, username:row.username, canMessage:!!row.accepts,
      lastMessage:typeof row.last_message==='string' ? row.last_message : '',
      lastMessageAt:Number.isSafeInteger(row.last_message_at) ? row.last_message_at : null,
      lastMessageMine:row.last_sender_id===user.id,unread:Number(row.unread_count)||0,
      pinned:!!row.pinned,archived:!!row.archived,muted:!!row.muted,
      online:Number(row.last_seen_at)>now-360_000 })),
    blocked:blocked.results.map(row=>({id:row.id,username:row.username,blockedAt:Number(row.created_at)})) });
}

async function updateSettings(env, { user, body, now }) {
  // `discoverable` is the older on/off switch: on means everyone, off means classmates.
  const privacy = body.privacy !== undefined ? body.privacy : typeof body.discoverable === 'boolean' ? (body.discoverable ? 'everyone' : 'classmates') : null;
  if (!CHAT_PRIVACY.includes(privacy)) fail(400, 'invalid_chat_setting', 'Выбери, кто может писать тебе.');
  await rateLimit(env, `chat-settings:${user.id}`, 20, 60_000, now);
  const row = await env.ACCOUNTS_DB.prepare(`UPDATE users SET chat_privacy=?,chat_discoverable=? WHERE id=? AND role='student' AND status='active'
    AND ${activeSessionSql} RETURNING chat_discoverable,chat_privacy`)
    .bind(privacy,privacy==='everyone'?1:0,user.id,user.token_hash || '',user.id,now).first();
  if (!row) fail(401, 'authentication_required', 'Войди в аккаунт, чтобы изменить настройки чата.');
  return json({discoverable:!!row.chat_discoverable,privacy:row.chat_privacy});
}

async function thread(request, env, { user, body, now, url }) {
  const db=env.ACCOUNTS_DB;
  if (request.method==='GET') {
    const peerId=url.searchParams.get('with') || '';
    const peer=await verifyPeer(db,user,peerId,now);
    await rateLimit(env, `chat-read:${user.id}`, 120, 60_000, now);
    // Opening/refreshing a visible thread is the read receipt. Mark before
    // loading the page so both participants see the same durable status.
    await db.prepare(`UPDATE chat_messages SET delivered_at=COALESCE(delivered_at,?),read_at=?
      WHERE sender_id=? AND recipient_id=? AND read_at IS NULL`).bind(now,now,peer.id,user.id).run();
    await db.prepare('DELETE FROM chat_typing WHERE updated_at<?').bind(now-20_000).run();
    const afterRaw=url.searchParams.get('after'), beforeRaw=url.searchParams.get('before');
    let rows;
    if (afterRaw !== null && beforeRaw !== null) fail(400,'invalid_cursor','Обнови переписку и попробуй снова.');
    if (beforeRaw !== null) {
      if (!/^\d{1,15}$/.test(beforeRaw) || Number(beforeRaw)>Number.MAX_SAFE_INTEGER) fail(400,'invalid_cursor','Обнови переписку и попробуй снова.');
      rows=await db.prepare(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.created_at,m.delivered_at,m.read_at,m.edited_at,m.deleted_at,m.reply_to_id,m.attachment_id,
          a.file_name,a.media_type,a.size_bytes,
          CASE WHEN r.deleted_at IS NOT NULL THEN 'Сообщение удалено' ELSE substr(r.body,1,140) END AS reply_to_text
        FROM chat_messages m LEFT JOIN chat_messages r ON r.id=m.reply_to_id LEFT JOIN chat_attachments a ON a.message_id=m.id
        WHERE ((m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)) AND m.id<?
        ORDER BY m.id DESC LIMIT 50`).bind(user.id,peer.id,peer.id,user.id,Number(beforeRaw)).all();
      rows.results.reverse();
    } else if (afterRaw !== null) {
      if (!/^\d{1,15}$/.test(afterRaw) || Number(afterRaw)>Number.MAX_SAFE_INTEGER) fail(400,'invalid_cursor','Обнови переписку и попробуй снова.');
      rows=await db.prepare(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.created_at,m.delivered_at,m.read_at,m.edited_at,m.deleted_at,m.reply_to_id,m.attachment_id,
          a.file_name,a.media_type,a.size_bytes,
          CASE WHEN r.deleted_at IS NOT NULL THEN 'Сообщение удалено' ELSE substr(r.body,1,140) END AS reply_to_text
        FROM chat_messages m LEFT JOIN chat_messages r ON r.id=m.reply_to_id LEFT JOIN chat_attachments a ON a.message_id=m.id
        WHERE ((m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)) AND m.id>?
        ORDER BY m.id ASC LIMIT 50`).bind(user.id,peer.id,peer.id,user.id,Number(afterRaw)).all();
    } else {
      rows=await db.prepare(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.created_at,m.delivered_at,m.read_at,m.edited_at,m.deleted_at,m.reply_to_id,m.attachment_id,
          a.file_name,a.media_type,a.size_bytes,
          CASE WHEN r.deleted_at IS NOT NULL THEN 'Сообщение удалено' ELSE substr(r.body,1,140) END AS reply_to_text
        FROM chat_messages m LEFT JOIN chat_messages r ON r.id=m.reply_to_id LEFT JOIN chat_attachments a ON a.message_id=m.id
        WHERE ((m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?))
        ORDER BY m.id DESC LIMIT 50`).bind(user.id,peer.id,peer.id,user.id).all();
      rows.results.reverse();
    }
    const ids=rows.results.map(row=>Number(row.id)).filter(Number.isSafeInteger),reactionMap=new Map();
    if(ids.length){
      const placeholders=ids.map(()=>'?').join(',');
      const found=await db.prepare(`SELECT message_id,emoji,COUNT(*) AS count,MAX(CASE WHEN user_id=? THEN 1 ELSE 0 END) AS mine
        FROM chat_reactions WHERE message_id IN (${placeholders}) GROUP BY message_id,emoji`).bind(user.id,...ids).all();
      for(const row of found.results){const id=Number(row.message_id);if(!reactionMap.has(id))reactionMap.set(id,[]);reactionMap.get(id).push({emoji:row.emoji,count:Number(row.count),mine:!!row.mine});}
    }
    const typing=await db.prepare('SELECT 1 AS active FROM chat_typing WHERE sender_id=? AND recipient_id=? AND updated_at>? LIMIT 1')
      .bind(peer.id,user.id,now-10_000).first();
    const statuses=await db.prepare(`SELECT id,delivered_at,read_at FROM chat_messages WHERE sender_id=? AND recipient_id=?
      ORDER BY id DESC LIMIT 50`).bind(user.id,peer.id).all();
    return json({peer:{id:peer.id,username:peer.username,canMessage:!!peer.accepts,
      online:Number(peer.last_seen_at)>now-360_000,typing:!!typing,pinned:!!peer.pinned,archived:!!peer.archived,muted:!!peer.muted},
      messages:rows.results.map(row=>messageDto(row,user.id,reactionMap.get(Number(row.id))||[])),
      messageStatuses:statuses.results.map(row=>({id:Number(row.id),status:row.read_at?'read':row.delivered_at?'delivered':'sent'})),
      hasMore:afterRaw===null&&rows.results.length===50});
  }
  const peerId=body.recipientId;
  const text=typeof body.text==='string' ? body.text.trim() : '';
  if (!text || text.length>2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) {
    fail(400,'invalid_chat_message','Сообщение должно содержать до 2000 символов.');
  }
  const clientId=body.clientId===undefined||body.clientId===null?null:body.clientId;
  if(clientId!==null&&(typeof clientId!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(clientId)))fail(400,'invalid_chat_message','Обнови страницу и отправь сообщение ещё раз.');
  const peer=await verifyPeer(db,user,peerId,now,{forSending:true});
  screenMessage(text,body.confirmed);
  // The same send repeated (a double tap, a retried request, a second tab)
  // returns the stored message and does not count against the limits again.
  const stored=async()=>clientId===null?null:db.prepare(`SELECT id,sender_id,recipient_id,body,created_at,delivered_at,read_at,edited_at,deleted_at,reply_to_id
    FROM chat_messages WHERE sender_id=? AND client_id=?`).bind(user.id,clientId).first();
  const repeated=await stored();
  if(repeated){
    if(repeated.recipient_id!==peer.id)fail(409,'chat_message_conflict','Обнови страницу и отправь сообщение ещё раз.');
    return json({message:messageDto(repeated,user.id)});
  }
  const replyToId=body.replyToId===undefined||body.replyToId===null?null:body.replyToId;
  if(replyToId!==null){
    if(!Number.isSafeInteger(replyToId)||replyToId<1)fail(400,'invalid_reply','Не удалось открыть исходное сообщение.');
    const reply=await db.prepare(`SELECT id FROM chat_messages WHERE id=? AND
      ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))`).bind(replyToId,user.id,peer.id,peer.id,user.id).first();
    if(!reply)fail(404,'chat_message_not_found','Исходное сообщение не найдено.');
  }
  await rateLimit(env, `chat-send-minute:${user.id}`, 30, 60_000, now);
  await rateLimit(env, `chat-send-day:${user.id}`, 300, 86_400_000, now);
  await floodGuard(env, db, user, peer, text, now);
  let row;
  try{row=await db.prepare(`INSERT INTO chat_messages(sender_id,recipient_id,body,created_at,reply_to_id,client_id)
    SELECT ?,?,?,?,?,? WHERE ${activeSessionSql}
      AND EXISTS(SELECT 1 FROM users peer JOIN users me ON me.id=? WHERE peer.id=? AND peer.role='student' AND peer.status='active' AND ${acceptsSql('peer','me')})
      AND NOT EXISTS(SELECT 1 FROM chat_blocks b WHERE
        (b.blocker_id=? AND b.blocked_id=?) OR (b.blocker_id=? AND b.blocked_id=?))
    RETURNING id,sender_id,recipient_id,body,created_at,delivered_at,read_at,edited_at,deleted_at,reply_to_id`)
    .bind(user.id,peer.id,text,now,replyToId,clientId,user.token_hash||'',user.id,now,user.id,peer.id,user.id,peer.id,peer.id,user.id).first();}
  catch(error){
    // Two identical requests at once: the second loses the unique index race.
    const raced=/UNIQUE/i.test(String(error?.message))?await stored():null;
    if(!raced)throw error;
    return json({message:messageDto(raced,user.id)});
  }
  if(!row)fail(409,'chat_user_unavailable','Ученик больше не принимает сообщения.');
  return json({message:messageDto(row,user.id)},201);
}

async function sendAttachment(request,env,{user,now,bodyTimeoutMs}){
  if(!env.CHAT_FILES||typeof env.CHAT_FILES.put!=='function')fail(503,'chat_files_unavailable','Отправка файлов пока недоступна.');
  await rateLimit(env,`chat-file-hour:${user.id}`,10,60*60_000,now);
  await rateLimit(env,`chat-file-day:${user.id}`,30,86_400_000,now);
  const {recipientId,text,replyToId,file,confirmed}=await parseAttachmentForm(request,bodyTimeoutMs);
  const db=env.ACCOUNTS_DB,peer=await verifyPeer(db,user,recipientId,now,{forSending:true});
  screenMessage(text,confirmed);
  if(replyToId!==null){
    const reply=await db.prepare(`SELECT id FROM chat_messages WHERE id=? AND
      ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))`).bind(replyToId,user.id,peer.id,peer.id,user.id).first();
    if(!reply)fail(404,'chat_message_not_found','Исходное сообщение не найдено.');
  }
  await rateLimit(env,`chat-send-minute:${user.id}`,30,60_000,now);
  await rateLimit(env,`chat-send-day:${user.id}`,300,86_400_000,now);
  await floodGuard(env,db,user,peer,text,now);
  await drainChatAttachmentCleanup(db,env.CHAT_FILES);
  const attachmentId=randomToken(18),objectKey=`chat/${randomToken(24)}`;
  await env.CHAT_FILES.put(objectKey,file.content,{httpMetadata:{contentType:'application/octet-stream',cacheControl:'private, no-store'}});
  let results;
  try{
    results=await db.batch([
      db.prepare(`INSERT INTO chat_messages(sender_id,recipient_id,body,created_at,reply_to_id,attachment_id)
        SELECT ?,?,?,?,?,? WHERE ${activeSessionSql}
          AND EXISTS(SELECT 1 FROM users peer JOIN users me ON me.id=? WHERE peer.id=? AND peer.role='student' AND peer.status='active' AND ${acceptsSql('peer','me')})
          AND NOT EXISTS(SELECT 1 FROM chat_blocks b WHERE
            (b.blocker_id=? AND b.blocked_id=?) OR (b.blocker_id=? AND b.blocked_id=?))
        RETURNING id,sender_id,recipient_id,body,created_at,delivered_at,read_at,edited_at,deleted_at,reply_to_id,attachment_id`)
        .bind(user.id,peer.id,text||'Вложение',now,replyToId,attachmentId,user.token_hash||'',user.id,now,user.id,peer.id,user.id,peer.id,peer.id,user.id),
      db.prepare(`INSERT INTO chat_attachments(id,message_id,owner_id,recipient_id,object_key,file_name,media_type,size_bytes,created_at)
        SELECT ?,m.id,?,?,?,?,?,?,? FROM chat_messages m
        WHERE m.attachment_id=? AND m.sender_id=? AND m.recipient_id=?`)
        .bind(attachmentId,user.id,peer.id,objectKey,file.name,file.mediaType,file.content.length,now,attachmentId,user.id,peer.id),
    ]);
  }catch(error){await env.CHAT_FILES.delete(objectKey).catch(()=>{});throw error;}
  const inserted=results[0]?.results?.[0];
  if(!inserted||!results[1]?.meta?.changes){
    if(inserted?.id)await db.prepare('DELETE FROM chat_messages WHERE id=? AND sender_id=?').bind(inserted.id,user.id).run().catch(()=>{});
    await env.CHAT_FILES.delete(objectKey).catch(()=>{});
    fail(409,'chat_user_unavailable','Ученик больше не принимает сообщения.');
  }
  const row=await db.prepare(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.created_at,m.delivered_at,m.read_at,m.edited_at,m.deleted_at,m.reply_to_id,m.attachment_id,
      a.file_name,a.media_type,a.size_bytes FROM chat_messages m JOIN chat_attachments a ON a.message_id=m.id WHERE m.id=?`).bind(inserted.id).first();
  if(!row){await env.CHAT_FILES.delete(objectKey).catch(()=>{});fail(503,'chat_file_save_failed','Не удалось сохранить файл. Попробуй ещё раз.');}
  return json({message:messageDto(row,user.id)},201);
}

async function getAttachment(request,env,{user,now,url}){
  if(!env.CHAT_FILES||typeof env.CHAT_FILES.get!=='function')fail(503,'chat_files_unavailable','Файлы пока недоступны.');
  const id=url.pathname.match(/\/attachments\/([A-Za-z0-9_-]{16,64})\/?$/)?.[1];
  const row=await env.ACCOUNTS_DB.prepare(`SELECT a.id,a.object_key,a.file_name,a.media_type,a.size_bytes,m.sender_id,m.recipient_id
    FROM chat_attachments a JOIN chat_messages m ON m.id=a.message_id
    WHERE a.id=? AND m.deleted_at IS NULL AND (m.sender_id=? OR m.recipient_id=?)`).bind(id||'',user.id,user.id).first();
  if(!row)fail(404,'chat_attachment_not_found','Файл не найден.');
  const peerId=row.sender_id===user.id?row.recipient_id:row.sender_id;
  await verifyPeer(env.ACCOUNTS_DB,user,peerId,now);
  await rateLimit(env,`chat-file-read:${user.id}`,120,60_000,now);
  const object=await env.CHAT_FILES.get(row.object_key);
  if(!object)fail(404,'chat_attachment_not_found','Файл больше не доступен.');
  const inline=row.media_type.startsWith('image/');
  return new Response(object.body,{status:200,headers:{
    ...SECURITY_HEADERS,'Content-Type':row.media_type,'Content-Length':String(row.size_bytes),
    'Content-Disposition':contentDisposition(row.file_name,inline?'inline':'attachment'),
    'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',
    // sandbox: a PDF or image opened directly never runs script with the site's origin.
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; frame-ancestors 'none'; sandbox",
  }});
}

async function messageMutation(request,env,{user,body,now,url}){
  const db=env.ACCOUNTS_DB,id=Number(url.pathname.match(/\/messages\/(\d+)/)?.[1]);
  if(!Number.isSafeInteger(id)||id<1)fail(404,'chat_message_not_found','Сообщение не найдено.');
  const current=await db.prepare('SELECT id,sender_id,recipient_id,created_at,deleted_at FROM chat_messages WHERE id=?').bind(id).first();
  if(!current)fail(404,'chat_message_not_found','Сообщение не найдено.');
  const peerId=current.sender_id===user.id?current.recipient_id:current.sender_id;
  await verifyPeer(db,user,peerId,now);
  await rateLimit(env,`chat-message-edit:${user.id}`,60,60_000,now);
  if(request.method==='DELETE'){
    if(current.sender_id!==user.id)fail(403,'chat_message_owner_required','Можно удалить только своё сообщение.');
    const attachment=await db.prepare('SELECT id,object_key FROM chat_attachments WHERE message_id=?').bind(id).first();
    const row=await db.prepare(`UPDATE chat_messages SET body='Сообщение удалено',deleted_at=?,edited_at=NULL
      WHERE id=? AND sender_id=? AND deleted_at IS NULL AND ${activeSessionSql}
      RETURNING id,sender_id,recipient_id,body,created_at,delivered_at,read_at,edited_at,deleted_at,reply_to_id`)
      .bind(now,id,user.id,user.token_hash||'',user.id,now).first();
    if(!row)fail(404,'chat_message_not_found','Сообщение уже удалено.');
    await db.prepare('DELETE FROM chat_reactions WHERE message_id=?').bind(id).run();
    if(attachment)await queueChatAttachmentCleanup(db,attachment.id,attachment.object_key,now,env.CHAT_FILES);
    return json({message:messageDto(row,user.id),ok:true});
  }
  if(current.sender_id!==user.id)fail(403,'chat_message_owner_required','Можно изменить только своё сообщение.');
  const text=typeof body.text==='string'?body.text.trim():'';
  if(!text||text.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))fail(400,'invalid_chat_message','Сообщение должно содержать до 2000 символов.');
  screenMessage(text,body.confirmed);
  const peer=await verifyPeer(db,user,peerId,now,{forSending:true});
  await floodGuard(env,db,user,peer,text,now);
  const row=await db.prepare(`UPDATE chat_messages SET body=?,edited_at=?
    WHERE id=? AND sender_id=? AND deleted_at IS NULL AND ${activeSessionSql}
      AND EXISTS(SELECT 1 FROM users peer JOIN users me ON me.id=? WHERE peer.id=chat_messages.recipient_id
        AND peer.status='active' AND ${acceptsSql('peer','me')})
    RETURNING id,sender_id,recipient_id,body,created_at,delivered_at,read_at,edited_at,deleted_at,reply_to_id`)
    .bind(text,now,id,user.id,user.token_hash||'',user.id,now,user.id).first();
  if(!row)fail(404,'chat_message_not_found','Сообщение уже удалено.');
  return json({message:messageDto(row,user.id)});
}

async function searchThread(env,{user,now,url}){
  const db=env.ACCOUNTS_DB,peerId=url.searchParams.get('with')||'',query=(url.searchParams.get('q')||'').trim();
  if(query.length<2||query.length>80)fail(400,'invalid_search','Введи от 2 до 80 символов.');
  const peer=await verifyPeer(db,user,peerId,now);
  await rateLimit(env,`chat-search:${user.id}`,30,60_000,now);
  const escaped=query.replaceAll('!','!!').replaceAll('%','!%').replaceAll('_','!_');
  const rows=await db.prepare(`SELECT id,sender_id,recipient_id,body,created_at,delivered_at,read_at,edited_at,deleted_at,reply_to_id
    FROM chat_messages WHERE ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))
      AND deleted_at IS NULL AND body LIKE ? ESCAPE '!'
    ORDER BY id DESC LIMIT 50`).bind(user.id,peer.id,peer.id,user.id,`%${escaped}%`).all();
  return json({messages:rows.results.map(row=>messageDto(row,user.id)),query});
}

async function typing(env,{user,body,now}){
  if(!validId(body.recipientId)||typeof body.isTyping!=='boolean')fail(400,'invalid_typing_state','Не удалось обновить индикатор набора текста.');
  const peer=await verifyPeer(env.ACCOUNTS_DB,user,body.recipientId,now,{forSending:true});
  await rateLimit(env,`chat-typing:${user.id}`,90,60_000,now);
  if(body.isTyping){
    const row=await env.ACCOUNTS_DB.prepare(`INSERT INTO chat_typing(sender_id,recipient_id,updated_at)
      SELECT ?,?,? WHERE ${activeSessionSql} ON CONFLICT(sender_id,recipient_id) DO UPDATE SET updated_at=excluded.updated_at`)
      .bind(user.id,peer.id,now,user.token_hash||'',user.id,now).run();
    if(!row.meta.changes)fail(401,'authentication_required','Войди в аккаунт, чтобы писать в чат.');
  }else await env.ACCOUNTS_DB.prepare(`DELETE FROM chat_typing WHERE sender_id=? AND recipient_id=? AND
    EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND u.status='active')`)
    .bind(user.id,peer.id,user.token_hash||'',user.id,now).run();
  return json({ok:true});
}

async function preferences(request,env,{user,body,now,url}){
  const match=url.pathname.match(/\/preferences\/([^/]+)\/?$/);let peerId='';try{peerId=decodeURIComponent(match?.[1]||'');}catch{fail(400,'invalid_path');}
  if(['pinned','archived','muted'].some(key=>typeof body[key]!=='boolean'))fail(400,'invalid_chat_preference','Обнови параметры переписки.');
  const peer=await verifyPeer(env.ACCOUNTS_DB,user,peerId,now);
  await rateLimit(env,`chat-preferences:${user.id}`,60,60_000,now);
  const row=await env.ACCOUNTS_DB.prepare(`INSERT INTO chat_preferences(user_id,peer_id,pinned,archived,muted,updated_at)
    SELECT ?,?,?,?,?,? WHERE ${activeSessionSql}
    ON CONFLICT(user_id,peer_id) DO UPDATE SET pinned=excluded.pinned,archived=excluded.archived,muted=excluded.muted,updated_at=excluded.updated_at
    RETURNING pinned,archived,muted`)
    .bind(user.id,peer.id,body.pinned?1:0,body.archived?1:0,body.muted?1:0,now,user.token_hash||'',user.id,now).first();
  if(!row)fail(401,'authentication_required','Войди в аккаунт, чтобы изменить переписку.');
  return json({pinned:!!row.pinned,archived:!!row.archived,muted:!!row.muted});
}

async function reaction(request,env,{user,body,now,url}){
  const id=Number(url.pathname.match(/\/reactions\/(\d+)/)?.[1]),emoji=body.emoji;
  if(!Number.isSafeInteger(id)||id<1||!['👍','❤️','😂','😮','😢','🎉'].includes(emoji))fail(400,'invalid_reaction','Выбери реакцию из списка.');
  const db=env.ACCOUNTS_DB,row=await db.prepare('SELECT id,sender_id,recipient_id,deleted_at FROM chat_messages WHERE id=?').bind(id).first();
  if(!row||row.deleted_at)fail(404,'chat_message_not_found','Сообщение не найдено.');
  await verifyPeer(db,user,row.sender_id===user.id?row.recipient_id:row.sender_id,now);
  await rateLimit(env,`chat-reaction:${user.id}`,120,60_000,now);
  if(request.method==='DELETE')await db.prepare('DELETE FROM chat_reactions WHERE message_id=? AND user_id=? AND emoji=?').bind(id,user.id,emoji).run();
  else await db.prepare(`INSERT INTO chat_reactions(message_id,user_id,emoji,created_at)
    SELECT ?,?,?,? WHERE ${activeSessionSql} ON CONFLICT(message_id,user_id,emoji) DO NOTHING`)
    .bind(id,user.id,emoji,now,user.token_hash||'',user.id,now).run();
  return json({ok:true});
}

async function block(request, env, { user, now, url }) {
  const db=env.ACCOUNTS_DB;
  const match=url.pathname.match(/^\/api\/chat\/blocks\/([^/]+)\/?$/);
  let peerId='';try{peerId=decodeURIComponent(match?.[1] || '');}catch{fail(400,'invalid_path');}
  if(!validId(peerId)||peerId===user.id)fail(404,'chat_user_not_found');
  if(request.method==='DELETE'){
    await db.prepare(`DELETE FROM chat_blocks WHERE blocker_id=? AND blocked_id=?
      AND ${activeSessionSql}`).bind(user.id,peerId,user.token_hash||'',user.id,now).run();
    return json({ok:true});
  }
  await rateLimit(env,`chat-block:${user.id}`,30,60_000,now);
  const result=await db.prepare(`INSERT INTO chat_blocks(blocker_id,blocked_id,created_at)
    SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.role='student' AND u.status='active')
      AND EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.role='student' AND u.status='active')
      AND ${activeSessionSql} ON CONFLICT(blocker_id,blocked_id) DO NOTHING`)
    .bind(user.id,peerId,now,user.id,peerId,user.token_hash||'',user.id,now).run();
  if(!result.meta.changes && !await db.prepare('SELECT 1 AS ok FROM chat_blocks WHERE blocker_id=? AND blocked_id=?').bind(user.id,peerId).first())fail(404,'chat_user_not_found');
  return json({ok:true});
}

async function rating(env, { user, now }) {
  await rateLimit(env,`rating:${user.id}`,60,60_000,now);
  const rows=await env.ACCOUNTS_DB.prepare(`WITH scores AS (
      SELECT u.id,u.username,u.display_name,u.created_at,
        CASE WHEN s.user_id IS NOT NULL THEN s.completed_count END AS completed_count
      FROM users u
      LEFT JOIN progress p ON p.user_id=u.id
      LEFT JOIN progress_summaries s ON s.user_id=p.user_id AND s.progress_revision=p.revision AND s.validator_version=?
      WHERE u.role='student' AND COALESCE(u.registration_type,'student')='student' AND u.status='active' AND u.username IS NOT NULL
        AND (p.user_id IS NULL OR s.user_id IS NOT NULL)
    ), ranked AS (
      SELECT id,username,display_name,created_at,COALESCE(completed_count,0) AS completed_count,
        ROW_NUMBER() OVER(ORDER BY COALESCE(completed_count,0) DESC,created_at ASC,id ASC) AS place,
        COUNT(*) OVER() AS total
      FROM scores
    )
    SELECT id,username,display_name,completed_count,place,total FROM ranked WHERE place<=50 OR id=? ORDER BY place`)
    .bind(SUMMARY_VERSION,user.id).all();
  const total=Number(rows.results[0]?.total)||0;
  return json({total,rankings:rows.results.map(row=>({id:row.id,username:row.username,displayName:row.display_name||row.username,completedTopics:Number(row.completed_count),
    points:Number(row.completed_count)*20,place:Number(row.place),isCurrent:row.id===user.id})),
    currentRank:Number(rows.results.find(row=>row.id===user.id)?.place)||null,
    metric:'confirmed_lessons'});
}

export async function handleSocial(request,env,ctx){
  const {url}=ctx;
  if(url.pathname==='/api/rating')return rating(env,ctx);
  if(url.pathname==='/api/chat/contacts')return contacts(request,env,ctx);
  if(url.pathname==='/api/chat/settings')return updateSettings(env,ctx);
  if(url.pathname==='/api/chat/attachments'&&request.method==='POST')return sendAttachment(request,env,ctx);
  if(/^\/api\/chat\/attachments\/[A-Za-z0-9_-]{16,64}\/?$/.test(url.pathname)&&request.method==='GET')return getAttachment(request,env,ctx);
  if(url.pathname==='/api/chat/messages')return thread(request,env,ctx);
  if(/^\/api\/chat\/messages\/\d+\/?$/.test(url.pathname))return messageMutation(request,env,ctx);
  if(url.pathname==='/api/chat/search')return searchThread(env,ctx);
  if(url.pathname==='/api/chat/typing')return typing(env,ctx);
  if(/^\/api\/chat\/preferences\/[^/]+\/?$/.test(url.pathname))return preferences(request,env,ctx);
  if(/^\/api\/chat\/reactions\/\d+\/?$/.test(url.pathname))return reaction(request,env,ctx);
  if(/^\/api\/chat\/blocks\/[^/]+\/?$/.test(url.pathname))return block(request,env,ctx);
  fail(404,'not_found');
}
