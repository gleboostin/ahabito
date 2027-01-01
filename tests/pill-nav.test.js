import test from 'node:test';
import assert from 'node:assert/strict';
import { createPillNav } from '../dist/pill-nav.js';

class Element {
  constructor(rect={left:0,top:0,width:0,height:0}){this.rect=rect;this.style={};this.handlers=new Map();this.attrs=new Map();this.isConnected=true;this.clientLeft=0;}
  getBoundingClientRect(){return this.rect;}
  addEventListener(name,handler){this.handlers.set(name,handler);}
  removeEventListener(name){this.handlers.delete(name);}
  setAttribute(name,value){this.attrs.set(name,String(value));}
  removeAttribute(name){this.attrs.delete(name);}
  contains(item){return this.items?.includes(item)||item===this;}
}

function fixture(){
  const links=Array.from({length:5},(_,index)=>new Element({left:index*88,top:6,width:82,height:56}));
  const stage=new Element({left:0,top:0,width:440,height:68}),indicator=new Element();
  const doc={hidden:false,addEventListener(){},removeEventListener(){}};
  const win={matchMedia:()=>({matches:false,addEventListener(){},removeEventListener(){}}),addEventListener(){},removeEventListener(){}};
  doc.defaultView=win;
  const nav=new Element({left:0,top:0,width:440,height:68});nav.ownerDocument=doc;nav.items=links;
  nav.querySelector=selector=>selector==='.pill-nav__stage'?stage:selector==='.pill-nav__indicator'?indicator:null;
  nav.querySelectorAll=()=>links;
  return {nav,links,indicator};
}

test('PillNav positions a visible pill, switches active links after suspension and tracks hover',()=>{
  const {nav,links,indicator}=fixture(),pill=createPillNav(nav);
  pill.setActive(2,{animate:false});
  assert.equal(indicator.style.width,'82px');
  assert.equal(indicator.style.height,'56px');
  assert.match(indicator.style.transform,/translate3d\(176px/);
  pill.suspend();pill.setActive(4,{animate:false});
  assert.match(indicator.style.transform,/translate3d\(352px/,'showing another route resumes layout measurement');
  nav.handlers.get('pointerover')({target:{closest:()=>links[1]}});
  assert.equal(links[1].attrs.get('data-hover'),'true');
  assert.equal(links[4].attrs.has('data-hover'),false);
  nav.handlers.get('focusout')({relatedTarget:links[2]});
  assert.equal(links[1].attrs.get('data-hover'),'true','moving within the nav keeps the hover until focusin');
  nav.handlers.get('focusout')({relatedTarget:null});
  assert.equal(links[1].attrs.has('data-hover'),false,'leaving the nav clears the temporary highlight');
  assert.match(indicator.style.transform,/translate3d\(352px/,'the indicator returns to the active route');
  pill.destroy();
  assert.equal(nav.handlers.has('focusout'),false);
});

test('PillNav slides on the tap itself and ignores touch hover around it',()=>{
  const {nav,links,indicator}=fixture(),pill=createPillNav(nav);
  pill.setActive(0,{animate:false});
  nav.handlers.get('pointerover')({pointerType:'touch',target:{closest:()=>links[3]}});
  assert.equal(links[3].attrs.has('data-hover'),false,'a finger does not hover');
  assert.match(indicator.style.transform,/translate3d\(0px/);
  nav.handlers.get('click')({button:0,target:{closest:()=>links[3]}});
  assert.match(indicator.style.transform,/translate3d\(264px/,'the pill moves before the route renders');
  assert.doesNotMatch(indicator.style.transition,/width/,'only compositor-friendly properties animate');
  nav.handlers.get('pointerleave')({pointerType:'touch'});
  assert.match(indicator.style.transform,/translate3d\(264px/,'lifting the finger does not pull the pill back');
  nav.handlers.get('click')({button:0,metaKey:true,target:{closest:()=>links[1]}});
  assert.match(indicator.style.transform,/translate3d\(264px/,'a modified click opens elsewhere and keeps the pill');
  pill.destroy();
  assert.equal(nav.handlers.has('click'),false);
});

test('PillNav hides the pill on a page that owns no tab and shows it again on the next section',()=>{
  const {nav,links,indicator}=fixture(),pill=createPillNav(nav);
  pill.setActive(1,{animate:false});
  assert.equal(indicator.style.opacity,'1');
  pill.setActive(-1,{animate:false});
  assert.equal(indicator.style.opacity,'0');
  nav.handlers.get('pointerover')({target:{closest:()=>links[3]}});
  assert.equal(indicator.style.opacity,'1','hover still previews a section');
  nav.handlers.get('pointerleave')({});
  assert.equal(indicator.style.opacity,'0');
  pill.setActive(4,{animate:false});
  assert.equal(indicator.style.opacity,'1');
  assert.match(indicator.style.transform,/translate3d\(352px/);
});
