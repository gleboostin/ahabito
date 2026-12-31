import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { randomToken, sha256 } from '../server/crypto.js';
import { lessons } from '../dist/content.js';
import { initialLearnerState } from '../dist/account-fields.js';
import { freshState } from '../dist/model.js';

const now = 1_800_000_000_000, origin = 'https://learn.example.test';
const NOTE = 'Секретная заметка: живу на Лесной 5';

async function setup() {
  const db = createD1(), api = createApiHandler({ now: () => now });
  const env = { ACCOUNTS_DB: db, APP_ORIGIN: origin };
  async function account(id, username, { role = 'student', type = 'student', discoverable = false, state = null, status = 'active' } = {}) {
    const token = randomToken();
    await db.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable,email,grade,birth_date,registration_type)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, username, username, role, status, now, now, discoverable ? 1 : 0, `${username}@example.com`, 8, '2011-04-12', type).run();
    await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)')
      .bind(await sha256(token), id, await sha256(randomToken()), now, now + 86_400_000).run();
    if (state) await db.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,1,?)').bind(id, JSON.stringify(state), now).run();
    return { id, cookie: `__Host-ahabito_session=${token}` };
  }
  const get = async (path, as) => {
    const response = await api(new Request(`${origin}${path}`, { headers: { cookie: as?.cookie || '' } }), env);
    return { status: response.status, text: await response.clone().text(), data: await response.json().catch(() => null) };
  };
  return { db, account, get };
}

function strongLearner() {
  const state = initialLearnerState(freshState, { name: 'Алия Сергеевна', grade: 9, goal: 'understand', birthDate: '2011-04-12' });
  state.learner.profile.country = 'Кыргызстан';
  state.learner.profile.strengths = ['olympiad', 'fractions'];
  state.learner.profile.about = NOTE;
  const algebra = lessons.filter(lesson => lesson.subject === 'algebra').slice(0, 5);
  state.progress = Object.fromEntries(algebra.map(lesson => [lesson.id, { completedAt: now - 1000, dueAt: now + 1000, stage: 1, reviewCount: 0, evidence: { at: now - 500, correct: lesson.questions.length, total: lesson.questions.length, helped: 0, bank: 'base', mode: 'learn' } }]));
  state.activity = ['2026-01-01'];
  return state;
}

test('the public card is for signed-in users and returns only public fields', async () => {
  const { db, account, get } = await setup();
  try {
    const viewer = await account('viewer_0000001', 'viewer_one');
    const aliya = await account('aliya_00000001', 'aliya_math', { discoverable: true, state: strongLearner() });
    assert.equal((await get(`/api/students/${aliya.id}/public`)).status, 401, 'no session, no card');

    const { status, data, text } = await get(`/api/students/${aliya.id}/public`, viewer);
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(data).sort(), ['achievements', 'canMessage', 'confirmedSubjects', 'displayName', 'grade', 'id', 'strengths', 'username']);
    assert.equal(data.username, 'aliya_math');
    assert.equal(data.grade, 9);
    assert.deepEqual(data.strengths, ['fractions', 'olympiad']);
    assert.deepEqual(data.confirmedSubjects, ['algebra']);
    assert.equal(data.canMessage, true);
    assert.ok(data.achievements.some(item => item.id === 'first-lesson'));
    assert.ok(data.achievements.every(item => Object.keys(item).sort().join() === 'detail,id,name'), 'only earned ones, without progress numbers');
    assert.equal(data.achievements.some(item => item.id === 'lessons-10'), false, 'locked achievements are not shown');
    // Nothing private, in any key or value.
    for (const secret of [NOTE, 'Лесной', 'about', 'email', '@example.com', 'birth', '2011-04-12', 'Алия Сергеевна', 'Кыргызстан', 'goal', 'focus', 'password', 'token', 'csrf', 'progress', 'discoverable'])
      assert.equal(text.includes(secret), false, secret);
  } finally { db.close(); }
});

test('missing, non-student, inactive and blocked profiles all answer 404 the same way', async () => {
  const { db, account, get } = await setup();
  try {
    const viewer = await account('viewer_0000002', 'viewer_two');
    const teacher = await account('teacher_000001', 'teacher_one', { type: 'teacher', discoverable: true });
    const admin = await account('admin_00000001', 'admin_one', { role: 'admin' });
    const gone = await account('gone_000000001', 'gone_one', { status: 'blocked' });
    const blocker = await account('blocker_000001', 'blocker_one', { discoverable: true });
    await db.prepare('INSERT INTO chat_blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)').bind(blocker.id, viewer.id, now).run();
    const answers = [];
    for (const id of ['nobody_0000000', teacher.id, admin.id, gone.id, blocker.id])
      answers.push(await get(`/api/students/${encodeURIComponent(id)}/public`, viewer));
    // Same status and body whatever the reason, so a guess tells nothing.
    assert.deepEqual(new Set(answers.map(answer => `${answer.status} ${answer.text}`)).size, 1);
    assert.equal(answers[0].status, 404);
    for (const id of ['bad id!', 'x', 'a'.repeat(151)]) assert.equal((await get(`/api/students/${encodeURIComponent(id)}/public`, viewer)).status, 404, id);
    // A student without saved progress still has a plain card, and cannot message themself.
    const fresh = await account('fresh_00000001', 'fresh_one');
    const self = await get(`/api/students/${fresh.id}/public`, fresh);
    assert.equal(self.status, 200);
    assert.deepEqual([self.data.achievements, self.data.strengths, self.data.canMessage], [[], [], false]);
    assert.equal(self.data.grade, 8);
    // Not discoverable in chat: the card opens, the message button does not.
    assert.equal((await get(`/api/students/${fresh.id}/public`, viewer)).data.canMessage, false);
  } finally { db.close(); }
});
