'use strict';
(()=>{
  if(!window.wallpaper || !window.createPhotoViewer)return;
  const {files,release,foci,zoom,levels}=window.wallpaper;
  const byId = id => document.getElementById(id);
  const slider = byId('size'), max = files.length-1;
  const fmt = n => n.toLocaleString('en-US');
  const fileSize = n => n>=1073741824 ? (n/1073741824).toFixed(2)+' GB'
    : n<1048576 ? fmt(Math.round(n / 1024))+' KB' : (n / 1048576).toFixed(1)+' MB';
  const download=byId('download'), sample=byId('sample'), copy=byId('copy');
  const canonical=document.querySelector('link[rel=canonical]').href;
  const query=new URLSearchParams(location.search);
  const linkKey = f => f.png?'lossless':String(f.w);
  const original=files.length-2;
  const initial=files.findIndex(f=>linkKey(f)===query.get('size'));
  let selected=initial<0?original:initial;
  slider.max=String(max);
  const viewer=window.createPhotoViewer(files,selected,zoom,levels);
  const stops=files.map(f=>{
    const dot=document.createElement('i');
    byId('ticks').append(dot);
    return dot;
  });
  const endpoints=document.querySelectorAll('[data-step]');
  const subjects=['Lovely','the plush','the card'];
  let detail=0, copyTimer, warmed=-1, requestNumber=0;
  const pictures=new Map(), decoding=new WeakMap();
  // The native JPEG and PNG have the same dimensions, but their samples differ.
  const detailUrl=(n,k)=>'./detail/fixed/'+(files[n].png?'png':files[n].w)+'-'+k+'.webp';
  function load(n,k){
    const src=detailUrl(n,k);
    if(!pictures.has(src)){
      const img=new Image();
      img.alt=''; img.width=768; img.height=384; img.draggable=false;
      img.decoding='sync';
      img.src=src;
      img.addEventListener('error',()=>pictures.delete(src),{once:true});
      pictures.set(src,img);
    }
    const image=pictures.get(src);
    // Resolve only after decode. Replacing an img on load alone can show a
    // blank frame while the browser is still preparing its pixels.
    if(!decoding.has(image)) {
      const ready=image.decode?image.decode():new Promise((resolve,reject)=>{
        if(image.complete){image.naturalWidth?resolve():reject();return}
        image.addEventListener('load',resolve,{once:true});
        image.addEventListener('error',reject,{once:true});
      });
      decoding.set(image,ready.then(()=>true,()=>{
        if(image.complete && image.naturalWidth)return true;
        if(pictures.get(src)===image)pictures.delete(src);
        return false;
      }));
    }
    return image;
  }
  pictures.set(detailUrl(original,0),byId('crop'));
  function sampleAt() {
    const image=load(selected,detail);
    const current=++requestNumber;
    const show=()=>{
      if(current!==requestNumber)return;
      sample.classList.remove('waiting');
      sample.removeAttribute('aria-busy');
      sample.disabled=false;
      image.hidden=false;
      if(byId('crop')!==image) {
        image.id='crop';
        byId('crop').replaceWith(image);
      }
      sample.setAttribute('aria-label','Zoom to '+subjects[detail]+', detail '+(detail+1)+' of '+foci.length);
      byId('detail-title').textContent=zoom+'× detail';
      sample.title='Zoom to '+subjects[detail];
    };
    sample.classList.add('waiting');
    sample.setAttribute('aria-busy','true');
    decoding.get(image).then(ok=>{
      if(current!==requestNumber)return;
      if(ok){show();return}
      sample.classList.remove('waiting');
      sample.removeAttribute('aria-busy');
      sample.disabled=true;
      byId('crop').hidden=true;
      byId('detail-title').textContent='Unavailable';
    });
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
    const file=files[n];
    const format=file.png?'16-bit PNG':n===original?'Original JPEG':'JPEG';
    const size=fileSize(file.size);
    const dim=fmt(file.w)+' × '+fmt(file.h)+' px';
    byId('resolution').textContent=dim;
    byId('format').textContent=format;
    slider.setAttribute('aria-valuetext',(file.png?'Lossless, ':'')+format+', '+fmt(file.w)+' by '+fmt(file.h)+' pixels, '+size);
    byId('fill').style.width=(100*n/max)+'%';
    stops.forEach((s,i)=>s.classList.toggle('active',i<=n));
    endpoints.forEach(el=>el.classList.toggle('selected',Number(el.dataset.step)===n));
    download.download=file.name;
    download.href=release+file.name;
    download.title=dim+' · '+format+' · '+fmt(file.size)+' bytes';
    download.setAttribute('aria-label','Download '+(file.png?'lossless ':'')+format+', '+dim+', '+size);
    byId('action').textContent=file.png?'Download PNG':'Download JPEG';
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
    if(selected!==original)link.searchParams.set('size',linkKey(files[selected]));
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
  // Prime adjacent detail samples only. Broader prefetching waits for slider
  // interaction, and no full download is fetched without an explicit click.
  window.addEventListener('load',()=>{
    if(!navigator.connection?.saveData) {
      const adjacent=()=>{
        for(const i of [selected-1,selected+1])if(files[i])load(i,detail);
      };
      if(window.requestIdleCallback)window.requestIdleCallback(adjacent,{timeout:1800});
      else setTimeout(adjacent,300);
    }
  },{once:true});
  window.addEventListener('pageshow',()=>{if(selected!==+slider.value)choose(selected)});
  window.addEventListener('online',()=>{if(sample.disabled)sampleAt()});
})();
