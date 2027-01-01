import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeNavIndex, createGooeyNav } from '../dist/gooey-nav.js';

function target() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, event = {}) { for (const fn of listeners.get(type) ?? []) fn(event); },
  };
}
function fixture({ reduced = false, observer = true, framesAvailable = true, canvas = true, itemCount = 4 } = {}) {
  let time = 0, sequence = 0;
  let layoutReads = 0;
  const frames = new Map(), classes = new Set();
  const media = { ...target(), matches: reduced };
  const resize = { disconnected:false };
  const win = {
    ...target(), performance:{now:()=>time}, matchMedia:()=>media,
    ...(framesAvailable ? {requestAnimationFrame(fn) { const id=++sequence; frames.set(id,fn); return id; }, cancelAnimationFrame(id) { frames.delete(id); }} : {}),
    ...(observer ? {ResizeObserver:class { constructor(fn) { resize.fn=fn; } observe() {} disconnect() { resize.disconnected=true; } }} : {}),
  };
  let resolveFonts;
  const doc = { ...target(), defaultView:win, hidden:false, fonts:{ready:new Promise(resolve => { resolveFonts=resolve; })} };
  const stage = { box:{left:10,top:20,width:itemCount*100,height:64}, getBoundingClientRect() { layoutReads += 1; return this.box; } };
  const anchors = Array.from({length:itemCount}, (_, index) => ({getBoundingClientRect:()=>{layoutReads += 1; return {left:10+index*100,top:20,width:100,height:64};}}));
  const links = {querySelectorAll:()=>anchors};
  const legacyCanvas = {getContext() { throw new Error('Canvas must not be initialized for pill navigation'); }};
  const fallback = {style:{}};
  const nav = {
    ownerDocument:doc, hidden:false,
    querySelector:selector=>({'.gooey-nav__stage':stage,'.gooey-nav__canvas':canvas ? legacyCanvas : null,'.gooey-nav__fallback':fallback,'.gooey-nav__links':links})[selector],
    classList:{toggle(key,yes){if(yes)classes.add(key);else classes.delete(key);},remove(...keys){keys.forEach(key=>classes.delete(key));}},
  };
  return {
    nav,doc,win,stage,media,fallback,classes,frames,resize,resolveFonts,
    get layoutReads() { return layoutReads; },
    tick(at) { time=at; const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(time)); },
  };
}

