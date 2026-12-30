import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSurfaceMotion,createTutorMotion} from '../dist/reactbits-motion.js';
import {createInterfaceMotion} from '../dist/interface-motion.js';

function fixture(reduced = false) {
  const calls=[], mediaListeners=new Map(), docListeners=new Map(), frames=new Map();
  let sequence=0;
  const media={matches:reduced,addEventListener:(key,fn)=>mediaListeners.set(key,fn),removeEventListener:key=>mediaListeners.delete(key)};
  const host={matchMedia:()=>media,requestAnimationFrame:fn=>{const id=++sequence;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id)};
  const doc={defaultView:host,hidden:false,addEventListener:(key,fn)=>docListeners.set(key,fn),removeEventListener:key=>docListeners.delete(key)};
  function element(name,value='') {
    const attrs=new Map();
    return {name,textContent:value,isConnected:true,dataset:{},
      getAttribute:key=>attrs.has(key)?attrs.get(key):null,setAttribute:(key,value)=>attrs.set(key,String(value)),removeAttribute:key=>attrs.delete(key),
      animate(keyframes,options){const call={name,keyframes,options,cancelled:false};calls.push(call);return{cancel(){call.cancelled=true;}};},
    };
  }
  const flush=time=>{for(const [id,fn] of [...frames]){frames.delete(id);fn(time);}};
  return {doc,host,media,mediaListeners,docListeners,frames,calls,element,flush};
}

test('AnimatedContent adaptation reveals separate sections with bounded stagger and no text blur',()=>{
  const h=fixture(),motion=createSurfaceMotion(h.doc,h.host);
  motion.reveal(Array.from({length:12},(_,i)=>h.element(String(i))));
  assert.equal(h.calls.length,8);
  assert.deepEqual(h.calls.map(call=>call.options.delay),[0,45,90,135,180,180,180,180]);
  assert.ok(h.calls.every(call=>call.options.duration===360 && call.options.fill==='backwards'));
  assert.ok(h.calls.every(call=>call.keyframes.every(frame=>!('filter' in frame) && !('height' in frame) && !('width' in frame))));
  motion.destroy();
  assert.ok(h.calls.every(call=>call.cancelled));
  assert.equal(h.mediaListeners.size,0);assert.equal(h.docListeners.size,0);
});

test('CountUp keeps the true accessible result and restores exact text and old label on finish',()=>{
  const h=fixture(),motion=createSurfaceMotion(h.doc,h.host),number=h.element('xp','1 200');
  number.setAttribute('data-count-up','1200');number.setAttribute('aria-label','1200 очков опыта');
  motion.countUp([number]);
  assert.equal(number.textContent,'0');
  assert.equal(number.getAttribute('aria-label'),'1200 очков опыта');
  h.flush(0);assert.equal(number.textContent,'0');
  h.flush(250);assert.ok(Number(number.textContent.replace(/\s/g,''))>1000 && Number(number.textContent.replace(/\s/g,''))<1200);
  assert.match(number.textContent,/^1 \d{3}$/,'grouping is preserved while the value moves');
  h.flush(520);assert.equal(number.textContent,'1 200');
  assert.equal(number.getAttribute('aria-label'),'1200 очков опыта');
  assert.equal(h.frames.size,0);motion.destroy();
});

test('CountUp ignores a duplicate active request, keeps labels intact and settles detached nodes',()=>{
  const h=fixture(),motion=createSurfaceMotion(h.doc,h.host),number=h.element('xp','100');
  number.setAttribute('data-count-up','100');
  const labelled=h.element('label','100 уроков');labelled.setAttribute('data-count-up','100');
  motion.countUp([number,labelled]);motion.countUp([number]);
  assert.equal(h.frames.size,1,'only one frame loop per statistic');
  assert.equal(labelled.textContent,'100 уроков');
  assert.equal(number.getAttribute('aria-label'),'100');
  h.flush(0);number.isConnected=false;h.flush(100);
  assert.equal(number.textContent,'100');assert.equal(number.getAttribute('aria-label'),null);
  assert.equal(h.frames.size,0);motion.destroy();
});

