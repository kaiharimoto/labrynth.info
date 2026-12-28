'use strict';
// GPU-friendly, bounded-size display tiles are separate from the original 16-bit file.
// Run with --verify to read the files back and compare every sRGB sample.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sharp = require('sharp');
const web = path.resolve(__dirname, '..', 'wallpaper');
const original = {
  name: 'Labrynth-19008x12672.png', w: 19008, h: 12672, depth: 16,
  size: 1211387669, sha256: '57c21215abf5f46b3a333f67d25760a8a07a7e281d8edec22408e8cbaf8e9f1e'
};
const zoomLevels=[2376,4752,9504,19008];
const side=792;
const rawOptions = (width,height)=>({raw:{width,height,channels:3}});
const openPng = f=>sharp(f,{limitInputPixels:241000000, failOn:'warning'});
async function checkPng(file){
  const stat=fs.statSync(file);
  assert.equal(stat.size,original.size,'Wrong PNG size');
  const meta=await openPng(file).metadata();
  assert.deepEqual([meta.format,meta.width,meta.height,meta.bitsPerSample,meta.channels],
                   ['png',original.w,original.h,original.depth,3]);
  const digest=crypto.createHash('sha256');
  for await(const bytes of fs.createReadStream(file)) digest.update(bytes);
  assert.equal(digest.digest('hex'),original.sha256,'Wrong PNG hash');
}
async function displayPixels(file) {
  return openPng(file).toColourspace('srgb').raw().toBuffer();
}
async function pngTiles(file,verify=false) {
  await checkPng(file);
  sharp.cache(false);
  sharp.concurrency(2);
  const full=await displayPixels(file);
  const n=side*side*3;
  const block=Buffer.allocUnsafe(n);
  let count=0,total=0;
  for(const w of zoomLevels) {
    const h=w*2/3;
    const dir=path.join(web,'tiles','png',String(w));
    if(!verify) fs.mkdirSync(dir,{recursive:true});
    const rgb=w===original.w?full:await sharp(full,rawOptions(original.w,original.h))
      .resize({width:w,height:h,kernel:sharp.kernel.lanczos3}).raw().toBuffer();
    assert.equal(rgb.length,w*h*3);
    assert.equal(w%side+h%side,0);
    for(let y=0;y<h;y+=side) {
      for(let x=0;x<w;x+=side) {
        const target=path.join(dir,(x/side)+'-'+(y/side)+'.webp');
        for(let k=0;k<side;k++){
          const first=((y+k)*w+x)*3;
          rgb.copy(block,k*side*3,first,first+side*3);
        }
        if(!verify){
          await sharp(block,rawOptions(side,side)).webp({lossless:true,effort:3}).toFile(target);
        } else {
          const {data,info}=await sharp(target,{failOn:'warning'}).raw().toBuffer({resolveWithObject:true});
          assert.deepEqual([info.width,info.height,info.channels],[side,side,3]);
          assert.ok(block.equals(data),'Pixel mismatch in '+target);
        }
        total+=fs.statSync(target).size;
        count++;
      }
      if(w===original.w && (y/side+1)%4===0)console.log('Row',y/side+1,'of',h/side);
    }
    console.log(verify?'Checked':'Wrote',w,count,'tiles total,',Math.round(total/1048576),'MiB');
  }
  assert.equal(count,510);
}
module.exports={original,zoomLevels,side,displayPixels,checkPng,pngTiles};
if(require.main===module) pngTiles(process.argv[2],process.argv.includes('--verify'))
  .catch(err=>{console.error(err);process.exitCode=1});
