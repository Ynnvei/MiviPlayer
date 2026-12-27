// Fast native-directory release: omit the redundant single-file portable build.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
function run(entry,args){const result=spawnSync(process.execPath,[entry,...args],{cwd:root,stdio:'inherit',windowsHide:true});if(result.status!==0)process.exit(result.status||1)}
if(!process.argv.includes('--skip-build')){run(path.join(__dirname,'build-amll-background.cjs'),[]);run(require.resolve('typescript/bin/tsc'),['-b']);run(path.join(root,'node_modules/vite/bin/vite.js'),['build'])}
const built=path.resolve(root,'dist-updated');
if(!built.startsWith(root+path.sep)||path.basename(built)!=='dist-updated'||fs.existsSync(built)&&fs.lstatSync(built).isSymbolicLink())throw Error('Unsafe build output');
fs.rmSync(built,{recursive:true,force:true});fs.cpSync(path.join(root,'dist'),built,{recursive:true});
run(path.join(__dirname,'verify-line-lyrics.cjs'),['--built','--build-dir=dist-updated']);
const pkg=require('../package.json');
const files=pkg.build.files.filter(file=>file!=='dist/**/*'&&file!=='licenses/**/*');
const runtimeRoot = path.join(root, 'release/runtime');
const tempRoot = fs.realpathSync(os.tmpdir());
const stage = fs.mkdtempSync(path.join(tempRoot, 'mivi-native-build-'));
const unpacked = path.join(stage, 'win-unpacked');
const config={...pkg.build,directories:{...pkg.build.directories,output:stage},files:[
  {from:'dist-updated',to:'dist',filter:['**/*','!audio/afterglow.wav','!artwork/afterglow.webm','!artwork/afterglow.svg']},
  ...files,
  // The sharing ZIP supplies the corresponding source beside the runtime.
  {from:'licenses',to:'licenses',filter:['**/*.txt']},
  // These libraries are already compiled into the renderer assets by Vite.
  '!node_modules/{hls.js,lucide-react,react,react-dom,scheduler}/**/*',
  '!node_modules/loopback-capture/prebuilds/{linux-*,darwin-*,win32-arm64}/**/*',
]};
const configFile=path.join(stage,'builder.json');fs.writeFileSync(configFile,JSON.stringify(config,null,2));
run(path.join(root,'node_modules/electron-builder/cli.js'),['--config',configFile,'--win','--dir','--x64']);
run(path.join(__dirname,'verify-line-lyrics.cjs'),['--packed',`--packed-dir=${unpacked}`]);
const candidateFile = path.join(root, 'release/candidate-native.json');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const runtimeDir = `release/runtime/MiviPlayer-${pkg.version}-${stamp}-Windows`;
const runtime = path.join(root, runtimeDir);
if (fs.existsSync(runtime)) throw Error('Runtime already exists');
if (path.dirname(fs.realpathSync(stage)) !== tempRoot ||
    path.dirname(fs.realpathSync(unpacked)) !== fs.realpathSync(stage) ||
    path.dirname(runtime) !== runtimeRoot) throw Error('Invalid native build directory');
fs.cpSync(unpacked, runtime, { recursive: true, errorOnExist: true });
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const info={version:pkg.version,nativeOnly:true,executable:null,exeBytes:0,exeSHA256:null,runtimeDir,runtimeEXESHA256:sha(path.join(runtime,'MiviPlayer.exe'))};
fs.writeFileSync(candidateFile,JSON.stringify(info,null,2));console.log(JSON.stringify({result:'PASS',...info},null,2));