test('hidden/reduced-motion or destroyed counters settle immediately and leave no frame work',()=>{
  for(const reason of ['hidden','reduced','destroy']){
    const h=fixture(),motion=createSurfaceMotion(h.doc,h.host),number=h.element('lessons','24');
    number.setAttribute('data-count-up','24');motion.countUp([number]);h.flush(0);assert.equal(number.textContent,'0');
    if(reason==='hidden'){h.doc.hidden=true;h.docListeners.get('visibilitychange')();}
    if(reason==='reduced'){h.media.matches=true;h.mediaListeners.get('change')();}
    if(reason==='destroy')motion.destroy();
    assert.equal(number.textContent,'24');assert.equal(number.getAttribute('aria-label'),null);assert.equal(h.frames.size,0);
    motion.reveal([number]);motion.countUp([number]);assert.equal(h.frames.size,0);assert.equal(h.calls.length,0);
    motion.destroy();
  }
});

test('CountUp leaves zero, invalid and initially reduced-motion statistics unchanged',()=>{
  for(const reduced of [false,true]){
    const h=fixture(reduced),motion=createSurfaceMotion(h.doc,h.host);
    const values=(reduced?['25']:['0','-1','bad','3.5']).map(value=>{const node=h.element(value,value);node.setAttribute('data-count-up',value);return node;});
    motion.countUp(values);assert.equal(h.frames.size,0);
    assert.deepEqual(values.map(x=>x.textContent),reduced?['25']:['0','-1','bad','3.5']);motion.destroy();
  }
});

test('tutor animates only new message IDs, never replaying history on pending or ordinary rerenders',()=>{
  const h=fixture();let nodes=[];
  const panel=h.element('panel'),pending=h.element('pending'),welcome=h.element('welcome');
  const root={ownerDocument:h.doc,querySelector:selector=>selector==='.tutor-pending'?pending:selector==='.tutor-welcome'?welcome:panel,querySelectorAll:selector=>selector==='[data-message-id]'?nodes:[]};
  const motion=createTutorMotion(root);
  motion.afterRender({messageIds:[]});assert.equal(h.calls.length,0,'route entrance owns first render');
  nodes=[h.element('question')];nodes[0].dataset.messageId='1';
  motion.afterRender({messageIds:[1],pending:true});assert.deepEqual(h.calls.map(x=>x.name),['question','pending']);
  motion.afterRender({messageIds:[1],pending:true});assert.equal(h.calls.length,2);
  assert.ok(h.calls.every(call=>call.cancelled),'replaced DOM does not keep invisible animations running');
  nodes=[h.element('question replacement'),h.element('answer')];nodes[0].dataset.messageId='1';nodes[1].dataset.messageId='2';
  motion.afterRender({messageIds:[1,2],pending:false});assert.deepEqual(h.calls.map(x=>x.name),['question','pending','answer']);
  motion.afterRender({messageIds:[1,2],pending:false});assert.equal(h.calls.length,3);
  motion.afterRender({collapsed:true,messageIds:[1,2]});assert.equal(h.calls.at(-1).name,'panel');
  assert.equal(h.calls.at(-1).options.duration,260);
  motion.afterRender({collapsed:false,messageIds:[1,2]});assert.equal(h.calls.length,5);
  motion.afterRender({messageIds:[]});assert.equal(h.calls.at(-1).name,'welcome');
  motion.destroy();assert.equal(h.docListeners.size,0);assert.equal(h.mediaListeners.size,0);
  motion.afterRender({messageIds:[1]});assert.equal(h.calls.length,6);
});

test('interface uses marked top-level sections without double animating nested marks',()=>{
  const h=fixture(),parent=h.element('header'),child=h.element('nested'),stats=h.element('stats');
  parent.contains=node=>node===child;
  const main={querySelectorAll:selector=>selector==='[data-motion-item]'?[parent,child,stats]:[]};
  h.doc.querySelector=()=>main;h.doc.querySelectorAll=()=>[];
  const motion=createInterfaceMotion(h.doc,h.host);motion.enter('account');
  assert.deepEqual(h.calls.map(x=>x.name),['header','stats']);
  motion.enter('account');assert.equal(h.calls.length,2);
  motion.destroy();
});
