import {existsSync,readFileSync,writeFileSync} from 'node:fs';
const path='ios/App/App/capacitor.config.json';
if(existsSync(path)){
 const config=JSON.parse(readFileSync(path,'utf8'));
 // The Firebase plugin calls FirebaseApp.configure() on load. Without a
 // correctly bundled config that can crash at startup. Disable in unsigned
 // pilot builds; after native Firebase configuration, explicitly opt in.
 const wanted=process.env.VINK_IOS_FIREBASE_CONFIGURED==='true';
 if(wanted&&!existsSync('ios/App/App/GoogleService-Info.plist'))throw Error('Add GoogleService-Info.plist to the iOS target before enabling push');
 if(!wanted)config.packageClassList=(config.packageClassList||[]).filter(x=>x!=='FirebaseMessagingPlugin');
 writeFileSync(path,JSON.stringify(config,null,2)+'\n');
}
