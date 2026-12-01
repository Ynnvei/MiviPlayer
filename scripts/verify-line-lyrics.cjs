// Enforce the user's requirement in source, compiled output and the actual ASAR.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const forbidden = /useWordMotion|wordGlow|reference-word|lyric-word|word-progress|word-lift|\bwords\s*[?:=]|\.words\b|type\s+Word\b|\btranslations?\b|reference-translation|lyric-translation|\.tlyric\b|\.trans\b|逐字|逐词|翻译|译文/
const audit = (name, text) => { const match = text.match(forbidden); if (match) throw new Error(`Retired lyric feature ${match[0]} found in ${name}`) }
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
  const asar = require('@electron/asar'), archive = path.join(root, 'release/win-unpacked/resources/app.asar')
  assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, report.version)
  const names = asar.listPackage(archive).filter(name => /\.(?:css|cjs|js)$/.test(name))
  for (const name of names) audit(name, asar.extractFile(archive, path.normalize(name.replace(/^[\\/]+/, ''))).toString('utf8'))
  report.packedFiles = names.length
}
console.log(JSON.stringify(report, null, 2))
