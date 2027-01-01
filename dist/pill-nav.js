// Lightweight DOM adaptation of React Bits PillNav. Native links and the
// existing no-framework application remain intact; only the moving pill is
// animated, with reduced-motion, resize, visibility and keyboard support.
const noop=()=>{};
const ease='cubic-bezier(.22,1,.36,1)';

export function createPillNav(nav){
  const stage=nav?.querySelector?.('.pill-nav__stage');
  const indicator=nav?.querySelector?.('.pill-nav__indicator');
  const links=Array.from(nav?.querySelectorAll?.('[data-nav-key]') || []);
  const doc=nav?.ownerDocument, win=doc?.defaultView;
  // A partial host (for example during route teardown) is inert. Check style
  // explicitly so a delayed font/resize callback cannot write into a stub node.
  if(!stage || !indicator?.style || !links.length || !win)return {setActive:noop,refresh:noop,suspend:noop,destroy:noop};
  const media=win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let active=0, hovered=-1, reduced=!!media?.matches, paused=false, destroyed=false;
  const measure=()=>{
    if(destroyed||paused||doc.hidden||!nav.isConnected||!nav.getBoundingClientRect().width)return;
    const index=hovered>=0?hovered:active;
    const target=index>=0?links[Math.min(index,links.length-1)]:null;
    // A page outside the primary sections has no pill.
    if(!target){indicator.style.opacity='0';return;}
    const outer=stage.getBoundingClientRect(), box=target.getBoundingClientRect();
    indicator.style.width=`${box.width}px`;
    indicator.style.height=`${box.height}px`;
    indicator.style.transform=`translate3d(${box.left-outer.left-stage.clientLeft}px,${box.top-outer.top-stage.clientTop}px,0)`;
    indicator.style.opacity='1';
  };
  const setActive=(index,{animate=true}={})=>{
    if(!Number.isInteger(index))return;
    // A hidden route suspends layout reads. The next visible route must be
    // allowed to measure the active pill again.
    paused=false;
    active=index<0?-1:Math.min(index,links.length-1);
    indicator.style.transition=animate&&!reduced?`transform .36s ${ease},opacity .12s ease`:'none';
    measure();
  };
  // A finger has no hover: on touch, pointerover/pointerleave arrive around the
  // tap itself and would pull the pill back to the old route before the new one
  // renders. Touch and pen taps move the pill through onTap instead.
  const touchLike=event=>event?.pointerType==='touch'||event?.pointerType==='pen';
  const onOver=event=>{
    if(touchLike(event))return;
    const link=event.target.closest?.('[data-nav-key]');
    if(!link||!nav.contains(link))return;
    hovered=links.indexOf(link);if(hovered<0)return;
    links.forEach(item=>item===link?item.setAttribute('data-hover','true'):item.removeAttribute('data-hover'));
    indicator.style.transition=reduced?'none':`transform .32s ${ease},opacity .12s ease`;
    measure();
  };
  const onLeave=event=>{if(touchLike(event))return;hovered=-1;links.forEach(item=>item.removeAttribute('data-hover'));measure();};
  const onFocusOut=event=>{if(!nav.contains(event.relatedTarget))onLeave();};
  // Start the slide on the tap itself, before the route renders. The transform
  // transition then runs on the compositor while the new page is being built.
  const onTap=event=>{
    if(event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const link=event.target.closest?.('[data-nav-key]');
    const index=link&&nav.contains(link)?links.indexOf(link):-1;
    if(index<0)return;
    hovered=-1;links.forEach(item=>item.removeAttribute('data-hover'));
    setActive(index);
  };
  const onVisibility=()=>{paused=doc.hidden;if(!paused)measure();};
  const onReduced=event=>{reduced=event.matches;setActive(active,{animate:false});};
  nav.addEventListener('pointerover',onOver);
  nav.addEventListener('focusin',onOver);
  nav.addEventListener('focusout',onFocusOut);
  nav.addEventListener('pointerleave',onLeave);
  nav.addEventListener('click',onTap);
  doc.addEventListener('visibilitychange',onVisibility);
  media?.addEventListener?.('change',onReduced);
  const observer=win.ResizeObserver?new win.ResizeObserver(measure):null;
  observer?.observe(stage);observer?.observe(links[0]);
  win.addEventListener('resize',measure,{passive:true});
  doc.fonts?.ready?.then(()=>{if(!destroyed)measure();}).catch?.(noop);
  measure();
  return {setActive,refresh:measure,suspend(){paused=true;},destroy(){
    if(destroyed)return;destroyed=true;observer?.disconnect();win.removeEventListener('resize',measure);
    doc.removeEventListener('visibilitychange',onVisibility);media?.removeEventListener?.('change',onReduced);
    nav.removeEventListener('pointerover',onOver);nav.removeEventListener('focusin',onOver);nav.removeEventListener('focusout',onFocusOut);nav.removeEventListener('pointerleave',onLeave);nav.removeEventListener('click',onTap);
  }};
}
