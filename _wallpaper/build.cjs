'use strict';
// Usage: node _wallpaper/build.cjs SOURCE.jpg DOWNLOAD_DIR [SOURCE.png]
// SHARP encodes each smaller file from the same full source. JPEGTRAN splits
// those files at MCU boundaries, so a zoom never adds a JPEG generation.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sharp = require('sharp');
const {checkPng,pngTiles,original:lossless} = require('./png-tiles.cjs');
const {compare} = require('./comparison.cjs');
const input = path.resolve(process.argv[2]);
const downloads = path.resolve(process.argv[3]);
const png = path.join(downloads,lossless.name);
const pngInput = path.resolve(process.argv[4] && !process.argv[4].startsWith('--')?process.argv[4]:png);
const web = path.resolve(__dirname, '..', 'wallpaper');
const jt = process.env.JPEGTRAN || 'jpegtran';
const widths = [1440, 1920, 2880, 3840, 5760, 7680, 11520, 19008];
const sourceId = 'b60de93da3b063481c80272f6e7aa7712f9a03992a71bb7e8c682c7e8374b4d2';
const release = 'https://github.com/kaiharimoto/labrynth.info/releases/download/wallpaper-01/';
const opts = { limitInputPixels: 241000000, failOn: 'error' };
const photo = (file=input) => sharp(file,opts);
const sha = async f => {
  const h = crypto.createHash('sha256');
  for await (const bytes of fs.createReadStream(f)) h.update(bytes);
  return h.digest('hex');
};
const folder = p => { fs.mkdirSync(p,{recursive:true}); return p };
const x = n => Math.round(n / 8) * 8;
const foci = [[11320,4640], [7912,7520], [9760,8400]];
const detailOnly=process.argv.includes('--details-only');
function crop(file, out, w, h, left, top) {
  const geometry = w+'x'+h+'+'+left+'+'+top;
  execFileSync(jt,['-revert','-copy','icc','-strict','-perfect','-crop',geometry,'-outfile',out,file],{windowsHide:true});
}
function split(file,entry) {
  const {w,h,step} = entry;
  const dir = folder(path.join(web,'tiles',String(w)));
  const strip = path.join(downloads,'.row-'+w+'.jpg');
  for(let y=0; y<h; y+=step){
    const dy = Math.min(h-y,step);
    crop(file,strip,w,dy,0,y);
    for(let col=0; col<w; col+=step){
      crop(strip,path.join(dir,(col/step)+'-'+(y/step)+'.jpg'),Math.min(step,w-col),dy,col,0);
    }
  }
  fs.unlinkSync(strip);
}
async function make() {
  sharp.cache(false);
  sharp.concurrency(2);
  if(await sha(input)!==sourceId) throw Error('Wallpaper 01 requires its verified original');
  const relative=path.relative(path.resolve(web,'..'),downloads);
  if(!path.isAbsolute(relative) && !relative.startsWith('..'+path.sep)) throw Error('Store downloads outside the site tree');
  await checkPng(pngInput);
  folder(downloads);
  if(!fs.existsSync(png)) fs.copyFileSync(pngInput,png,fs.constants.COPYFILE_EXCL);
  await checkPng(png);
  fs.writeFileSync(png+'.sha256',lossless.sha256+'  '+lossless.name+'\n');
  folder(web);
  const detail = folder(path.join(web,'detail'));
  const files = [];
  for(const w of widths) {
    const h=w*2/3;
    const original=w===19008;
    const name='Labrynth-'+w+'x'+h+'.jpg';
    const file=path.join(downloads,name);
    if (original && !detailOnly && !fs.existsSync(file)) fs.copyFileSync(input,file,fs.constants.COPYFILE_EXCL);
    else if(!original && !detailOnly) await photo().resize({width:w,height:h,fit:'fill',kernel:sharp.kernel.lanczos3,fastShrinkOnLoad:false})
      .toColourspace('srgb').jpeg({quality:94,chromaSubsampling:'4:4:4',optimiseCoding:true,progressive:false}).toFile(file);
    const info=await photo(file).metadata();
    if(info.width!==w || info.height!==h || info.chromaSubsampling!=='4:4:4') throw Error(name);
    // Oversized JPEG block-aligned source insets. The visible field is always
    // 11x and is calculated in comparison.cjs independently of these bounds.
    const view=16*Math.round(w/(4+files.length)/16);
    const entry={w,h,name,size:fs.statSync(file).size,sha256:await sha(file),step:original?792:768,view};
    if(original && entry.sha256!==sourceId) throw Error('Original changed');
    for(const [i,[fx,fy]] of foci.entries()){
      const dx=x(fx*w/19008-view/2), dy=x(fy*h/12672-view/4);
      crop(file,path.join(detail,w+'-'+i+'.jpg'),view,view/2,dx,dy);
    }
    files.push(entry);
    console.log(name,entry.size);
  }
  const hashList=files.map(e=>e.sha256+'  '+e.name+'\n').join('');
  fs.writeFileSync(path.join(downloads,'SHA256SUMS.txt'),hashList);
  const details={files,release,foci:foci.map(([a,b])=>[a/19008,b/12672])};
  await compare(png,false,details);
  if(detailOnly) return;
  const preview=folder(path.join(web,'preview'));
  for(const width of [768,1440,2160,2880]){
    await photo().resize({width,fastShrinkOnLoad:false}).webp({quality:89,effort:5,smartSubsample:true}).toFile(path.join(preview,width+'.webp'));
  }
  for(const [name,top,height] of [['share',220,1050],['x',250,1000]]){
    // Match each card's aspect while retaining every physical object.
    await photo().resize({width:2400,fastShrinkOnLoad:false}).extract({left:0,top,width:2400,height:height*1.2})
      .jpeg({quality:92,chromaSubsampling:'4:4:4',optimiseCoding:true}).toFile(path.join(preview,name+'-01.jpg'));
  }
  for(const f of files){
    if(f.w>=2880){
      split(path.join(downloads,f.name),f);
      console.log('Tiles ready',f.w);
    } else fs.copyFileSync(path.join(downloads,f.name),path.join(preview,f.w+'.jpg'));
  }
  await pngTiles(png);
}
make().catch(e=>{console.error(e);process.exitCode=1});
