// The rush into a table on the sheet page, and the pull back out again.
// A copy of the page moves over the real screen, which changes at once
// underneath, so saving, focus and Back never wait for the animation.
const MIN=2, MAX=3.5; // full-width tables need the minimum, sharpness the maximum
const clamp=(n,low,high)=>Math.min(high,Math.max(low,n));

// Boxes are {x,y,w,h} measured from the view's top left corner.
export function zoomFrame(region,page,view) {
  const scale=clamp(Math.min(view.w/region.w,view.h/region.h),MIN,MAX);
  const axis=(at,size,pageAt,pageSize,room)=>{
    const from=at+size/2, middle=room/2;
    // Rather not run past the edge of the page when it can fill the view.
    const wanted=pageSize*scale<room ? middle :
      clamp(middle,room-scale*(pageAt+pageSize-from),scale*(from-pageAt));
    // But a table only ever moves towards the middle, or grows where it is.
    return clamp(wanted,Math.min(from,middle),Math.max(from,middle))-scale*from;
  };
  return {scale,x:axis(region.x,region.w,page.x,page.w,view.w),y:axis(region.y,region.h,page.y,page.h,view.h)};
}

let stop=()=>{};
export const stopZoom=()=>stop();

// Copies what is on screen now. Returns null when there is nothing to zoom.
export function captureZoom(root,key) {
  const region=[...root.querySelectorAll('.map-section')].find(b=>b.dataset.section===key);
  if (!region || !root.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const outer=root.getBoundingClientRect();
  const top=Math.max(outer.top,root.querySelector('header').getBoundingClientRect().bottom);
  const view={w:root.clientWidth,h:outer.bottom-top};
  const box=el=>{const r=el.getBoundingClientRect();return {x:r.left-outer.left,y:r.top-top,w:r.width,h:r.height};};
  if (view.h<=0) return null;
  const page=root.querySelector('.original-page');
  const layer=document.createElement('div'), scene=document.createElement('div');
  layer.className='zoom-layer';
  scene.className='sheet-map';
  layer.setAttribute('aria-hidden','true');
  layer.inert=true;
  Object.assign(layer.style,{left:outer.left+'px',top:top+'px',width:view.w+'px',height:view.h+'px'});
  for (const el of [...root.querySelectorAll('main>nav,.sheet-map>p'),page]) {
    const copy=el.cloneNode(true), at=box(el);
    Object.assign(copy.style,{position:'absolute',margin:0,left:at.x+'px',top:at.y+'px',width:at.w+'px',height:at.h+'px'});
    // A copied canvas starts blank.
    const drawn=el.querySelectorAll('canvas');
    copy.querySelectorAll('canvas').forEach((c,i)=>c.getContext('2d').drawImage(drawn[i],0,0));
    copy.querySelectorAll('.map-section').forEach(b=>b.remove());
    scene.append(copy);
  }
  layer.append(scene);
  return {layer,scene,frame:zoomFrame(box(region),box(page),view)};
}

export function playZoom(root,{layer,scene,frame},out=false) {
  stop();
  const near=`translate(${frame.x}px,${frame.y}px) scale(${frame.scale})`;
  root.querySelector('main').append(layer);
  const time={duration:out?280:350,fill:'both'};
  const moves=out ? [
    scene.animate({transform:[near,'none']},{...time,easing:'cubic-bezier(.15,.6,.4,1)'}),
    scene.animate({opacity:[0,1,1],offset:[0,.3,1]},time),
  ] : [
    scene.animate({transform:['none',near]},{...time,easing:'cubic-bezier(.6,0,.85,.4)'}),
    layer.animate({opacity:[1,1,0],offset:[0,.65,1]},time),
  ];
  const end=()=>{
    if (stop!==end) return;
    stop=()=>{};
    clearTimeout(late);
    window.removeEventListener('resize',end);
    moves.forEach(m=>m.cancel());
    layer.remove();
  };
  const late=setTimeout(end,time.duration+300);
  stop=end;
  moves[0].onfinish=end;
  window.addEventListener('resize',end);
}
