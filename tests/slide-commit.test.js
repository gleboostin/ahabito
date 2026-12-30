import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlideCommit, slideCommitView } from '../dist/slide-commit.js';

class Target {
  constructor() { this.events=new Map(); this.attributes=new Map(); this.dataset={}; }
  addEventListener(name, callback) { if(!this.events.has(name))this.events.set(name,new Set()); this.events.get(name).add(callback); }
  removeEventListener(name, callback) { this.events.get(name)?.delete(callback); }
  emit(name, event={}) { const e={preventDefault(){this.prevented=true;},...event}; for(const callback of this.events.get(name)??[])callback(e); return e; }
  setAttribute(name,value) { this.attributes.set(name,value); }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
}
function fixture({reduce=false,onConfirm}={}) {
  const win=new Target(), host=new Target(), track=new Target(), handle=new Target(), status={textContent:''};
  const styles=new Map(), timers=new Map();
  let serial=0, confirmations=0, completions=0;
  win.matchMedia=()=>({matches:reduce});
  win.setTimeout=(callback,delay)=>{const id=++serial;timers.set(id,{callback,delay});return id;};
  win.clearTimeout=id=>timers.delete(id);
  host.setAttribute('data-slide-commit','');
  host.style={setProperty:(name,value)=>styles.set(name,value)};
  host.querySelector=selector=>({'.slide-commit__track':track,'.slide-commit__handle':handle,'.slide-commit__status':status})[selector];
  handle.contains=target=>target===handle;
  handle.getBoundingClientRect=()=>({width:54});
  track.getBoundingClientRect=()=>({width:320});
  track.setPointerCapture=id=>{track.capture=id;};
  track.releasePointerCapture=()=>{track.capture=null;};
  const control=createSlideCommit(host,{window:win,onConfirm:()=>{confirmations++;return onConfirm?.();},onDone:()=>{completions++;}});
  return {win,host,track,handle,status,styles,timers,control,
    counts:()=>({confirmations,completions}),
    down:()=>track.emit('pointerdown',{pointerId:1,button:0,target:handle,clientX:30}),
    move:x=>win.emit('pointermove',{pointerId:1,clientX:30+x}),
    up:()=>win.emit('pointerup',{pointerId:1}),
    flush:()=>{for(const [id,{callback}] of [...timers]){timers.delete(id);callback();}},
  };
}

test('a complete drag confirms once; taps, short drags and cancelled gestures never confirm',()=>{
  const f=fixture();
  f.track.emit('pointerdown',{pointerId:1,button:0,target:f.track,clientX:318});
  f.up();
  f.down();f.up();f.handle.emit('click',{detail:1});
  f.down();f.move(150);f.up();
  assert.equal(f.styles.get('--sc-x'),'0px');
  f.down();f.move(258);f.win.emit('pointercancel',{pointerId:1});
  assert.equal(f.styles.get('--sc-x'),'0px');
  assert.deepEqual(f.counts(),{confirmations:0,completions:0});
  f.down();f.move(258);f.up();
  assert.equal(f.host.dataset.phase,'done');
  assert.equal(f.handle.disabled,true);
  f.control.confirm();f.up();f.handle.emit('click',{detail:0});
  assert.equal(f.counts().confirmations,1);
  f.flush();
  assert.deepEqual(f.counts(),{confirmations:1,completions:1});
});

test('keyboard and assistive activation work without a drag or duplicate activation',()=>{
  for(const key of ['Enter',' ','End']){
    const f=fixture({reduce:true});
    assert.equal(f.handle.emit('keydown',{key}).prevented,true);
    f.handle.emit('click',{detail:0});
    assert.equal([...f.timers.values()][0].delay,0);
    f.flush();
    assert.deepEqual(f.counts(),{confirmations:1,completions:1});
  }
  const f=fixture();
  f.handle.emit('click',{detail:0});f.flush();
  assert.equal(f.counts().completions,1);
});

test('arrow-key progress can be reset and requires reaching the end',()=>{
  const f=fixture();
  for(let i=0;i<3;i++)f.handle.emit('keydown',{key:'ArrowRight'});
  assert.equal(f.counts().confirmations,0);
  f.handle.emit('keydown',{key:'Escape'});
  assert.equal(f.styles.get('--sc-x'),'0px');
  for(let i=0;i<5;i++)f.handle.emit('keydown',{key:'ArrowRight'});
  f.flush();
  assert.equal(f.counts().completions,1);
});

test('pointer capture loss, blur, secondary pointers and resize do not accidentally commit',()=>{
  for(const event of ['lostpointercapture','blur','resize']) {
    const f=fixture();
    f.down();f.move(258);
    (event==='lostpointercapture'?f.track:f.win).emit(event,{pointerId:1});
    f.up();
    assert.equal(f.styles.get('--sc-x'),'0px');
    assert.equal(f.counts().confirmations,0);
  }
  const f=fixture();
  f.track.emit('pointerdown',{pointerId:2,button:0,isPrimary:false,target:f.handle,clientX:0});
  f.win.emit('pointermove',{pointerId:2,clientX:300});
  f.win.emit('pointerup',{pointerId:2});
  assert.equal(f.counts().confirmations,0);
});

test('pending work is single-flight, rejected work can retry, and destroying cancels callbacks and listeners',async()=>{
  let resolve, reject;
  const f=fixture({onConfirm:()=>new Promise((yes,no)=>{resolve=yes;reject=no;})});
  f.control.confirm();f.control.confirm();
  assert.equal(f.host.dataset.phase,'pending');
  assert.equal(f.counts().confirmations,1);
  reject(new Error('test failure'));await Promise.resolve();
  assert.equal(f.host.dataset.phase,'error');
  assert.match(f.status.textContent,/Попробуй ещё раз/);
  assert.equal(f.handle.disabled,false);
  f.control.confirm();resolve();await Promise.resolve();
  assert.equal(f.host.dataset.phase,'done');
  f.control.destroy();f.control.destroy();f.flush();
  assert.deepEqual(f.counts(),{confirmations:2,completions:0});
  assert.equal(f.timers.size,0);
  for(const target of [f.win,f.track,f.handle])assert.ok([...target.events.values()].every(set=>set.size===0));

  const g=fixture({onConfirm:()=>new Promise(yes=>{resolve=yes;})});
  g.control.confirm();g.control.destroy();resolve();await Promise.resolve();g.flush();
  assert.equal(g.counts().completions,0);
});

test('keyboard and blur cannot move the committed handle during pending or done phases',async()=>{
  let resolve;
  const f=fixture({onConfirm:()=>new Promise(yes=>{resolve=yes;})});
  f.control.confirm();
  const committedX=f.styles.get('--sc-x');
  for(const phase of ['pending','done']) {
    assert.equal(f.host.dataset.phase,phase);
    for(const key of ['ArrowRight','ArrowLeft','Home','Escape','Enter',' ','End'])f.handle.emit('keydown',{key});
    f.win.emit('blur');
    assert.equal(f.styles.get('--sc-x'),committedX);
    assert.equal(f.host.dataset.phase,phase);
    assert.equal(f.counts().confirmations,1);
    if(phase==='pending'){resolve();await Promise.resolve();}
  }
  f.flush();
  assert.equal(f.counts().completions,1);
});

test('entry markup provides a conventional accessible button and a click alternative',()=>{
  const html=slideCommitView();
  assert.match(html,/aria-label="Приступить к урокам" aria-describedby="slide-commit-hint"/);
  assert.match(html,/data-action="ready-enter"/);
  assert.match(html,/role="status" aria-live="polite"/);
  assert.doesNotMatch(html,/role="slider"|Slide to pay|Paid/);
});
