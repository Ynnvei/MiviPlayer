const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),info=JSON.parse(fs.readFileSync(path.join(root,'release/candidate-native.json'),'utf8')),runtime=path.resolve(root,info.runtimeDir);
if(!runtime.startsWith(path.join(root,'release/runtime')+path.sep)||info.version!==require('../package.json').version)throw Error('Invalid native release');
const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(runtime,'MiviPlayer.exe'))).digest('hex');if(hash!==info.runtimeEXESHA256)throw Error('Native executable mismatch');
fs.writeFileSync(path.join(root,'release/current-runtime.txt'),path.basename(runtime)+'\r\n','ascii');
fs.writeFileSync(path.join(root,'release/current-release.txt'),'','ascii');
fs.writeFileSync(path.join(root,'release/release-info.json'),JSON.stringify(info,null,2));console.log('Activated verified native runtime '+path.basename(runtime));
