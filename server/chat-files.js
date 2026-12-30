export async function drainChatAttachmentCleanup(db, bucket, limit = 20) {
  if (!bucket || typeof bucket.delete !== 'function') return 0;
  const rows = await db.prepare('SELECT object_key FROM chat_attachment_cleanup ORDER BY created_at ASC LIMIT ?').bind(limit).all();
  let removed = 0;
  for (const row of rows.results) {
    try {
      await bucket.delete(row.object_key);
      await db.prepare('DELETE FROM chat_attachment_cleanup WHERE object_key=?').bind(row.object_key).run();
      removed++;
    } catch {
      // Keep the private object key queued so a later request can retry cleanup.
    }
  }
  return removed;
}

export async function queueChatAttachmentCleanup(db, id, objectKey, now, bucket) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO chat_attachment_cleanup(object_key,created_at) VALUES(?,?)').bind(objectKey, now),
    db.prepare('DELETE FROM chat_attachments WHERE id=?').bind(id),
  ]);
  await drainChatAttachmentCleanup(db, bucket);
}
