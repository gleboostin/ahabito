import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInterfaceMotion} from '../dist/interface-motion.js';

function host(reduced = false) {
  const calls = [], listeners = new Map();
  const media = {matches:reduced,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  const element = name => ({animate(frames,options) {const call = {name,frames,options,cancelled:false}; calls.push(call); return {cancel(){call.cancelled=true;}};}});
  const main = element('main'), fill = element('fill');
  const values = {'aria-label':'Прогресс','aria-valuemax':'10','aria-valuenow':'2'};
  const bar = {getAttribute:name=>values[name],querySelector:()=>fill};
  const docListeners = new Map();
  const doc = {querySelector:()=>main,querySelectorAll:()=>[bar],addEventListener:(name,fn)=>docListeners.set(name,fn),removeEventListener:name=>docListeners.delete(name)};
  return {motion:createInterfaceMotion(doc,{matchMedia:()=>media}),calls,values,media,listeners,doc,docListeners};
}
test('selection re-render does not replay entrance, while progress animates from the actual previous step',()=>{
  const h=host();
  h.motion.enter('lesson:question:1');
  h.motion.enter('lesson:question:1');
  assert.equal(h.calls.length,1);
  const previous=h.motion.capture();
  h.values['aria-valuenow']='3';
  h.motion.enter('lesson:feedback:1',{previous});
  assert.equal(h.calls.length,3);
  assert.deepEqual(h.calls.at(-1).frames,[
    {transform:`scaleX(${2 / 3})`,transformOrigin:'left center'},
    {transform:'scaleX(1)',transformOrigin:'left center'},
  ]);
});
test('progress uses compositor transforms and can reset to zero without invalid scaling',()=>{
  const h=host(),previous=h.motion.capture();
  h.values['aria-valuenow']='0';
  h.motion.enter('reset',{previous});
  assert.deepEqual(h.calls.map(call=>call.name),['main']);
  const empty=h.motion.capture();
  h.values['aria-valuenow']='1';
  h.motion.enter('step',{previous:empty});
  assert.deepEqual(h.calls.at(-1).frames,[
    {transform:'scaleX(0)',transformOrigin:'left center'},
    {transform:'scaleX(1)',transformOrigin:'left center'},
  ]);
  assert.ok(h.calls.every(call=>call.frames.every(frame=>!('width' in frame))));
});
test('hidden pages cancel ongoing motion and do not start background entrances',()=>{
  const h=host();
  h.motion.enter('home');
  h.doc.hidden=true;
  h.docListeners.get('visibilitychange')();
  assert.equal(h.calls[0].cancelled,true);
  h.motion.enter('classes');
  assert.equal(h.calls.length,1);
  h.doc.hidden=false;
  h.motion.enter('lesson');
  assert.equal(h.calls.length,2);
  h.motion.destroy();
  assert.equal(h.docListeners.size,0);
});
test('reduced motion is honoured initially and cancels active animations when enabled',()=>{
  const h=host(true);
  h.motion.enter('home');
  assert.equal(h.calls.length,0);
  h.media.matches=false;
  h.motion.enter('lesson');
  assert.equal(h.calls.length,1);
  h.media.matches=true;
  h.listeners.get('change')();
  assert.equal(h.calls[0].cancelled,true);
  h.motion.destroy();
  assert.equal(h.listeners.size,0);
});
test('a new stage with a different total does not animate misleading progress',()=>{
  const h=host(),previous=h.motion.capture();
  h.values['aria-valuemax']='4';
  h.values['aria-valuenow']='0';
  h.motion.enter('reinforcement',{previous});
  assert.deepEqual(h.calls.map(call=>call.name),['main']);
});
test('motion is optional when native animation support is missing',()=>{
  const doc={querySelector:()=>({}),querySelectorAll:()=>[]};
  const motion=createInterfaceMotion(doc,{});
  assert.doesNotThrow(()=>motion.enter('today',{previous:motion.capture()}));
  motion.destroy();
});
