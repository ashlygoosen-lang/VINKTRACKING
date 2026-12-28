// Deterministic UTF-8 ZIP (STORE), no filesystem access or compression dependency.
export function utf8(s){
 const out=[];for(const ch of s){const n=ch.codePointAt(0);if(n<128)out.push(n);else if(n<2048)out.push(192|(n>>6),128|(n&63));else if(n<65536)out.push(224|(n>>12),128|((n>>6)&63),128|(n&63));else out.push(240|(n>>18),128|((n>>12)&63),128|((n>>6)&63),128|(n&63))}return Uint8Array.from(out)
}
export function crc32(bytes){
 let crc=0xffffffff;for(const b of bytes){crc^=b;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0;
}
function u16(n){return Uint8Array.of(n&255,(n>>>8)&255)}
function u32(n){return Uint8Array.of(n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255)}
function join(parts){const n=parts.reduce((sum,p)=>sum+p.length,0),out=new Uint8Array(n);let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out}
export function makeZip(entries){
 const headers=[],central=[];let offset=0,count=0;
 const dosDate=((2026-1980)<<9)|(12<<5)|28;
 for(const [name,value] of Object.entries(entries).sort(([a],[b])=>a.localeCompare(b))){
  if(name.startsWith('/')||name.includes('\\')||name.split('/').some(x=>x==='..'||x==='.'||!x))throw Error('Unsafe archive path');
  const path=utf8(name),data=typeof value==='string'?utf8(value):value,crc=crc32(data);
  if(path.length>65535||data.length>0xffffffff)throw Error('Entry too large');
  const local=join([u32(0x04034b50),u16(20),u16(0x0800),u16(0),u16(0),u16(dosDate),u32(crc),u32(data.length),u32(data.length),u16(path.length),u16(0),path,data]);
  const center=join([u32(0x02014b50),u16(20),u16(20),u16(0x0800),u16(0),u16(0),u16(dosDate),u32(crc),u32(data.length),u32(data.length),u16(path.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),path]);
  headers.push(local);central.push(center);offset+=local.length;count++;
 }
 const cd=join(central);if(count>65535||offset+cd.length>0xffffffff)throw Error('Archive too large');
 const end=join([u32(0x06054b50),u16(0),u16(0),u16(count),u16(count),u32(cd.length),u32(offset),u16(0)]);
 return join([...headers,cd,end]);
}
