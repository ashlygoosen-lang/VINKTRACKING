import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {makeZip} from './zip.mjs';
const paths=JSON.parse(readFileSync('source-manifest.json','utf8')).files,entries={};
for(const name of paths){if(typeof name!=='string'||name.startsWith('/')||name.split('/').some(s=>s==='..'||!s))throw Error('Unsafe source manifest');entries['vink-track/'+name]=readFileSync(name)}
const dest=resolve('..','VINK_Track_Source_v0.2.3.zip');
writeFileSync(dest,makeZip(entries),{flag:'wx'});console.log('Created '+dest);
