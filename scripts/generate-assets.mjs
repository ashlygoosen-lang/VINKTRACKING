import {mkdirSync,writeFileSync,readFileSync,readdirSync,existsSync} from 'node:fs';
import {join,basename} from 'node:path';
import {deflateSync} from 'node:zlib';
const table=Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
const crc=buf=>{let c=0xffffffff;for(const b of buf)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0};
function chunk(type,payload){
 const name=Buffer.from(type),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(payload.length);sum.writeUInt32BE(crc(Buffer.concat([name,payload])));return Buffer.concat([len,name,payload,sum]);
}
function png(size,markOnly=false,bgOnly=false,scale=1,width=size,height=size){
 const raw=Buffer.alloc(height*(1+4*width));const R=size*.31*scale;
 const insideTri=(dx,dy)=>dy>=-size*.03*scale&&dy<=size*.25*scale&&Math.abs(dx)<(size*.25*scale-dy)*.72;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*(1+4*width)+1+4*x,dx=x-width*.5,dy=y-height*.5+size*.07*scale,d=Math.hypot(dx,dy);
  const pin=(d<R||insideTri(dx,dy)),center=d<R*.42;
  let color=markOnly?[0,0,0,0]:[16,33,58,255];
  if(!bgOnly&&pin&&!center)color=[58,222,184,255];
  if(!bgOnly&&center&&markOnly)color=[0,0,0,0];
  raw[i]=color[0];raw[i+1]=color[1];raw[i+2]=color[2];raw[i+3]=color[3];
 }
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(width,0);hdr.writeUInt32BE(height,4);hdr[8]=8;hdr[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
mkdirSync('assets',{recursive:true});
writeFileSync('assets/icon-only.png',png(1024));
writeFileSync('assets/icon-foreground.png',png(1024,true));
writeFileSync('assets/icon-background.png',png(1024,false,true));
writeFileSync('assets/splash.png',png(2732,false,false,.55));
writeFileSync('assets/splash-dark.png',png(2732,false,false,.55));
console.log('Original VINK Track icon and splash source assets generated.');

// Native templates already provide the density-specific dimensions. Preserve those
// dimensions and render original branding without third-party image parsers.
function applyNative(dir){
 if(!existsSync(dir))return;
 for(const entry of readdirSync(dir,{withFileTypes:true})){
  const path=join(dir,entry.name);
  if(entry.isDirectory()){applyNative(path);continue}
  if(!/\.png$/i.test(entry.name))continue;
  const name=basename(path);
  if(!/^(ic_launcher|splash|AppIcon|Default)/i.test(name))continue;
  const header=readFileSync(path);
  if(header.length<24||header[0]!==137||header.toString('ascii',12,16)!=='IHDR')continue;
  const w=header.readUInt32BE(16),h=header.readUInt32BE(20);
  if(w<1||h<1||w>4096||h>4096)throw Error('Unsupported native asset dimensions');
  const splash=/^(splash|Default)/i.test(name);
  writeFileSync(path,png(Math.min(w,h),name.includes('foreground'),name.includes('background'),splash?.55:1,w,h));
 }
}
if(process.argv.includes('--native')){
 applyNative('android/app/src/main/res');
 applyNative('ios/App/App/Assets.xcassets');
 console.log('Refreshed native branded assets using existing native template dimensions.');
}