test('routes use the owning navigation item including class and search pages',()=>{
  for(const route of ['courses','#courses','topics','class/7','#class/11','theory/algebra-8-roots','subject/algebra','#subject/geometry','plan','lesson/anything','exam/ort']) assert.equal(activeNavIndex(route),1);
  for(const route of ['adaptive','adaptive/map','#adaptive','learning','learning/sat']) assert.equal(activeNavIndex(route),2);
  for(const route of ['classroom','#classroom']) assert.equal(activeNavIndex(route),3);
  for(const route of ['chat','chat/userid_12345678','assistant','#assistant','#/assistant']) assert.equal(activeNavIndex(route),4);
  // Pages reached from the account menu own no tab: the indicator hides.
  for(const route of ['classes','rating','account','profile','settings','assessment','admin','#admin','#/admin','#account','progress','review','#progress']) assert.equal(activeNavIndex(route),-1);
  for(const route of ['today','','#today',null,undefined]) assert.equal(activeNavIndex(route),0);
  assert.doesNotThrow(()=>createGooeyNav(null).destroy());
});
test('pill reaches the fifth section without synchronously measuring layout in animation frames',()=>{
  const f=fixture({itemCount:5}),engine=createGooeyNav(f.nav);
  engine.setActive(4);
  const measured=f.layoutReads;
  for(const at of [16,32,48,64,128,200,280]) f.tick(at);
  assert.equal(f.layoutReads,measured);
  assert.equal(f.fallback.style.transform,'translate(400px, 0px)');
  assert.equal(f.frames.size,0);
  engine.destroy();
});
test('pill movement retargets from its visible position and stops when settled',()=>{
  const f=fixture(),engine=createGooeyNav(f.nav);
  assert.equal(f.frames.size,0);assert.equal(f.fallback.style.transform,'translate(0px, 0px)');
  assert.ok(f.classes.has('has-gooey-fallback'));assert.ok(!f.classes.has('has-gooey-canvas'));
  engine.setActive(1);assert.equal(f.frames.size,1);f.tick(100);
  const visible=f.fallback.style.transform;
  assert.notEqual(visible,'translate(0px, 0px)');assert.notEqual(visible,'translate(100px, 0px)');
  engine.setActive(3);assert.equal(f.frames.size,1);f.tick(100);
  assert.equal(f.fallback.style.transform,visible);
  f.tick(380);assert.equal(f.frames.size,0);assert.equal(f.fallback.style.transform,'translate(300px, 0px)');
  engine.setActive(3);assert.equal(f.frames.size,0);engine.destroy();
});
test('navigation never requires a canvas and supports a synchronous fallback without animation frames',()=>{
  for(const canvas of [true,false]) {
    const f=fixture({canvas,framesAvailable:false}),engine=createGooeyNav(f.nav);
    engine.setActive(2);
    assert.ok(f.classes.has('has-gooey-fallback'));
    assert.equal(f.fallback.style.transform,'translate(200px, 0px)');assert.equal(f.frames.size,0);
    engine.destroy();
  }
});
test('reduced motion is static initially and settles when toggled during movement',()=>{
  const f=fixture({reduced:true}),engine=createGooeyNav(f.nav);
  engine.setActive(2);assert.equal(f.frames.size,0);assert.equal(f.fallback.style.transform,'translate(200px, 0px)');
  f.media.dispatch('change',{matches:false});engine.setActive(3);assert.equal(f.frames.size,1);
  f.tick(80);f.media.dispatch('change',{matches:true});assert.equal(f.frames.size,0);
  assert.equal(f.fallback.style.transform,'translate(300px, 0px)');engine.destroy();
});
test('explicit nonanimated selection settles immediately and clamps valid integer indices',()=>{
  const f=fixture({itemCount:5}),engine=createGooeyNav(f.nav);engine.setActive(1);f.tick(40);
  engine.setActive(2,{animate:false});assert.equal(f.frames.size,0);assert.equal(f.fallback.style.transform,'translate(200px, 0px)');
  engine.setActive(99,{animate:false});assert.equal(f.fallback.style.transform,'translate(400px, 0px)');
  engine.setActive(-1,{animate:false});assert.equal(f.fallback.style.transform,'translate(0px, 0px)');
  for(const invalid of [NaN,1.5,'2',Infinity]) engine.setActive(invalid);
  assert.equal(f.frames.size,0);assert.equal(f.fallback.style.transform,'translate(0px, 0px)');engine.destroy();
});
test('hidden document, zero-width layout and suspension stop movement until refreshed',()=>{
  const f=fixture({observer:false}),engine=createGooeyNav(f.nav);engine.setActive(1);
  f.doc.hidden=true;f.doc.dispatch('visibilitychange');assert.equal(f.frames.size,0);
  f.doc.hidden=false;f.doc.dispatch('visibilitychange');assert.equal(f.fallback.style.transform,'translate(100px, 0px)');
  engine.setActive(2);f.stage.box.width=0;f.win.dispatch('resize');f.tick(100);assert.equal(f.frames.size,0);assert.equal(f.fallback.style.opacity,'0');
  f.stage.box.width=400;f.win.dispatch('resize');assert.equal(f.fallback.style.transform,'translate(200px, 0px)');
  engine.setActive(3);engine.suspend();assert.equal(f.frames.size,0);
  const visible=f.fallback.style.transform;f.win.dispatch('resize');assert.equal(f.fallback.style.transform,visible);
  engine.refresh();assert.equal(f.fallback.style.transform,'translate(300px, 0px)');engine.destroy();
});
test('capsule borders are accounted for when positioning the inner pill',()=>{
  const f=fixture();f.stage.clientLeft=1;f.stage.clientTop=1;
  const engine=createGooeyNav(f.nav);engine.setActive(2,{animate:false});
  assert.equal(f.fallback.style.transform,'translate(199px, -1px)');engine.destroy();
});
test('disposal removes listeners and observers and ignores delayed font readiness',async()=>{
  const f=fixture(),engine=createGooeyNav(f.nav);engine.setActive(1);engine.destroy();engine.destroy();
  const visible=f.fallback.style.transform;f.resolveFonts();await Promise.resolve();
  engine.refresh();engine.setActive(3);f.resize.fn();f.doc.dispatch('visibilitychange');
  assert.equal(f.fallback.style.transform,visible);assert.equal(f.fallback.style.opacity,'0');
  assert.equal(f.frames.size,0);assert.equal(f.resize.disconnected,true);
  for(const source of [f.doc,f.win,f.media]) for(const listeners of source.listeners.values()) assert.equal(listeners.size,0);
  assert.equal(f.classes.size,0);
});
