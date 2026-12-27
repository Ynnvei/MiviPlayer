// Build an update without replacing assets used by an already-running source preview.
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
function run(entry, args) {
  const result = spawnSync(process.execPath, [entry, ...args], { stdio: 'inherit', env: process.env })
  if (result.status !== 0) process.exit(result.status || 1)
}
run(path.join('scripts', 'build-chinese-converter.cjs'), [])
run(path.join('scripts', 'build-amll-background.cjs'), [])
run(path.join('scripts', 'verify-line-lyrics.cjs'), [])
run(require.resolve('typescript/bin/tsc'), ['-b'])
run(path.join('node_modules', 'vite', 'bin', 'vite.js'), ['build', '--outDir', 'dist-updated'])
run(path.join('scripts', 'verify-line-lyrics.cjs'), ['--built', '--build-dir=dist-updated'])
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/T/, '-').slice(0, 15)
// A fresh filename also permits building while the previous portable EXE is running.
const artifact = `MiviPlayer-${pkg.version}-${stamp}-Windows.exe`
const config = { ...pkg.build, win: { ...pkg.build.win, artifactName: artifact }, files: [{ from: 'dist-updated', to: 'dist', filter: ['**/*', '!audio/afterglow.wav', '!artwork/afterglow.webm', '!artwork/afterglow.svg'] }, ...pkg.build.files.filter(file => file !== 'dist/**/*')] }
fs.writeFileSync('build-update.json', JSON.stringify(config, null, 2))
run(path.join('node_modules', 'electron-builder', 'cli.js'), ['--config', 'build-update.json', '--win', 'portable', '--x64'])
run(path.join('scripts', 'verify-line-lyrics.cjs'), ['--packed'])
if (process.argv.includes('--candidate')) {
  fs.writeFileSync('release/candidate-release.txt', artifact + '\r\n', 'ascii')
  console.log('Candidate built; the user launcher remains on the previous runtime.')
} else require('./update-launcher.cjs')(artifact)
