'use strict';
// node _wallpaper/verify.cjs ORIGINAL.jpg DELIVERY_DIR
// Compare every decoded RGB scanline and every detail inset to the download.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const sharp=require('sharp');
const {pngTiles,original}=require('./png-tiles.cjs');
const {compare}=require('./comparison.cjs');
const master=path.resolve(process.argv[2]), root=path.resolve(process.argv[3]);
const web=path.resolve(__dirname,'..','wallpaper');
const data=JSON.parse(fs.readFileSync(path.join(web,'files.js'),'utf8').split(' = ')[1].trim().slice(0,-1));
const sha=async p=>{
  const h=createHash('sha256');
  for await(const chunk of fs.createReadStream(p)) h.update(chunk);
  return h.digest('hex');
};
const pixels=async (p,w,h)=>{
  const im=sharp(p,{limitInputPixels:241000000,failOn:'warning'});
  const meta=await im.metadata();
  assert.equal(meta.width,w,p);
  assert.equal(meta.height,h,p);
  const {data:rgb,info}=await im.raw().toBuffer({resolveWithObject:true});
  assert.equal(info.channels,3,p);
  return rgb;
};
async function verify(file){
  const {w,h,step}=file;
  const p=path.join(root,file.name);
  assert.equal(fs.statSync(p).size,file.size);
  assert.equal(await sha(p),file.sha256);
  assert.equal(w*2,h*3);
  const rgb=await pixels(p,w,h);
  const part=async(name,x,y,width,height)=>{
    const block=await pixels(path.join(web,name),width,height);
    for(let row=0;row<height;row++){
      const pos=((y+row)*w+x)*3;
      assert.equal(block.compare(rgb,pos,pos+width*3,row*width*3,(row+1)*width*3),0,name+' differs at line '+row);
    }
  };
  let n=0;
  if(w<2880) assert.equal(await sha(path.join(web,'preview',w+'.jpg')),file.sha256);
  else for(let j=0;j<h;j+=step)for(let i=0;i<w;i+=step){
    await part('tiles/'+w+'/'+(i/step)+'-'+(j/step)+'.jpg',i,j,Math.min(step,w-i),Math.min(step,h-j)); n++;
  }
  for(const [k,[u,v]] of data.foci.entries()){
    const {view}=file;
    await part('detail/'+w+'-'+k+'.jpg',8*Math.round((u*w-view/2)/8),8*Math.round((v*h-view/4)/8),view,view/2);
  }
  console.log(w,'complete,',n,'tiles,',data.foci.length,'details');
  return n;
}
(async()=>{
  sharp.cache(false);sharp.concurrency(2);
  const jpeg=data.files.filter(f=>!f.png);
  assert.equal(await sha(master),jpeg.at(-1).sha256);
  assert.equal(jpeg.length,8);
  assert.equal(data.files.length,9);
  assert.equal(data.zoom,11);
  const png=path.join(root,original.name);
  assert.equal(fs.readFileSync(png+'.sha256','utf8').trim(),original.sha256+'  '+original.name);
  assert.equal(fs.readFileSync(path.join(root,'SHA256SUMS.txt'),'utf8').trim(),jpeg.map(f=>f.sha256+'  '+f.name).join('\n'));
  let total=0;
  for(const file of jpeg)total+=await verify(file);
  assert.equal(total,676);
  console.log(total,'JPEG tiles checked without pixel differences');
  await compare(png,true);
  await pngTiles(png,true);
})().catch(e=>{console.error(e);process.exitCode=1});
