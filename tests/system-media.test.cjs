const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const createBridge = require('../electron/system-media.cjs')

test('a slow metadata read cannot queue in front of a warmed seek command', async () => {
  const waiting = [], channels = []
  const bridge = createBridge({ spawnProcess: (_command, args, options) => {
    const child = new EventEmitter()
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough()
    child.kill = () => { child.emit('exit', 0); return true }
    const controls = args.includes('-ControlOnly'); channels.push({ controls, hidden: options.windowsHide })
    child.stdin.on('data', data => {
      const request = JSON.parse(data.toString())
      const reply = () => child.stdout.write(JSON.stringify(controls ? { id: request.id, ok: true, pending: true, confirmed: false } : { id: request.id, sessions: [] }) + '\n')
      if (controls) reply(); else waiting.push(reply)
    })
    return child
  } })
  let timeout
  try {
    let metadataFinished = false
    const metadata = bridge.request('snapshot').then(result => { metadataFinished = true; return result })
    const seek = await Promise.race([bridge.request('control', { source: 'Fixture Spotify', operation: 'seek', value: 40 }), new Promise((_resolve, reject) => { timeout = setTimeout(() => reject(new Error('Seek was blocked by metadata')), 200) })])
    assert.equal(seek.ok, true); assert.equal(metadataFinished, false)
    assert.equal(channels.length, 2); assert.ok(channels.every(channel => channel.hidden))
    waiting[0](); assert.deepEqual((await metadata).sessions, [])
  } finally { clearTimeout(timeout); bridge.close() }
})

test('invalid seek values never start a native process', async () => {
  const bridge = createBridge({ spawnProcess: () => { throw new Error('Must not spawn') } })
  try { assert.equal((await bridge.request('control', { source: 'Spotify', operation: 'seek', value: NaN })).error, 'invalid-seek') }
  finally { bridge.close() }
})
