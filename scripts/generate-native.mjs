import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {loadEnv} from 'vite';
const target=process.argv.includes('--ios')?['ios']:process.argv.includes('--android')?['android']:process.platform==='darwin'?['android','ios']:['android'];
const {VITE_API_BASE}=loadEnv('production',process.cwd(),'VITE_');
if(VITE_API_BASE&&!/^https:\/\//i.test(VITE_API_BASE))throw new Error('Native builds require an HTTPS API origin, or leave VITE_API_BASE unset for first-run configuration');
const isWindows=process.platform==='win32';
function run(cmd,args){
 const result=spawnSync(isWindows?cmd+'.cmd':cmd,args,{stdio:'inherit',shell:isWindows});if(result.status!==0)throw Error(cmd+' '+args.join(' ')+' failed');
}
run('npm',['run','build']);
run('npm',['run','assets:generate']);
for(const platform of target){

 if(!existsSync(platform))run('npx',['cap','add',platform]);
 run('node',['scripts/generate-assets.mjs','--native']);
 run('npx',['cap','sync',platform]);
 if(platform==='ios')run('node',['scripts/configure-ios.mjs']);
 console.log('Native '+platform+' project generated. Configure Firebase native files and signing in the IDE; no binary is assumed built.');
}
