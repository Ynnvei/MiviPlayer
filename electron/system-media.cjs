const { spawn } = require('node:child_process')
const path = require('node:path')
module.exports = function systemMedia({ spawnProcess = spawn } = {}) {
  const script = path.join(__dirname, 'media-session.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
  function channel(controlOnly) {
    let processHandle, nextId = 0, buffer = ''; const pending = new Map()
    function fail(child) {
      if (child && processHandle !== child) return
      processHandle = null; buffer = ''
      for (const slot of pending.values()) { clearTimeout(slot.timer); slot.resolve({ ok: false, error: 'system-media-unavailable' }) }
      pending.clear()
    }
    function start() {
      if (processHandle) return
      const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...(controlOnly ? ['-ControlOnly'] : [])]
      const child = spawnProcess('powershell.exe', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      processHandle = child; buffer = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', chunk => {
        if (processHandle !== child) return
        buffer += chunk
        let index
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0,index); buffer = buffer.slice(index+1)
          try { const value = JSON.parse(line); const slot = pending.get(value.id); if (slot) { clearTimeout(slot.timer); pending.delete(value.id); slot.resolve(value) } } catch {}
        }
      })
      child.on('error', () => fail(child)); child.on('exit', () => fail(child))
      child.stdin.on('error', () => fail(child)); child.stderr.on('data', () => {})
    }
    return {
      start,
      request(action, payload) {
        start(); const id = ++nextId
        return new Promise(resolve => {
          const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'system-media-timeout' }) }, controlOnly ? 6000 : 12000)
          pending.set(id, { resolve, timer })
          try { processHandle.stdin.write(JSON.stringify({ ...payload, action, id })+'\n') } catch { fail(processHandle) }
        })
      },
      close() { const child = processHandle; child?.stdin.end(); child?.kill(); fail() },
    }
  }
  const reader = channel(false), controls = channel(true)
  return {
    request(action, payload = {}) {
      if (!['snapshot','control'].includes(action)) return Promise.resolve({ error: 'unsupported-action' })
      if (action === 'control' && (!['play','pause','next','previous','seek','shuffle','repeat'].includes(payload.operation) || typeof payload.source !== 'string' || payload.source.length > 800)) return Promise.resolve({ error: 'unsupported-action' })
      if (action === 'control' && payload.operation === 'seek' && (!Number.isFinite(payload.value) || payload.value < 0 || payload.value > 172800 || (payload.title !== undefined && (typeof payload.title !== 'string' || payload.title.length > 500)) || (payload.lyric !== undefined && (typeof payload.lyric !== 'string' || payload.lyric.length > 4000)))) return Promise.resolve({ error: 'invalid-seek', ok: false })
      // Warm the control process with the first snapshot. Artwork/metadata I/O
      // runs on a separate pipe and cannot queue in front of a lyric click.
      if (action === 'snapshot') { controls.start(); return reader.request(action, payload) }
      return controls.request(action, payload)
    },
    close() { reader.close(); controls.close() },
  }
}
