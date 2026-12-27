// Update only the standalone project's own launcher after a successful build.
const fs = require('node:fs');
const path = require('node:path');
module.exports = function updateLauncher(artifact) {
  const root = path.resolve(__dirname, '..');
  const filename = path.basename(artifact);
  if (filename !== artifact || !filename.endsWith('.exe') || !fs.existsSync(path.join(root, 'release', filename))) throw new Error('The release must exist before updating its launcher');
  // Keep a versioned native runtime. Starting the single-file portable package
  // would unpack the Electron runtime again on every launch.
  const runtimeName = filename.slice(0, -4);
  const runtime = path.join(root, 'release/runtime', runtimeName);
  if (fs.existsSync(runtime)) throw new Error('Runtime already exists; do not overwrite a running version');
  fs.cpSync(path.join(root, 'release/win-unpacked'), runtime, { recursive: true });
  if (!fs.existsSync(path.join(runtime, 'MiviPlayer.exe'))) throw new Error('Native runtime was not staged');
  const runtimeManifest = path.join(root, 'release/current-runtime.txt');
  fs.writeFileSync(runtimeManifest + '.tmp', runtimeName + '\r\n', 'ascii');
  fs.renameSync(runtimeManifest + '.tmp', runtimeManifest);
  const manifest = path.join(root, 'release/current-release.txt');
  fs.writeFileSync(manifest + '.tmp', filename + '\r\n', 'ascii');
  fs.renameSync(manifest + '.tmp', manifest);
  for (const name of ['打开播放器.cmd', '打开全屏歌词.cmd']) {
    fs.writeFileSync(path.join(root, name), '@echo off\r\nstart "" wscript.exe //nologo "%~dp0launch-player.vbs"\r\n', 'ascii');
  }
  console.log('Updated this project launcher: ' + manifest);
};
if (require.main === module) module.exports(process.argv[2]);
