'use strict';
// The same area of the original photograph at every stop, including fractional
// source pixels in the smaller files. Read the JPEG evidence crops or PNG directly.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const {original,side,zoomLevels,checkPng,displayPixels} = require('./png-tiles.cjs');
const web = path.resolve(__dirname,'..','wallpaper');
const dir = path.join(web,'detail','fixed');
const manifest = path.join(web,'files.js');
const zoom = 11;
const width = 768;
const height = width/2;
const sinc = t => Math.abs(t)<1e-10 ? 1 : Math.sin(Math.PI*t)/(Math.PI*t);

// Each destination pixel centre maps to the identical position on the print.
// A widened Lanczos kernel filters downsampling without a crop or sharpening pass.
function weights(n,centre,extent,available) {
  const step=extent/n, scale=Math.max(1,step);
  return Array.from({length:n},(_,i)=>{
    const p=centre+(i+.5-n/2)*step-.5;
    const taps=[];
    let sum=0;
    for(let j=Math.ceil(p-3*scale);j<=p+3*scale;j++){
      const t=(j-p)/scale, a=sinc(t)*sinc(t/3);
      if(Math.abs(a)<1e-12)continue;
      assert.ok(j>=0 && j<available,'Crop has insufficient edge pixels');
      taps.push({j,a});
      sum+=a;
    }
    for(const tap of taps)tap.a/=sum;
    return taps;
  });
}

function resample(rgb,w,h,cx,cy,extent) {
  const xx=weights(width,cx,extent,w), yy=weights(height,cy,extent/2,h);
  const start=yy[0][0].j, end=yy[height-1].at(-1).j;
  const rows=new Float32Array((end-start+1)*width*3);
  for(let y=start;y<=end;y++){
    for(let x=0;x<width;x++){
      const dest=((y-start)*width+x)*3;
      for(const {j,a} of xx[x]){
        const pos=(y*w+j)*3;
        for(let c=0;c<3;c++)rows[dest+c]+=a*rgb[pos+c];
      }
    }
  }
  const out=Buffer.allocUnsafe(width*height*3);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let c=0;c<3;c++){
    let sample=0;
    for(const {j,a} of yy[y])sample+=rows[((j-start)*width+x)*3+c]*a;
    out[(y*width+x)*3+c]=Math.max(0,Math.min(255,Math.round(sample)));
  }
  return out;
}

async function compare(png,verify=false,generated) {
  sharp.cache(false);sharp.concurrency(2);
  await checkPng(png);
  const data=generated || JSON.parse(fs.readFileSync(manifest,'utf8').split(' = ')[1].trim().slice(0,-1));
  const jpeg=data.files.filter(f=>f.name.endsWith('.jpg'));
  const files=[...jpeg,{...original,step:side,png:true}];
  const result={...data,files,zoom,levels:zoomLevels};
  assert.equal(jpeg.length,8);
  if(!verify)fs.mkdirSync(dir,{recursive:true});
  else assert.deepEqual(data,result);
  let total=0;
  for(const f of files){
    // The two native files fill the entire 11x crop. Read beyond the crop
    // from each master for the small filter halo at the four edges.
    const master=f.w===original.w?await displayPixels(f.png?png:path.join(path.dirname(png),f.name)):null;
    const sizes=[];
    for(const [i,[u,v]] of data.foci.entries()){
      const x=u*f.w, y=v*f.h, extent=f.w/zoom;
      const key=f.png?'png':String(f.w);
      const target=path.join(dir,key+'-'+i+'.webp');
      let inset;
      if(master)inset=resample(master,f.w,f.h,x,y,extent);
      else {
        // The original proof crops sit on JPEG block boundaries. Undo that
        // rounding before sampling so changing the resolution never nudges a face.
        const rgb=await sharp(path.join(web,'detail',key+'-'+i+'.jpg')).raw().toBuffer();
        const left=8*Math.round((x-f.view/2)/8),top=8*Math.round((y-f.view/4)/8);
        inset=resample(rgb,f.view,f.view/2,x-left,y-top,extent);
      }
      if(verify) {
        const {data:bytes,info}=await sharp(target,{failOn:'warning'}).raw().toBuffer({resolveWithObject:true});
        assert.deepEqual([info.width,info.height,info.channels],[width,height,3]);
        assert.ok(bytes.equals(inset),'Detail differs: '+target);
      } else {
        await sharp(inset,{raw:{width,height,channels:3}}).webp({lossless:true,effort:4}).toFile(target);
      }
      const bytes=fs.statSync(target).size;
      total+=bytes;
      sizes.push(Math.round(bytes/1024));
    }
    console.log(verify?'Checked':'Wrote',f.name,sizes,'KiB');
  }
  if(!verify)fs.writeFileSync(manifest,'window.wallpaper = '+JSON.stringify(result,null,2)+';\n');
  console.log(files.length*data.foci.length,'fixed details',total,'bytes');
}
module.exports={compare};
if(require.main===module)compare(process.argv[2],process.argv.includes('--verify'))
  .catch(e=>{console.error(e);process.exitCode=1});
