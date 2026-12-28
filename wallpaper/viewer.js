'use strict';
// The overview remains usable while the visible tiles arrive.
// Positions are fractions of the full frame. Zoom is relative to "Fit".
window.createPhotoViewer = function(files, initial, detailZoom, levels) {
  const byId = id => document.getElementById(id);
  const viewer = byId('viewer'), stage = byId('stage'), photo = byId('photo');
  const canvas = byId('zoomed'), context = canvas.getContext('2d', {alpha:false});
  const minus = byId('minus'), plus = byId('plus'), fit = byId('fit');
  const actual = byId('actual'), expand = byId('expand'), notice = byId('notice');
  const limit = (x, min, max) => Math.max(min, Math.min(x,max));
  const cache = new Map(), pending = new Set(), errors = new Map();
  const aspect = 1.5;
  let selected = initial, z = 1, u = .5, v = .5, width = 0, height = 0, fw = 0;
  let expanded = false, pixelMode = false, mouse, finger, suppressClick = -300;
  let frame = 0, delay = 0, todo = [], needed = new Set(), retry;
  const smallScreen = matchMedia('(pointer: coarse)');
  const jpeg=files.filter(f=>!f.png);
  const png=levels.map(w=>({w,h:w/aspect,png:true,step:files.find(f=>f.png).step}));
  const key = (f,i,j) => (f.png?'png/':'') + f.w + '/' + i + '-' + j;
  const largest=Math.max(...files.map(f=>f.w));
  // Limit zoom by the photograph, not the selected download. Switching to a
  // small file can reveal softness without altering the current composition.
  const maxScale = () => Math.max(detailZoom,largest * 3/fw);
  let presented='';

  function message(s) {
    if (notice.textContent !== s) notice.textContent=s;
    notice.hidden=!s;
  }
  function queuePaint() {
    if(!frame) frame=requestAnimationFrame(paint);
  }
  function schedule(wait=70) {
    clearTimeout(delay);
    todo=[];
    queuePaint();
    delay = setTimeout(() => { delay=0; queuePaint(); }, wait);
  }
  function keepInBounds() {
    z=limit(z,1,maxScale());
    if(z<1.0005) z=1;
    const hx=Math.min(.5,width/(2*fw*z)), hy=Math.min(.5,height*aspect/(2*fw*z));
    u=limit(u,hx,1-hx); v=limit(v,hy,1-hy);
    const reset=z===1;
    stage.classList.toggle('panning',!reset);
    minus.disabled=reset;
    plus.disabled=z>=maxScale()-.001;
    const pct=Math.round(100*z*fw/files[selected].w);
    fit.textContent=reset?'Fit':pct+'%';
    fit.setAttribute('aria-label', (reset?'Fitted':pct+' percent')+'. Fit the whole photograph');
    actual.setAttribute('aria-pressed',pixelMode?'true':'false');
  }
  function resize() {
    width=stage.clientWidth; height=stage.clientHeight;
    if(!width || !height) return;
    fw=Math.min(width,height*aspect);
    if(pixelMode) z=files[selected].w/fw;
    keepInBounds();
    schedule(0);
  }
  function reset() {
    pixelMode=false; z=1; u=.5; v=.5;
    keepInBounds(); schedule(0);
  }
  function center(x,y) {
    return [u+(x-width/2)/(fw*z),v+(y-height/2)*aspect/(fw*z)];
  }
  function zoomTo(value,x=width/2,y=height/2,point=center(x,y)) {
    pixelMode=false;
    z=limit(value,1,maxScale());
    u=point[0]-(x-width/2)/(fw*z);
    v=point[1]-(y-height/2)*aspect/(fw*z);
    keepInBounds(); schedule();
  }
  function native(point) {
    pixelMode=true;
    if(point) [u,v]=point;
    z=files[selected].w/fw;
    keepInBounds(); schedule(0);
  }
  function detail(point) {
    zoomTo(detailZoom,width/2,height/2,point);
  }
  function pan(dx,dy) {
    u-=dx/(fw*z); v-=dy*aspect/(fw*z);
    keepInBounds(); schedule(34);
  }
  function tileRequest(task) {
    const {id,url}=task;
    pending.add(id);
    const image = new Image();
    image.decoding='async';
    image.onload = () => {
      pending.delete(id); errors.delete(id);
      cache.set(id,image);
      queuePaint(); fillQueue();
    };
    image.onerror = () => {
      pending.delete(id);
      const times = (errors.get(id)||0)+1;
      errors.set(id,times);
      if(times===1) {
        clearTimeout(retry);
        retry=setTimeout(queuePaint,550);
      } else queuePaint();
      fillQueue();
    };
    image.src = url+(errors.has(id)?'?retry=1':'');
  }
  function fillQueue() {
    while(pending.size < 4 && todo.length){
      const task=todo.shift();
      if(needed.has(task.id) && !cache.has(task.id) && !pending.has(task.id)) tileRequest(task);
    }
  }
  function coverTiles(f,rect) {
    const whole=!f.png && f.w<2880;
    const {x,y,w,h}=rect, dx=whole?f.w:f.step,dy=whole?f.h:f.step;
    const l=Math.max(0,Math.floor(-x*f.w/(w*dx)));
    const r=Math.min(Math.ceil(f.w/dx),Math.ceil((canvas.width-x)*f.w/(w*dx)));
    const t=Math.max(0,Math.floor(-y*f.h/(h*dy)));
    const b=Math.min(Math.ceil(f.h/dy),Math.ceil((canvas.height-y)*f.h/(h*dy)));
    const out=[];
    for(let j=t;j<b;j++)for(let i=l;i<r;i++) {
      const left=Math.round(x+i*dx*w/f.w), top=Math.round(y+j*dy*h/f.h);
      const right=Math.round(x+Math.min(1,(i+1)*dx/f.w)*w);
      const bottom=Math.round(y+Math.min(1,(j+1)*dy/f.h)*h);
      const id=key(f,i,j);
      out.push({id,x:left,y:top,w:right-left,h:bottom-top,
        distance:Math.hypot(left+right-canvas.width,top+bottom-canvas.height),
        url:whole?'./preview/'+f.w+'.jpg':'./tiles/'+id+(f.png?'.webp':'.jpg')});
    }
    return out;
  }
  function drawReady(tiles){
    for(const t of tiles){
      const img=cache.get(t.id);
      if(!img)continue;
      context.drawImage(img,t.x,t.y,t.w,t.h);
      cache.delete(t.id); cache.set(t.id,img);
    }
  }
  function paint(){
    frame=0;
    if(!fw)return;
    const file=files[selected];
    const overview=photo.complete && photo.naturalWidth>0;
    // A pending overview is not a failed overview. Leave bandwidth for it on
    // slow connections. A real image error still falls back to visible tiles.
    if(z===1 && (!photo.complete || (file.w>1920 && overview))) {
      canvas.hidden=true;
      presented='';
      stage.removeAttribute('aria-busy');
      needed.clear(); todo=[]; message('');
      return;
    }
    // Keep memory independent of the 241 MP source. Only the viewport is drawn.
    const budget=smallScreen.matches?2900000:5200000;
    const d=Math.min(devicePixelRatio||1,2.5,Math.sqrt(budget/(width*height)));
    const cw=Math.round(width*d), ch=Math.round(height*d);
    if(canvas.width!==cw) canvas.width=cw;
    if(canvas.height!==ch) canvas.height=ch;
    const w=Math.round(fw*z*d),h=Math.round(w/aspect);
    const rect={x:Math.round(cw/2-w*u),y:Math.round(ch/2-h*v),w,h};
    const pyramid=file.png?png:jpeg;
    const top=file.png?png.length-1:selected;
    let level=pyramid.findIndex(f=>f.w>=w*.98);
    if(level<0 || level>top || pixelMode || file.w<=1920)level=top;
    if(!file.png && z>1 && !pixelMode && level<2 && top>1 && overview)level=-1;
    const tiles=level<0?[]:coverTiles(pyramid[level],rect);
    needed=new Set(tiles.map(t=>t.id));
    const waiting=tiles.some(t=>!cache.has(t.id));
    const missing=tiles.some(t=>errors.get(t.id)>=2);
    const view=[cw,ch,rect.x,rect.y,w,h,expanded].join('/');
    // Keep a registered frame during a switch. Compare complete files instead
    // of flashing a soft overview or a patchwork of formats between stops.
    if(!waiting || missing || presented!==view){
      context.fillStyle=expanded?'#10110f':'#f4f4f3';
      context.fillRect(0,0,cw,ch);
      context.imageSmoothingEnabled=true;
      context.imageSmoothingQuality='medium';
      if(overview)context.drawImage(photo,rect.x,rect.y,w,h);
      canvas.hidden=false;
      if(waiting) {
        for(let i=Math.max(file.png?0:2,level-2);i<level;i++) drawReady(coverTiles(pyramid[i],rect));
      }
      drawReady(tiles);
      presented=waiting?'':view;
    }
    if(waiting && !missing)stage.setAttribute('aria-busy','true');
    else stage.removeAttribute('aria-busy');
    const maxCache=Math.max(smallScreen.matches?13:27,tiles.length+5);
    for(const id of cache.keys()){
      if(cache.size<=maxCache)break;
      if(!needed.has(id))cache.delete(id);
    }
    if(!delay){
      todo=tiles.filter(t=>!cache.has(t.id)&&!pending.has(t.id)&&(errors.get(t.id)||0)<2)
        .sort((a,b)=>a.distance-b.distance);
      fillQueue();
    }
    message(missing?'Detail unavailable. Tap to retry.':'');
  }
  function retryTiles() {errors.clear(); schedule(0)}
  window.addEventListener('online',retryTiles);
  notice.addEventListener('click',e=>{e.stopPropagation();retryTiles()});
  photo.addEventListener('load',queuePaint);
  photo.addEventListener('error',()=>schedule(0));
  function setFile(index){
    if(files[index].w!==files[selected].w)pixelMode=false;
    selected=index;
    keepInBounds();schedule(105);
  }
  // Immersive view also works in phone browsers without a fullscreen API.
  function fullscreen(on){
    if(expanded===on)return;
    expanded=on;
    viewer.classList.toggle('expanded',on);
    document.body.classList.toggle('immersive',on);
    for(const element of document.querySelectorAll('.mast,.title,#options')) element.inert=on;
    const text=on?'Exit full screen':'Full screen';
    expand.querySelector('span').textContent=text;
    expand.setAttribute('aria-label',text);
    expand.setAttribute('aria-expanded',String(on));
    if(on) {
      viewer.setAttribute('role','dialog');viewer.setAttribute('aria-modal','true');
      if(viewer.requestFullscreen && document.fullscreenEnabled) {
        viewer.requestFullscreen().catch(()=>{ /* CSS view remains active. */ });
      }
    } else {
      viewer.removeAttribute('aria-modal');viewer.removeAttribute('role');
      if(document.fullscreenElement===viewer)document.exitFullscreen().catch(()=>{});
    }
    resize();
    (on?stage:expand).focus({preventScroll:true});
  }
  document.addEventListener('fullscreenchange',()=>{
    if(expanded && !document.fullscreenElement)fullscreen(false);
    else resize();
  });
  expand.addEventListener('click',()=>fullscreen(!expanded));
  fit.addEventListener('click',reset);
  minus.addEventListener('click',()=>zoomTo(z/1.6));
  plus.addEventListener('click',()=>zoomTo(z*1.6));
  actual.addEventListener('click',()=>pixelMode?reset():native());
  const position=p=>{
    const rect=stage.getBoundingClientRect();
    return [p.clientX-rect.left,p.clientY-rect.top];
  };
  function tap(point) {
    if(performance.now()-suppressClick<270)return;
    suppressClick=performance.now();
    if(z>1.02)reset();
    else zoomTo(2.6,width/2,height/2,center(...point));
  }
  stage.addEventListener('wheel',e=>{
    if(e.target===notice || !e.deltaY || (z===1 && e.deltaY>0 && !expanded))return;
    if(!expanded && z===1 && !e.ctrlKey && window.scrollY>34 && innerHeight<stage.clientHeight+135)return;
    e.preventDefault();
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?200:1);
    zoomTo(z*Math.exp(limit(-delta*(e.ctrlKey ? .01 : .0025),-.65,.65)),...position(e));
  },{passive:false});
  stage.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch'||e.button!==0||e.target===notice)return;
    stage.setPointerCapture(e.pointerId);
    const p=position(e);
    mouse={id:e.pointerId,start:p,point:p,drag:false};
    if(z>1)stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove',e=>{
    if(!mouse||mouse.id!==e.pointerId)return;
    const p=position(e);
    if(Math.hypot(p[0]-mouse.start[0],p[1]-mouse.start[1])>3)mouse.drag=true;
    if(mouse.drag && z>1)pan(p[0]-mouse.point[0],p[1]-mouse.point[1]);
    mouse.point=p;
  });
  function mouseEnd(e) {
    if(!mouse||mouse.id!==e.pointerId)return;
    if(!mouse.drag && e.type==='pointerup')tap(mouse.start);
    mouse=null;stage.classList.remove('dragging');schedule(0);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,mouseEnd);
  function gesture(e) {
    const a=position(e.touches[0]);
    if(e.touches.length===1)return {x:a[0],y:a[1],d:0};
    const b=position(e.touches[1]);
    return {x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,d:Math.hypot(a[0]-b[0],a[1]-b[1])};
  }
  function start(e) {
    if(e.target===notice || !e.touches.length)return;
    const {x,y,d}=gesture(e);
    finger={x,y,d,z,point:center(x,y),moving:d>0||e.type==='touchend'};
  }
  stage.addEventListener('touchstart',start,{passive:true});
  stage.addEventListener('touchmove',e=>{
    if(!finger||!e.touches.length)return;
    const {x,y,d}=gesture(e);
    const dx=x-finger.x,dy=y-finger.y;
    if(Math.hypot(dx,dy)>5||d)finger.moving=true;
    if(d||expanded||z>1){
      if(e.cancelable)e.preventDefault();
      if(d && finger.d)zoomTo(finger.z*d/finger.d,x,y,finger.point);
      else if(finger.moving) {pan(dx,dy);finger.x=x;finger.y=y}
    }
  },{passive:false});
  stage.addEventListener('touchend',e=>{
    if(!finger)return;
    if(e.touches.length){start(e);return}
    if(!finger.moving)tap([finger.x,finger.y]);
    finger=null;schedule(0);
  },{passive:true});
  stage.addEventListener('touchcancel',()=>{finger=null});
  stage.tabIndex=0;
  stage.setAttribute('role','group');
  stage.setAttribute('aria-label','Photo zoom. Use plus and minus to zoom, arrows to pan, zero to fit.');
  document.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='Escape' && expanded){e.preventDefault();fullscreen(false);return}
    if(!expanded&&!viewer.contains(e.target))return;
    if(e.key==='+'||e.key==='=')zoomTo(z*1.6);
    else if(e.key==='-')zoomTo(z/1.6);
    else if(e.key==='0'||e.key==='Escape')reset();
    else if(e.key==='1')native();
    else if(e.key==='ArrowLeft' && z>1)pan(65,0);
    else if(e.key==='ArrowRight' && z>1)pan(-65,0);
    else if(e.key==='ArrowUp' && z>1)pan(0,65);
    else if(e.key==='ArrowDown' && z>1)pan(0,-65);
    else if((e.key==='Enter'||e.key===' ')&&e.target===stage)z>1?reset():zoomTo(2.6);
    else return;
    e.preventDefault();
  });
  new ResizeObserver(resize).observe(stage);
  resize();
  return {setFile,detail};
};
