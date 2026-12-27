const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const asar = require('@electron/asar');
const root = path.resolve(__dirname, '..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const pkg = require('../package.json');
const released = JSON.parse(fs.readFileSync(path.join(root, 'release/release-info.json'), 'utf8'));
const runtimeName = fs.readFileSync(path.join(root, 'release/current-runtime.txt'), 'ascii').trim();
assert.equal(path.basename(runtimeName), runtimeName);
assert.ok(runtimeName.startsWith(`MiviPlayer-${pkg.version}-`) && !runtimeName.includes('..'));
const runtimeDir = path.join('release/runtime', runtimeName).replaceAll('\\', '/');
const runtime = path.join(root, runtimeDir);
assert.equal(released.runtimeDir, runtimeDir);
const archive = path.join(runtime, 'resources/app.asar');
const packed = JSON.parse(asar.extractFile(archive, 'package.json'));
assert.equal(packed.version, pkg.version); assert.equal(packed.name, 'miviplayer');
const names = asar.listPackage(archive).map(name => name.replace(/^[\\/]+/, '').replaceAll('\\', '/'));
const checked = [];
for (const name of names.filter(name => /^(?:electron|dist)\//.test(name) && /\.(?:cjs|js|css|ps1|ico|png|svg|ttf|html|jpe?g|webp|json|txt)$/.test(name))) {
  const source = name.startsWith('dist/') ? path.join(root, 'dist-updated', name.slice(5)) : path.join(root, name);
  const bytes = asar.extractFile(archive, path.normalize(name));
  assert.equal(hash(bytes), hash(fs.readFileSync(source)), name + ' does not match the final source/build');
  checked.push({ file: name, sha256: hash(bytes) });
}
for (const name of ['src/App.tsx', 'src/MiviClient.tsx', 'src/appleOfficial.ts', 'src/appleCatalog.ts', 'src/usePlayer.ts', 'electron/apple-session.cjs', 'electron/edge-engine.cjs']) assert.equal(fs.existsSync(path.join(root, name)), false, 'Retired client source present: ' + name);
assert.ok(!names.some(name => /^(?:tests|docs|_work|src)\//.test(name)));
assert.ok(!names.some(name => /(?:^|\/)(?:Cookies|Partitions|IndexedDB|Local Storage|\.env\.local)(?:\/|$)/.test(name)));
assert.ok(fs.existsSync(path.join(runtime, 'resources/app.asar.unpacked/electron/client/window.ps1')));
const airplayAddon='node_modules/loopback-capture/prebuilds/win32-x64/loopback_capture_addon.node';
assert.equal(hash(fs.readFileSync(path.join(runtime,'resources/app.asar.unpacked',airplayAddon))),hash(fs.readFileSync(path.join(root,airplayAddon))),'AirPlay capture addon must match its installed prebuild');
assert.ok(names.includes('electron/airplay/worker.cjs'));
const playwright = JSON.parse(asar.extractFile(archive, path.normalize('node_modules/playwright-core/package.json')));
const artifact = fs.readFileSync(path.join(root, 'release/current-release.txt'), 'ascii').trim();
const nativeOnly = !artifact;
if(!nativeOnly){assert.equal(path.basename(artifact),artifact);assert.ok(artifact.startsWith(`MiviPlayer-${pkg.version}-`),'The current release manifest must match the packaged version');}
const executable = nativeOnly ? null : fs.readFileSync(path.join(root,'release',artifact));
const runtimeFiles = [];
function verifyRuntime(folder, relative = '') {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    assert.equal(entry.isSymbolicLink(), false);
    const name = relative ? relative + '/' + entry.name : entry.name;
    if (entry.isDirectory()) verifyRuntime(path.join(folder, entry.name), name);
    else {
      const sha256 = hash(fs.readFileSync(path.join(folder, entry.name)));
      runtimeFiles.push({ file: name, sha256 });
    }
  }
}
verifyRuntime(runtime);
const runtimeEXESHA256 = hash(fs.readFileSync(path.join(runtime, 'MiviPlayer.exe')));
assert.equal(runtimeEXESHA256, released.runtimeEXESHA256, 'Active executable must match the verified release');
const report = { result: 'PASS', product: 'MiviPlayer', version: pkg.version, nativeOnly, executable: artifact || null, exeBytes: executable?.length || 0, exeSHA256: executable ? hash(executable) : null, runtimeDir, runtimeEXESHA256, runtimeFileCount: runtimeFiles.length, runtimeFiles, checkedFiles: checked.length, playwrightCore: playwright.version, originalClientSourcesAbsent: true, personalDataIncluded: false, checked };
fs.mkdirSync(path.join(root, 'docs/verification'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/verification/package-integrity.json'), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(root, 'release/release-info.json'), JSON.stringify({ version: report.version, nativeOnly, executable: report.executable, exeBytes: report.exeBytes, exeSHA256: report.exeSHA256, runtimeDir, runtimeEXESHA256 }, null, 2));
console.log(JSON.stringify({ ...report, checked: undefined, runtimeFiles: undefined }, null, 2));
