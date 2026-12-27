const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtemp, readFile, readdir, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createUpdater, findUpdate } = require('../electron/app-updater.cjs')

const contents = Buffer.from('update archive fixture')
const filename = 'MiviPlayer-1.1.40-Windows-x64.zip'
const release = {
  tag_name: 'v1.1.40',
  assets: [{
    name: filename,
    browser_download_url: 'https://github.com/Ynnvei/MiviPlayer/releases/download/v1.1.40/' + filename,
    digest: 'sha256:' + createHash('sha256').update(contents).digest('hex'),
    size: contents.length,
    state: 'uploaded',
  }],
}

test('only a newer stable release with the expected Windows asset is eligible', () => {
  assert.equal(findUpdate(release, '1.1.39').filename, filename)
  assert.equal(findUpdate(release, '1.1.40'), null)
  assert.equal(findUpdate(release, '1.2.0'), null)
  assert.equal(findUpdate({ ...release, prerelease: true }, '1.1.39'), null)
  assert.throws(() => findUpdate({ ...release, assets: [{ ...release.assets[0], digest: null }] }, '1.1.39'))
  assert.throws(() => findUpdate({ ...release, assets: [{ ...release.assets[0], browser_download_url: 'https://other.example/' + filename }] }, '1.1.39'))
})

test('verified download replaces the chosen file only after the checksum matches', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'mivi-updater-test-'))
  const target = join(folder, filename)
  let payload = Buffer.alloc(contents.length, 1)
  let revealed
  const phases = []
  const updater = createUpdater({
    enabled: true,
    currentVersion: '1.1.39',
    fetch: async url => {
      if (url.startsWith('https://api.github.com/')) return Response.json(release)
      assert.equal(url, release.assets[0].browser_download_url)
      return new Response(payload)
    },
    changed: state => phases.push(state.phase),
    saveDialog: async name => { assert.equal(name, filename); return target },
    reveal: file => { revealed = file },
  })
  t.after(async () => {
    await updater.close()
    await require('node:fs/promises').rm(folder, { recursive: true, force: true })
  })
  await writeFile(target, 'existing archive')
  await updater.check(true)
  assert.equal(updater.status().phase, 'available')
  await updater.download()
  assert.equal(updater.status().phase, 'download-error')
  assert.equal(await readFile(target, 'utf8'), 'existing archive')
  assert.deepEqual(await readdir(folder), [filename])

  payload = contents
  await updater.download()
  assert.equal(updater.status().phase, 'downloaded')
  assert.deepEqual(await readFile(target), contents)
  updater.reveal()
  assert.equal(revealed, target)
  assert.ok(phases.includes('checking') && phases.includes('downloading'))
})

test('cancelling an active download clears the partial file and permits a retry', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'mivi-updater-test-'))
  let startDownload
  const started = new Promise(resolve => { startDownload = resolve })
  const updater = createUpdater({
    enabled: true,
    currentVersion: '1.1.39',
    fetch: async url => url.startsWith('https://api.github.com/')
      ? Response.json(release)
      : new Response(new ReadableStream({ start(controller) { controller.enqueue(contents.subarray(0, 1)); startDownload() } })),
    changed() {},
    saveDialog: async () => join(folder, filename),
    reveal() {},
  })
  t.after(async () => {
    await updater.close()
    await require('node:fs/promises').rm(folder, { recursive: true, force: true })
  })
  await updater.check()
  const download = updater.download()
  await started
  updater.cancel()
  await download
  assert.equal(updater.status().phase, 'available')
  assert.deepEqual(await readdir(folder), [])
})
