// iPad supports timed highlighting. Keep retired effects and secondary text out of all builds.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const forbidden = /useWordMotion|wordGlow|reference-word|lyric-word|word-progress|word-lift|\btranslations?\b|reference-translation|lyric-translation|\.tlyric\b|\.trans\b|翻译|译文/
// AMLL always marks its unused subtitle slot. Our adapter leaves its text empty.
const audit = (name, text) => { const match = text.replaceAll('dataset.amllRole="translation"', '').match(forbidden); if (match) throw new Error(`Retired lyric feature ${match[0]} found in ${name}`) }
const scan = folder => fs.readdirSync(folder, { withFileTypes: true }).flatMap(item => item.isDirectory() ? scan(path.join(folder, item.name)) : /\.(?:tsx?|css|cjs|js)$/.test(item.name) ? [path.join(folder, item.name)] : [])
const sources = [...scan(path.join(root, 'src')), ...scan(path.join(root, 'electron'))]
for (const file of sources) audit(path.relative(root, file), fs.readFileSync(file, 'utf8'))
const report = { version: require('../package.json').version, sourceFiles: sources.length, builtFiles: 0, packedFiles: 0, result: 'PASS' }
if (process.argv.includes('--built')) {
  const folder = process.argv.find(value => value.startsWith('--build-dir='))?.slice('--build-dir='.length) || 'dist'
  const files = scan(path.join(root, folder))
  for (const file of files) audit(path.relative(root, file), fs.readFileSync(file, 'utf8'))
  report.builtFiles = files.length
}
if (process.argv.includes('--packed')) {
  const packedDir = process.argv.find(value => value.startsWith('--packed-dir='))?.slice('--packed-dir='.length) || 'release/win-unpacked'
  const asar = require('@electron/asar'), archive = path.join(path.resolve(root, packedDir), 'resources/app.asar')
  assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, report.version)
  // Audit our runtime and built UI. General third-party browser tooling is not lyric implementation.
  const names = asar.listPackage(archive).filter(name => /^[\\/]?(?:electron|dist)[\\/]/.test(name) && /\.(?:css|cjs|js)$/.test(name))
  for (const name of names) audit(name, asar.extractFile(archive, path.normalize(name.replace(/^[\\/]+/, ''))).toString('utf8'))
  report.packedFiles = names.length
}
console.log(JSON.stringify(report, null, 2))
