// Build a self-contained sharing ZIP from the most recent verified release.
// Only this explicit list is copied; the live app profile is never read.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const asar = require('@electron/asar')
const root = path.resolve(__dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const release = path.join(root, 'release')
const artifact = fs.readFileSync(path.join(release, 'current-release.txt'), 'utf8').trim()
if (path.basename(artifact) !== artifact || !artifact.startsWith(`MiviPlayer-${pkg.version}-`) || !artifact.endsWith('.exe')) throw new Error('Build the matching MiviPlayer release first')
const source = path.join(release, artifact)
const archive = path.join(release, 'win-unpacked/resources/app.asar')
const packed = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'))
if (packed.name !== 'miviplayer' || packed.version !== pkg.version || pkg.build.productName !== 'MiviPlayer') throw new Error('Packaged name/version mismatch')
const entries = asar.listPackage(archive)
const forbidden = /(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|Cookies|IndexedDB|Local Storage|Partitions|apple-resources-enabled\.json|_work|screenshots|tests|CLIENT-NOTES\.md|APPLE-SEEK-RESEARCH\.md)(?:[\\/]|$)/i
if (entries.some(entry => forbidden.test(entry))) throw new Error('Unexpected personal/development data in app archive')
if (entries.some(entry => /[\\/]afterglow\.(wav|webm|svg)$/i.test(entry))) throw new Error('Retired demo media must not be shipped')
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const name = `MiviPlayer-${pkg.version}-Windows-x64`
const container = path.join(release, 'share', stamp)
const staging = path.join(container, name)
fs.mkdirSync(staging, { recursive: true })
fs.copyFileSync(source, path.join(staging, 'MiviPlayer.exe'))
const guide = fs.readFileSync(path.join(root, 'README-SHARE.txt'), 'utf8').replaceAll('{{version}}', pkg.version).replace(/\r?\n/g, '\r\n')
fs.writeFileSync(path.join(staging, '使用说明.txt'), '\ufeff' + guide)
const licenses = path.join(staging, 'licenses'); fs.mkdirSync(licenses)
for (const [input, output] of [
  ['LICENSE', 'LICENSE-MiviPlayer.txt'],
  ['THIRD-PARTY-NOTICES.txt', 'THIRD-PARTY-NOTICES.txt'],
  ['electron/THIRD-PARTY-OpenCC.txt', 'LICENSE-OpenCC.txt'],
  ['public/fonts/README.txt', 'FONT-NOTICE.txt'],
  ['node_modules/react/LICENSE', 'LICENSE-React.txt'],
  ['node_modules/react-dom/LICENSE', 'LICENSE-ReactDOM.txt'],
  ['node_modules/scheduler/LICENSE', 'LICENSE-Scheduler.txt'],
  ['node_modules/lucide-react/LICENSE', 'LICENSE-Lucide.txt'],
  ['node_modules/hls.js/LICENSE', 'LICENSE-hls.js.txt'],
  ['release/win-unpacked/LICENSE.electron.txt', 'LICENSE-Electron.txt'],
  ['release/win-unpacked/LICENSES.chromium.html', 'LICENSES-Chromium.html'],
]) fs.copyFileSync(path.join(root, input), path.join(licenses, output))
fs.writeFileSync(path.join(staging, 'SHA256.txt'), hash(path.join(staging, 'MiviPlayer.exe')) + '  MiviPlayer.exe\r\n', 'ascii')
const desktop = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Environment]::GetFolderPath("Desktop")'], { encoding: 'utf8', windowsHide: true }).trim()
let zip = path.join(desktop, `${name}.zip`)
for (let index = 2; fs.existsSync(zip); index++) zip = path.join(desktop, `${name}-${index}.zip`)
const command = '$ErrorActionPreference="Stop"; $ProgressPreference="SilentlyContinue"; Compress-Archive -LiteralPath $env:MIVI_SHARE_STAGING -DestinationPath $env:MIVI_SHARE_ZIP -CompressionLevel Optimal'
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { env: { ...process.env, MIVI_SHARE_STAGING: staging, MIVI_SHARE_ZIP: zip }, windowsHide: true, stdio: 'inherit' })
if (hash(source) !== hash(path.join(staging, 'MiviPlayer.exe'))) throw new Error('Portable copy checksum mismatch')
const report = { name: pkg.build.productName, version: pkg.version, source, staging, zip, exeBytes: fs.statSync(source).size, exeSHA256: hash(source), zipBytes: fs.statSync(zip).size, zipSHA256: hash(zip), personalDataIncluded: false }
fs.writeFileSync(path.join(release, 'share-release.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
