const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const asar = require('@electron/asar');
const databases = new Set(['cookies','cookies-journal','login data','login data-journal','web data','local state','preferences','secure preferences','history','visited links','apple-client-enabled.json','mivi-engine.json']);
const profileDirectories = new Set(['indexeddb','local storage','session storage','gpuCache'.toLowerCase(),'dawncache','code cache','service worker','crashpad','partitions','userdata','user data']);
function forbidden(name) {
  const parts = name.replaceAll('\\','/').split('/'), base = parts.at(-1).toLowerCase();
  return databases.has(base) || /^\.env(?:\.|$)/i.test(base) || /\.(?:log|dmp)$/i.test(base) || parts.some(part => profileDirectories.has(part.toLowerCase()));
}
function loadMarkers(config) {
  const values = new Set([os.homedir(),process.env.USERPROFILE].filter(Boolean));
  for (const value of [process.env.USERNAME,path.basename(os.homedir())]) if (value && (value.length >= 4 || /[^\x00-\x7f]/.test(value))) values.add(value);
  if (config) for (const item of JSON.parse(fs.readFileSync(config,'utf8')).replacements || []) if (item.from?.length >= 2) values.add(item.from);
  const strings = new Set();
  for (const value of values) { strings.add(value); strings.add(value.replaceAll('\\','/')); strings.add(JSON.stringify(value).slice(1,-1)); }
  return [...strings].filter(Boolean).flatMap(value => [Buffer.from(value,'utf8'),Buffer.from(value,'utf16le')]);
}
function audit(directory, config) {
  const root = path.resolve(directory), markers = loadMarkers(config), issues = [], archives = [];
  let files = 0, packedFiles = 0;
  const inspect = (name,bytes) => {
    if (forbidden(name)) issues.push({file:name,kind:'profile-or-private-artifact'});
    if (markers.some(marker => bytes.includes(marker))) issues.push({file:name,kind:'private-marker'});
  };
  const archive = (filename,relative) => {
    const header = asar.getRawHeader(filename).header;
    const walk = (node,prefix='') => {
      for (const [base,value] of Object.entries(node.files || {})) {
        const member = prefix ? prefix+'/'+base : base;
        if (value.files) walk(value,member);
        else if (value.link) issues.push({file:relative+'!/'+member,kind:'unexpected-link'});
        else { packedFiles++; inspect(relative+'!/'+member,asar.extractFile(filename,path.normalize(member))); }
      }
    };
    walk(header); archives.push({file:relative,sha256:crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex')});
  };
  const walk = folder => {
    for (const entry of fs.readdirSync(folder,{withFileTypes:true})) {
      const filename = path.join(folder,entry.name), relative = path.relative(root,filename).replaceAll('\\','/');
      if (entry.isSymbolicLink()) { issues.push({file:relative,kind:'unexpected-link'});continue; }
      if (entry.isDirectory()) { if (forbidden(relative+'/item')) issues.push({file:relative,kind:'profile-directory'});walk(filename); }
      else { files++; if (filename.endsWith('.asar')) archive(filename,relative);else inspect(relative,fs.readFileSync(filename)); }
    }
  };
  walk(root);
  return {result:issues.length?'FAIL':'PASS',filesScanned:files,asarMembersScanned:packedFiles,archives,issues,personalValuesLogged:false};
}
module.exports = {audit,forbidden};
if (require.main === module) {
  const args=process.argv.slice(2), configIndex=args.indexOf('--private-rules'), reportIndex=args.indexOf('--report');
  const result=audit(args[0],configIndex>=0?args[configIndex+1]:undefined);
  if(reportIndex>=0)fs.writeFileSync(args[reportIndex+1],JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));if(result.result!=='PASS')process.exitCode=1;
}
