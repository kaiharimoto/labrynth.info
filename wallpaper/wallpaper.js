'use strict';
(()=>{
  if(!window.wallpaper || !window.createPhotoViewer)return;
  const {files,release,foci}=window.wallpaper;
  const byId = id => document.getElementById(id);
  const slider = byId('size'), max = files.length-1;
  const fmt = n => n.toLocaleString('en-US');
  const fileSize = n => n<1048576 ? fmt(Math.round(n / 1024))+' KB' : (n / 1048576).toFixed(1)+' MB';
  const download=byId('download'), sample=byId('sample'), copy=byId('copy');
  const canonical=document.querySelector('link[rel=canonical]').href;
  const query=new URLSearchParams(location.search);
  const initial=files.findIndex(f=>String(f.w)===query.get('size'));
  let selected=initial<0?max:initial;
  slider.max=String(max);
  const viewer=window.createPhotoViewer(files,selected);
  const stops=files.map(f=>{
    const dot=document.createElement('i');
    byId('ticks').append(dot);
    return dot;
  });
  const endpoints=document.querySelectorAll('[data-step]');
  const subjects=['Lovely','the plush','the card'];
  let detail=0, copyTimer, warmed=-1, requestNumber=0;
  const pictures=new Map();
  const detailUrl=(n,k)=>'./detail/'+files[n].w+'-'+k+(files[n].view>768?'.webp':'.jpg');
  function load(n,k){
    const src=detailUrl(n,k);
    if(!pictures.has(src)){
      const img=new Image();
      img.alt=''; img.width=files[n].view; img.height=files[n].view/2; img.draggable=false;
      img.decoding='async';
      img.src=src;
      img.addEventListener('error',()=>pictures.delete(src),{once:true});
      pictures.set(src,img);
    }
    return pictures.get(src);
  }
  pictures.set(detailUrl(max,0),byId('crop'));
  function sampleAt() {
    const image=load(selected,detail);
    const current=++requestNumber;
    const show=()=>{
      if(current!==requestNumber)return;
      sample.classList.remove('waiting');
      sample.disabled=false;
      image.hidden=false;
      if(byId('crop')!==image) {
        image.id='crop';
        byId('crop').replaceWith(image);
      }
      sample.setAttribute('aria-label','Zoom to '+subjects[detail]+', detail '+(detail+1)+' of '+foci.length);
      byId('detail-title').textContent=Math.round(files[selected].w/files[selected].view)+'× detail';
      sample.title='Zoom to '+subjects[detail];
    };
    if(image.complete && image.naturalWidth)show();
    else {
      sample.classList.add('waiting');
      image.onload=show;
      image.onerror=()=>{
        if(current!==requestNumber)return;
        sample.classList.remove('waiting');
        sample.disabled=true;
        byId('crop').hidden=true;
      };
    }
  }
  function prime(){
    if(warmed===detail)return;
    warmed=detail;
    for(let d=1;d<files.length;d++){
      if(selected-d>=0) load(selected-d,detail);
      if(selected+d<=max) load(selected+d,detail);
    }
  }
  function choose(n) {
    if(!files[n])return;
    selected=n;
    slider.value=String(n);
    const file=files[n], original=n===max;
    const size=fileSize(file.size);
    const dim=fmt(file.w)+' × '+fmt(file.h)+' px';
    byId('resolution').textContent=dim;
    slider.setAttribute('aria-valuetext',(original?'Original, ':'')+fmt(file.w)+' by '+fmt(file.h)+' pixels, '+size);
    byId('fill').style.width=(100*n/max)+'%';
    stops.forEach((s,i)=>s.classList.toggle('active',i<=n));
    endpoints.forEach(el=>el.classList.toggle('selected',Number(el.dataset.step)===n));
    download.download=file.name;
    download.href=release+file.name;
    download.title=dim+' · JPEG · '+fmt(file.size)+' bytes';
    download.setAttribute('aria-label','Download '+(original?'original ':'')+'JPEG, '+dim+', '+size);
    byId('action').textContent=original?'Download original':'Download JPEG';
    byId('bytes').textContent=size;
    sampleAt();
    viewer.setFile(n);
    clearTimeout(copyTimer);
    copy.querySelector('span').textContent='Copy link';
  }
  function other(d){
    detail=(detail+foci.length+d)%foci.length;
    sampleAt();
    prime();
  }
  byId('next').addEventListener('click',()=>other(1));
  byId('prev').addEventListener('click',()=>other(-1));
  sample.addEventListener('click',()=>{
    viewer.detail(foci[detail]);
    const r=byId('stage').getBoundingClientRect();
    if(r.top<0 || r.bottom>innerHeight)byId('stage').scrollIntoView({block:'center'});
  });
  slider.addEventListener('input',()=>choose(Number(slider.value)));
  for(const e of ['focus','pointerenter','touchstart'])slider.addEventListener(e,prime,{passive:true});
  for(const el of endpoints)el.addEventListener('click',()=>{choose(Number(el.dataset.step));prime()});
  copy.addEventListener('click',async()=>{
    const link=new URL(canonical);
    if(selected!==max)link.searchParams.set('size',String(files[selected].w));
    try{
      await navigator.clipboard.writeText(link.href);
      copy.querySelector('span').textContent='Copied';
      clearTimeout(copyTimer);
      copyTimer=setTimeout(()=>copy.querySelector('span').textContent='Copy link',2000);
    } catch {
      window.prompt('Copy the wallpaper link',link.href);
    }
  });
  document.documentElement.classList.add('js');
  choose(selected);
  // Preload small, pixel-for-pixel samples after the photograph becomes usable.
  // No full download is fetched until the visitor requests it.
  window.addEventListener('load',()=>{
    if(!navigator.connection?.saveData) {
      if(window.requestIdleCallback)window.requestIdleCallback(prime,{timeout:1800});
      else setTimeout(prime,300);
    }
  },{once:true});
  window.addEventListener('pageshow',()=>{if(selected!==+slider.value)choose(selected)});
})();
