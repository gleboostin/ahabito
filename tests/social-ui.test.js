import test from 'node:test';
import assert from 'node:assert/strict';
import { ratingMarkup } from '../dist/rating-client.js';

test('rating page renders server ranking and actual personal learning metrics without unsafe markup',()=>{
  const html=ratingMarkup({total:60,currentRank:54,rankings:[
    {id:'leader',username:'<img src=x>',place:1,completedTopics:9,points:180,isCurrent:false},
    {id:'ahead',username:'ahead',place:53,completedTopics:3,points:60,isCurrent:false},
    {id:'student-current',username:'me',place:54,completedTopics:2,points:40,isCurrent:true},
  ]},{grade:8,streak:7,completed:6,total:24,progress:25});
  assert.match(html,/Мой прогресс/);
  assert.match(html,/7<\/strong><span>дней подряд/);
  assert.match(html,/25%/);
  assert.match(html,/6 из 24 тем/);
  assert.match(html,/&lt;img src=x&gt;/);
  assert.doesNotMatch(html,/<img src=x>/);
  assert.match(html,/Твоё место: 54/);
  assert.match(html,/До 53-го места: 2 темы \(40 баллов\)/);
  assert.match(html,/#54/);
});

test('a new ranking can still show the learner’s real personal activity',()=>{
  const html=ratingMarkup({total:1,rankings:[]},{grade:7,streak:0,completed:0,total:20,progress:0});
  assert.match(html,/Рейтинг пока пуст/);
  assert.match(html,/Мой прогресс/);
  assert.match(html,/0%/);
});

test('signed-in rating mounts with real lessons and requests the leaderboard', async () => {
  const { mountRating } = await import('../dist/rating-client.js');
  const host = { innerHTML: '' };
  const root = { querySelector: () => host, addEventListener() {}, removeEventListener() {} };
  const lessons = [{ id: 'a', grade: 7, subject: 'algebra' }, { id: 'b', grade: 7, subject: 'geometry' }];
  const requested = [];
  const controller = mountRating(root, {
    api: async path => { requested.push(path); return { total: 0, rankings: [] }; },
    user: { id: 'student_12345678' },
    state: { grade: 7, progress: {} },
    stats: { streak: 0 },
    lessons,
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(requested, ['/api/rating']);
  assert.notEqual(host.innerHTML, '');
  controller.destroy();
});

test('rating shows only the top five with a podium and keeps the learner card below',()=>{
  const rankings=[1,2,3,4,5,6].map(place=>({id:'u'+place,username:'user'+place,displayName:'User'+place,place,completedTopics:7-place,points:(7-place)*20,isCurrent:place===6}));
  const html=ratingMarkup({total:6,currentRank:6,rankings},{grade:9,streak:1,completed:1,total:30,progress:3});
  assert.equal((html.match(/class="rank-podium__slot place-/g)||[]).length,3);
  assert.equal((html.match(/<li class="rating-row/g)||[]).length,2);
  assert.doesNotMatch(html,/User6 · ты<\/strong><small>/);
  assert.match(html,/User1/);
  assert.ok(html.indexOf('rank-board')<html.indexOf('rank-me'));
  assert.match(html,/#6/);
});
