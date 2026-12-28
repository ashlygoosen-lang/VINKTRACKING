import test from 'node:test';
import assert from 'node:assert/strict';
import {makeZip,crc32,utf8} from '../scripts/zip.mjs';
test('ZIP STORE signature, CRC and EOCD',()=>{const bytes=makeZip({'file.txt':'123456789'});assert.equal(crc32(utf8('123456789')),0xcbf43926);const view=new DataView(bytes.buffer);assert.equal(view.getUint32(0,true),0x04034b50);assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);assert.equal(view.getUint16(bytes.length-12,true),1)});
