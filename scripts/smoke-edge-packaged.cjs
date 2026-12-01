const { _electron: electron } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
;(async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'sequoia-edge-check-'))
  const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + userData], env: { ...process.env, SEQUOIA_SMOKE_TEST: '1' } })
  try {
    await app.firstWindow()
    await app.evaluate(({ app }) => {
      const loader = process.mainModule.require.bind(process.mainModule)
      const engine = loader(loader('node:path').join(app.getAppPath(), 'electron/edge-engine.cjs'))({ userData: app.getPath('userData'), isTest: true })
      globalThis.__edgeProbe = engine
      globalThis.__edgeAttempt = engine.ensure('tr')
    })
    let status; const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      status = await app.evaluate(() => globalThis.__edgeProbe.execute({ kind: 'status' }))
      if (status.configured) break
      await new Promise(r => setTimeout(r, 1000))
    }
    assert.equal(status?.configured, true, 'The packaged client launches a real Edge official player')
    assert.equal(status.authorized, false, 'Fresh engine profile does not pretend to be signed in')
    const capability = await app.evaluate(() => globalThis.__edgeProbe.execute({ kind: 'capabilities' }))
    assert.equal(capability.drm, true, 'Installed Edge supports Widevine in the packaged integration')
    await app.evaluate(async () => { await globalThis.__edgeProbe.destroy(); await globalThis.__edgeAttempt })
    console.log(JSON.stringify({ result: 'PASS', engine: 'Microsoft Edge', widevine: true, checks: ['packaged engine launch', 'official site SDK', 'Widevine capability', 'isolated signed-out profile', 'engine shutdown'], subscriptionPlaybackVerified: false }, null, 2))
  } finally { await app.evaluate(async () => { if (globalThis.__edgeProbe) await globalThis.__edgeProbe.destroy() }).catch(() => {}); await app.close() }
})().catch(error => { console.error(error); process.exit(1) })
