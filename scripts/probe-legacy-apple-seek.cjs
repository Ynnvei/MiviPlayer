// Local research only: compare the user's older seek with observed SMTC position.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const bridge = require('../electron/system-media.cjs')()
const output = path.resolve('../_work/player-effect-20261129/apple-seek-research')
const old = path.join(process.env.USERPROFILE, 'Doubao/chats/2026-11-09/new-chat/AppleMusicLyrics')
;(async () => {
  try {
    const snapshot = async () => {
      const result = await bridge.request('snapshot')
      const { artwork, ...source } = result.sessions?.find(item => /apple.*music/i.test(item.id)) || {}
      return source
    }
    const before = await snapshot()
    if (!before.id || before.status !== 'Paused') throw new Error('Only verify the currently paused Apple session; preserve audio state')
    const target = Math.max(1, Math.min(before.duration - 2, before.position + (before.position > before.duration - 15 ? -7 : 7)))
    const started = Date.now()
    const run = value => {
      const result = spawnSync(path.join(old, '.venv/Scripts/python.exe'), [path.join(output, 'probe-old-uia.py'), String(value), process.argv[2] || '0'], { windowsHide: true, encoding: 'utf8', timeout: 10000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
      if (result.status !== 0) throw new Error(result.stderr || result.stdout)
      return JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1))
    }
    const attempt = run(target)
    const samples = []
    for (const delay of [100, 300, 600, 1000]) {
      await new Promise(resolve => setTimeout(resolve, delay))
      const observed = await snapshot(); samples.push({ elapsedMs: Date.now() - started, ...observed })
      if (observed.title !== before.title || observed.status !== before.status) break
    }
    const unchangedTrack = samples.every(item => item.title === before.title && item.status === before.status)
    const actualSeek = unchangedTrack && samples.slice(-2).every(item => Math.abs(item.position - target) < 1)
    // Also restore a preview-only slider change. Never restore over a new song.
    const restore = unchangedTrack && !attempt.skipped ? run(before.position) : null
    const final = await snapshot()
    const report = { before, target, attempt, actualSeek, samples, restore, final }
    fs.writeFileSync(path.join(output, 'legacy-uia-seek-result.json'), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
  } finally { bridge.close() }
})().catch(error => { console.error(error); process.exit(1) })
